import type { Thread, ThreadOptions } from "@openai/codex-sdk";
import { linkBuilder } from "../codex/usage.ts";
import { referenceInputs, type Goal } from "./goal.ts";
import { draftSchema, revisions } from "./meaning.ts";
import { extract, indexes } from "./specification.ts";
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
  open: (options: ThreadOptions) => Thread;
  options: ThreadOptions;
  home: string;
  start: () => void;
};

function reasonFor(goal: Goal, count: number) {
  if (count >= 6) return "six or more proposed requirements";
  if ([goal.objective, ...revisions(goal)].join("\n").length >= 1500) return "long request";
  if (goal.specification!.files.filter((f) => f.copy).length >= 2) return "multiple saved files";
  for (const doc of Object.values(indexes(goal))) {
    if (doc.mentions?.length) return "section references";
    if (doc.passages.some((p) => p.kind === "Table")) return "a table";
    if (doc.passages.filter((p) => p.kind === "Section").length >= 3) return "multiple sections";
    if (doc.lines >= 30) return "long document";
  }
}

function candidates(data: unknown): Candidate[] {
  if (
    !Array.isArray(data) ||
    !data.length ||
    !data.every(
      (r) =>
        typeof r?.text === "string" &&
        r.text.trim() &&
        typeof r.source === "string" &&
        typeof r.quote === "string",
    )
  )
    throw new Error("Incomplete requirement reading. Use /goal resume to retry.");
  return data.map(({ text, source, quote }) => ({ text, source, quote }));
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
  if (!parent) throw new Error("The first reading could not be saved. Use /goal resume to retry.");
  signal?.throwIfAborted();
  reader.start();
  const start = Date.now();
  // Never resume the planner or include the draft, previous plan or chat history.
  const fresh = reader.open({
    ...reader.options,
    threadSource: "relay_independent_reader",
    sandboxMode: "read-only",
    approvalPolicy: "never",
    webSearchMode: "disabled",
    networkAccessEnabled: false,
  });
  if (fresh.id) throw new Error("Independent reading needs a fresh session.");
  const text =
    readingPrompt(goal) +
    "\nRead independently. Start with prohibitions, exceptions, boundaries, design constraints and observable results, then check the full request for required actions. Use only supplied sources. Do not look up prior conversations, plans, reviews or other agents' work.";
  const { events } = await fresh.runStreamed([{ type: "text", text }, ...referenceInputs(goal)], {
    outputSchema: draftSchema,
    signal,
  });
  let response = "",
    tokens: number | undefined;
  for await (const event of events) {
    if (event.type === "thread.started") {
      if (event.thread_id === parent) throw new Error("The independent reader reused the main session.");
      linkBuilder(reader.home, parent, event.thread_id);
    }
    if (event.type === "turn.failed") throw new Error(event.error.message);
    if (event.type === "error") throw new Error(event.message);
    if (event.type === "item.completed" && event.item.type === "agent_message") response = event.item.text;
    if (event.type === "turn.completed") {
      tokens = event.usage.input_tokens + event.usage.output_tokens;
      if (goal.adaptive) goal.adaptive.plannerTokens += tokens;
    }
  }
  signal?.throwIfAborted();
  if (!response) throw new Error("Independent reading returned no requirements. Use /goal resume to retry.");
  const second = candidates(JSON.parse(response).requirements);
  // Validate candidate sources on a copy. Only the final review can replace approved inputs.
  const copy = { ...goal.specification! };
  extract({ ...goal, specification: copy }, second);
  return { reason, first, second, tokens, ms: Date.now() - start, unmatched: copy.unmatched ?? 0 };
}
