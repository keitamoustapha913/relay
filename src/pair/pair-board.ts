// Display state only. The planner still assigns one task and reviews the builder's report.
export type Result = { action: string; check: string };
export type Board = {
  title: string;
  steps: string[];
  active: number;
  results: Record<number, Result>;
  recent: string[];
  built: Record<number, string>;
};

export const planningStep = "Understand the request and plan";
export const reviewStep = "Review the result";
export const boardSchema = {
  title: { type: "string" },
  steps: { type: "array", items: { type: "string" } },
};
export const resultsSchema = {
  results: { type: "array", items: { type: "object", additionalProperties: false,
    required: ["step", "label", "action", "check"], properties: {
      step: { type: "integer" }, label: { type: "string" }, action: { type: "string" }, check: { type: "string" },
    } } },
};
export function createBoard(title: string, steps: string[], summary: string): Board {
  const work = Array.isArray(steps) ? steps.filter(s => typeof s === "string" && s.trim()).slice(0, 5) : [];
  return {
    title: title?.trim() || "Paired task",
    steps: [planningStep, ...(work.length ? work : ["Do the work", "Check the result"]), reviewStep],
    active: 2, recent: [], built: {},
    results: { 1: { action: summary, check: "The planner compared the task with the builder’s access." } },
  };
}

export function recordResult(board: Board, step: number, action: string, check: string) {
  if (!Number.isInteger(step) || step < 2 || step >= board.steps.length || !action?.trim() || !check?.trim()) return;
  board.results[step] = { action: action.trim(), check: check.trim() };
}

// Some builders describe a range in prose without giving a result for each step.
// Show that work separately until the builder provides checks.
export function readBuiltSteps(board: Board, text: string) {
  const match = text.match(/^Finished:[ \t]*(steps? (\d+)(?:[ \t]*[-–—][ \t]*(\d+))? (?:are |is |were |was )?(?:implemented|built|complete[d]?|finished|done)\b.*)$/im);
  if (!match) return;
  const start = Number(match[2]);
  const end = Number(match[3] ?? start);
  if (start < 2 || start > end || end >= board.steps.length) return;
  for (let i = start; i <= end; i++) board.built[i] = match[1];
  const next = Number(text.match(/^Left:[ \t]*steps? (\d+)\b/im)?.[1]);
  if (next > end && next < board.steps.length) board.active = next;
}

export function boardInstructions(board?: Board) {
  if (!board) return "";
  return `Live checklist for this single assignment (display only, never ask to continue):
${board.steps.map((s, i) => (i + 1) + ". " + s).join("\n")}
You handle steps 2 through ${board.steps.length - 1}. The planner handles the first and last steps.
Before substantial work, before writing files and when moving between steps, send short commentary:
Now: what you are doing for the user
Plan: current step number | comma-separated completed step numbers
Result N: what changed for the user and why it matters | what you checked and saw
Use actual numbers. Include Result lines for newly completed steps only. Do not mark untested work as checked.
For each finished builder step, give its number, exact step label (without the number), action and check in results.
Match the check to that specific step. A check of the code alone cannot establish that the feature works.
For a follow-up assignment report only the steps you worked on.
Use everyday words for beginners. Explain necessary technical terms. No command output or unexplained abbreviations.
Describe what someone can do or see. Say "tasks are still there after reopening" instead of "persistence".
If a tool is blocked, explain what you could still check and what is uncertain.
Keep updates under 90 characters per line. Never run more checks just to update the display.`;
}
