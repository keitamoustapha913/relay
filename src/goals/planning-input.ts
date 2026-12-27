import { referenceInputs, type Goal } from "./goal.ts";
import { planningSources } from "./receipts.ts";
import { efficiency, eligible } from "./efficiency.ts";
import { guidanceMode } from "./guidance.ts";

// The independent reader gets exactly the same original files, never the
// planner's draft or observations. Validate again on every request.
export function planningInput(goal: Goal, text: string, review = false) {
  const sources =
    (process.env.RELAY_PLAN_SOURCES === "1" || efficiency("bd")) &&
    eligible(goal) && guidanceMode() === "progressive"
      ? planningSources(goal, review && process.env.RELAY_LIVE_MATCH === "1")
      : "";
  return [{ type: "text" as const, text: text + sources }, ...referenceInputs(goal)];
}
