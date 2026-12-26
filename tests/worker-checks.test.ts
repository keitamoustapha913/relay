import test from "node:test";
import assert from "node:assert/strict";
import { workerChecks, checkContext } from "../src/goals/work-context.ts";

test("worker proof table preserves distinct claims, evidence order, rule IDs and numeric boundaries", () => {
  const rows = Array.from({ length: 18 }, (_, i) => [
    "VER-" + i,
    3,
    "R001",
    "required",
    "F2",
    "structure",
    "expected " + i,
    "pending",
    [
      ["Inspect output"],
      {
        depth: 2,
        required: ["Surface: filesystem", "Capability: observe", "Surface: filesystem"],
        faults: ["missing data"],
      },
      ["R001"],
      [{ threshold: 2, unit: "MB" }],
    ],
    null,
  ]);
  const snapshot = structuredClone(rows);
  const { legend, data } = workerChecks(rows);
  assert.ok(legend.startsWith("Proof text"));
  const table = JSON.parse(legend.slice(legend.indexOf("{")));
  const restored = JSON.parse(data);
  for (const row of restored) {
    const proof = row[8];
    for (const list of [proof[0], proof[1].required, proof[1].faults])
      for (const [i, n] of list.entries()) list[i] = table[n];
  }
  assert.deepEqual(restored, snapshot);
  assert.deepEqual(rows, snapshot);
  assert.equal(workerChecks(rows, true).data, JSON.stringify(snapshot));
  const odd = structuredClone(rows) as unknown[][];
  odd[0][8] = [[42], {}, []];
  assert.deepEqual(workerChecks(odd), checkContext(odd));
});
