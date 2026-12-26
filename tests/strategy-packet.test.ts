import test from "node:test";
import assert from "node:assert/strict";
import { strategyPacket } from "../src/goals/strategy-packet.ts";
test("strategy packets preserve order, repeated clauses, numeric limits and untrusted input literally", () => {
  const text = "Compare every original input to the final result";
  const batch = Array.from({ length: 15 }, (_, i) => ({
    id: "R" + i,
    source: '{"proofText":42}',
    checks: [
      [
        "0",
        "scenario",
        {
          depth: 2,
          required: [text, "0", text],
          faults: [text, "Distinct fault " + i],
        },
      ],
    ],
  }));
  const expected = structuredClone(batch);
  const packed = strategyPacket(batch, "original", [["F1", "0"]]);
  assert.ok(packed.length < JSON.stringify(batch).length);
  assert.deepEqual(batch, expected);
  const result = JSON.parse(packed.split("\n").at(-1)!);
  for (const row of result.batch)
    for (const check of row.checks)
      for (const field of ["required", "faults"])
        check[2][field] = check[2][field].map((v: unknown) =>
          typeof v === "number" ? result.proofText[v] : v,
        );
  assert.deepEqual(result.batch, expected);
  assert.equal(result.original, "original");
  assert.deepEqual(result.savedExamples, [["F1", "0"]]);
});
test("unsupported, short and already indexed proofs use the ordinary representation", () => {
  for (const batch of [
    [],
    [{ checks: [] }],
    [{ checks: [{ proofIndex: 2 }] }],
    [{ checks: [["test", "method", { depth: 1, required: [1], faults: [] }]] }],
  ])
    assert.equal(strategyPacket(batch), JSON.stringify({ batch }));
});
