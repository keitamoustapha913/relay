import type { ThreadOptions } from "@openai/codex-sdk";
import { describeAccess } from "../codex/access.ts";
import { linkBuilder } from "../codex/usage.ts";
import { approvedDocument } from "../goals/autonomous.ts";
import { referenceInputs, type Goal } from "../goals/goal.ts";
import { goalTurn, type Messages } from "../goals/goal-turn.ts";
import { addChat, liveProgress } from "../terminal/progress.ts";
import { projectCopy, publish } from "./files.ts";
import { ready } from "./schedule.ts";

const string = { type: "string" };
const resultsSchema = {
  type: "object",
  additionalProperties: false,
  required: ["results", "blocker"],
  properties: {
    blocker: string,
    results: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["step", "action", "evidence"],
        properties: { step: { type: "integer" }, action: string, evidence: string },
      },
    },
  },
};
type Result = { step: number; action: string; evidence: string };

export function checked(response: string, assigned: number[]): Result[] {
  const { results, blocker } = JSON.parse(response);
  if (blocker?.trim()) throw new Error(blocker.trim());
  if (
    !Array.isArray(results) ||
    results.length !== assigned.length ||
    assigned.some((n) => results.filter((item) => item.step === n).length !== 1) ||
    results.some(
      (item) =>
        !item.action?.trim() ||
        !item.evidence?.trim() ||
        /^(done|pending|none|skipped|failed|blocked|unverified|n\/a|not verified)[.!]?$/i.test(
          item.evidence.trim(),
        ),
    )
  )
    throw new Error("Missing work or checks for step " + assigned.join(", ") + ".");
  return results;
}

type Context = {
  cli: string;
  home: string;
  thread: string | null;
  started?: (id:string)=>void;
  options: ThreadOptions;
  folder?: string;
  signal: AbortSignal;
  messages: Messages;
  save: () => void;
  previousTokens: number;
};

