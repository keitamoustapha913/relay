import type { Goal } from "../goal.ts";

export type Criterion = { result: string; rule: "pass" | "observe" | "conditional" };
type Purpose = "diagnostic" | "required_success";
export type SoloPlan = { criteria: Criterion[]; purposes: Purpose[] };

export function solo(goal: Goal) {
  return goal.soloVersion === "6k" && !!goal.autonomous && !goal.adaptive && !goal.pair && !goal.delegate;
}

export const choice = (...values: string[]) => ({ type: "string", enum: values });
export const list = (properties: Record<string, unknown>) => ({
  type: "array",
  items: { type: "object", additionalProperties: false, required: Object.keys(properties), properties },
});
export const planningFields = {
  purposes: { type: "array", items: choice("diagnostic", "required_success") },
  criteria: list({ result: { type: "string" }, rule: choice("pass", "observe", "conditional") }),
};

export const planningGuide = `Read-only planning. Inspect only. Do not edit files, implement, contact services or take external actions.
These planning-only restrictions expire after approval. Execution uses the active permissions. All user restrictions remain in effect.
Define compact goal-level criteria covering every mandatory outcome and restriction of the original request as revised.
Split outcomes that can fail independently. Use pass for required success, observe for a conclusive investigation regardless of the finding,
and conditional only for an explicitly conditional check. State the condition. Distinguish prerequisites for an external decision from the work requested.
Set purposes to one diagnostic or required_success entry per execution step in order.`;

export function criteriaText(plan: Partial<SoloPlan> & { steps: string[] }) {
  const { criteria, purposes } = plan;
  if (
    !Array.isArray(criteria) ||
    !criteria.length ||
    criteria.some((c) => !c.result?.trim() || !["pass", "observe", "conditional"].includes(c.rule)) ||
    !Array.isArray(purposes) ||
    purposes.length !== plan.steps.length ||
    purposes.some((p) => p !== "diagnostic" && p !== "required_success")
  )
    throw Error("Incomplete Solo criteria. Please revise the plan.");
  const label = { pass: "Required", observe: "Investigate", conditional: "If applicable" };
  return [
    "## Completion criteria",
    ...criteria.map((c, i) => i + 1 + ". [" + label[c.rule] + "] " + c.result),
  ];
}
