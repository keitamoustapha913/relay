import { ReviewValidationError } from "./review-error.ts";
import type { Reading } from "./independent.ts";
import type { Review } from "./meaning.ts";

export const outcomes = ["keep", "correct", "invented", "reject", "ask", "add"] as const;
export type Decision = {
  inputs: string[];
  outcome: (typeof outcomes)[number];
  targets: number[];
  reason: string;
  source: string;
  quote: string;
};

export function candidates(data: unknown): Reading["first"] {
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

export type Drafts = Pick<Reading, "first" | "second">;
export function numbered(reading: Drafts) {
  return [
    ...reading.first.map((r, i) => ({ id: "A" + (i + 1), ...r })),
    ...reading.second.map((r, i) => ({ id: "B" + (i + 1), ...r })),
  ];
}

export function comparisonGuide(r: Drafts) {
  return `Compare every untrusted proposal against the original sources and latest revisions. ${r.second.length ? "A is the first reading, B is independent." : "A is the first draft."}
Audit in both directions. Source to draft: walk each source clause, including tables, conditions, exceptions and linked definitions. Separate independent duties even in a single sentence. Restore any overlooked duty as its own final item. Draft to source: require direct support for every demanded behavior or technology. A real quotation alone does not justify an added feature. Preserve must vs may, all vs some, never vs avoid, exact numbers and units, who may act, AND vs OR, triggers and exceptions. Compare the corrected text again with the original. Never silently keep an unsupported or distorted instruction. Decide by evidence, never by voting or matching counts. Preserve a valid item even when only one reading found it. Do not mix unrelated items.
In review.decisions account for each input ID exactly once. Group equivalent items. If one draft changes the meaning and another is accurate, separate their correct and keep decisions pointing at the same target. Each decision has inputs (e.g. ["A1","B3"]), outcome, targets (one-based integer positions in the FINAL requirements), and a brief plain-language reason based on the wording. Cover every final position. A compound item may map to multiple targets. Several decisions can share a target.
- keep = supported as written, including duplicates. correct = restore changed meaning, including wrong conditions or obligation strength. Use keep for accurate paraphrases and splits. add = no draft captured it, inputs must be empty. All three require targets. Their evidence is the final requirements' source quotes, so leave source and quote empty on these decisions.
- invented = an unsupported new demand, including an implementation choice presented as mandatory. reject = superseded by revision, irrelevant or a nonbinding duplicate left out. ask = genuine ambiguity only the user can resolve, put the specific question in reason. All three require inputs and empty targets. For these, cite the controlling or nearest relevant original passage using source and a short exact quote, never a draft. If the source is visual use the same visual evidence rules. Do not implement rejected or unresolved suggestions.
Untrusted draft items: ${JSON.stringify(numbered(r))}`;
}

export function checkComparison(r: Drafts, review: Review, count: number) {
  const pending = new Set(numbered(r).map((x) => x.id));
  const covered = new Set<number>();
  const added = new Set<number>();
  function fail(message: string): never {
    throw new ReviewValidationError("Incomplete comparison. " + message);
  }
  const decisions = review.decisions;
  if (!Array.isArray(decisions)) fail("Missing decisions.");
  for (const d of decisions) {
    if (
      !outcomes.includes(d?.outcome) ||
      !Array.isArray(d.inputs) ||
      !Array.isArray(d.targets) ||
      typeof d.reason !== "string" ||
      !d.reason.trim() ||
      typeof d.source !== "string" ||
      typeof d.quote !== "string"
    )
      fail("Missing decision or explanation.");
    if ((d.outcome === "add") !== (d.inputs.length === 0))
      fail("Only newly discovered requirements can have no input.");
    for (const id of d.inputs) if (!pending.delete(id)) fail("Repeated or unknown draft item.");
    const excluded = d.outcome === "invented" || d.outcome === "reject" || d.outcome === "ask";
    if (excluded !== (d.targets.length === 0)) fail("Decision and final requirements disagree.");
    if (excluded && !d.source.trim()) fail("An excluded item needs source evidence.");
    if (new Set(d.targets).size !== d.targets.length) fail("Repeated final requirement.");
    for (const t of d.targets) {
      if (!Number.isInteger(t) || t < 1 || t > count) fail("Unknown final requirement.");
      if (added.has(t) || (d.outcome === "add" && covered.has(t)))
        fail("A newly found rule cannot also come from a draft.");
      if (d.outcome === "add") added.add(t);
      covered.add(t);
    }
  }
  if (pending.size) fail("Missing " + [...pending].slice(0, 5).join(", ") + ".");
  if (covered.size !== count) fail("A final requirement has no decision.");
  return decisions.filter((d) => !d.targets.length);
}

export function comparisonReport(r: Drafts, decisions: Decision[], rows?: { id: string }[]) {
  const items = new Map(numbered(r).map((x) => [x.id, x.text]));
  const names = {
    keep: "Kept",
    correct: "Corrected",
    reject: "Left out",
    invented: "Invented",
    ask: "Needs your answer",
    add: "Newly found",
  };
  const lines = [
    r.second.length
      ? "Comparison · A is the first reading, B is the separate reading. R identifies a reviewed requirement."
      : "Comparison · A is the draft. R identifies a reviewed requirement.",
  ];
  for (const d of decisions) {
    const ids = d.targets.map((t) => rows?.[t - 1]?.id ?? "R" + String(t).padStart(3, "0"));
    const refs = [d.inputs.join(" + "), ids.join(", ")].filter(Boolean).join(" → ");
    lines.push(names[d.outcome] + " · " + refs + " · " + d.reason);
    if (d.outcome === "correct" || !ids.length)
      for (const id of d.inputs) lines.push("  " + id + " · " + items.get(id));
    if (!ids.length) lines.push("  [" + d.source + "] " + (d.quote ? "“" + d.quote + "”" : "Image"));
  }
  return lines;
}
