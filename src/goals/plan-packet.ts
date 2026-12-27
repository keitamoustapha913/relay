import { ReviewValidationError } from "./review-error.ts";

type Fields = Record<string, any>;
const object = (properties: Fields) => ({
  type: "object",
  properties,
  additionalProperties: false,
  required: Object.keys(properties),
});

export const packetAdvice =
  "For a specified requirement from P with one part covering its entire quote, prefer whole (exact quote) in place of quote and parts. Supply the part fields directly. This explicitly asserts no special environments, views, rubric, scope definitions or allOf. Use full rows for other sources, multiple parts, uncertainty or any omitted detail. For keep/correct/add omit decision source and quote entirely. Other decisions still need both.";

// Wire format only. Never change the canonical schema or persisted records.
export function planPacket(schema: { properties: Fields; required: string[] }) {
  const copy = structuredClone(schema);
  const { requirements, review } = copy.properties;
  const full = requirements.items;
  const { quote, parts, scope, source, state, ...fields } = full.properties;
  const { level, method, checks, strategy } = parts.items.properties;
  const { environments, views, rubric, ...proof } = strategy.properties;
  const short = object({
    whole: quote,
    ...fields,
    feature: scope.properties.feature,
    level,
    method,
    checks,
    strategy: object(proof),
  });
  requirements.items = { anyOf: [short, full] };
  const decisions = review.properties.decisions;
  const {
    source: from,
    quote: excerpt,
    ...decision
  } = decisions.items.properties;
  decisions.items = {
    anyOf: [
      object({
        ...decision,
        outcome: { type: "string", enum: ["keep", "correct", "add"] },
      }),
      object({
        ...decision,
        outcome: { type: "string", enum: ["invented", "reject", "ask"] },
        source: from,
        quote: excerpt,
      }),
    ],
  };
  return copy;
}

export function expandPacket(value: Fields, request: string) {
  const result = structuredClone(value);
  if (Array.isArray(result?.requirements))
    result.requirements = result.requirements.map((row: Fields) => {
      if (!row || !Object.hasOwn(row, "whole")) return row;
      const { whole, feature, level, method, checks, strategy, ...fields } =
        row;
      if (
        typeof whole !== "string" ||
        !whole.trim() ||
        !request.includes(whole) ||
        typeof feature !== "boolean" ||
        !strategy ||
        typeof strategy !== "object" ||
        ["quote", "parts", "scope", "source", "state"].some((k) =>
          Object.hasOwn(fields, k),
        ) ||
        ["environments", "views", "rubric"].some((k) =>
          Object.hasOwn(strategy, k),
        )
      )
        throw new ReviewValidationError(
          "Invalid whole requirement. Use a full source row.",
        );
      return {
        ...fields,
        source: "P",
        quote: whole,
        state: "specified",
        scope: { feature, allOf: [], definitions: [] },
        parts: [
          {
            quote: whole,
            level,
            method,
            checks,
            strategy: { ...strategy, environments: [], views: [], rubric: [] },
          },
        ],
      };
    });
  if (Array.isArray(result?.review?.decisions))
    for (const d of result.review.decisions)
      if (
        ["keep", "correct", "add"].includes(d?.outcome) &&
        !Object.hasOwn(d, "source") &&
        !Object.hasOwn(d, "quote")
      )
        Object.assign(d, { source: "", quote: "" });
  return result;
}
