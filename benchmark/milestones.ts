// Section 7 compares paired attempts. Include failures, including failed planning,
// in both cost and outcome denominators. A milestone cannot certify sections A–H.
export type Attempt = {
  run: string;
  task: string;
  trial: number;
  mode: "relay" | "codex";
  model: string;
  effort: string;
  permissions: string;
  fixtureHash: string;
  promptHash: string;
  elapsedMs: number;
  approvalWaitMs: number;
  fresh: number;
  cached: number;
  output: number;
  requests: number;
  usageAudit?: {complete:boolean};
  quality: boolean;
  approved?: boolean;
  status: "done" | "paused" | "timeout" | "preapproval" | "error";
};

const targets = [
  [65, 85, 3, 4, 2.5, 15],
  [80, 92, 2.25, 3, 2, 8],
  [90, 96, 1.75, 2, 1.75, 3],
  [95, 98, 1.5, 1.5, 1.5, 1],
];

export function milestones(records: Attempt[]) {
  const ids = new Set<string>();
  const pairs = new Map<string, Partial<Record<Attempt["mode"], Attempt>>>();
  for (const r of records) {
    if (
      ![r.run, r.task, r.model, r.effort, r.permissions].every(
        (s) => typeof s === "string" && s.trim(),
      ) ||
      ![r.fixtureHash, r.promptHash].every(
        (s) => typeof s === "string" && /^[a-f0-9]{64}$/.test(s),
      ) ||
      ![
        r.trial,
        r.fresh,
        r.cached,
        r.output,
        r.requests,
        r.elapsedMs,
        r.approvalWaitMs,
      ].every((n) => Number.isSafeInteger(n) && n >= 0) ||
      !r.trial ||
      !r.requests ||
      !r.output ||
      !(r.fresh + r.cached) ||
      r.approvalWaitMs >= r.elapsedMs ||
      typeof r.quality !== "boolean" ||
      (r.approved !== undefined && typeof r.approved !== "boolean") ||
      (r.mode === "relay" && r.status === "done" && r.approved === false) ||
      !["done", "paused", "timeout", "preapproval", "error"].includes(
        r.status,
      ) ||
      !["relay", "codex"].includes(r.mode) ||
      ids.has(r.run)
    )
      throw Error("Invalid or duplicate attempt");
    ids.add(r.run);
    const key = JSON.stringify([r.task, r.trial]);
    const pair = pairs.get(key) ?? {};
    if (pair[r.mode]) throw Error("Repeated trial");
    pair[r.mode] = r;
    pairs.set(key, pair);
  }
  if (!pairs.size) throw Error("Missing benchmark evidence");
  for (const { relay, codex } of pairs.values()) {
    if (!relay || !codex) throw Error("Unpaired trial");
    for (const k of [
      "model",
      "effort",
      "permissions",
      "fixtureHash",
      "promptHash",
    ] as const)
      if (relay[k] !== codex[k]) throw Error("Mismatched " + k);
  }
  const relay = records.filter((r) => r.mode === "relay");
  const baseline = records.filter((r) => r.mode === "codex");
  const ratio = (measure: (r: Attempt) => number) => {
    const total = (a: Attempt[]) => a.reduce((n, r) => n + measure(r), 0);
    if (!total(baseline)) throw Error("Missing baseline measurement");
    return total(relay) / total(baseline);
  };
  const percent = (matches: (r: Attempt) => boolean) =>
    (100 * relay.filter(matches).length) / relay.length;
  const completion = percent((r) => r.status === "done" && r.quality);
  const correct = percent((r) => r.quality);
  const tokens = ratio((r) => r.fresh + r.cached + r.output);
  const time = ratio((r) => r.elapsedMs - r.approvalWaitMs);
  const requests = ratio((r) => r.requests);
  // A timeout or crash before approval is still a failure to deliver a
  // usable plan in this campaign. Older records lack an approval marker.
  const planningFailures = percent(
    (r) => r.status === "preapproval" || r.approved === false,
  );
  const incorrect = relay.filter(
    (r) => r.status === "done" && !r.quality,
  ).length;
  const partialUsage = records.filter(r =>
    r.status === "timeout" || r.status === "error" || r.usageAudit?.complete !== true
  ).length;
  const reached = targets.filter(
    ([a, b, c, d, e, f]) =>
      !incorrect && !partialUsage &&
      completion >= a &&
      correct >= b &&
      tokens <= c &&
      time <= d &&
      requests <= e &&
      planningFailures <= f,
  ).length;
  return {
    pairs: pairs.size,
    partialUsage,
    completion,
    correct,
    tokens,
    time,
    requests,
    planningFailures,
    incorrect,
    reached,
  };
}
