import { finalIssues } from "./adjudication.ts";
import { historyIssue } from "./registry.ts";
import type { Goal } from "./goal.ts";
import { checkRelationships, relationshipIssue } from "./relationships.ts";
import { decide } from "./execution.ts";
import { current } from "./conflicts.ts";
import { mandatoryIssues } from "./governing.ts";
import { reviewBlocked } from "./readiness.ts";
import { consistency, inspect } from "./regression.ts";
import { assessment, ensureChecks } from "./verification.ts";

// A single read-only verdict for execution, saved sessions and the review screen.
// Only the execution path may consume a recovery attempt or mark a revision verified.
export function completion(goal: Goal) {
  const spec = goal.specification!;
  const state = goal.autonomous,
    run = state?.execution;
  const checks = assessment(spec);
  const reasons = new Set<string>();
  if (spec.integrityIssue) reasons.add(spec.integrityIssue);
  if (spec.inspection?.ledgerIssue) reasons.add(spec.inspection.ledgerIssue);
  if (spec.inspection?.pending) reasons.add(spec.inspection.pending);
  for (const issue of spec.inspection?.issues ?? []) {
    // Let the usual focused recovery run once. A repeated assertion of
    // success alone cannot clear contradictory independent evidence.
    if (issue.violation && checks.gaps.some((i) => i.check.requirement === issue.violation)) continue;
    reasons.add("Independent review · " + issue.artifact + " · " + issue.reason);
  }
  if (run?.change) reasons.add(run.change);
  if (run?.finding) reasons.add(run.finding.problem);
  if (run?.hold) reasons.add(run.hold.question);
  if (state?.partial) reasons.add("Only part of this plan has been approved.");
  if (
    !spec.requirements?.length ||
    spec.requirements.some((r) => !r.revision || !r.meaning || r.meaning.kind === "undecided")
  )
    reasons.add("The requirements still need review.");
  else {
    const issue = consistency(spec);
    if (issue) reasons.add(issue);
    if (!issue || !relationshipIssue(spec)) for (const issue of mandatoryIssues(spec)) reasons.add(issue);
  }
  if (reviewBlocked(spec.review)) {
    for (const question of spec.review!.questions) reasons.add(question);
    for (const issue of spec.review!.readiness?.repair ?? []) reasons.add(issue);
    if (!reasons.size) reasons.add("The specification still needs review.");
  }
  for (const d of current(spec)) if (d.status === "open" || d.status === "check") reasons.add(d.reason);
  for (const r of checks.required) {
    if (!r.items.some((i) => !i.check.workflow && !i.check.challenge))
      reasons.add(r.row.id + " needs an individual check.");
    if (r.assurance === "needs review") reasons.add(r.row.id + " still needs review.");
  }
  if (reasons.size) return { state: "hold", reason: [...reasons].join(" ").slice(0, 800), checks } as const;
  if (
    state?.evidence?.some((v) => !v.trim()) ||
    (state?.approved && state.evidence?.length !== state.plan?.steps.length)
  )
    return { state: "work", reason: "Some approved steps are unfinished.", checks } as const;
  if (checks.gaps.length)
    return {
      state: "checks",
      reason:
        "Required checks still open · " +
        checks.gaps
          .map(
            (i) =>
              i.check.id + " (" + i.check.requirement + ", " + i.status + ")" + (i.needed ? " · " + i.needed : ""),
          )
          .join(", ")
          .slice(0, 620) +
        ". See /goal review.",
      checks,
    } as const;
  const final = finalIssues(goal, checks);
  if (final.length) return { state: "hold", reason: final.join(" ").slice(0, 800), checks } as const;
  return { state: "clear", reason: "All recorded mandatory checks passed.", checks } as const;
}

export function completionLine(goal: Goal) {
  const result = completion(goal);
  return (
    (result.state === "clear"
      ? "Completion checks passed"
      : result.state === "hold"
        ? "Completion on hold"
        : "Completion pending") +
    " · " +
    result.reason
  );
}

// Older approvals may predate mandatory relationship checks. Keep the
// approved text unchanged and isolate only steps we can prove independent.
export function guardResume(goal: Goal) {
  checkRelationships(goal.specification);
  if (goal.specification?.registry?.reviewedDigest) {
    const issue = historyIssue(goal.specification);
    if (issue) throw Error(issue + " Restore the reviewed goal record before continuing.");
  }
  const spec = goal.specification,
    state = goal.autonomous;
  if (
    !spec?.requirements?.length ||
    state?.partial ||
    state?.execution?.hold ||
    state?.execution?.finding ||
    state?.execution?.change
  )
    return;
  const issues = mandatoryIssues(spec);
  if (!issues.length) return;
  if (!state) {
    if (spec.review && !reviewBlocked(spec.review)) {
      spec.review.readiness = { state: "retry", repair: issues, warnings: spec.review.readiness?.warnings ?? [] };
    }
    return;
  }
  if (!state.approved || !state.plan || !state.evidence) return;
  const plan = state.plan;
  const affected: number[] = [],
    independent: number[] = [];
  plan.steps.forEach((_, i) => {
    const roots = plan.stepRoots?.[i];
    if (!roots?.length || mandatoryIssues(spec, roots).length) affected.push(i + 1);
    else independent.push(i + 1);
  });
  if (!affected.length) affected.push(...plan.steps.map((_, i) => i + 1));
  decide(goal, "", [], {
    outcome: "ask",
    revise: true,
    authority: "",
    affected,
    independent,
    requirements: [],
    explanation: "Please clarify the affected rule. " + issues.join(" "),
  });
}

export function inspectSaved(goal: Goal, root = process.cwd()) {
  const issue = relationshipIssue(goal.specification);
  if (issue) {
    goal.status = "blocked";
    return issue;
  }
  if (goal.specification?.verification) ensureChecks(goal.specification);
  inspect(goal, root);
  if (goal.status === "done" && goal.specification?.verification && completion(goal).state !== "clear")
    goal.status = "paused";
}
