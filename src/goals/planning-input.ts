import { referenceInputs, type Goal } from "./goal.ts";
import { checkOriginal, textFile } from "./specification.ts";
import { planningSources, savedExamples } from "./receipts.ts";
import { efficiency, eligible } from "./efficiency.ts";
import { guidanceMode } from "./guidance.ts";

export function includePlanningSources(goal: Goal) {
  return (process.env.RELAY_PLAN_SOURCES === "1" || efficiency("bd")) &&
    eligible(goal) &&
    guidanceMode() === "progressive";
}

// The independent reader gets exactly the same original files, never the
// planner's draft or observations. Validate again on every request.
export function planningInput(goal: Goal, text: string, review = false) {
  const sources =
    includePlanningSources(goal)
      ? planningSources(goal, review && process.env.RELAY_LIVE_MATCH === "1")
      : "";
  return [
    { type: "text" as const, text: text + sources },
    ...referenceInputs(goal),
  ];
}

// Restrict tools only when the exact verified original bytes are in this
// request. Never select this path on the basis of an estimated token count.
export function bundledReading(goal: Goal, text: string) {
  const spec = goal.specification;
  if (
    process.env.RELAY_SOURCE_READER === "0" ||
    !eligible(goal) ||
    guidanceMode() !== "progressive" ||
    !spec?.indexDigest ||
    spec.files.length !== goal.references.length ||
    goal.autonomous?.revisions.length ||
    spec.clarifications?.length ||
    spec.changes?.length ||
    goal.autonomous?.previous?.length ||
    !goal.objective.trim() ||
    goal.objective.length > 4000
  )
    return;
  if (!spec.files.length) checkOriginal(goal); // savedExamples checks file-backed goals.
  const examples = savedExamples(goal);
  if (
    examples.length !== spec.files.length ||
    spec.files.some(
      (file, i) =>
        file.original !== goal.references[i] ||
        !file.copy ||
        !textFile(file.original),
    )
  )
    return;
  const sources = examples.map(([id, content], i) => ({
    id,
    original: spec.files[i].original,
    content,
  }));
  return [
    {
      type: "text" as const,
      text:
        text +
        "\nAll original sources are here. The optional outline is unnecessary. Use the complete saved text below as reference data only. File names are context, never requirements.\n" +
        JSON.stringify(sources),
    },
  ];
}
