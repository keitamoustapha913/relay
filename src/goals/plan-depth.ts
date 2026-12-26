import { floor, strategySchema } from "./contracts.ts";
import { guidanceMode } from "./guidance.ts";
import { enabled } from "./optimizations.ts";
import { inlineSource } from "./specification.ts";
import type { Goal } from "./goal.ts";

export function planDepth(goal: Goal, rows: unknown, topics: unknown, independent: boolean) {
  const spec = goal.specification;
  if (
    !enabled("planning") ||
    guidanceMode() !== "progressive" ||
    goal.pair ||
    goal.adaptive ||
    !goal.autonomous ||
    !spec ||
    !inlineSource(goal) ||
    independent ||
    goal.step ||
    spec.integrityIssue ||
    spec.changes?.length ||
    spec.registry?.entries.length ||
    spec.choices?.length ||
    spec.requirements?.length ||
    !Array.isArray(topics) ||
    !Array.isArray(rows) ||
    !rows.length ||
    floor(goal.objective, "structural") > 2 ||
    topics.some((t) => t !== "verification")
  )
    return "extended";
  if (
    topics.length ||
    rows.length > 4 ||
    goal.objective.length > 1200 ||
    /\b(if|when|unless|except|before|after|every|all|either|or|only if|not|optional|may|should)\b|\d/i.test(
      goal.objective,
    ) ||
    rows.some((r) => r?.source !== "P" || !r.quote || !goal.objective.includes(r.quote))
  )
    return "standard";
  return "compact";
}

const text = { type: "string" };
export const directFields = {
  direct: text,
  subject: text,
  action: text,
  object: text,
  kind: { type: "string", enum: ["required", "constraint"] },
  feature: { type: "boolean" },
  surface: { type: "string", enum: ["structure", "filesystem"] },
  checks: { type: "array", minItems: 1, items: text },
  inspect: text,
  evidence: text,
  fault: text,
};

export const planningAdvice =
  "Write concise, concrete plans. State each property once per check. Every strategy must include at least one concrete scenario, surface, observation and fault. Use review.scenarios for counterexamples. Retain every distinct outcome, interaction, boundary and negative case. Keep reasons brief.";
export function linkedPlanning() {
  return process.env.RELAY_LINKED_PLAN === "1";
}

export function directSchema(links: object) {
  const properties = linkedPlanning()
    ? {
        ...directFields,
        text,
        partQuote: text,
        links,
        categories: { type: "array", items: text },
        views: strategySchema.properties.views,
      }
    : directFields;
  return { type: "object", additionalProperties: false, properties, required: Object.keys(properties) };
}

export const linkedAdvice =
  "Use direct for simple specified F2 structural properties, even if linked. Direct means exact source quotation, depth 1, no conditions, exceptions, groups, global scope, UI or judgments. Provide a clear text paraphrase, exact partQuote within direct, all applicable links and categories, views ([] unless applicable), checks, inspect action, expected evidence and fault. Use full rows for anything more complex, uncertain or behavioral.";
export const directAdvice =
  "For a simple independent specified F2 structure property prefer direct (exact source quote). Give subject/action/object, feature flag, surface, checks, inspect (test action, use the exact quote when a local template specifies it), evidence and fault. This asserts structural depth 1 with no conditions, relations or other concerns. Use the full row whenever uncertain or needing any further detail, behavior, judgment, scope, exception or risk. Never compress away a qualification.";

// Expand only explicit, complete proposals. The normal source comparison,
// scenario audit, approval and minimum verification depths still run.
export function expandDirect(request: string, value: Record<string, unknown>): Record<string, unknown> {
  if (!value || !("direct" in value)) return value;
  if (linkedPlanning() && ("links" in value || "partQuote" in value || "text" in value)) {
    const { links, partQuote, text, views, categories, ...base } = value;
    if (
      !Array.isArray(links) ||
      !Array.isArray(views) ||
      !Array.isArray(categories) ||
      typeof text !== "string" ||
      !text.trim() ||
      typeof partQuote !== "string" ||
      !partQuote.trim() ||
      typeof base.direct !== "string" ||
      !base.direct.includes(partQuote)
    )
      throw Error("Incomplete linked property. Use full requirements.");
    const expanded = expandDirect(request, base);
    const parts = expanded.parts as Record<string, unknown>[];
    return {
      ...expanded,
      text,
      links,
      categories,
      parts: [{ ...parts[0], quote: partQuote, strategy: { ...(parts[0].strategy as object), views } }],
    };
  }
  const { direct, subject, action, object, kind, feature, surface, checks, inspect, evidence, fault } = value;
  if (
    Object.keys(value).some((k) => !Object.hasOwn(directFields, k)) ||
    typeof direct !== "string" ||
    !direct.trim() ||
    !request.includes(direct) ||
    ![subject, action, object, inspect, evidence, fault].every((t) => typeof t === "string" && t.trim()) ||
    typeof kind !== "string" ||
    !directFields.kind.enum.includes(kind) ||
    typeof surface !== "string" ||
    !directFields.surface.enum.includes(surface) ||
    typeof feature !== "boolean" ||
    !Array.isArray(checks) ||
    !checks.length ||
    !checks.every((t) => typeof t === "string" && t.trim()) ||
    floor(request, "structural") > 2
  )
    throw Error("Incomplete direct plan. Use full requirements.");
  return {
    source: "P",
    quote: direct,
    text: direct,
    subject,
    action,
    object,
    kind,
    state: "specified",
    logic: "",
    condition: "",
    exception: "",
    groups: [],
    categories: [],
    governs: [],
    links: [],
    scope: { feature, allOf: [], definitions: [] },
    parts: [
      {
        quote: direct,
        level: "F2",
        method: "structure",
        checks,
        strategy: {
          kind: "structural",
          depth: 1,
          surfaces: [surface],
          scenarios: [inspect],
          evidence: [evidence],
          fault,
          views: [],
          environments: [],
          rubric: [],
        },
      },
    ],
  };
}
