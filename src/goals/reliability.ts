import type { Review } from "./meaning.ts";
import type { Specification } from "./specification.ts";
import type { Drafts } from "./reconciliation.ts";
import { ReviewValidationError } from "./review-error.ts";

export function reliability(part: "az" | "ba") {
  const mode = process.env.RELAY_RELIABILITY ?? "both";
  return mode === "both" || mode === part;
}
export function initialReview(spec: Specification) {
  return !spec.registry && !spec.requirements?.length && !spec.changes?.length;
}

export const rolesGuide =
  "Distinguish deliverable, property, action, destination and verification method using subject/action/object. For a rule about specific actions, inputs or deliverables, link it directly to each affected feature with applies_to and source evidence, leaving governs empty. Check that property on the delivered result. Its destination is a separate constraint, not another instance of the deliverable. Preserve true class-wide rules, exceptions and conditions. For each governs rule check every feature now. Reuse matching categories wherever justified, or provide source-backed explicit applicability links. Leave genuine uncertainty open. Resolve routine choices from source and record them in resolved. Never infer exclusions from missing labels.";

// Repair only redundant identity mappings already proved by the comparison.
// A draft reference is never authority to revise, split or retire an approved row.
export function normalizeDraftHistory(spec: Specification, review: Review, drafts?: Drafts) {
  if (!reliability("az") || !initialReview(spec) || !review.changes?.length) return;
  if (!Array.isArray(review.changes))
    throw new ReviewValidationError("Return an empty changes list for an initial review.");
  const seen = new Set<string>();
  for (const d of review.changes) {
    const id = d?.from?.[0];
    const draft =
      typeof id === "string" && /^[AB][1-9]\d*$/.test(id)
        ? (id[0] === "A" ? drafts?.first : drafts?.second)?.[Number(id.slice(1)) - 1]
        : undefined;
    if (
      !draft ||
      seen.has(id) ||
      d.action !== "same" ||
      !Array.isArray(d.from) ||
      d.from.length !== 1 ||
      !Array.isArray(d.targets) ||
      d.targets.length !== 1 ||
      ((d.source || d.quote) && (d.source !== draft.source || d.quote !== draft.quote)) ||
      !review.decisions?.some(
        (x) =>
          x.outcome === "keep" && x.inputs.includes(id) && x.targets.length === 1 && x.targets[0] === d.targets[0],
      )
    )
      throw new ReviewValidationError(
        "This is an initial plan. Use review.changes=[] and map draft IDs only in decisions.",
      );
    seen.add(id);
  }
  review.changes = [];
}
