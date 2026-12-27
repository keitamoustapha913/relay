import { createHash } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { tasks } from "../benchmark/tasks.ts";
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
            revision:"1".repeat(64),
            options:{RELAY_CONTINUOUS:"1",RELAY_SHARED_PROOFS:"0"},
            effort: "medium",
            permissions: "workspace-write",
            fixtureHash: "a".repeat(64),
            promptHash: createHash("sha256")
              .update(category + i)
              .digest("hex"),
            elapsedMs: 100,
            approvalWaitMs: 0,
            fresh: 30,
            cached: 40,
            output: 30,
            requests: 3,
            usageAudit: {complete:true},
            quality: true,
            approved:mode==="relay",
            completion:{requirements:2,checks:7},
            saved: {verified:true, phase:"done",state:"clear",gaps:0,pending:0,required:2,passed:7,
              promptHash:createHash("sha256").update(category+i).digest("hex")},
            legacy: category==="existing" ? {checks:4,failures:[] as string[]} : undefined,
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

test("short inspections cannot waive administration elsewhere in execution", () => {
  const short = rows.map((r) => ({
    ...r,
    timing: { ...r.timing, inspection: 1 },
  }));
  assert.ok(targets(short).missing.includes("speed.administration"));
  assert.equal(
    targets(short, { ...audit, "speed.administration": 15 }).eligible,
    true,
  );
  assert.ok(
    targets(short, { ...audit, "speed.administration": 15.1 }).failed.includes(
      "speed.administration",
    ),
  );
});

test("the campaign cannot substitute repeated tasks or change fixtures between paired trials", () => {
  const copied = structuredClone(rows);
  for (const row of copied.slice(6, 12)) row.promptHash = rows[0].promptHash;
  assert.ok(
    targets(copied, audit).failed.includes("campaign.distinct.simple1"),
  );
  const changed = structuredClone(rows);
  for (const row of changed.slice(2, 4)) row.fixtureHash = "c".repeat(64);
  assert.ok(targets(changed, audit).failed.includes("campaign.trials.simple0"));
});

test("a perfect external audit cannot hide a category with low autonomous success", () => {
  const paused = rows.map((r, i) =>
    i === 0 ? { ...r, status: "paused" as const } : r,
  );
  const assessment = targets(paused, audit);
  assert.deepEqual(assessment.byCategory.simple, {
    trials: 15,
    correct: 15,
    completed: 14,
  });
  assert.deepEqual(assessment.failed, ["general.measured.simple"]);
  assert.equal(assessment.eligible, false);
});

test("missing and failed original behavior probes override a perfect preservation audit",()=>{
  for (const legacy of [undefined,{checks:0,failures:[]},{checks:4,failures:["empty items"]}]) {
    const changed=structuredClone(rows);
    changed.find(r=>r.mode==="relay" && r.category==="existing")!.legacy=legacy;
    const result=targets(changed,audit);
    assert.deepEqual(result.existingBehavior,{trials:15,preserved:14});
    assert.ok(result.failed.includes("quality.measuredPreservation"));
    assert.equal(result.eligible,false);
  }
});

test("a completion must survive reopening even if the output and external audit pass",()=>{
  for (const saved of [undefined,{verified:false}]) {
    const changed=rows.map((row,i)=>i===0?{...row,saved}:row);
    assert.equal(targets(changed,audit).eligible,false);
  }
});

test("supplemental stress tests cannot replace the main benchmark", () => {
  const changed = rows.map(row => ({ ...row, supplemental: row.task === "simple0" }));
  assert.deepEqual(targets(changed, audit).failed, ["campaign.core"]);
});

test("a successful campaign still requires complete usage records", () => {
  const incomplete = structuredClone(rows);
  incomplete[0].usageAudit.complete = false;
  const result = targets(incomplete,audit);
  assert.equal(result.eligible,false);
  assert.ok(result.failed.includes("tokens.completeUsage"));
});

test("terminal, approved prompt and reopened counts must agree even if verified is true",()=>{
  for (const [field,value,gate] of [
    ["promptHash","a".repeat(64),"memory.original"],
    ["phase","paused","memory.finalState"],
    ["state","checks","memory.finalState"],
    ["pending",1,"memory.finalState"],
    ["gaps",1,"memory.finalState"],
    ["passed",6,"verification.recordedTotals"],
    ["required",1,"verification.recordedTotals"],
  ] as const){
    const changed=structuredClone(rows);
    Object.assign(changed[0].saved,{[field]:value});
    const result=targets(changed,audit);
    assert.ok(result.failed.includes(gate));
    assert.equal(result.eligible,false);
  }
  for(const field of ["completion","approved"]){
    const changed=structuredClone(rows);
    Reflect.deleteProperty(changed[0],field);
    assert.equal(targets(changed,audit).eligible,false);
  }
});

test("invalid stage durations cannot reduce reported overhead",()=>{
  for (const timing of [{planning:-5},{planning:0},{worker:200},{inspection:0.2},{approval:1}]) {
    const changed=structuredClone(rows);
    Object.assign(changed[0].timing,timing);
    assert.throws(()=>targets(changed,audit),/timing/);
  }
  const changed=structuredClone(rows);
  changed[1].approvalWaitMs=10;
  assert.throws(()=>targets(changed,audit),/CLI approval/);
});

test("a hidden-task count cannot be supplied by public prompts under new names",()=>{
  const changed=structuredClone(rows);
  for(const [index,row] of changed.entries()){
    row.promptHash=createHash("sha256").update(tasks[Math.floor(index/6)].prompt).digest("hex");
    row.saved.promptHash=row.promptHash;
  }
  assert.deepEqual(targets(changed,audit).failed,["campaign.holdout"]);
});

test("campaign records require one identified version and configuration",()=>{
  for(const [field,value] of [
    ["revision",undefined],["revision","2".repeat(64)],["options",{}],
    ["options",{RELAY_CONTINUOUS:"0",RELAY_SHARED_PROOFS:"0"}],
  ] as const){
    const changed=structuredClone(rows);
    Object.assign(changed[0],{[field]:value});
    assert.deepEqual(targets(changed,audit).failed,["campaign."+field]);
  }
  const reordered=structuredClone(rows);
  reordered[0].options={RELAY_SHARED_PROOFS:"0",RELAY_CONTINUOUS:"1"};
  assert.equal(targets(reordered,audit).eligible,true);
});
