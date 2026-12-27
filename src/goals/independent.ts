import {quoteReading,parsePlanningReply,validReading} from "./quote-reading.ts";
import { localList, ruleClauses } from "./local-rules.ts";
import { bundledReading, planningInput } from "./planning-input.ts";
import { metric } from "./performance.ts";
import { candidates } from "./reconciliation.ts";
import type { ThreadOptions } from "@openai/codex-sdk";
import { linkBuilder } from "../codex/usage.ts";
import { type Goal } from "./goal.ts";
import { draftSchema, revisions } from "./meaning.ts";
import { locateItems, indexes } from "./specification.ts";
import { readingPrompt } from "./coverage.ts";

type Candidate = { text: string; source: string; quote: string };
export type Reading = {
  reason: string;
  first: Candidate[];
  second: Candidate[];
  tokens?: number;
  ms: number;
  unmatched: number;
};
export type Reader = {
  critic?: (thread: string) => import("./inspection.ts").Inspector;
  open: (
    options: ThreadOptions,
  ) => import("../execution/workflows.ts").SessionThread;
  openBundled?: Reader["open"];
  onReading?: (id: string) => void;
  options: ThreadOptions;
  home: string;
  start: () => void;
};

function reasonFor(goal: Goal, count: number) {
  // Decide from the complete source before either draft exists. Keep the
  // second reading even when the first reader accidentally omits clauses.
  if (process.env.RELAY_OVERLAP_READINGS === "1" &&
      !goal.references.length && !revisions(goal).length &&
      localList(goal.objective) && ruleClauses(goal.objective).length >= 6)
    return "six or more independently parsed requirements";
  if (count >= 6) return "six or more proposed requirements";
  if ([goal.objective, ...revisions(goal)].join("\n").length >= 1500)
    return "long request";
  if (goal.specification!.files.filter((f) => f.copy).length >= 2)
    return "multiple saved files";
  for (const doc of Object.values(indexes(goal))) {
    if (doc.mentions?.length) return "section references";
    if (doc.passages.some((p) => p.kind === "Table")) return "a table";
    if (doc.passages.filter((p) => p.kind === "Section").length >= 3)
      return "multiple sections";
    if (doc.lines >= 30) return "long document";
  }
}

export async function independentReading(
  goal: Goal,
  draft: unknown,
  parent: string | null,
  reader: Reader,
  signal?: AbortSignal,
): Promise<Reading | undefined> {
  const first = candidates(draft);
  const reason = reasonFor(goal, first.length);
  if (!reason) return;
  if (!parent)
    throw new Error(
      "The first reading could not be saved. Use /goal resume to retry.",
    );
  const result = await readSecond(goal, parent, reader, signal);
  return reconcileReadings(goal, first, result);
}

function reconcileReadings(
  goal: Goal,
  first: Candidate[],
  result: Awaited<ReturnType<typeof readSecond>>,
) {
  const { second, tokens, ms } = result;
  const reason = reasonFor(goal, first.length);
  if (!reason)
    throw Error("The reading context changed before reconciliation.");
  // Unsupported proposals must reach review so they can be corrected or rejected.
  const { unmatched } = locateItems(goal, [...first, ...second], true);
  return { reason, first, second, tokens, ms, unmatched };
}

