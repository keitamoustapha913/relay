import test from "node:test";
import assert from "node:assert/strict";
import { usage } from "../benchmark/report.ts";

const info = {
  mode: "relay",
  run: "test",
  model: "primary",
  effort: "medium",
  permissions: "workspace-write",
} as const;
function session(id: string, model = "primary", scope = "workspace-write", effort = "medium", cached = 5) {
  return [
    {
      type: "turn_context",
      payload: { model, effort, approval_policy: "never", sandbox_policy: { type: scope } },
    },
    {
      type: "token_usage_record",
      payload: {
        model,
        response_id: id,
        usage: { input_tokens: 10, cached_input_tokens: cached, output_tokens: 2, total_tokens: 12 },
      },
    },
  ]
    .map((r) => JSON.stringify(r))
    .join("\n");
}
test("Count every request including read-only planning and independent review", () => {
  assert.deepEqual(
    usage(info, [
      session("a"),
      session("b", "primary", "read-only"),
      session("c", "gpt-6-luna", "read-only", "low"),
    ]),
    {
      fresh: 15,
      cached: 15,
      output: 6,
      requests: 3,
      byRole: {
        planner: { fresh: 5, cached: 5, output: 2, requests: 1 },
        worker: { fresh: 5, cached: 5, output: 2, requests: 1 },
        inspector: { fresh: 5, cached: 5, output: 2, requests: 1 },
      },
    },
  );
});
test("Reject unmeasured, duplicate or unmatched requests", () => {
  for (const sessions of [
    [],
    [session("a"), session("a")],
    [session("b", "other")],
    [session("a", "primary", "danger-full-access")],
    [session("c", "primary", "workspace-write", "high")],
    [session("a", "primary", "workspace-write", "medium", 11)],
  ])
    assert.throws(() => usage(info, sessions));
  assert.throws(() => usage({ ...info, mode: "codex" }, [session("a", "primary", "read-only")]));
});

import { profile } from "../benchmark/profile.ts";
test("Time approval separately and count interrupted inspections without nested spans", () => {
  const log = [
    "planning.start",
    "plan.read.start",
    "plan.read.end",
    "planning.end",
    "approval.wait",
    "approval.answer",
    "worker.start",
    "worker.end",
    "inspection.start",
  ]
    .map((stage, i) => "relay-metric " + JSON.stringify({ stage, at: i * 10 }))
    .join("\n");
  const attempt = { start: 0, elapsedMs: 100 };
  assert.deepEqual(profile(log, attempt), { planning: 30, approval: 10, worker: 10, inspection: 20 });
  assert.throws(() => profile(log.replace("planning.start", "planning.unknown"), attempt));
  assert.throws(() => profile(log, { ...attempt, elapsedMs: 50 }));
});

import { completionCounts } from "../benchmark/profile.ts";
test("Count only complete final recorded checks, separate from independent quality", () => {
  const marker = "Completion checks passed · All recorded mandatory checks passed.";
  const row = "Built 2/2 (100%) · Checks passed 7/7 (100%) · 0 failed · 0 blocked";
  const complete = row + "\n" + marker;
  assert.deepEqual(completionCounts(complete), { requirements: 2, checks: 7 });
  for (const partial of [
    row,
    marker,
    complete.replace("7/7", "0/0"),
    complete.replace("7/7", "6/7"),
    complete.replace("0 blocked", "1 blocked"),
    complete.replace("2/2", "1/2"),
  ])
    assert.equal(completionCounts(partial), undefined);
});
