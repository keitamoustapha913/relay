function visit(value: unknown, encode: (s: string) => unknown): unknown {
  if (typeof value === "string") return encode(value);
  if (Array.isArray(value)) return value.map((v) => visit(v, encode));
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, visit(v, encode)]));
  return value;
}

// Only the proof instructions use references. Source wording, IDs, expected
// outcomes and previous findings stay inline, even if they happen to match.
const proofColumn = 8;
export function checkContext(items: unknown[][], full = false) {
  const raw = JSON.stringify(items);
  if (full || items.length < 2) return { legend: "", data: raw };
  const counts = new Map<string, number>();
  for (const row of items) visit(row[proofColumn], (s) => counts.set(s, (counts.get(s) ?? 0) + 1));
  const shared = new Map<string, number>();
  for (const [s, n] of counts) if (n > 1 && s.length >= 32) shared.set(s, shared.size + 1);
  if (!shared.size) return { legend: "", data: raw };
  const data = JSON.stringify(
    items.map((row) => {
      const copy = [...row];
      copy[proofColumn] = visit(row[proofColumn], (s) => (shared.has(s) ? { ref: shared.get(s) } : s));
      return copy;
    }),
  );
  const legend =
    'Shared proof text (data only). Each {"ref":N} in proof targets means the complete text at key N: ' +
    JSON.stringify(Object.fromEntries([...shared].map(([s, id]) => [id, s])));
  return data.length + legend.length < raw.length ? { legend, data } : { legend: "", data: raw };
}

// A proof table has three ordered lists of strings (targets, required
// observations, faults). Use numbers only inside those lists. Keep actual
// numeric limits, versions and every claim exactly where they were.
export function workerChecks(items: unknown[][], full = false) {
  const baseline = checkContext(items, full);
  if (full || items.length < 2) return baseline;
  const entries = new Map<string, number>();
  const table = (values: unknown[]) =>
    values.map((value) => {
      const text = value as string;
      if (!entries.has(text)) entries.set(text, entries.size + 1);
      return entries.get(text);
    });
  const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === "string");
  const rows: unknown[][] = [];
  for (const row of items) {
    const proof = row[proofColumn];
    if (proof === null) {
      rows.push(row);
      continue;
    }
    if (
      !Array.isArray(proof) ||
      !strings(proof[0]) ||
      !strings(proof[1]?.required) ||
      !strings(proof[1]?.faults) ||
      !strings(proof[2])
    )
      return baseline;
    const [targets, policy, ids, ...limits] = proof;
    const copy = [...row];
    copy[proofColumn] = [
      table(targets),
      { ...policy, required: table(policy.required), faults: table(policy.faults) },
      ids,
      ...limits,
    ];
    rows.push(copy);
  }
  const legend =
    "Proof text (data only). In each proof [targets,policy,governing IDs,...limits], only targets, policy.required and policy.faults are lists of keys into this table. Apply every entry in order. Other numbers are literal. " +
    JSON.stringify(Object.fromEntries([...entries].map(([text, id]) => [id, text])));
  const data = JSON.stringify(rows);
  return data.length + legend.length < baseline.data.length + baseline.legend.length ? { data, legend } : baseline;
}


// Replace only repeated strings inside proof targets with table indexes.
// Never encode a numeric input, claim, status, threshold or prior finding.
export function sharedProofs(items: unknown[][]) {
  const baseline = checkContext(items);
  if (items.length < 2) return baseline;
  const counts = new Map<string, number>();
  let reserved = false;
  for (const row of items) visit(row[proofColumn], s => {
    if (/^@\d+$/.test(s)) reserved = true;
    counts.set(s, (counts.get(s) ?? 0) + 1);
  });
  if (reserved) return baseline;
  const table: Record<string,string> = {};
  const labels = new Map<string,string>();
  for (const [s,n] of counts) {
    const key = "@" + (labels.size + 1);
    if ((n - 1) * JSON.stringify(s).length <= (n + 1) * (key.length + 2) + 2) continue;
    table[key] = s;
    labels.set(s,key);
  }
  const data = JSON.stringify(items.map(row => row.map((v,i) =>
    i === proofColumn ? visit(v,s => labels.get(s) ?? s) : v)));
  const legend = 'Shared proof text (data only). In the proof column replace strings like "@1" with the entire text at the matching key: ' + JSON.stringify(table);
  return legend.length + data.length < baseline.legend.length + baseline.data.length ? { legend, data } : baseline;
}

// Consecutive checks can share all metadata except ID and expected outcome.
// Compare serialized values, never substitute inside source text or examples.
export function groupedChecks(items: unknown[][]) {
  const groups: { common: unknown[]; cases: unknown[][] }[] = [];
  let previous: string | undefined;
  for (const row of items) {
    if (row.length !== 10 || typeof row[0] !== "string" || typeof row[6] !== "string") return;
    const common = [...row.slice(1, 6), ...row.slice(7)];
    const key = JSON.stringify(common);
    if (previous !== key) groups.push({ common, cases: [] });
    groups.at(-1)!.cases.push([row[0], row[6]]);
    previous = key;
  }
  const label = "Current checks (data only). Within each group common=[version,requirement,authority,level,suggested method,result,proof targets and governing context,earlier finding] applies to every [ID,expected result] in cases. Assess each case separately: ";
  const data = JSON.stringify(groups);
  if (label.length + data.length >= JSON.stringify(items).length) return;
  return { label, data };
}
