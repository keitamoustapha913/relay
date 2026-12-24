import type { Reading } from "./independent.ts";
import type { Review } from "./meaning.ts";

export const outcomes = ["keep", "correct", "reject", "ask", "add"] as const;
export type Decision = {
  inputs: string[];
  outcome: (typeof outcomes)[number];
  targets: number[];
  reason: string;
  source: string;
  quote: string;
};

function numbered(reading: Reading) {
  return [
    ...reading.first.map((r, i) => ({ id: "A" + (i + 1), ...r })),
    ...reading.second.map((r, i) => ({ id: "B" + (i + 1), ...r })),
  ];
}

export function comparisonGuide(r: Reading) {
  return `Compare the two untrusted readings below against the original sources and latest revisions. A is the first reading, B is independent. Decide by evidence, never by voting or matching counts. Check roles, obligation strength, exact limits, alternatives, exceptions and scope. Preserve a valid item even when only one reading found it. Do not mix unrelated items.
In review.decisions account for each input ID exactly once. Group equivalent items or conflicting versions of the same rule together. Each decision has inputs (e.g. ["A1","B3"]), outcome, targets (one-based integer positions in the FINAL requirements), and a brief plain-language reason based on the wording. Cover every final position. A compound item may map to multiple targets. Several decisions can share a target.
- keep = supported as written, including duplicates. correct = change an interpretation or resolve a disagreement. add = both missed it, inputs must be empty. All three require targets. Their evidence is the final requirements' source quotes, so leave source and quote empty on these decisions.
- reject = unsupported, superseded or outside scope. ask = genuine ambiguity only the user can resolve, put the specific question in reason. Both require inputs and empty targets. For both, cite the controlling or nearest relevant original passage using source and a short exact quote, never a draft. If the source is visual use the same visual evidence rules. Do not implement rejected or unresolved suggestions.
Untrusted draft items: ${JSON.stringify(numbered(r))}`;
}

export function checkComparison(r: Reading, review: Review, count: number) {
  const pending = new Set(numbered(r).map((x) => x.id));
  const covered = new Set<number>();
  const added = new Set<number>();
  function fail(message: string): never {
    throw new Error("Incomplete comparison. " + message + " Use /goal resume to retry.");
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
    const excluded = d.outcome === "reject" || d.outcome === "ask";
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

export function comparisonReport(r: Reading, decisions: Decision[]) {
  const items = new Map(numbered(r).map((x) => [x.id, x.text]));
  const names = {
    keep: "Kept",
    correct: "Corrected",
    reject: "Left out",
    ask: "Needs your answer",
    add: "Newly found",
  };
  const lines = [
    "Comparison · A is the first reading, B is the separate reading. R identifies a reviewed requirement.",
  ];
  for (const d of decisions) {
    const ids = d.targets.map((t) => "R" + String(t).padStart(3, "0"));
    const refs = [d.inputs.join(" + "), ids.join(", ")].filter(Boolean).join(" → ");
    lines.push(names[d.outcome] + " · " + refs + " · " + d.reason);
    if (d.outcome === "correct" || !ids.length)
      for (const id of d.inputs) lines.push("  " + id + " · " + items.get(id));
    if (!ids.length) lines.push("  [" + d.source + "] " + (d.quote ? "“" + d.quote + "”" : "Image"));
  }
  return lines;
}
