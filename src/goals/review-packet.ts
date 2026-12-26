// References are generated only at known positions. Never interpret placeholders
// inside user text or tool data. The original, unshared cases validate replies.
const guide =
  "Shared values are indexed from 0. For each case use ONLY its evidence index (method and outputs). Numeric original, rules, targets, required and faults entries refer to the matching table in shared. Preserve list order and repetitions. Output line keys are local to the selected evidence.\n";

export function packet(batch: { data: string }[], plain: string) {
  if (batch.length < 2) return plain;
  const shared: Record<string, unknown[]> = {};
  const indexes = new Map<string, number>();
  function ref(name: string, value: unknown) {
    const key = name + ":" + JSON.stringify(value);
    const prior = indexes.get(key);
    if (prior !== undefined) return prior;
    const id = (shared[name] ??= []).push(value) - 1;
    indexes.set(key, id);
    return id;
  }
  const cases = batch.map(({ data }, id) => {
    const { target, claim, ...evidence } = JSON.parse(data);
    if (target.original !== undefined) target.original = ref("original", target.original);
    for (const [object, key] of [
      [target, "rules"],
      [target, "targets"],
      [target.test, "required"],
      [target.test, "faults"],
    ] as const) {
      if (Array.isArray(object?.[key])) object[key] = object[key].map((v: unknown) => ref(key, v));
    }
    if (target.test) target.test.citationCount = target.test.required.length;
    return { id, evidence: ref("evidence", evidence), target, claim };
  });
  const pooled = guide + JSON.stringify({ shared, cases });
  // A worker often cites the same long command for every finding. Share only
  // literal method strings. Observations, probes and evidence IDs stay local.
  let best = pooled.length < plain.length ? pooled : plain;
  if (cases.every(({ claim }) => claim?.method === undefined || typeof claim.method === "string")) {
    for (const { claim } of cases) if (claim?.method !== undefined) claim.method = ref("methods", claim.method);
    const compact =
      guide +
      "Each present claim.method is a zero-based index into shared.methods (the worker’s reported method, not proof).\n" +
      JSON.stringify({ shared, cases });
    if (compact.length < best.length) best = compact;
  }
  return best;
}
