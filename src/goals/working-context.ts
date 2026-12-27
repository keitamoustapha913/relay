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
    approved: { text: string; id: number } | undefined,
    lines = new Set<string>(),
    sections = new Map<string, number>(),
    known = new Map<string, number>(),
    serial = 0;
  return {
    reset() {
      prior = undefined;
      approved = undefined;
      lines.clear();
      known.clear();
      sections.clear();
    },
    prepare(input: UserInput[], key: string | undefined, firstGuide: number, enabled: boolean, criteria = "", liveHeader = "", blocks: readonly string[] = []) {
      let current: typeof approved;
      const same = !!key && key === prior;
      const nextSections = new Map<string, number>();
      const next = new Set<string>(),
        refs = new Map<string, number>();
      let original = 0,
        sent = 0,
        repeated = 0,
        reused = 0;
      const packet = input.map((item, index) => {
        if (item.type !== "text") return item;
        original += item.text.length;
        const originalLines = item.text.split("\n");
        for (const line of originalLines) {
          next.add(line);
          if (same && lines.has(line)) repeated += line.length;
        }
        if (enabled && index === firstGuide - 1 && blocks.length) {
          const replacements: { start: number; end: number; text: string }[] = [];
          for (const block of new Set(blocks)) {
            if (block.length < 512) continue;
            const start = item.text.indexOf(block);
            if (start < 0 || start !== item.text.lastIndexOf(block)) continue;
            const end = start + block.length;
            if (replacements.some(r => start < r.end && end > r.start)) continue;
            const existing = same ? sections.get(block) : undefined;
            const id = existing ?? ++serial;
            nextSections.set(block, id);
            const label = "Approved section S" + id;
            const text = existing
              ? label + " unchanged. Apply in full. Request the full handoff if unavailable."
              : "[" + label + "]\n" + block + "\n[End S" + id + "]";
            if (existing) reused += block.length;
            replacements.push({ start, end, text });
          }
          let text = item.text;
          for (const r of replacements.sort((a,b) => b.start - a.start))
            text = text.slice(0, r.start) + r.text + text.slice(r.end);
          item = { ...item, text };
          if (!criteria || criteria.length < 512) {
            sent += text.length;
            return item;
          }
        }
        // The last pre-guide item is the application-generated plan. Only
        // reference its unique, complete, immutable verification section.
        if (enabled && index === firstGuide - 1 && liveHeader && criteria.length >= 512) {
          // A fresh worker received the equivalent complete live table instead
          // of the display copy. Label the table without changing source text.
          const start = item.text.indexOf(liveHeader);
          if (start >= 0 && start === item.text.lastIndexOf(liveHeader) &&
              criteria.startsWith(liveHeader + "\n\n") && !item.text.includes(criteria)) {
            current = { text: criteria, id: ++serial };
            const end = start + liveHeader.length;
            const text = item.text.slice(0,end) +
              "\n[Approved checks C" + current.id + "] All current checks in the verification guide below represent these approved criteria." +
              item.text.slice(end);
            sent += text.length;
            return { ...item, text };
          }
          sent += item.text.length;
          return item;
        }
        const offset = enabled && index === firstGuide - 1 && criteria.length >= 512
          ? item.text.indexOf(criteria) : -1;
        if (offset >= 0 && item.text.lastIndexOf(criteria) === offset) {
          const reuse = same && approved?.text === criteria ? approved : undefined;
          current = reuse ?? { text: criteria, id: ++serial };
          const label = "Approved checks C" + current.id;
          const replacement = reuse
            ? label + " unchanged. Apply every earlier criterion. Request the full handoff if unavailable."
            : "[" + label + "]\n" + criteria;
          if (reuse) reused += criteria.length;
          const text = item.text.slice(0,offset) + replacement + item.text.slice(offset+criteria.length);
          sent += text.length;
          return { ...item, text };
        }
        if (index < firstGuide) { sent += item.text.length; return item; }
        const chunks: string[] = [];
        let pending: number[] = [];
        function flush() {
          if (pending.length)
            chunks.push("Apply unchanged earlier guidance " + pending.map((id) => "G" + id).join(", ") + ".");
          pending = [];
        }
        for (const line of originalLines) {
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
          approved = current;
          lines = next;
          known = refs;
          sections = nextSections;
        },
      };
    },
  };
}
