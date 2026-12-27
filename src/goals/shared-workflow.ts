import type { Check } from "./verification.ts";

function eligible(check: Check) {
  return (
    !check.retired &&
    !check.outdated &&
    check.workflow?.length &&
    check.method !== "human" &&
    check.level !== "F3"
  );
}

export function sharedWorkflows(checks: Check[]) {
  return (
    process.env.RELAY_SHARED_WORKFLOW === "1" &&
    process.env.RELAY_SHARED_OBSERVATION === "1" &&
    checks.filter(eligible).length >= 2
  );
}

export const workflowGuide =
  " For multiple successful combined checks tested in ONE actual run, prefer {artifact,source,start,actions,outcomes,combined}. Give ordered actions and a distinct {requirement,observed} once for each requirement in the selected checks’ workflow lists. Do not list other requirements or definitions as outcomes. In combined give each tested check id and distinct observed joint result. For each challenge include its actual attempt and reason the rule held. For numerical boundaries include measurements per check, never shared across checks. Never merge separate tests, methods, gaps or contrary evidence.";

export function workflowShape(checks: Check[]) {
  const text = { type: "string" };
  const record = (properties: Record<string, unknown>) => ({
    type: "object",
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  });
  const list = (items: unknown, minItems = 1) => ({
    type: "array",
    items,
    minItems,
  });
  const candidates = checks.filter(eligible);
  // Definitions can inform a check without being a separately tested outcome.
  // The decoder additionally checks the exact subset selected in combined.
  const members = [...new Set(candidates.flatMap(c => c.workflow!.map(m=>m.id)))];
  const variants = ["ordinary", "edge", "numeric"].flatMap((kind) => {
    const ids = candidates
      .filter((c) => (!c.challenge ? "ordinary" : c.challenge.limits.length ? "numeric" : "edge") === kind)
      .map((c) => c.id);
    return ids.length
      ? [
          record({
            id: { type: "string", enum: ids },
            observed: text,
            ...(kind !== "ordinary" ? { attempt: text, reason: text } : {}),
            ...(kind === "numeric" ? {
              measurements: list(record({ field: text, value: text, unit: text })),
            } : {}),
          }),
        ]
      : [];
  });
  return record({
    artifact: text,
    source: text,
    start: text,
    actions: list(text),
    outcomes: { ...list(record({ requirement: { ...text, enum: members }, observed: text })), maxItems: members.length },
    combined: list(
      variants.length === 1 ? variants[0] : { anyOf: variants },
      2,
    ),
  });
}

function exact(
  value: unknown,
  keys: string[],
): asserts value is Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== keys.length ||
    keys.some((k) => !Object.hasOwn(value, k))
  )
    throw Error("Unexpected shared workflow fields.");
}
function text(value: unknown) {
  if (typeof value !== "string" || !value.trim())
    throw Error("Missing shared workflow detail.");
  return value;
}

// Only transport is shared. Each original check still gets its own workflow,
// evidence lookup, version, probe validation and independent decision.
export function expandWorkflow(group: unknown, checks: Check[]) {
  exact(group, [
    "artifact",
    "source",
    "start",
    "actions",
    "outcomes",
    "combined",
  ]);
  const { artifact, source, start, actions, outcomes, combined } = group;
  if (
    !Array.isArray(actions) ||
    !actions.length ||
    actions.length > 100 ||
    !Array.isArray(outcomes) ||
    !Array.isArray(combined) ||
    combined.length < 2
  )
    throw Error("Incomplete shared workflow.");
  const steps = actions.map(text);
  const facts = new Map<string, string>();
  for (const item of outcomes) {
    exact(item, ["requirement", "observed"]);
    const id = text(item.requirement);
    if (facts.has(id)) throw Error("Duplicate workflow outcome.");
    facts.set(id, text(item.observed));
  }
  const members = new Map<string, string>();
  const seen = new Set<string>();
  const passes = combined.map((item) => {
    const check = checks.find((c) => c.id === item?.id && eligible(c));
    if (!check?.workflow || seen.has(check.id))
      throw Error("Invalid shared workflow check.");
    seen.add(check.id);
    const numeric = !!check.challenge?.limits.length;
    exact(
      item,
      check.challenge
        ? ["id", "observed", "attempt", "reason", ...(numeric ? ["measurements"] : [])]
        : ["id", "observed"],
    );
    const measurements: {field:string; value:string; unit:string}[] = [];
    if (numeric) {
      if (!Array.isArray(item.measurements) || !item.measurements.length)
        throw Error("Missing workflow measurements.");
      for (const m of item.measurements) {
        exact(m, ["field", "value", "unit"]);
        if (typeof m.unit !== "string") throw Error("Invalid measurement unit.");
        measurements.push({field: text(m.field), value: text(m.value), unit: m.unit});
      }
    }
    const results = check.workflow.map(({ id, revision, effective }) => {
      const key = JSON.stringify([revision, effective]);
      if (members.has(id) && members.get(id) !== key)
        throw Error("Inconsistent workflow versions.");
      members.set(id, key);
      return { requirement: id, observed: text(facts.get(id)) };
    });
    return {
      id: check.id,
      observed: text(item.observed),
      workflow: { start: text(start), actions: [...steps], outcomes: results },
      probe: check.challenge
        ? {
            attempt: text(item.attempt),
            reason: text(item.reason),
            measurements,
            finding: "rule held",
          }
        : null,
    };
  });
  if (members.size !== facts.size)
    throw Error("Unassigned shared workflow evidence.");
  return { artifact: text(artifact), source: text(source), passes };
}
