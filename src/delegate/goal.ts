import { approvedDocument } from "../goals/autonomous.ts";
import type { Goal } from "../goals/goal.ts";

const string = {type:"string"};
const strings = {type:"array",items:string};
function schema(properties: Record<string,object>) {
  return {type:"object",properties,required:Object.keys(properties),additionalProperties:false};
}

export const proposal = schema({understanding:string,steps:strings,needs:strings});
export const result = schema({summary:string, evidence:strings, blocker:string, next:string});

export function planningRequest(goal:Goal, access:string) {
  return `Plan this goal for review only. Use your Executor for read-only inspection. No implementation or changes until approval.
Return your understanding, ordered steps with checks, and any essential missing inputs in needs (otherwise []).
Plan checks around required outcomes. Combine overlapping checks. If a method may be unavailable, name a permitted fallback and its limits. Keep optional methods optional and preserve all required checks.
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

export function executionRequest(goal:Goal) {
  return `Execute the approved goal through your Executor. Preserve earlier completed work. Do not repeat external actions.
${approvedDocument(goal)}
Earlier checks: ${JSON.stringify(goal.autonomous!.evidence)}
Return the final summary, one observed evidence string per approved step in order (empty if unverified), a blocker if unfinished, and the next step. Leave blocker empty only when complete. Report verification gaps.`;
}

export function finishGoal(goal:Goal, text:string) {
  const reply=JSON.parse(text);
  const state=goal.autonomous!;
  const steps=state.plan!.steps;
  if (!reply.summary?.trim() || !Array.isArray(reply.evidence) || reply.evidence.length>steps.length)
    throw Error("Invalid Delegate results. Use /goal resume to review the saved work.");
  const evidence=steps.map((_,i)=>reply.evidence[i]?.trim() || "");
  state.evidence=evidence;
  goal.step=evidence.filter(Boolean).length;
  const remaining=reply.blocker.trim() || (goal.step<steps.length ? "Missing verification for one or more steps." : "");
  goal.status=remaining ? "blocked" : "done";
  goal.note={current:reply.summary, verified:evidence.filter(Boolean).join("\n\n"), decisions:"", remaining, next:reply.next};
}
