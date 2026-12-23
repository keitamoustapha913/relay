// The planner writes this once. Keep it separate from the builder's rolling progress note.
export type Direction = { method: string; checks: string[] };

export const directionField = {
  direction: {
    type: "object", additionalProperties: false, required: ["method", "checks"],
    properties: { method: { type: "string" }, checks: { type: "array", items: { type: "string" } } },
  },
};

export function requireDirection(value: Direction | undefined): asserts value is Direction {
  if (!value?.method?.trim() || !Array.isArray(value.checks) || !value.checks.length ||
      value.checks.some(check => typeof check !== "string" || !check.trim())) {
    throw new Error("The planner must specify its approach and how to check the result.");
  }
}

export function formatDirection(direction: Direction) {
  return ["## How the result should work", direction.method, "## What to check",
    ...direction.checks.map(check => "- " + check)].join("\n");
}

export const designInstructions = `Design the result you would deliver yourself, with the same care even when another model executes it.
In direction.method commit to concrete choices that determine quality. Use the user's examples and existing conventions.
Specify the method, structure, behavior and important details. For visual work decide layout, styling and states.
For code specify interfaces, data flow and failure behavior. For writing or research specify audience, structure,
source standards and what to include. Only include relevant details. Resolve trade-offs yourself.
In direction.checks give a short list of observable outcomes. Use exact examples, expected outputs or edge cases
where they clarify the result. Keep it proportional to the task. Give actionable decisions and brief reasons,
never private reasoning. If blocked before planning, use an empty method and empty list.`;

export const executionInstructions = `Follow the planner's method and applicable checks exactly within approved scope, permissions and latest user corrections.
Choose routine execution details yourself. Do not simplify the design or substitute your preferred approach.
Compare the actual result with each applicable check, correct mismatches, and report concrete observations in verified.
Set needsDecision true if an unresolved conflict requires changing the planned result or method. Explain the issue
and proposed adjustment in decisions. Leave affected work unverified and return continue for the planner to decide.
Otherwise set needsDecision false. An unavailable optional check alone does not require a change of design.`;

export const reviewInstructions = `Compare the builder's evidence with your intended method and checks, honoring newer user instructions.
Resolve any reported design conflict yourself. For a real mismatch, give a precise correction and expected result.
Preserve everything already correct. Do not add new quality requirements or repeat satisfactory checks.`;
