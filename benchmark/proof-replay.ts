// Feed one original, expanded JSON check table per line. Emit only totals.
import assert from "node:assert/strict";
import { createInterface } from "node:readline";
import { checkContext, workerChecks } from "../src/goals/work-context.ts";

const totals = { tables: 0, fallback: 0, checks: 0, standard: 0, indexed: 0, compact: 0 };
const size = (v: ReturnType<typeof checkContext>) => v.legend.length + v.data.length;
for await (const line of createInterface({input: process.stdin})) {
  const rows = JSON.parse(line);
  assert.ok(Array.isArray(rows) && rows.every(r => Array.isArray(r) && r.length === 10));
  const baseline = checkContext(rows);
  const indexed = workerChecks(rows);
  const compact = workerChecks(rows, false, true);
  totals.tables++;
  if (!compact.legend.startsWith("Proofs (data only)")) {
    assert.deepEqual(compact,indexed);
    totals.fallback++;
    continue;
  }
  const keys = JSON.parse(compact.legend.split("Text keys: ")[1]);
  const decoded = JSON.parse(compact.data);
  const lookup = (n: number) => keys[n];
  for (const row of decoded) {
    if (row[8] === null) continue;
    const [targets,depth,required,faults,ids,...limits] = row[8];
    row[8] = [
      targets.map(lookup),
      {depth,required:required.map(lookup),faults:faults.map(lookup)},
      ids.map((n:number) => "R" + String(n).padStart(3,"0")),
      ...limits,
    ];
  }
  assert.deepEqual(decoded,JSON.parse(line));
  assert.ok(size(compact) < Math.min(size(indexed),size(baseline)));
  totals.checks += rows.length;
  totals.standard += size(baseline);
  totals.indexed += size(indexed);
  totals.compact += size(compact);
}
assert.ok(totals.checks > 0);
console.log(JSON.stringify(totals));
