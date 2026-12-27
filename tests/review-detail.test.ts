import test from "node:test";
import assert from "node:assert/strict";
import { detailFields, expandDetail } from "../src/goals/review-detail.ts";
import { reviewBatch } from "../src/goals/review-batch.ts";

const success = {
  id: 0,
  rule: "",
  concern: "none",
  outcome: "met",
  conclusion: "supported",
  reason: "Observed both values",
  citations: [1, 2],
  detail: null,
};
const detail = {
  assumptions: "",
  counterexample: "A reversed order",
  missing: "Second step",
  recommendation: "Check the log",
};
const adverse = {
  ...success,
  rule: "R1",
  concern: "evidence",
  outcome: "violation",
  conclusion: "unsupported",
  detail,
};

test("only empty explanations can use null while the independent decision and reasons stay explicit", () => {
  assert.deepEqual(expandDetail(success), {
    id: 0,
    rule: "",
    concern: "none",
    outcome: "met",
    conclusion: "supported",
    reason: "Observed both values",
    citations: [1, 2],
    assumptions: "",
    counterexample: "",
    missing: "",
    recommendation: "",
  });
  const { detail: original, ...rest } = adverse;
  assert.deepEqual(expandDetail(adverse), { ...rest, ...original });
  const fields = detailFields({
    ...detail,
    conclusion: "keep",
    reason: "keep",
  });
  assert.deepEqual(Object.keys(fields), ["conclusion", "reason", "detail"]);
  assert.deepEqual(fields.detail.anyOf[1].required, Object.keys(detail));
});

test("incomplete or conflicting review details cannot replace a negative verdict", () => {
  for (const patch of [
    { outcome: "unverified" },
    { rule: "R1" },
    { concern: "evidence" },
    { conclusion: "uncertain" },
    { detail: {} },
    { detail: { ...detail, conclusion: "supported" } },
    { missing: "contrary fact" },
    { detail: undefined },
  ])
    assert.throws(() => expandDetail({ ...success, ...patch }));
  for (const outcome of ["violation", "conflict"]) {
    const result = reviewBatch(
      JSON.stringify({ reviews: [{ ...adverse, outcome, detail: null }] }),
      1,
      expandDetail,
    );
    assert.ok(result.disputed.has(0));
    assert.equal(result.valid.size, 0);
  }
});
