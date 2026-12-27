import test from "node:test";
import assert from "node:assert/strict";
import { milestones, type Attempt } from "../benchmark/milestones.ts";
const relay: Attempt = {
  run: "a",
  task: "sample",
  trial: 1,
  mode: "relay",
  model: "m",
  effort: "medium",
  permissions: "workspace",
  fixtureHash: "a".repeat(64),
  promptHash: "b".repeat(64),
  elapsedMs: 2000,
  approvalWaitMs: 500,
  fresh: 60,
  cached: 80,
  output: 10,
  requests: 3,
  usageAudit: {complete:true},
  quality: true,
  status: "done",
};
const codex: Attempt = {
  ...relay,
  run: "b",
  mode: "codex",
  elapsedMs: 1000,
  approvalWaitMs: 0,
  cached: 30,
  requests: 2,
};
test("include cached tokens and exclude only approval waiting at exact milestone boundaries", () => {
  assert.equal(milestones([relay, codex]).reached, 4);
  assert.equal(milestones([{ ...relay, cached: 81 }, codex]).reached, 3);
  assert.equal(
    milestones([{ ...relay, approvalWaitMs: 499 }, codex]).reached,
    3,
  );
});
test("no missing controls, duplicate trials or changed inputs", () => {
  assert.throws(() => milestones([relay]));
  assert.throws(() => milestones([relay, codex, { ...relay, run: "c" }]));
  for (const key of [
    "model",
    "effort",
    "permissions",
    "fixtureHash",
    "promptHash",
  ])
    assert.throws(() =>
      milestones([relay, { ...codex, [key]: "f".repeat(64) }]),
    );
});
test("false acceptance vetoes every milestone even at 99 percent correct", () => {
  const runs = Array.from({ length: 100 }, (_, i) =>
    [relay, codex].map((r) => ({ ...r, run: r.run + i, trial: i + 1 })),
  ).flat();
  runs[0].quality = false;
  assert.equal(milestones(runs).reached, 0);
  runs[0].status = "preapproval";
  assert.equal(milestones(runs).planningFailures, 1);
  assert.equal(milestones(runs).reached, 4);
});

test("count timeouts and errors before approval as planning failures", () => {
  for (const status of ["timeout", "error"] as const) {
    assert.equal(
      milestones([{ ...relay, status, approved: false }, codex])
        .planningFailures,
      100,
    );
    assert.equal(
      milestones([{ ...relay, status, approved: true }, codex])
        .planningFailures,
      0,
    );
  }
  assert.throws(() => milestones([{ ...relay, approved: false }, codex]));
});

test("missing records on either side prevent milestone claims but preserve the measured ratios", () => {
  for (const sample of [
    [{...relay, usageAudit:undefined}, codex],
    [relay, {...codex,usageAudit:{complete:false}}],
    [relay, {...codex,status:"timeout" as const}],
  ]) {
    const report = milestones(sample);
    assert.equal(report.partialUsage,1);
    assert.equal(report.reached,0);
    assert.equal(report.tokens,1.5);
  }
});
