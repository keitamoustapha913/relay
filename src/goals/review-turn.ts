import { approvedDocument } from "./autonomous.ts";
import { completion } from "./completion.ts";
import { contract } from "./contracts.ts";
import { inspect } from "./regression.ts";
import { assessment } from "./verification.ts";
import type { Goal } from "./goal.ts";

// An offer lives for one turn only. Never transfer it across agents, queued
// corrections, a restart or a changed set of verification obligations.
export function reviewOffer(goal: Goal) {
  const state = goal.autonomous,
    plan = state?.plan,
    spec = goal.specification;
  if (
    !state?.approved ||
    !plan?.steps.length ||
    !spec?.protocol ||
    !spec.inspection ||
    goal.pair ||
    goal.adaptive ||
    state.review ||
    state.recovery ||
    state.partial ||
    state.execution?.hold ||
    state.execution?.finding ||
    state.execution?.change ||
    spec.integrityIssue ||
    spec.inspection.pending ||
    spec.inspection.limited ||
    spec.inspection.issues.length ||
    spec.regression?.limited
  )
    return;
  const { rows, items } = assessment(spec);
  if (
    !items.length ||
    rows.some((r) => !r.required) ||
    items.some(
      ({ check, status }) =>
        status === "failed" ||
        status === "blocked" ||
        check.uncertainScope ||
        check.method === "human" ||
        check.outdated ||
        check.retried ||
        contract(spec, check).depth > 2,
    )
  )
    return;
  const mapped = plan.stepRules;
  const required = new Set(rows.map((r) => r.row.id));
  if (
    mapped?.length !== plan.steps.length ||
    mapped.some((ids) => !ids.length || ids.some((id) => !required.has(id))) ||
    rows.some((r) => !mapped.some((ids) => ids.includes(r.row.id)))
  )
    return;
  // Snapshot the actual obligation, including all workflow participants.
  // Reports can arrive during inspection, but the reviewed rules must stay fixed.
  return items.map(({ check }) => ({
    id: check.id,
    obligation: JSON.stringify({ ...check, reports: undefined }),
  }));
}

type Offer = NonNullable<ReturnType<typeof reviewOffer>>;
export const reviewInstruction = `Combine compatible work and checks in one operation where safe. Reuse an observation across checks when it proves each one. Keep distinct methods when required. After the last action, perform the final review now. Compare the actual deliverable against the approved request, every step and all checks. Reuse direct current evidence. Investigate gaps, changed behavior and contradictions. Never repeat external actions. Only if complete, give actions and concrete evidence per step in order, status done and reviewedChecks listing every VER ID reviewed. Otherwise return reviewedChecks=[] and describe remaining work.`;

export function withReview<T extends { required: string[]; properties: object }>(schema: T) {
  return {
    ...schema,
    required: [...schema.required, "reviewedChecks"],
    properties: { ...schema.properties, reviewedChecks: { type: "array", items: { type: "string" } } },
  };
}

export function reviewed(
  offer: Offer,
  report: { status?: string; reviewedChecks?: unknown; missing?: string },
) {
  const ids = report.reviewedChecks;
  return (
    report.status === "done" &&
    !report.missing?.trim() &&
    Array.isArray(ids) &&
    ids.length === offer.length &&
    offer.every((c) => ids.includes(c.id))
  );
}

// Called only after final independent inspection. Leave the normal review
// scheduled on any uncertainty. The regular completion and receipt gates still run.
export function finishReviewedTurn(goal: Goal, offer: Offer, actions: unknown, focusGaps = false) {
  const state = goal.autonomous,
    spec = goal.specification;
  if (
    !spec ||
    !state?.review ||
    !state.plan ||
    !Array.isArray(actions) ||
    actions.length !== state.plan.steps.length ||
    actions.some((a) => typeof a !== "string" || !a.trim()) ||
    !state.evidence?.every((e) => e.trim())
  )
    return false;
  inspect(goal);
  const current = reviewOffer({ ...goal, autonomous: { ...state, review: false } });
  if (!current || JSON.stringify(current) !== JSON.stringify(offer)) return false;
  const verdict = completion(goal);
  if (verdict.state !== "clear") {
    // The full review already happened. Use the existing per-version retry
    // budget directly rather than scheduling an unfocused second review first.
    if (focusGaps && verdict.state === "checks") {
      approvedDocument(goal);
      return "gaps";
    }
    return false;
  }
  approvedDocument(goal);
  state.review = false;
  goal.status = "done";
  return true;
}
