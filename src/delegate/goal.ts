import { approvedDocument } from "../goals/autonomous.ts";
import type { Review } from "../codex/approvals.ts";
import type { Goal } from "../goals/goal.ts";

const string = {type:"string"};
const strings = {type:"array",items:string};
function schema(properties: Record<string,object>) {
  return {type:"object",properties,required:Object.keys(properties),additionalProperties:false};
}

export const proposal = schema({understanding:string,steps:strings,needs:strings});
const implementations = ["complete","partial","blocked","failed"] as const;
const verifications = ["passed","partial","restricted","failed","pending"] as const;
const outcomes = ["completed","completed_with_limitations","in_progress","blocked","failed"] as const;
const requiredChecks = ["passed","missing","failed"] as const;

export type Assessment = {
  obstruction?: {key:string; turns:number};
  implementation_status: typeof implementations[number];
  verification_status: typeof verifications[number];
  goal_status: typeof outcomes[number];
  required_checks: typeof requiredChecks[number];
  verification_gaps: string[];
  fallback_used: boolean;
  fallback_succeeded: boolean;
  fallback_plan_quote: string;
  fallback_evidence: string;
};

export const result = schema({
  summary:string, evidence:strings, blocker:string, blocker_key:string, next:string,
  implementation_status:{type:"string",enum:implementations},
  verification_status:{type:"string",enum:verifications},
  goal_status:{type:"string",enum:outcomes},
  required_checks:{type:"string",enum:requiredChecks},
  verification_gaps:strings, fallback_used:{type:"boolean"}, fallback_succeeded:{type:"boolean"},
  fallback_plan_quote:string, fallback_evidence:string,
});

const requirements = `Derive concrete requirements from the original objective, user revisions, explicit constraints and referenced specifications, plans or files. Preserve the full scope and any user-confirmed requirements. Separate required outcomes from implementation choices and verification methods. Approval authorizes the plan, but does not by itself make a self-selected tool, test or design choice mandatory. A method is required if the user requires it or the outcome cannot be established without it.`;

export function planningRequest(goal:Goal, access:string, reviewer?:Review["reviewer"]) {
  const execution = reviewer
    ? `After plan approval, Relay runs execution assignments in workspace-write with on-request approvals. ${reviewer==="user" ? "The user reviews requests." : "Codex automatically reviews eligible requests."} Plan approval does not grant individual requests. Respect denials.`
    : "After plan approval, execution assignments use the execution access listed below.";
  return `Plan this goal for review only. Use your Executor for read-only inspection. No implementation or changes until approval.
Planning is read-only and never requests permissions. The Executor's current approval policy ("never") applies to inspection only. Do not infer missing execution access from that policy or list it as a missing user input.
${execution}
Return your understanding, ordered steps with checks, and any essential missing inputs in needs (otherwise []).
${requirements}
State required outcomes in your understanding. Label optional checks in the steps. Plan checks around required outcomes. Combine overlapping checks. If a method may be unavailable, name a permitted fallback and its limits. Keep optional methods optional and preserve all required checks.
Execution access: ${access}
Goal: ${goal.objective}
Previous proposal: ${JSON.stringify(goal.autonomous?.plan ?? null)}
User revisions: ${JSON.stringify(goal.autonomous?.revisions)}`;
}

export function readProposal(text:string) {
  const plan=JSON.parse(text);
  if (!plan.understanding?.trim() || !Array.isArray(plan.steps) || !plan.steps.length ||
      plan.steps.some((step:string)=>!step.trim()) || !Array.isArray(plan.needs))
    throw Error("The Director returned an incomplete plan. Use /goal resume to try again.");
  return plan;
}

export const approvalRetry = "A native approval request after a sandbox restriction is a permitted escalation, not a duplicate retry. Never repeat an operation after an explicit approval denial.";

export function executorAssignment(instruction:string, goalExecution:boolean, reviewer?:Review["reviewer"]) {
  if (!goalExecution || !reviewer) return instruction;
  const who = reviewer==="user" ? "The user reviews requests." : "Codex automatically reviews eligible requests.";
  return `You are executing an approved goal in Workspace with on-request approvals. Earlier read-only inspection limits applied only to inspection. ${who}
Fix ordinary errors normally. If the sandbox blocks a necessary, in-scope operation, immediately request native Codex approval for that specific operation before exploring alternatives. Use the shell tool's require_escalated option with a short justification when applicable. You do not need another instruction from the Director. Wait for the decision.
${approvalRetry} If approval is denied or unavailable, respect the restriction, use a permitted fallback if appropriate and report any remaining gaps. Never bypass restrictions.

Director assignment:
${instruction}`;
}

