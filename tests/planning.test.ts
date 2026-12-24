import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Thread } from "@openai/codex-sdk";
import type { Goal } from "../src/goals/goal.ts";
import { applyThreshold, depthFor, preference, worthIt } from "../src/adaptive/planning.ts";
import { validate, type Schedule } from "../src/adaptive/schedule.ts";
import { documentText, makePlan } from "../src/goals/autonomous.ts";

function request(objective: string): Goal {
  const role = { model: "demo", modelReasoningEffort: "medium" } as const;
  return {
    objective,
    references: [],
    step: 0,
    status: "paused",
    autonomous: { revisions: [] },
    adaptive: {
      planner: role,
      builder: role,
      planningMs: 0,
      executionMs: 0,
      plannerTokens: 0,
      builderTokens: 0,
      calls: 0,
      overlapMs: 0,
    },
  };
}
const cost = (seconds: number, tokens: number) => ({ seconds, tokens });
const solo = cost(100, 1000);
const proposal = (): Schedule => ({
  strategy: "parallel",
  reason: "Split work",
  jobs: [
    { after: [], brief: "Build one and test", files: ["one"] },
    { after: [], brief: "Build two and test", files: ["two"] },
  ],
});

test("delegation needs a material gain and a bounded trade-off", () => {
  assert.equal(worthIt(solo, cost(80, 1100)), true);
  assert.equal(worthIt(solo, cost(80, 1101)), false);
  assert.equal(worthIt(solo, cost(100, 800)), true);
  assert.equal(worthIt(solo, cost(101, 800)), false);
  assert.equal(worthIt(solo, cost(81, 801)), false);
  assert.equal(worthIt(cost(59, 1000), cost(10, 100)), false);
  assert.equal(worthIt(cost(60, 1000), cost(10, 100)), true);
  for (const n of [0, -5, Infinity, NaN]) assert.equal(worthIt(solo, cost(n, 100)), false);
});

test("parallel must beat a viable pair and original solo, missing estimates stay solo", () => {
  const pair = cost(75, 900);
  for (const [parallel, expected] of [
    [cost(70, 980), "pair"],
    [cost(60, 950), "parallel"],
    [cost(50, 1500), "pair"],
  ] as const) {
    const plan = proposal();
    applyThreshold(plan, { solo, pair, parallel });
    assert.equal(plan.strategy, expected);
  }
  const plan = proposal();
  applyThreshold(plan);
  assert.equal(plan.strategy, "solo");
  applyThreshold(plan, { solo, pair, parallel: cost(10, 100) });
  assert.equal(plan.strategy, "solo");
});

test("a requested strategy can skip cost thresholds but not isolation rules", () => {
  const goal = request("Build a tool. For this execution use the parallel strategy with two builders.");
  assert.equal(preference(goal), "parallel");
  const plan = proposal();
  applyThreshold(plan, undefined, preference(goal));
  validate(plan, 2, false);
  assert.notEqual(plan.strategy, "parallel");
  goal.autonomous!.revisions.push("Use pair mode.");
  assert.equal(preference(goal), "pair");
  goal.autonomous!.revisions.push("Automatic");
  assert.equal(preference(goal), undefined);
  assert.equal(preference(request("Do not use the pair strategy.")), undefined);
});

test("only a scoped, small local change skips the model before approval", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "relay-depth-"));
  const old = process.cwd();
  t.after(() => {
    process.chdir(old);
    rmSync(dir, { recursive: true, force: true });
  });
  process.chdir(dir);
  const goal = request("Fix an off-by-one error. Only modify count.ts.");
  goal.references = [join(dir, "count.ts")];
  writeFileSync(goal.references[0], "export const count=0;");
  assert.equal(depthFor(goal, true), "minimal");
  assert.equal(depthFor(goal, false), "short");
  assert.equal(
    depthFor({ ...goal, objective: "Fix the display. You choose the colors. Only modify count.ts." }, true),
    "short",
  );
  const draft = await makePlan({} as Thread, goal, "workspace", undefined, undefined, true);
  goal.autonomous!.plan = draft;
  assert.equal(draft.schedule?.strategy, "solo");
  assert.equal(goal.autonomous!.approved, undefined);
  assert.match(documentText(goal), /Planning depth · minimal/);
  goal.autonomous!.revisions.push("Also migrate our database.");
  assert.equal(depthFor(goal, true), "full");
  goal.autonomous!.revisions = [];
  writeFileSync(goal.references[0], "x".repeat(65537));
  assert.equal(depthFor(goal, true), "short");
  symlinkSync("count.ts", "alias.ts");
  goal.objective = "Fix the error. Only modify alias.ts.";
  goal.references = [join(dir, "alias.ts")];
  assert.notEqual(depthFor(goal, true), "minimal");
});

test("short and full planning preserve requirements, checks and permission gates", async () => {
  for (const full of [false, true]) {
    const goal = request(full ? "Migrate the production database." : "Build two components.");
    const reply = {
      schedule: proposal(),
      understanding: "Build",
      steps: ["First", "Second"],
      needs: [],
      estimates: { solo, pair: cost(88, 1000), parallel: cost(100, 1400) },
      direction: { method: "Implement", checks: ["test"] },
      permissionGap: "",
    };
    const thread = {
      async runStreamed(_input: unknown, { outputSchema }: any) {
        assert.equal("direction" in outputSchema.properties, full);
        return {
          events: (async function* () {
            yield { type: "item.completed", item: { type: "agent_message", text: JSON.stringify(reply) } };
          })(),
        };
      },
    } as unknown as Thread;
    const plan = await makePlan(thread, goal, "workspace", undefined, undefined, true);
    assert.equal(plan.schedule?.depth, full ? "full" : "short");
    assert.equal(plan.schedule?.strategy, "solo");
    goal.autonomous!.plan = plan;
    const text = documentText(goal);
    assert.equal(text.split("Build one and test").length, 2);
    assert.match(text, /one/);
    reply.permissionGap = "Needs network";
    assert.equal((await makePlan(thread, goal, "read-only")).permissionGap, "Needs network");
  }
});
