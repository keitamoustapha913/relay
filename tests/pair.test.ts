import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Goal } from "../src/goals/goal.ts";

const home = mkdtempSync(join(tmpdir(), "pair-test-"));
process.env.CODEX_HOME = home;
const { plannerResult, builderResult, pairedInput } = await import("../src/pair/pair.ts");
const { approve, checkPlan } = await import("../src/goals/autonomous.ts");
const { saveGoal, loadGoal } = await import("../src/goals/goal.ts");
test.after(() => rmSync(home, { recursive: true, force: true }));

function task(): Goal {
  return {
    objective: "Create a page", references: [], step: 0, status: "paused",
    pair: {
      planner: { model: "planner-model", modelReasoningEffort: "high" },
      builder: { model: "builder-model", modelReasoningEffort: "low" },
    },
  };
}

const direction = { method: "Use a single-column design", checks: ["Title fits at 320px"] };
const finish = JSON.stringify({decision:"finish", summary:"Page ready."});
const assign = (step: number) => JSON.stringify({
  direction, decision:"delegate", step, summary:"Build and test", assignment:"Create the page and check the title.",
});

test("ordinary tasks require a builder report and a planner review", () => {
  const goal = task();
  assert.throws(() => plannerResult(goal, finish));
  plannerResult(goal, assign(0));
  assert.match(JSON.stringify(pairedInput(goal, "Use green", "workspace")), /check the title/);
  goal.status = "done";
  builderResult(goal, JSON.stringify({verified:"The title is visible"}));
  assert.equal(goal.status, "continue");
  assert.match(JSON.stringify(pairedInput(goal, "", "workspace")), /title is visible/);
  plannerResult(goal, finish);
  assert.equal(goal.status, "done");
});

test("paired goals preserve both choices, the assignment, review, and corrections", () => {
  const draft = task();
  draft.autonomous = {revisions:[], plan:{
    understanding:"Build a page", steps:["Build", "Test"], needs:[],
    firstAssignment:"Start with index.html",
  }};
  assert.throws(() => pairedInput(draft, "", "workspace"));
  approve(draft);
  saveGoal("paired", draft);
  const goal = loadGoal("paired")!;
  assert.deepEqual(goal.pair, draft.pair);
  assert.equal(goal.pair!.assignment, "Start with index.html");
  assert.match(JSON.stringify(pairedInput(goal, "", "workspace")), /Start with index.html/);
  const report = JSON.stringify({actions:["Built", ""], evidence:["Page exists", ""],missing:""});
  goal.status = "done";
  checkPlan(goal, report);
  builderResult(goal, report);
  assert.throws(() => plannerResult(goal, finish));
  assert.throws(() => plannerResult(goal, assign(3)));
  plannerResult(goal, assign(2));
  assert.equal(goal.pair!.step, 2);
  const complete = JSON.stringify({actions:["Built", "Tested"],evidence:["Page exists", "Title checked"],missing:""});
  goal.status = "done";
  checkPlan(goal, complete);
  builderResult(goal, complete);
  assert.throws(() => plannerResult(goal, finish));
  plannerResult(goal, assign(0));
  goal.status = "done";
  checkPlan(goal, complete);
  builderResult(goal, complete);
  plannerResult(goal, finish);
  assert.equal(goal.status, "done");
});

test("optimized builder handles routine corrections and returns a bounded report for review", () => {
  const goal = task();
  goal.pair!.optimized = true;
  plannerResult(goal, JSON.stringify({direction, decision:"delegate", step:0, summary:"Build", assignment:"Detailed setup ".repeat(500)}));
  const result = { current:"Created index.html", verified:"Title is correct", decisions:"Green", remaining:"", next:"" };
  goal.note = result;
  goal.status = "continue";
  builderResult(goal, JSON.stringify(result));
  assert.ok(goal.pair!.assignment);
  goal.pair!.guidance = "Use large text";
  const retry = JSON.stringify(pairedInput(goal, "Use blue", "workspace"));
  assert.match(retry, /Use large text/);
  assert.match(retry, /Use blue/);
  goal.status = "done";
  builderResult(goal, JSON.stringify(result));
  const review = JSON.stringify(pairedInput(goal, "", "workspace"));
  assert.match(review, /Title is correct/);
  assert.doesNotMatch(review, /Detailed setup/);
  plannerResult(goal, finish);
  assert.equal(goal.status, "done");
});