export function executionRequest(goal:Goal) {
  return `Execute the approved goal through your Executor. Preserve earlier completed work. Do not repeat external actions.
${approvedDocument(goal)}
Earlier checks: ${JSON.stringify(goal.autonomous!.evidence)}
${requirements}
Before deciding the goal is achieved, treat completion as unproven. Audit each requirement against current files, runtime behavior and test results obtained through the Executor. Match the verification scope to the requirement's scope. Never use a narrow check to support a broader claim. Gather stronger evidence when evidence is indirect, missing or uncertain. Only complete when current evidence proves every requirement and no required work remains. Record evidence against the requirements in the corresponding step entries, including any optional checks skipped and why.
Previous assessment and outstanding work: ${JSON.stringify([goal.assessment,goal.note])}
Tell the Executor which outcomes are required. Tell the Executor about approved fallback checks and their limits.
When an optional verification method is unavailable, use its approved fallback. If it passes and establishes the required outcome, count that requirement as satisfied. Do not block solely on the unavailable optional method. Never substitute for an explicitly mandatory requirement, including a specific browser or interaction the user requires.
Return a summary, one observed evidence string per approved step in order (empty if no evidence), and a next step. Assess implementation separately from verification. List each unverified check and reason in verification_gaps. If fallback_used, quote the exact clause authorizing it from an approved step in fallback_plan_quote and describe the observed result in fallback_evidence. Otherwise leave both strings empty. Set fallback_succeeded only if an approved fallback ran and established the required outcome.
Use completed only for complete work with all checks passed and no gaps. Use completed_with_limitations with partial verification if all required outcomes are established and only optional gaps remain. For either completed outcome set required_checks to passed and leave blocker empty.
If required verification is unavailable, set required_checks to missing, verification_status to restricted, partial or pending, and identify the missing outcome in blocker. An unresolved failing check is failed, never a successful fallback. Use failed for actual unresolved failures, not an unavailable method.
Keep working while safe progress is possible. Use in_progress if another turn can advance the goal. Reassess earlier evidence, try viable alternatives within approved access, and never repeat identical failed commands or bypass restrictions. Use blocked to signal a genuine impasse requiring user input or an external change. Relay keeps the goal in progress until the same condition persists for at least three consecutive execution turns. For in_progress or blocked give a stable blocker_key identifying the underlying obstruction, reusing the previous key for equivalent conditions even when wording changes. Use an empty key if no obstruction exists. For in_progress, blocked or failed explain the outstanding work in blocker and the next action in next. Never claim user acceptance.`;
}

function invalid(reason:string):never {
  throw Error("Invalid Delegate assessment. "+reason+" Use /goal resume to review the saved work.");
}

// Validate the Director's assessment before changing saved evidence.
// Acceptance is deliberately absent from the model's allowed outcomes.
export function finishGoal(goal:Goal, text:string) {
  const reply=JSON.parse(text);
  const state=goal.autonomous!;
  const steps=state.plan!.steps;
  if (!reply || typeof reply!=="object" ||
      !implementations.includes(reply.implementation_status) ||
      !verifications.includes(reply.verification_status) ||
      !outcomes.includes(reply.goal_status) ||
      !requiredChecks.includes(reply.required_checks) ||
      typeof reply.fallback_used!=="boolean" || typeof reply.fallback_succeeded!=="boolean" ||
      ["summary","blocker","blocker_key","next","fallback_plan_quote","fallback_evidence"].some(k=>typeof reply[k]!=="string") ||
      !reply.summary.trim() || !Array.isArray(reply.evidence) || reply.evidence.length>steps.length ||
      reply.evidence.some((v:unknown)=>typeof v!=="string") ||
      !Array.isArray(reply.verification_gaps) ||
      reply.verification_gaps.some((v:unknown)=>typeof v!=="string" || !v.trim()))
    invalid("Missing or invalid result fields.");

  const evidence=steps.map((_,i)=>reply.evidence[i]?.trim() || "");
  const gaps:string[]=reply.verification_gaps.map((v:string)=>v.trim());
  const {implementation_status,verification_status,goal_status,required_checks,fallback_used,fallback_succeeded}:Assessment=reply;
  const quote=reply.fallback_plan_quote.trim();
  const fallback=reply.fallback_evidence.trim();
  const blocker=reply.blocker.trim();
  const complete=goal_status==="completed" || goal_status==="completed_with_limitations";
  const limited=goal_status==="completed_with_limitations";
  if (fallback_used ? !quote || !fallback || !steps.some(step=>step.includes(quote)) : quote || fallback || fallback_succeeded)
    invalid("Fallback details must match the approved plan.");
  if (complete && (implementation_status!=="complete" || required_checks!=="passed" ||
      blocker || (fallback_used && !fallback_succeeded) || evidence.some(v=>!v) || verification_status!==(limited ? "partial" : "passed")))
    invalid("Completion requires finished work and evidence for every required outcome.");
  if ((goal_status==="blocked" || goal_status==="in_progress") && implementation_status==="complete" && required_checks==="passed" &&
      verification_status!=="failed" && (!fallback_used || fallback_succeeded))
    invalid("A completed implementation with all required checks passed cannot be blocked by optional gaps.");
  if ((verification_status==="passed" && (gaps.length || required_checks!=="passed" || fallback_used)) ||
      (["partial","restricted","pending"].includes(verification_status) && !gaps.length) ||
      (required_checks==="failed" && verification_status!=="failed") ||
      (goal_status==="failed" && implementation_status!=="failed" && verification_status!=="failed") ||
      (!complete && !blocker))
    invalid("The reported checks, gaps and blocker disagree.");

  // Count Director assessments, never individual Executor calls or planning turns.
  const key=reply.blocker_key.trim().toLowerCase();
  if (goal_status==="blocked" && !key) invalid("A blocking condition needs an identifier.");
  const previous=goal.assessment?.obstruction;
  const obstruction=key && (goal_status==="blocked" || goal_status==="in_progress")
    ? {key,turns:previous?.key===key ? previous.turns+1 : 1} : undefined;
  const continuing=goal_status==="in_progress" || (goal_status==="blocked" && obstruction!.turns<3);
  goal.assessment={implementation_status,verification_status,obstruction,
    goal_status:continuing ? "in_progress" : goal_status,required_checks,
    verification_gaps:gaps,fallback_used,fallback_succeeded,fallback_plan_quote:quote,fallback_evidence:fallback};
  state.evidence=evidence;
  goal.step=evidence.filter(Boolean).length;
  goal.status=complete ? "done" : continuing ? "continue" : "blocked";
  goal.note={current:reply.summary.trim(),verified:evidence.filter(Boolean).join("\n\n"),
    decisions:fallback,remaining:blocker,next:reply.next.trim()};
}
