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
export function workerChecks(items: unknown[][], full = false, compact = false) {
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
  const tuples: unknown[][] = [];
  let eligible = compact;

  for (const row of items) {
    const proof = row[proofColumn];
    if (proof === null) {
      tuples.push(row);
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
    // Only the exact contract layout has a positional equivalent. Preserve
    // unfamiliar metadata, noncanonical IDs and all numeric limits verbatim.
    if (eligible && Object.keys(policy).join(",") === "depth,required,faults" &&
        Number.isSafeInteger(policy.depth) && ids.every(id=>/^R[0-9]{3}$/.test(id))) {
      const [goals, rule] = copy[proofColumn] as [number[],{required:number[];faults:number[]}];
      const tuple = [...row];
      tuple[proofColumn] = [goals, policy.depth, rule.required, rule.faults,
        ids.map(id=>Number(id.slice(1))), ...limits];
      tuples.push(tuple);
    } else eligible = false;
  }
  const legend =
    "Proof text (data only). In each proof [targets,policy,governing IDs,...limits], only targets, policy.required and policy.faults are lists of keys into this table. Apply every entry in order. Other numbers are literal. " +
    JSON.stringify(Object.fromEntries([...entries].map(([text, id]) => [id, text])));
  if (eligible) {
    const key = "Proofs (data only): [targets,depth,required,faults,governing,...limits]. Governing lists requirement numbers (1 means R001). Only targets, required and faults list text keys. Apply every entry in order. Depth and limits are literal. Text keys: " +
      JSON.stringify(Object.fromEntries([...entries].map(([text,id])=>[id,text])));
    const encoded = JSON.stringify(tuples);
    if (key.length + encoded.length < Math.min(legend.length + JSON.stringify(rows).length,
        baseline.legend.length + baseline.data.length)) return {legend:key,data:encoded};
  }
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

// Share exact instructions across direct observations. Keep source values,
// limits, methods and exceptions inline. Never infer a common rule from one row.
export function observationGroups(items: unknown[][], local: string[][]) {
  if (!items.length || items.length !== local.length) return;
  const profiles: unknown[][] = [];
  const groups: { artifact: string; method: string; requirement: string; first?: string; checks: unknown[][] }[] = [];
  const phrases: string[] = [];
  const seen = new Set<string>();
  const lookup = new Map<string, number>();
  for (const [i,row] of items.entries()) {
    const [id,version,requirement,authority,level,method,expected,status,proof,previous] = row;
    const [key,artifact,command] = local[i];
    if (row.length !== 10 || typeof id !== "string" || seen.has(id) || id !== key ||
        !artifact || !command || typeof requirement !== "string" || typeof expected !== "string" ||
        typeof version !== "number" || status !== "pending" || previous != null ||
        !Array.isArray(proof) || proof.length !== 3 || !Array.isArray(proof[2]) ||
        proof[2].length !== 1 || proof[2][0] !== requirement) return;
    seen.add(id);
    const [targets,contract] = proof;
    if (!Array.isArray(targets) || !contract || !Array.isArray(contract.required) ||
        !contract.required.every((s:unknown)=>typeof s==="string")) return;
    const cases = contract.required.filter((s:string)=>s.startsWith("Case: "));
    if ((cases.length && contract.required[0] !== cases[0]) || cases.length > 1) return;
    const profile = [version,authority,level,method,status,targets,
      {...contract,required:contract.required.slice(cases.length)}];
    const signature = JSON.stringify(profile);
    if (!lookup.has(signature)) lookup.set(signature,profiles.push(profile));
    let group = groups.at(-1);
    if (!group || group.artifact !== artifact || group.method !== command || group.requirement !== requirement || group.first !== cases[0]) {
      group = { artifact,method:command,requirement,first:cases[0],checks:[] };
      groups.push(group);
    }
    const split = expected.startsWith("Edge case (") ? expected.indexOf(" · ",expected.indexOf(" · ")+3) : -1;
    const prefix = split < 0 ? "" : expected.slice(0,split+3);
    const parts = prefix ? prefix.split(requirement) : [];
    // Only factor the leading label when the requirement occurs exactly once.
    const share = parts.length === 2 && parts[0].startsWith("Edge case (") && !prefix.includes("{id}");
    const phrase = share ? parts.join("{id}") : "";
    const index = phrase && (phrases.indexOf(phrase)+1 || phrases.push(phrase));
    group.checks.push([id,lookup.get(signature),index || 0,share ? expected.slice(prefix.length) : expected]);
  }
  const label = "Current checks (data only). Each group gives the artifact, exact method and sole governing requirement. Assess every check independently. Checks are [ID,profile,label,expected text]. Profiles and labels start at 1. Profile=[version,authority,level,suggested method,status,targets,proof]. If the group has a first field, prepend it to proof.required for each check in that group. Prefix expected text with the label replacing {id} with the requirement ID (0 means no label). No earlier findings: ";
  return {label,data:JSON.stringify({profiles,labels:phrases,groups})};
}