async function readSecond(
  goal: Goal,
  parent: string,
  reader: Reader,
  signal?: AbortSignal,
  requireBundle = false,
  retryAfter?: string,
): Promise<{second:Candidate[];tokens:number|undefined;ms:number}> {
  signal?.throwIfAborted();
  reader.start();
  const start = Date.now();
  // Never resume the planner or include the draft, previous plan or chat history.
  const quote=quoteReading(goal);
  const localFormat = !retryAfter && requireBundle && quote?.count && process.env.RELAY_READER_FORMAT==="local";
  const text =
    readingPrompt(goal) + (quote?.advice??"") +
    "\nRead independently. Start with prohibitions, exceptions, boundaries, design constraints and observable results, then check the full request for required actions. Use only supplied sources. Do not look up prior conversations, plans, reviews or other agents' work.";
  const formatHint = localFormat
    ? "\nReturn only a JSON object with one field, requirements, an array of citation integers or objects with text, source and quote strings."
    : "";
  const bundled = reader.openBundled && bundledReading(goal, text+formatHint);
  if (requireBundle && !bundled)
    throw Error("Independent reading needs the complete saved sources.");
  const open = bundled ? reader.openBundled! : reader.open;
  const fresh = open({
    ...reader.options,
    threadSource: "relay_independent_reader",
    sandboxMode: "read-only",
    approvalPolicy: "never",
    webSearchMode: "disabled",
    networkAccessEnabled: false,
  });
  if (fresh.id) throw new Error("Independent reading needs a fresh session.");
  const { events } = await fresh.runStreamed(
    bundled ?? planningInput(goal, text),
    {
      outputSchema: localFormat ? undefined : quote?.schema??draftSchema,
      signal,
    },
  );
  let linked = "";
  let response = "",
    tokens: number | undefined;
  for await (const event of events) {
    if (event.type === "thread.started") {
      if (event.thread_id === parent || event.thread_id === retryAfter)
        throw new Error("The independent reader reused the main session.");
      if (requireBundle && (linked || !event.thread_id))
        throw Error("Unexpected independent session.");
      linked = event.thread_id;
      if (reader.onReading) reader.onReading(event.thread_id);
      else linkBuilder(reader.home, parent, event.thread_id);
    }
    if (event.type === "turn.failed") throw new Error(event.error.message);
    if (event.type === "error") throw new Error(event.message);
    if (event.type === "item.completed" && event.item.type === "agent_message")
      response = event.item.text;
    if (event.type === "turn.completed") {
      tokens = event.usage.input_tokens + event.usage.output_tokens;
      if (goal.adaptive) goal.adaptive.plannerTokens += tokens;
    }
  }
  signal?.throwIfAborted();
  if (requireBundle && !linked) throw Error("Missing independent session.");
  if (localFormat && quote?.count) {
    const reply=parsePlanningReply(response);
    if(reply && typeof reply==="object" && Object.keys(reply).length===1 && "requirements" in reply &&
       validReading({requirements:reply.requirements,guidance:[]},quote.count,[])) {
      const second=candidates(quote.expand(reply).requirements);
      return {second,tokens,ms:Date.now()-start};
    }
    // Never pass a malformed response, the main reading or its findings
    // into the retry. Preserve usage for both independent sessions.
    const retry=await readSecond(goal,parent,reader,signal,true,linked);
    return {second:retry.second,ms:Date.now()-start,
      tokens:tokens===undefined || retry.tokens===undefined ? undefined : tokens+retry.tokens};
  }
  if (!response)
    throw new Error(
      "Independent reading returned no requirements. Use /goal resume to retry.",
    );
  const data=JSON.parse(response);
  const second = candidates((quote ? quote.expand(data) : data).requirements);
  return { second, tokens, ms: Date.now() - start };
}

// Overlap only a mandatory, tool-free second reading. Wait for the primary
// session ID so usage is linked even if the primary response fails.
export async function overlapReadings<T extends { requirements: unknown }>(
  goal: Goal,
  reader: Reader,
  signal: AbortSignal | undefined,
  first: (started: (id: string) => void) => Promise<T>,
) {
  const cancel = new AbortController();
  const childSignal = signal
    ? AbortSignal.any([signal, cancel.signal])
    : cancel.signal;
  let child: Promise<Awaited<ReturnType<typeof readSecond>>> | undefined;
  let parent: string | undefined;
  let startedAt=0;
  signal?.throwIfAborted();
  const initial = await Promise.resolve()
    .then(() =>
      first((id) => {
        if (
          !id ||
          parent ||
          !reader.openBundled ||
          !reasonFor(goal, 0) ||
          !bundledReading(goal, "")
        )
          return;
        parent = id;
        startedAt=Date.now();
        child = readSecond(goal, id, reader, childSignal, true);
        // Observe early rejections until both responses can be joined.
        void child.catch(() => {});
      }),
    )
    .catch(async (error) => {
      cancel.abort();
      await child?.catch(() => {});
      throw error;
    });
  const sharedMs=Date.now()-startedAt;
  const result = await child;
  if(result) metric("plan.parallel",{secondMs:result.ms,overlapMs:Math.max(0,Math.min(sharedMs,result.ms))});
  signal?.throwIfAborted();
  const reading =
    result && reconcileReadings(goal, candidates(initial.requirements), result);
  return { initial, reading, parent };
}
