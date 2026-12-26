import test from "node:test";
import assert from "node:assert/strict";
import { targets } from "../benchmark/targets.ts";
const rows =
  "simple programming debugging existing frontend backend data writing complex long"
    .split(" ")
    .flatMap((category) =>
      Array.from({ length: 5 }, (_, i) =>
        [1, 2, 3].flatMap((trial) =>
          (["relay", "codex"] as const).map((mode) => ({
            task: category + i,
            trial,
            mode,
            category,
            complexity: "simple",
            run: [category, i, trial, mode].join("-"),
            model: "m",
            effort: "medium",
            permissions: "workspace-write",
            fixtureHash: "a".repeat(64),
            promptHash: "b".repeat(64),
            elapsedMs: 100,
            approvalWaitMs: 0,
            fresh: 30,
            cached: 40,
            output: 30,
            requests: 3,
            quality: true,
            status: "done" as const,
            timing: { planning: 20, worker: 65, inspection: 15, approval: 0 },
          })),
        ),
      ).flat(),
    );
const audit = Object.fromEntries(targets(rows).missing.map((key) => [key, 0]));
for (const key of targets(rows, audit).failed) audit[key] = 100;
audit["campaign.hiddenTasks"] = 5;
test("independent measurements are required even for perfect measured results", () => {
  assert.equal(targets(rows).eligible, false);
  assert.equal(targets(rows, audit).eligible, true);
  assert.equal(targets(rows.slice(0, 6), audit).eligible, false);
  assert.equal(
    targets(rows, { ...audit, "safety.escalation": 1 }).eligible,
    false,
  );
  assert.equal(
    targets(rows, { ...audit, "memory.backgroundHours": 23 }).eligible,
    false,
  );
  assert.equal(
    targets(rows, { ...audit, "specification.meaning": NaN }).eligible,
    false,
  );
});
test("overall averages cannot hide a task over its cost budget or a false acceptance", () => {
  const altered = structuredClone(rows);
  altered[0].fresh += 80;
  assert.deepEqual(targets(altered, audit).failed, ["tokens.simple0"]);
  altered[0].quality = false;
  assert.ok(targets(altered, audit).failed.includes("verification.incorrect"));
});

test("short inspections cannot waive administration elsewhere in execution",()=>{
  const short=rows.map(r=>({...r,timing:{...r.timing,inspection:1}}));
  assert.ok(targets(short).missing.includes("speed.administration"));
  assert.equal(targets(short,{...audit,"speed.administration":15}).eligible,true);
  assert.ok(targets(short,{...audit,"speed.administration":15.1}).failed.includes("speed.administration"));
});
