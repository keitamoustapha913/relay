// Nullable detail represents only the four explicitly empty strings. Every
// assessment axis, citation, rule, concern and reason is still independent.
const names = ["assumptions", "counterexample", "missing", "recommendation"];

export const detailGuide =
  "Use detail=null only for supported findings with no gaps or assumptions. Give all four detail fields for every other finding. Keep observed and reason concise, retaining decisive facts and why the test detects a fault.\n";

export function detailFields(fields: Record<string, unknown>) {
  const rest = Object.fromEntries(
    Object.entries(fields).filter(([k]) => !names.includes(k)),
  );
  const properties = Object.fromEntries(names.map((k) => [k, fields[k]]));
  return {
    ...rest,
    detail: {
      anyOf: [
        { type: "null" },
        {
          type: "object",
          properties,
          additionalProperties: false,
          required: [...names],
        },
      ],
    },
  };
}

export function expandDetail(row: Record<string, unknown>) {
  if (!Object.hasOwn(row, "detail") || names.some((k) => Object.hasOwn(row, k)))
    throw Error("Missing or ambiguous review detail");
  const { detail, ...rest } = row;
  if (detail === null) {
    if (
      row.outcome !== "met" ||
      row.conclusion !== "supported" ||
      row.concern !== "none" ||
      row.rule !== ""
    )
      throw Error("Explain the objection");
    return {
      ...rest,
      assumptions: "",
      counterexample: "",
      missing: "",
      recommendation: "",
    };
  }
  if (
    !detail ||
    typeof detail !== "object" ||
    Array.isArray(detail) ||
    Object.keys(detail).length !== names.length ||
    !names.every((k) => Object.hasOwn(detail, k))
  )
    throw Error("Incomplete review detail");
  return { ...rest, ...detail };
}
