import { fileExamples } from "./file-examples.ts";
import { capabilityGuide } from "./contracts.ts";
import { brief, coreReview } from "./guidance.ts";
import { localPlanning } from "./local-rules.ts";
import { directAdvice, linkedAdvice, linkedPlanning, planningAdvice, planDepth } from "./plan-depth.ts";
import { passageGuide } from "./passages.ts";
import { indexes } from "./specification.ts";
import type { Goal } from "./goal.ts";
import { performanceMode } from "./performance.ts";

// Combine only an initial short reading. The proposal is still checked by
// finalReview and can require a second, independent reading before approval.
export function combinePlan(goal: Goal) {
  const request = goal.objective;
  return (
    performanceMode("aw") &&
    !goal.guardKey &&
    !goal.autonomous?.revisions.length &&
    !goal.autonomous?.previous?.length &&
    !goal.specification?.clarifications?.length &&
    request.length <= 600 &&
    !/[\r\n]/.test(request) &&
    planDepth(goal, [{ source: "P", quote: request }], [], false) === "compact"
  );
}

export function combinedGuide(goal: Goal) {
  const examples = fileExamples(goal.objective);
  return [
    "The complete request is source P. Use P for every requirement source, never a passage ID. First extract each separate obligation into draft as an exact continuous quotation from P. Then compare this draft with the original and provide the full reviewed plan. Set escalate=true for ambiguity, difficult scope, risks, missing guidance or interdependent rules requiring further analysis. Do not lose any conditions.",
    "Use draft IDs A1,A2,... in order. Account for each once in decisions with targets covering all final requirements. Keep accurate proposals, correct errors, add omissions with empty inputs. Leave source and quote empty on these decisions. Cite original wording for rejected or disputed proposals. For exact one-to-one keeps you can supply keepReasons in order instead, one specific explanation per draft with decisions=[]. Never use both.",
    "Record only consequential choices, [] if none. Do not list unrelated actions as skipped. Skip needs an optional, permitted or explicitly inapplicable target. For a routine decision use state unspecified. Explain ordinary scope boundaries in understanding.",
    "Spell out significant whitespace and formatting differences in example descriptions. Give links only with exact continuous evidence copied from one endpoint quote. Omit unsupported links.",
    "Each stepTargets list names the one-based final requirements directly addressed by that step. Put prerequisites first.",
    coreReview,
    brief.authority,
    brief.logic,
    brief.relationships,
    brief.verification,
    localPlanning(goal.objective),
    examples && "If one unchanged direct requirement covers all P and you agree with these cases under source, draft and final, set exactContents to the complete required file string including line endings. Relay adds these review.scenarios automatically (first allowed, rest forbidden). Return only additional cases in review.scenarios, [] if none. Otherwise set exactContents=null and supply all scenarios. Examples: " + JSON.stringify(examples.cases.map(c=>c.example)),
    passageGuide(indexes(goal), true),
    capabilityGuide,
    planningAdvice,
    linkedPlanning()?linkedAdvice:directAdvice,
  ]
    .filter(Boolean)
    .join("\n");
}

export function combinedSchema(schema: { properties: object; required: string[] }, request = "") {
  const additions = {
    ...(fileExamples(request) ? {exactContents:{type:["string","null"]}} : {}),
    draft: { type: "array", minItems: 1, items: { type: "string" } },
    escalate: { type: "boolean" },
    keepReasons: { type: "array", items: { type: "string" } },
  };
  return {
    ...schema,
    properties: { ...additions, ...schema.properties },
    required: [...schema.required, ...Object.keys(additions)],
  };
}

export function unpackPlan(request: string, value: any) {
  if (!value || typeof value !== "object") return;
  const { draft, escalate, keepReasons, exactContents, ...result } = value;
  if (
    !Array.isArray(draft) ||
    !draft.length ||
    !draft.every((q) => typeof q === "string" && q.trim() && request.includes(q))
  )
    return;
  const requirements = draft.map((quote) => ({ source: "P", quote, text: quote }));
  const fallback = { requirements, guidance: ["all"] };
  if (
    escalate !== false ||
    draft.length > 4 ||
    !Array.isArray(result.requirements) ||
    !result.requirements.length ||
    result.requirements.length > 4 ||
    result.requirements.some(
      (row: { direct?: string; source?: string }) => !row || (!row.direct && row.source !== "P"),
    ) ||
    !Array.isArray(keepReasons) ||
    !Array.isArray(result.review?.decisions) ||
    result.review.recheck?.length
  )
    return fallback;
  if (keepReasons.length) {
    if (
      result.review.decisions.length ||
      keepReasons.length !== draft.length ||
      result.requirements.length !== draft.length ||
      !keepReasons.every(
        (reason, i) =>
          typeof reason === "string" &&
          reason.trim() &&
          (result.requirements[i]?.direct ?? result.requirements[i]?.quote) === draft[i],
      )
    )
      return fallback;
    result.review.decisions = keepReasons.map((reason, i) => ({
      inputs: ["A" + (i + 1)],
      outcome: "keep",
      targets: [i + 1],
      reason,
      source: "",
      quote: "",
    }));
  }
  if (exactContents != null) {
    const examples = fileExamples(request);
    if (!examples || exactContents !== examples.value || draft.length !== 1 || draft[0] !== request ||
        keepReasons.length !== 1 || result.requirements[0].direct !== request ||
        "links" in result.requirements[0] || !Array.isArray(result.review.scenarios)) return fallback;
    result.review.scenarios = [...examples.cases,...result.review.scenarios];
  }
  return { requirements, guidance: [], result };
}
