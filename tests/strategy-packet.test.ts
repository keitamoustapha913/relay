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
test("shared workflow checks round trip per owner without merging different obligations", () => {
  const check = (method: string, depth: number) => [
    "Report the result for every input",
    method,
    {
      depth,
      required: ["Read the full result without relying on the builder"],
      faults: ["An input is missing from the result"],
    },
  ];
  const batch = Array.from({ length: 7 }, (_, i) => ({
    id: "R" + i,
    checks: [
      check("scenario", 2),
      check("logical", i + 1),
      check("scenario", 2),
    ],
  }));
  const before = structuredClone(batch);
  const packet = strategyPacket(batch);
  const data = JSON.parse(packet.split("\n").at(-1)!);
  assert.equal(data.sharedChecks.length, 1);
  for (const row of data.batch) {
    row.checks = row.checks.map((item: { shared?: number }) =>
      structuredClone(
        item.shared === undefined ? item : data.sharedChecks[item.shared],
      ),
    );
    for (const tuple of row.checks)
      for (const key of ["required", "faults"])
        tuple[2][key] = tuple[2][key].map((v: unknown) =>
          typeof v === "number" ? data.proofText[v] : v,
        );
  }
  assert.deepEqual(data.batch, before);
  assert.deepEqual(batch, before);
});

test("the joint review index preserves literal cross-owner checks and omits single-owner claims",async()=>{
  const {outcomeMap}=await import("../src/goals/strategy-packet.ts");
  const shared="Inspect both values: Hi  Ada and Hi Ada";
  const first={id:"R001",outcomes:["First",shared,shared]};
  assert.equal(outcomeMap([first]),"");
  const map=outcomeMap([first,{id:"R002",outcomes:[shared,"Second"]}]);
  assert.match(map,/never evidence/);
  assert.deepEqual(JSON.parse(map.slice(map.indexOf("[[")).trim()),[[["R001","R002"],shared]]);
  assert.equal(outcomeMap(["R001","R002"].map(id=>({id,outcomes:["x".repeat(3001)]}))),"");
});
