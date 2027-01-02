import { solo } from "./solo/planning.ts";
import { soloStatus, satisfied } from "./solo/completion.ts";
import type { Goal } from "./goal.ts";

// Existing checkpoints contain prose, including evidence describing checks
// that could not run. A populated evidence slot alone does not mean success.
const skipped = /\b(?:unverified|unconfirmed|not (?:yet )?(?:verified|tested|run)|missing verification|skipped|untested)\b/i;
const unavailable = /\b(?:could not|cannot|unable to|couldn't) (?:be )?(?:verif\w*|test\w*|run|launch|check\w*)\b/i;
const pending = /\b(?:verification|checks?|testing|tests?|validation) (?:is |are |remains? )?(?:pending|incomplete|limited|blocked|unavailable|restricted|outstanding)\b/i;
const failure = /\b(?:tests?|checks?|assertions?|verification) (?:have |has )?(?:failed|failing)\b|\b[1-9]\d* failed (?:tests?|checks?)\b/i;
const restricted = /\b(?:sandbox|permissions?|access denied|restricted by|not permitted|operation not permitted)\b/i;
const testing = /\b(?:test\w*|checks?|verif\w*|browser|rendering|validation|confirm\w*|QA)\b/i;

function gap(text: string) {
  return skipped.test(text) || unavailable.test(text) || pending.test(text);
}

export function checked(text: string) {
  return !!text.trim() && !gap(text) && !failure.test(text) &&
    !/\b(?:blocked|pending|incomplete|failed)\b/i.test(text);
}

// Keep ambiguous blockers open. Require an explicit implementation claim
// and an outstanding check before offering the local acceptance command.
const finished = /\b(?:implementation|development|coding|build|app|application|work) (?:is |has been )?(?:completed?|finished|ready|implemented)\b|\b(?:completed|finished) (?:the )?implementation\b/i;
const unfinished = /\b(?:unimplemented|not implemented|incomplete implementation|implementation (?:is )?(?:blocked|incomplete|pending)|still (?:needs? to |to )(?:build|implement|fix)|cannot (?:write|edit|create)|missing (?:input|dependency|credentials?))\b/i;
const moreWork = /\b(?:unfinished|not (?:yet )?(?:complete|built|implemented)|(?:still |also )?(?:needs?|requires?) (?:to )?(?:implement|build|fix|changes|edits|repairs)|(?:implement|fix|finish|write|deploy)\s+\w+|(?:deployment|migration|feature) (?:is )?(?:blocked|pending|incomplete|failed))\b/i;
const buildFailed = /\b(?:build|implementation) failed\b/i;

// Keep the lifecycle (done or resumable) distinct from the Director's verdict.
export function assessmentTitle(goal:Goal) {
  if (!goal.assessment) return;
  if (goal.status==="accepted") return "Goal accepted by user";
  return {
    completed:"Goal completed", completed_with_limitations:"Goal completed with limitations",
    in_progress:goal.status==="paused" ? "Goal paused" : "Goal in progress",
    blocked:"Goal blocked", failed:"Goal failed",
  }[goal.assessment.goal_status];
}

export function goalStatus(goal: Goal) {
  if (solo(goal)) return soloStatus(goal);
  const { status, autonomous, note, pair } = goal;
  const accepted = status === "accepted";
  if (goal.assessment) {
    const a=goal.assessment;
    const implementation={complete:"Complete",partial:"Partial",blocked:"Blocked",failed:"Failed"}[a.implementation_status];
    const verification={passed:"Passed",partial:"Partial",restricted:"Restricted",
      pending:"Pending",failed:"Failed"}[a.verification_status];
    const canAccept=status==="blocked" && a.goal_status==="blocked" &&
      a.implementation_status==="complete" && a.required_checks==="missing" &&
      a.verification_status!=="failed" && a.verification_gaps.length>0;
    return {implementation,verification,canAccept,accepted};
  }
  const waiting = !!autonomous && !autonomous.approved;
  const summary = [note?.current, pair?.summary].filter(Boolean).join("\n");
  const remaining = [note?.remaining, pair?.unavailable].filter(Boolean).join("\n");
  const checks = [note?.verified, ...(autonomous?.evidence ?? [])].filter(Boolean).join("\n");
  const report = [summary, remaining, checks].join("\n");
  const failed = failure.test(report);
  const completedWork = finished.test(summary) && !unfinished.test(report) && !buildFailed.test(report);
  const verificationBlocker = testing.test(remaining) && !moreWork.test(remaining) &&
    (gap(remaining) || gap(summary) || /\b(?:blocked|restricted|unavailable|pending)\b/i.test(remaining));
  const canAccept = status === "blocked" && !waiting && !autonomous?.plan?.needs?.length &&
    !(pair && !autonomous) && !!note && completedWork && verificationBlocker && !failed;
  const complete = accepted || status === "done" || (status === "blocked" && completedWork && (verificationBlocker || failed));
  const implementation = waiting ? "Pending" : complete ? "Complete" :
    status === "blocked" ? (buildFailed.test(report) ? "Failed" : "Blocked") :
    status === "paused" ? "Paused" : "In progress";
  const gaps = accepted || verificationBlocker || gap(report) || autonomous?.evidence?.some(v => !checked(v));
  const verification = waiting ? "Pending" : failed ? "Failed" :
    restricted.test(report) && gaps ? "Restricted by permissions" :
    complete && !gaps && checks.trim() ? "Passed" :
    checks.split("\n").some(checked) ? "Partial" : "Pending";
  return {implementation, verification, canAccept, accepted};
}

export function statusLines(goal:Goal) {
  const {implementation,verification}=goalStatus(goal);
  const lines=["Implementation · "+implementation, "Verification · "+verification];
  const a=goal.assessment;
  if (a?.fallback_used) lines.push("Approved fallback · "+(a.fallback_succeeded ? "Passed" : "Inconclusive or failed")+" — "+a.fallback_evidence);
  if (a?.verification_gaps.length) lines.push("Unverified checks", ...a.verification_gaps.map(gap=>"- "+gap));
  if (solo(goal) && goal.solo) {
    const s=goal.solo;
    lines.push("Completion criteria");
    goal.autonomous!.plan!.criteria!.forEach((item,i)=>{
      const check=s.checks[i];
      const label=s.stale.includes(i+1) ? "Recheck" : s.remaining_required.includes(i+1) && check.outcome!=="failed" ? "Open" : satisfied(item.rule,check) ?
        check.outcome==="not_applicable" ? "Not applicable" : item.rule==="observe" ? "Investigated" : "Passed" :
        check.outcome==="failed" ? "Failed" : "Open";
      lines.push("- "+label+" · "+item.result+" — "+(check.basis || check.evidence || check.observed));
    });
    if (s.conflicts.length) lines.push("Unresolved checks",...s.conflicts);
    if (s.limitations.length) lines.push("Optional limitations",...s.limitations);
  }
  return lines;
}

export function closed(goal:Goal) {
  return goal.status==="done" || goal.status==="accepted";
}

export function acceptGoal(goal:Goal):Goal {
  if (goal.status==="accepted") throw Error("This goal has already been accepted.");
  if (!goalStatus(goal).canAccept)
    throw Error("Only a completed implementation with outstanding verification can be accepted. Use /goal status to review this goal.");
  return {...goal,status:"accepted",acceptedAt:new Date().toISOString()};
}

export const acceptHint = "/goal accept · Close the goal and keep unverified checks on record";
