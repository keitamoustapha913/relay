import test from "node:test";
import assert from "node:assert/strict";
import { packet } from "../src/goals/review-packet.ts";
test("pooled packets retain each case including its own outputs and ordered obligations", () => {
  const batch = Array.from({ length: 11 }, (_, id) => ({
    data: JSON.stringify({
      method: "read whole file",
      output: { 1: id === 4 ? "contrary evidence" : "saved result" },
      alternative: { method: "second direct read", output: { 11: "alternative" } },
      implementation: [{ path: "a.txt", excerpt: "content ".repeat(120) }],
      target: {
        original: "Original request",
        property: "case " + id,
        rules: [{ id: "R001", original: "first" }],
        targets: ["check", "check"],
        test: { depth: 2, required: ["one", "two", "one"], faults: ["defect"] },
      },
      claim: { observed: "observed " + id },
    }),
  }));
  const plain = JSON.stringify(batch);
  const payload = packet(batch, plain);
  assert.ok(payload.length < plain.length / 2);
  const { shared, cases } = JSON.parse(payload.split("\n").at(-1)!);
  assert.equal(shared.evidence.length, 2);
  assert.equal(cases.length, 11);
  for (const { id, evidence, target, claim } of cases) {
    target.original = shared.original[target.original];
    for (const key of ["rules", "targets", "required", "faults"]) {
      const obj = key in target ? target : target.test;
      obj[key] = obj[key].map((i: number) => shared[key][i]);
    }
    assert.equal(target.test.citationCount, 3);
    delete target.test.citationCount;
    assert.deepEqual({ ...shared.evidence[evidence], target, claim }, JSON.parse(batch[id].data));
  }
  assert.equal(packet(batch, "short"), "short");
});

test("pool repeated worker methods without merging distinct evidence or changing claims", () => {
  const batch = Array.from({ length: 9 }, (_, id) => ({
    data: JSON.stringify({
      target: { property: "property " + id },
      output: { 1: id === 4 ? "failed" : "ok" },
      claim: {
        method: id === 8 ? undefined : "check ".repeat(80) + (id === 4 ? "B" : "A"),
        observed: id === 4 ? "contradiction" : "observed " + id,
        probe: { reason: "shared.methods[0]", attempt: id },
      },
    }),
  }));
  const plain = JSON.stringify(batch);
  const payload = packet(batch, plain);
  const { shared, cases } = JSON.parse(payload.split("\n").at(-1)!);
  assert.equal(shared.methods.length, 2);
  assert.ok(payload.length < plain.length * 0.6);
  for (const { id, evidence, target, claim } of cases) {
    if (claim.method !== undefined) claim.method = shared.methods[claim.method];
    assert.deepEqual({ ...shared.evidence[evidence], target, claim }, JSON.parse(batch[id].data));
  }
  assert.equal(packet(batch, "tiny"), "tiny");
});