export async function execute(goal: Goal, ctx: Context) {
  const { cli, home, options, folder, signal, messages, save } = ctx;
  let thread=ctx.thread;
  const state = goal.autonomous!,
    stats = goal.adaptive!;
  const plan = state.plan!.schedule!,
    evidence = state.evidence!;
  const solo = plan.strategy === "solo",
    parallel = plan.strategy === "parallel";
  if (!thread && !solo) throw new Error("Delegation needs a planning session.");
  const model = solo ? stats.planner : stats.builder;
  if (parallel && (options.sandboxMode !== "workspace-write" || folder))
    throw new Error(
      "This plan needs workspace access without extra folders. Review /permissions before resuming.",
    );
  state.actions ??= evidence.map(() => "");
  goal.status = "continue";
  while (!signal.aborted && evidence.some((v) => !v)) {
    const document = approvedDocument(goal);
    const steps = ready(plan, evidence);
    if (!steps.length) throw new Error("No step is ready. Check the dependencies.");
    const batches = parallel ? steps.map((n) => [n]) : [steps];
    const start = Date.now();
    const copies: ReturnType<typeof projectCopy>[] = [];
    const workers: Messages[] = [];
    const totals = batches.map(() => 0);
    const pending = messages.pending.length;
    const queued = messages.pending.slice();
    messages.running = parallel ? steps : undefined;
    messages.notice = "Adaptive · " + plan.strategy + " · " + model.model;
    const progress = liveProgress(goal, messages);
    let commonStart = 0,
      firstEnd = 0;
    try {
      if (parallel) for (const _ of batches) copies.push(projectCopy());
      messages.send = (message) => {
        for (const child of workers) {
          child.pending.push(message);
          child.send?.(message);
        }
      };
      const work = batches.map(async (assigned, i) => {
        const job = plan.jobs[assigned[0] - 1];
        const child: Messages = {
          chat: [],
          draft: "",
          notice: "",
          pending: [],
          refresh: messages.refresh,
          status: parallel ? undefined : messages.status,
          updateTokens(total) {
            totals[i] = Math.max(0, total - (solo ? ctx.previousTokens : 0));
            const delta = totals.reduce((a, b) => a + b, 0);
            messages.roles = {
              Planner: stats.plannerTokens + (solo ? delta : 0),
              Builder: stats.builderTokens + (solo ? 0 : delta),
              Other: 0,
            };
            messages.tokens = messages.roles.Planner + messages.roles.Builder;
          },
        };
        workers.push(child);
        const text = [
          solo
            ? "Adaptive manager executing the approved plan."
            : "Adaptive builder executing an approved assignment.",
          document,
          "Work ONLY on steps " + assigned.join(", ") + " in dependency order. Do not spawn other agents.",
          parallel
            ? "You are in a private project copy. Work relative to the current directory only. Only create or edit these files: " +
              JSON.stringify(job.files) +
              ". No deletions, external actions or other output files."
            : "",
          parallel
            ? "The approval describes the original project. Use only your copy, even when original paths are mentioned."
            : "Current access overrides the plan: " + describeAccess(options.sandboxMode, folder),
          "Inspect existing work first. Respect current permissions and later corrections. Do not repeat external actions or denied checks.",
          "Already checked: " + JSON.stringify(evidence),
          "Earlier corrections: " + (stats.corrections ?? ""),
          "Latest messages: " + JSON.stringify(queued),
          batches.length === 1
            ? "During commentary include Plan: N | followed by all verified step numbers separated by commas. Replace N with your current approved step number."
            : "",
          "Give brief plain language Now: updates and Reply: answers to live messages. Verify each assigned result. Fix ordinary failures yourself.",
          "Return exactly one result per assigned step with original step number, actual work and concrete check observed. Preserve requested answer content in action. Use empty blocker unless genuinely unable to finish, then explain why.",
        ].join("\n");
        stats.calls++;
        commonStart = Date.now();
        try {
          const turn = await goalTurn(
            cli,
            solo ? thread : null,
            { ...options, ...model },
            folder,
            [{ type: "text", text }, ...referenceInputs(goal)],
            signal,
            child,
            (id) => {
              if (!thread) {
                thread=id;
                ctx.started?.(id);
              } else if (!solo) linkBuilder(home,thread,id);
            },
            progress.update,
            resultsSchema,
            solo ? "shared" : "isolated",
            copies[i]?.cwd,
          );
          const delivered = turn.unsent.length ? 0 : turn.included;
          return { results: checked(turn.response, assigned), changes: copies[i]?.changes(job.files), delivered };
        } finally {
          firstEnd ||= Date.now();
        }
      });
      // Always join both workers before closing their folders, even on failure or pause.
      const settled = await Promise.allSettled(work);
      if (signal.aborted) return;
      const outputs = settled.map((result) => {
        if (result.status === "rejected") throw result.reason;
        return result.value;
      });
      const acknowledged = pending + Math.min(...outputs.map((output) => output.delivered));
      if (parallel && acknowledged < messages.pending.length) {
        // A correction arrived after a sibling had finished. Discard these local copies and
        // rerun this batch with the message rather than publishing an outdated result.
        messages.notice = "Applying your correction before combining the files.";
        continue;
      }
      if (parallel) publish(outputs.map((result) => result.changes!));
      const results = outputs.flatMap((result) => result.results);
      for (const r of results) {
        evidence[r.step - 1] = r.evidence.slice(0, 800);
        state.actions[r.step - 1] = r.action;
        messages.activity?.stepReport(r.step, state.plan!.steps[r.step - 1], r.action, r.evidence);
      }
      goal.step = evidence.filter(Boolean).length;
      const next = evidence.findIndex((v) => !v);
      const action = results.map((r) => r.action).join(" ");
      const verified = results.map((r) => r.evidence).join(" ");
      const remaining = next < 0 ? "" : state.plan!.steps[next];
      goal.note = {
        current: action.slice(0, 800),
        verified: verified.slice(0, 800),
        decisions: plan.reason.slice(0, 800),
        remaining: remaining.slice(0, 800),
        next: remaining.slice(0, 800),
      };
      const delivered = messages.pending.splice(0, acknowledged);
      if (delivered.length)
        stats.corrections = [stats.corrections, ...delivered].filter(Boolean).join("\n").slice(-2400);
      if (next < 0 && messages.pending.length) {
        // A late correction must get a verified response before finishing.
        evidence[evidence.length - 1] = "";
        goal.step--;
      }
      addChat(messages, "Agent", action + " " + verified);
    } finally {
      messages.send = undefined;
      stats.executionMs += Date.now() - start;
      if (batches.length === 2 && firstEnd) stats.overlapMs += Math.max(0, firstEnd - commonStart);
      const used = totals.reduce((a, b) => a + b, 0);
      if (solo) {
        stats.plannerTokens += used;
        ctx.previousTokens += used;
      } else stats.builderTokens += used;
      for (const copy of copies) copy.close();
      progress.stop();
      save();
    }
  }
  if (!signal.aborted && evidence.every(Boolean)) {
    goal.status = "done";
    save();
  }
}
