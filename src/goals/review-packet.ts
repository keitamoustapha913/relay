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
  const records = shared.evidence as Record<string, unknown>[];
  const common: Record<string, unknown> = {};
  const commonGuide =
    "shared.common applies identically to each evidence entry. Its output[9], when present, is supplementary workspace evidence for every case. All other output keys and commands remain local to each evidence index.\n";
  if (records.length > 1) {
    // Lift only whole, identical fields at fixed positions. Never merge
    // different histories, command outputs, timestamps or alternative runs.
    for (const key of [
      "workspaceComparison",
      "recentTools",
      "recorded",
      "recordScope",
      "toolScope",
      "originalInput",
      "exactFileContents",
    ]) {
      const first = records[0][key];
      if (first === undefined || !records.every((r) => JSON.stringify(r[key]) === JSON.stringify(first)))
        continue;
      common[key] = first;
      for (const row of records) delete row[key];
    }
    const outputs = records.map((r) => r.output as Record<string, unknown> | undefined);
    const workspace = outputs[0]?.[9];
    if (
      workspace &&
      typeof workspace === "object" &&
      outputs.every((out) => JSON.stringify(out?.[9]) === JSON.stringify(workspace))
    ) {
      common.output = { 9: workspace };
      for (const out of outputs) delete out![9];
    }
  }
  const hasCommon = Object.keys(common).length > 0;
  const encode = (extra: string) =>
    guide +
    (hasCommon ? commonGuide : "") +
    extra +
    JSON.stringify({ shared: hasCommon ? { common, ...shared } : shared, cases });
  if (hasCommon) {
    const compact = encode("");
    if (compact.length < best.length) best = compact;
  }
  if (cases.every(({ claim }) => claim?.method === undefined || typeof claim.method === "string")) {
    for (const { claim } of cases)
      if (claim?.method !== undefined) claim.method = ref("methods", claim.method);
    const methodGuide = "Each present claim.method is a zero-based index into shared.methods (the worker’s reported method, not proof).\n";
    const compact = encode(methodGuide);
    if (compact.length < best.length) best = compact;
    // A workflow's ordered action list is reported context. Keep the start,
    // every outcome, all probes and the actual evidence local to each case.
    const lists = cases.flatMap(({claim})=>claim?.workflow ? [claim.workflow] : []);
    if (lists.length > 1 && lists.every(w=>Array.isArray(w.actions) &&
        w.actions.length && w.actions.every((a:unknown)=>typeof a==="string"))) {
      const distinct = new Set(lists.map(w=>JSON.stringify(w.actions)));
      if (distinct.size < lists.length) {
        for (const w of lists) w.actions = ref("actions",w.actions);
        const shortened = encode(methodGuide +
          "Each claim.workflow.actions number indexes the complete ordered list in shared.actions from 0. It is a claim only. Judge each case against its own evidence.\n");
        if (shortened.length < best.length) best = shortened;
      }
    }
  }
  return best;
}