test("optimized approved steps advance directly to builder review before planner signoff", () => {
  const goal = task();
  goal.pair!.optimized = true;
  goal.autonomous = {revisions:[], plan:{
    understanding:"Build a page", steps:["Build", "Test"], needs:[], firstAssignment:"Start with index.html",
  }};
  approve(goal);
  const run = (evidence: string[]) => {
    const reply = JSON.stringify({actions:["Built",""], evidence, missing:""});
    goal.status = "done";
    checkPlan(goal,reply);
    builderResult(goal,reply);
  };
  run(["Created file",""]);
  assert.equal(goal.pair!.assignment, "Test");
  run(["Created file","Title checked"]);
  assert.equal(goal.pair!.step, 0);
  assert.throws(() => plannerResult(goal,finish));
  run(["Created file","Title checked"]);
  assert.equal(goal.pair!.assignment, undefined);
  plannerResult(goal,finish);
  assert.equal(goal.status,"done");
});

test("optimized builder escalates decisions and never signs off unchecked work", () => {
  const goal = task();
  goal.pair!.optimized = true;
  plannerResult(goal,assign(0));
  goal.status = "blocked";
  goal.note = {current:"Waiting",verified:"",decisions:"",remaining:"Output format",next:"Choose a format"};
  builderResult(goal, JSON.stringify(goal.note));
  assert.equal(goal.pair!.assignment,undefined);
  assert.match(JSON.stringify(pairedInput(goal,"","workspace")),/Choose a format/);
  assert.throws(() => plannerResult(goal,finish));
  plannerResult(goal,assign(0));
  for (let i=0;i<2;i++) {
    goal.status="continue";
    builderResult(goal, JSON.stringify(goal.note));
  }
  assert.equal(goal.pair!.assignment,undefined);
  assert.throws(() => plannerResult(goal,finish));
});

const { syncAccess, builderSchema } = await import("../src/pair/pair.ts");
const { describeAccess } = await import("../src/codex/access.ts");

for (const optimized of [false, true]) {
  const name = optimized ? "optimized" : "original";
  test(name + " pair checks access before delegating, carries limits and resets after permission changes", () => {
    const goal = task();
    const pair = goal.pair!;
    pair.optimized = optimized;
    const access = describeAccess("workspace-write", "/allowed folder");
    syncAccess(pair, access);
    assert.match(JSON.stringify(pairedInput(goal, "", access)), /allowed folder/);
    plannerResult(goal, JSON.stringify({ ...JSON.parse(assign(0)),permissionGap:"Needs access outside the workspace" }));
    assert.equal(pair.assignment, undefined);
    pair.accessFixed = true;
    assert.match(JSON.stringify(pairedInput(goal, "", access)), /Never ask again/);
    plannerResult(goal,assign(0));
    const input=JSON.stringify(pairedInput(goal, "", access));
    assert.match(input,/allowed folder/);
    assert.match(input,/No network access/);
    assert.match(input,/Never escalate/);
    pair.unavailable="Network blocked";
    syncAccess(pair,access);
    assert.ok(pair.assignment);
    syncAccess(pair,describeAccess("read-only"));
    assert.equal(pair.assignment,undefined);
    assert.equal(pair.unavailable,undefined);
    assert.equal(pair.accessFixed,false);
  });

  test(name + " pair stops when required work was denied, with and without a plan", () => {
    for(const planned of [false,true]) {
      const goal=task();
      goal.pair!.optimized=optimized;
      if (planned) {
        goal.autonomous={revisions:[],plan:{understanding:"Create page",steps:["Build"],needs:[],firstAssignment:"Build it"}};
        approve(goal);
      } else plannerResult(goal,assign(0));
      const reply=JSON.stringify({status:"blocked",progress:"none",unavailable:"File write denied",missing:"Write access",actions:[""],evidence:[""]});
      goal.status="blocked";
      if(planned)checkPlan(goal,reply);
      builderResult(goal,reply);
      assert.equal(goal.status,"blocked");
      assert.equal(goal.pair!.assignment,undefined);
      assert.equal(goal.pair!.unavailable,"File write denied");
      assert.ok(builderSchema(planned).required.includes("unavailable"));
    }
  });

  test(name + " pair bounds verification-only turns without preventing concrete repairs", () => {
    const goal=task();
    goal.pair!.optimized=optimized;
    const delegate=(assignment:string,verificationOnly:boolean)=>plannerResult(goal,JSON.stringify({
      direction, decision:"delegate",step:0,summary:"Next",assignment,verificationOnly,
    }));
    for (const assignment of ["Check output","Verify saved result"]) {
      delegate(assignment,true);
      goal.status="continue";
      builderResult(goal,JSON.stringify({progress:"checks",unavailable:"Network not available"}));
      assert.equal(goal.pair!.assignment,undefined);
      assert.match(JSON.stringify(pairedInput(goal,"","workspace")),/Network not available/);
    }
    delegate("Test the same output again",true);
    assert.equal(goal.status,"blocked");
    delegate("Fix wrong output",false);
    assert.equal(goal.pair!.assignment,"Fix wrong output");
    goal.status="done";
    builderResult(goal,JSON.stringify({progress:"work",verified:"Local check passed"}));
    plannerResult(goal,finish);
    assert.equal(goal.status,"done");
  });
}

