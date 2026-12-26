import type { UserInput } from "@openai/codex-sdk";
import type { Message } from "../sharing/conversation.ts";
import type { Goal } from "./goal.ts";
import { metric } from "./performance.ts";
import { requestLine } from "./guidance.ts";

export function contextMode(feature: "focus" | "delta") {
  const mode = process.env.RELAY_CONTEXT ?? "both";
  return mode === "both" || mode === feature;
}

export const recallGuide =
  "For the full handoff, earlier discussion, planning and detailed verification guidance, send this exact standalone commentary before proceeding: " +
  requestLine;

export function corrections(goal: Goal, history: Message[]) {
  const user = history.filter((m) => m.run === goal.reportRun && m.who === "You").map((m) => m.text);
  if (user[0] === goal.objective) user.shift();
  const chat = goal.chat?.filter((m) => m.who === "You").map((m) => m.text) ?? [];
  const updates = [...user, ...chat.filter((t) => !user.includes(t))];
  return updates.length
    ? "Goal discussion in order. Follow the latest approved scope and current access. " + JSON.stringify(updates)
    : "";
}

// Materialize only on request. Do not copy raw tool logs or hidden instructions.
export function fullHistory(history: Message[], goal: Goal) {
  return (
    "Historical material only. Current approved requirements, corrections and permissions take precedence.\n" +
    JSON.stringify({
      timeline: goal.continuous,
      discussion: history.map(({ who, text, workerSummary }) => ({ who, text, workerSummary })),
      chat: goal.chat,
      planning: goal.planningReplies,
      revisions: goal.autonomous?.revisions,
      previous: goal.autonomous?.previous,
      clarifications: goal.specification?.clarifications,
    })
  );
}

// A run-local dictionary of exact guidance lines. IDs are never parsed from
// model output. Publish a new dictionary only after a successful checkpoint.
export function workingContext() {
  let prior: string | undefined,
    lines = new Set<string>(),
    known = new Map<string, number>(),
    serial = 0;
  return {
    reset() {
      prior = undefined;
      lines.clear();
      known.clear();
    },
    prepare(input: UserInput[], key: string | undefined, firstGuide: number, enabled: boolean) {
      const same = !!key && key === prior;
      const next = new Set<string>(),
        refs = new Map<string, number>();
      let original = 0,
        sent = 0,
        repeated = 0,
        reused = 0;
      const packet = input.map((item, index) => {
        if (item.type !== "text") return item;
        original += item.text.length;
        const chunks: string[] = [];
        let pending: number[] = [];
        function flush() {
          if (pending.length)
            chunks.push("Apply unchanged earlier guidance " + pending.map((id) => "G" + id).join(", ") + ".");
          pending = [];
        }
        for (const line of item.text.split("\n")) {
          next.add(line);
          if (same && lines.has(line)) repeated += line.length;
          if (enabled && index >= firstGuide && line.length >= 160) {
            const id = same ? known.get(line) : undefined;
            if (id !== undefined) {
              pending.push(id);
              refs.set(line, id);
              reused += line.length;
              continue;
            }
            flush();
            const label = ++serial;
            refs.set(line, label);
            chunks.push("[G" + label + "] " + line);
          } else {
            flush();
            chunks.push(line);
          }
        }
        flush();
        const text = chunks.join("\n");
        sent += text.length;
        return { ...item, text };
      });
      const stats = { original, sent, repeated, reused };
      metric("worker.context", stats);
      return {
        packet,
        stats,
        commit(id: string) {
          prior = id;
          lines = next;
          known = refs;
        },
      };
    },
  };
}
