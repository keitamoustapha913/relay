import { approvedDocument } from "./autonomous.ts";
import { completion } from "./completion.ts";
import { contract, criteria, readiness } from "./contracts.ts";
import { inspect } from "./regression.ts";
import { assessment } from "./verification.ts";
import type { Goal } from "./goal.ts";

// An offer lives for one turn only. Never transfer it across agents, queued
// corrections, a restart or a changed set of verification obligations.
export function reviewOffer(goal: Goal) {
  return snapshotChecks(goal, false);
}

// A complete live table may replace the display copy even when a separate
// final review is mandatory. Never return an early review offer from here.
export function liveCriteriaOnly(goal: Goal) {
  if (goal.step || goal.pending?.length || goal.autonomous?.amendment ||
      goal.autonomous?.revisions.length || goal.specification?.clarifications?.length) return false;
  const snapshot = snapshotChecks(goal, true);
  return !!snapshot && coversPlan(goal, snapshot);
}

function snapshotChecks(goal: Goal, displayOnly: boolean) {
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
  // An exact definition can govern the work without having a check of
  // its own. Preserve it in the plan, step mapping and review snapshot.
  const definitions = rows.filter(r=>!r.required);
  if (definitions.length && ((!displayOnly && process.env.RELAY_DEFINITION_CONTEXT !== "1") ||
      definitions.some(({row,items,reason}) => reason || items.length || row.match!=="exact" ||
        (row.meaning?.kind!=="definition" && !(displayOnly && row.meaning?.kind==="context")) || row.meaning.state!=="specified" ||
        !row.quote || !row.citation?.locations.length))) return;
  if (
    !items.length ||
    items.some(
      ({ check, status }) =>
        status === "failed" ||
        status === "blocked" ||
        check.uncertainScope ||
        check.method === "human" ||
        check.outdated ||
        check.retried ||
        contract(spec, check).depth > (displayOnly ? 3 : 2),
    )
  )
    return;
  const mapped = plan.stepRules;
  const mappedRows = new Set(rows.map((r) => r.row.id));
  if (
    mapped?.length !== plan.steps.length ||
    mapped.some((ids) => !ids.length || ids.some((id) => !mappedRows.has(id))) ||
    rows.some((r) => !mapped.some((ids) => ids.includes(r.row.id)))
  )
    return;
  // Snapshot the actual obligation, including all workflow participants.
  // Reports can arrive during inspection, but the reviewed rules must stay fixed.
  const context = definitions.length ? JSON.stringify(definitions.map(r=>r.row)) : undefined;
  return items.map(({ check },index) => ({
    ...(index===0 && context ? {context} : {}),
    id: check.id,
    obligation: JSON.stringify({ ...check, reports: undefined }),
  }));
}

type Offer = NonNullable<ReturnType<typeof reviewOffer>>;
// The handoff can omit the display copy only if the independent live
// checks represent every approved criterion and all details are still open.
export function coversPlan(goal: Goal, offer: Offer) {
  const spec = goal.specification!;
  if (
    goal.step ||
    spec.changes?.length ||
    spec.discoveries?.length ||
    !spec.protocol ||
    !spec.verification ||
    offer.length !== spec.protocol.criteria.length
  )
    return false;
  const checks = spec.verification.checks.filter((c) => !c.retired);
  if (checks.length !== offer.length || checks.some((c) => c.reports.length || readiness(contract(spec, c))))
    return false;
  return (
    assessment(spec).items.every((i) => i.status === "pending") &&
    JSON.stringify(criteria(spec)) === JSON.stringify(spec.protocol.criteria)
  );
}

// Keep an explicit acknowledgment for every offered check. Only canonical
// four-digit IDs can be shortened. Never infer a range or accept a count.
function numbered(offer?: Offer) {
  return process.env.RELAY_REVIEW_NUMBERS==="1" && offer && offer.length>=16 &&
    offer.every(c=>/^VER-[0-9]{4}$/.test(c.id));
}

export function reviewPrompt(continuous=false,offer?:Offer){return `Plan each tool call around new information. Batch compatible reads. When safe, combine a guarded change and independent readback in one call. Use the actual tool output as receipt across all checks it proves, never a calculated summary outside the tool. No separate calls for progress updates. Keep distinct methods when required. After the last action, perform the final review now. Compare the actual deliverable against the approved request, every step and all checks. Reuse direct current evidence. Investigate gaps, changed behavior and contradictions. Never repeat external actions. Only if complete, give ${continuous?"":"actions and concrete evidence per step in order, "}status done and reviewedChecks listing every VER ID reviewed${numbered(offer) ? " as its integer suffix (VER-0007 becomes 7), one number per ID, no ranges" : ""}. Otherwise return reviewedChecks=[] and describe remaining work.`;}
export const reviewInstruction=reviewPrompt();

export function withReview<T extends { required: string[]; properties: object }>(schema: T, offer?:Offer) {
  return {
    ...schema,
    required: [...schema.required, "reviewedChecks"],
    properties: { ...schema.properties, reviewedChecks: { type: "array", items: numbered(offer) ? {type:"integer", minimum:0,maximum:9999} : { type: "string" } } },
  };
}

export function reviewed(
  offer: Offer,
  report: { status?: string; reviewedChecks?: unknown; missing?: string },
) {
  const raw = report.reviewedChecks;
  if (!Array.isArray(raw) || raw.length!==offer.length || !offer.length) return false;
  const ids = numbered(offer) && raw.every(n=>Number.isSafeInteger(n) && n>=0 && n<=9999)
    ? raw.map(n=>"VER-"+String(n).padStart(4,"0")) : raw;
  const seen=new Set(ids);
  return (
    report.status === "done" &&
    !report.missing?.trim() &&
    seen.size===offer.length &&
    new Set(offer.map(c=>c.id)).size===offer.length &&
    offer.every(c=>seen.has(c.id))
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
