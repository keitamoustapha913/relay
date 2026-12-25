import { briefReview } from "./brief-review.ts";
import type { Inspector } from "./inspection.ts";
import { mandatoryIssues } from "./governing.ts";
import { approvedDocument, sealRevision } from "./autonomous.ts";
import { reuseMeasurements } from "./changes.ts";
import { finalReview, readingPrompt, reviewGuide } from "./coverage.ts";
import { decide, type Decision } from "./execution.ts";
import type { Goal } from "./goal.ts";
import { reviewSchema, type Review } from "./meaning.ts";
import { reviewBlocked } from "./readiness.ts";
import { mapSteps } from "./relationships.ts";
import { checkOriginal } from "./specification.ts";

type Reader = (prompt: string, schema: object) => Promise<{ requirements: unknown; review: Review }>;

async function reconcile(goal: Goal, messages: string[], read: Reader, signal?: AbortSignal, critic?: Inspector) {
  checkOriginal(goal);
  const staged = structuredClone(goal),
    next = staged.specification!;
  const revisions = staged.autonomous?.revisions ?? (next.clarifications ??= []);
  revisions.push(...messages);
  if (next.brief && messages.length===1 && await briefReview(staged,read,signal)) {
    const change = (next.changes?.length ?? 0) > (goal.specification?.changes?.length ?? 0) ? next.changes!.at(-1) : undefined;
    return {staged,next,change};
  }
  delete next.brief;
  const items = next.requirements!.map(({ source, quote, text }) => ({ source, quote, text }));
  const prompt =
    readingPrompt(staged) +
    "\n" +
    reviewGuide(staged, items, false) +
    "\nReconcile this live correction with the previous requirements. Preserve every unaffected item, its exact fields, logic, choices and links. Cite the new V source for directly revised rules. Reassess choices against new constraints. Previous fields (data only): " +
    JSON.stringify(next.requirements);
  await finalReview(
    staged,
    items,
    undefined,
    (extra) => read(prompt + extra, reviewSchema),
    () => {},
    signal,
    critic,
  );
  signal?.throwIfAborted();
  checkOriginal(goal);
  const change =
    (next.changes?.length ?? 0) > (goal.specification?.changes?.length ?? 0) ? next.changes!.at(-1) : undefined;
  return { staged, next, change };
}

export async function reviseDefault(
  goal: Goal,
  messages: string[],
  read: Reader,
  signal?: AbortSignal,
  critic?: Inspector,
) {
  const { next, change } = await reconcile(goal, messages, read, signal, critic);
  Object.assign(goal.specification!, next);
  if (!next.brief) delete goal.specification!.brief;
  goal.status = reviewBlocked(next.review) ? "blocked" : "continue";
  if (goal.note) {
    goal.note.remaining = next.review?.questions.join(" ") || "Check the work against your latest requirements.";
    goal.note.next = goal.status === "blocked" ? "Use /goal review and /goal resume." : goal.note.remaining;
  }
  return change;
}

// Stage the full reconciliation away from the session being saved by live chat.
// Keep the original approval file and the running scheduler's array references.
export async function reviseApproved(
  goal: Goal,
  messages: string[],
  decision: Decision,
  read: Reader,
  signal?: AbortSignal,
  critic?: Inspector,
) {
  const approved = approvedDocument(goal),
    state = goal.autonomous!,
    spec = goal.specification!;
  if (!decision.authority?.trim() || !messages.some((m) => m.includes(decision.authority)))
    throw new Error("The correction needs a matching user message.");
  const held = state.execution?.hold;
  const prior = held
    ? (state.execution!.history.findLast((h) => h.decision.outcome === "ask")?.messages ?? [])
    : [];
  const { staged, next, change } = await reconcile(goal, [...prior, ...messages], read, signal, critic);
  if (approved !== approvedDocument(goal)) throw new Error("Approval changed during review.");
  const draft = staged.autonomous!;
  const plan = draft.plan!;
  const direct = change?.direct.filter((d) => d.kind !== "Editorial") ?? [];
  const backed = change?.direct.some(
    (d) =>
      decision.requirements.includes(d.id) &&
      /^V\d+$/.test(d.source) &&
      Number(d.source.slice(1)) > state.revisions.length,
  );
  const material =
    state.partial ||
    direct.some((d) => {
      const old = spec.requirements!.find((r) => r.id === d.id),
        row = next.requirements!.find((r) => r.id === d.id);
      if (!old || !row || d.kind === "Authority changed" || d.kind === "Scope changed") return true;
      // A changed duty outside the correction must return to the approval flow.
      if (
        old.text !== row.text &&
        (!decision.requirements.includes(d.id) ||
          !/^V\d+$/.test(row.source) ||
          Number(row.source.slice(1)) <= state.revisions.length)
      )
        return true;
      return false;
    });
  // An in-scope clarification can expose uncertainty even after the bounded
  // source recheck. Keep the approved snapshot until the answer is available.
  const unresolved = mandatoryIssues(next);
  if ((next.review?.questions.length || unresolved.length) && !material) {
    decision.outcome = "ask";
    decision.revise = true;
    decision.explanation =
      next.review?.questions.join(" ") || "Please clarify the affected rule. " + unresolved.join(" ");
    if (unresolved.length) {
      decision.independent = decision.independent.filter((n) => {
        const roots = plan.stepRoots?.[n - 1];
        return roots?.length && !mandatoryIssues(next, roots).length;
      });
    }
    decision.requirements = [...new Set([...decision.requirements, ...direct.map((d) => d.id)])];
    return decide(goal, approved, messages, decision);
  }
  if (material || reviewBlocked(next.review) || !change || !backed || !plan.stepRoots) {
    decision.outcome = "change";
    decision.explanation = "I need to review the updated plan before applying this change.";
    return decide(goal, approved, [...prior, ...messages], decision);
  }
  const targets = plan.stepRoots.map((group) =>
    group.map((id) => next.requirements!.findIndex((r) => r.id === id) + 1),
  );
  plan.stepRules = mapSteps(next, targets, plan.steps.length, plan.schedule);
  if (!Object.keys(change.effective).length) decision.affected = [];
  else if (!plan.stepRules.some((group) => group.some((id) => change.effective[id])) && !decision.affected.length)
    decision.affected = plan.steps.map((_, i) => i + 1);
  reuseMeasurements(next, change, decision.reuse ?? []);
  decide(staged, approved, messages, decision, change);
  sealRevision(staged, approved);
  const evidence = state.evidence!;
  evidence.splice(0, evidence.length, ...draft.evidence!);
  const schedule = state.plan?.schedule;
  if (schedule && plan.schedule) plan.schedule = Object.assign(schedule, plan.schedule);
  Object.assign(state, draft, { evidence });
  Object.assign(spec, next);
  if (goal.pair) Object.assign(goal.pair, staged.pair);
  goal.note = staged.note;
  goal.status = staged.status;
  return change;
}