test("neither type of paired goal can approve an unresolved permission request", () => {
  for (const optimized of [false, true]) {
    const goal = task();
    goal.pair!.optimized = optimized;
    goal.autonomous = { revisions: [], plan: {
      steps: ["Write the file"], needs: [], understanding: "Create a file",
      permissionGap: "Read-only access prevents saving this file.",
    }};
    assert.throws(() => approve(goal));
  }
});

test("repeated assignments are stopped even when capitalization and spacing change", () => {
  const goal = task();
  plannerResult(goal,assign(0));
  goal.status="continue";
  builderResult(goal,JSON.stringify({progress:"checks",verified:"Already tested"}));
  plannerResult(goal,JSON.stringify({...JSON.parse(assign(0)),assignment:"  CREATE the page and   check the title. "}));
  assert.equal(goal.status,"blocked");
  assert.equal(goal.pair!.assignment,undefined);
});

test("full access is described accurately without granting the planner write access", () => {
  const goal = task();
  const access = describeAccess("danger-full-access");
  const input = JSON.stringify(pairedInput(goal, "", access));
  assert.match(input,/read-only PLANNER/);
  assert.match(input,/Full access as your computer user/);
  plannerResult(goal,assign(0));
  assert.match(JSON.stringify(pairedInput(goal, "", access)),/including network access/);
});

for (const optimized of [false, true]) {
  const name = optimized ? "optimized" : "original";
  test(name + " preserves the planner's choices through review and correction", () => {
    const goal = task();
    goal.pair!.optimized = optimized;
    for (const invalid of [undefined, {method: "", checks: ["Test"]}, {method: "Build", checks: []}]) {
      assert.throws(() => plannerResult(goal, JSON.stringify({...JSON.parse(assign(0)),direction:invalid})));
      assert.equal(goal.pair!.assignment,undefined);
    }
    plannerResult(goal,assign(0));
    const input = () => JSON.stringify(pairedInput(goal, "Use green", "workspace"));
    assert.match(input(),/single-column/);
    assert.match(input(),/320px/);
    goal.status="done";
    builderResult(goal, JSON.stringify({needsDecision:true, decisions:"Narrow screens need a different title"}));
    assert.equal(goal.pair!.assignment,undefined);
    assert.equal(goal.pair!.ready,false);
    assert.match(input(),/Narrow screens/);
    assert.match(input(),/320px/);
    assert.throws(() => plannerResult(goal,finish));
    plannerResult(goal,JSON.stringify({...JSON.parse(assign(0)),assignment:"Wrap the title on two lines"}));
    assert.match(input(),/Wrap the title/);
    assert.match(input(),/single-column/);
    assert.match(input(),/Use green/);
  });
  test(name + " approved direction survives restart and later steps", () => {
    const goal = task();
    goal.pair!.optimized=optimized;
    goal.autonomous={revisions:[],plan:{understanding:"Create page",steps:["Build","Verify"],needs:[],direction,firstAssignment:"Build it"}};
    approve(goal);
    saveGoal(name,goal);
    const resumed=loadGoal(name)!;
    const result=JSON.stringify({actions:["Built",""],evidence:["Created file",""],missing:""});
    resumed.status="continue";
    checkPlan(resumed,result);
    builderResult(resumed,result);
    if (!optimized) plannerResult(resumed,assign(2));
    assert.equal(resumed.pair!.step,2);
    const input=JSON.stringify(pairedInput(resumed,"","workspace"));
    assert.match(input,/single-column/);
    assert.match(input,/320px/);
    resumed.autonomous!.plan!.direction!.method="Replaced";
    assert.throws(() => pairedInput(resumed,"","workspace"),/changed/);
  });
}

for (const optimized of [false, true]) {
  test((optimized ? "/lean" : "/pair") + " carries the checklist through a single assignment and review", () => {
    const goal = task();
    const pair = goal.pair!;
    pair.optimized = optimized;
    plannerResult(goal, JSON.stringify({
      ...JSON.parse(assign(0)), title:"A short title", steps:["Write the page","Check the page"],
    }));
    const board = pair.board!;
    assert.equal(board.title, "A short title");
    assert.equal(board.active, 2);
    const input = JSON.stringify(pairedInput(goal, "", "workspace"));
    assert.match(input, /2. Write the page/);
    assert.match(input, /3. Check the page/);
    goal.status = "done";
    builderResult(goal, JSON.stringify({status:"done", progress:"work", results:[
      {step:2, label:"Write the page", action:"Created a page", check:"Opened it"},
      {step:3, label:"Write the page", action:"Wrong step", check:"Opened it"},
      {step:3, label:"Check the page", action:"Checked the phone layout", check:""},
      {step:4, label:"Review the result", action:"Pretend to review", check:"Passed"},
    ]}));
    assert.equal(board.results[2].check, "Opened it");
    assert.equal(board.results[3], undefined);
    assert.equal(board.results[4], undefined);
    plannerResult(goal, finish);
    assert.equal(pair.board!.results[4]?.check, "Page ready.");
    assert.equal(board.active, 0);
  });
}

test("a plain progress range shows work without claiming it was checked", async () => {
  const {createBoard, readBuiltSteps} = await import("../src/pair/pair-board.ts");
  const board = createBoard("Task", ["Page","Controls","Saving","Keyboard","Test"], "Plan");
  readBuiltSteps(board,"Finished: Steps 2–4 are implemented in index.html.\nLeft: Steps 5–6 need verification.");
  assert.equal(board.active, 5);
  assert.deepEqual(Object.keys(board.built), ["2","3","4"]);
  assert.deepEqual(Object.keys(board.results), ["1"]);
  readBuiltSteps(board,"Finished: Step 5 is not done.");
  readBuiltSteps(board,"Finished: Steps 5-99 are implemented.");
  assert.equal(board.built[5], undefined);
});

test("the last approved builder check triggers fresh inspection even after checkPlan clears review", () => {
  const goal = task();
  goal.autonomous = {revisions:[], plan:{
    understanding:"Build a page", steps:["Build"], needs:[], firstAssignment:"Create the page",
  }};
  approve(goal);
  goal.specification = {brief:true} as Goal["specification"];
  goal.autonomous.review = true;
  goal.pair!.checksOnly = 1;
  goal.status = "done";
  const report = JSON.stringify({status:"done", progress:"none", actions:["Built"], evidence:["Title verified"], missing:""});
  checkPlan(goal, report);
  assert.equal(goal.autonomous.review, false);
  const inspectFinal = builderResult(goal, report);
  assert.equal(goal.status, "continue");
  assert.equal(inspectFinal, true);
  assert.equal(goal.pair!.ready, true);
});

test("repeated empty builder checks still block incomplete work", () => {
  const goal = task();
  goal.status = "continue";
  goal.pair!.checksOnly = 1;
  builderResult(goal, JSON.stringify({status:"continue",progress:"none"}));
  assert.equal(goal.status,"blocked");
});

test("approved builders preserve valid early work and planners verify before delegating",()=>{
  for(const optimized of [false,true]){
    const goal=task();
    goal.pair!.optimized=optimized;
    goal.autonomous={revisions:[],plan:{understanding:"Build a page",steps:["Build","Test"],needs:[],firstAssignment:"Build only"}};
    approve(goal);
    const prompt=()=>JSON.stringify(pairedInput(goal,"","workspace"));
    assert.match(prompt(),/Preserve valid work/);
    assert.match(prompt(),/return to the planner/i);
    goal.pair!.assignment=undefined;
    goal.pair!.report="Built and checked the page";
    assert.match(prompt(),/verify existing results before delegating/i);
  }
});
