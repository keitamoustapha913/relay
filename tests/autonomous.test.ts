import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Goal } from "../src/goals/goal.ts";

const home = mkdtempSync(join(tmpdir(), "autonomous-test-"));
process.env.CODEX_HOME = home;
const { approve, checkPlan, documentText, instructions } = await import("../src/goals/autonomous.ts");
const { saveGoal, loadGoal } = await import("../src/goals/goal.ts");
test.after(() => rmSync(home, { recursive: true, force: true }));

function proposal(): Goal {
  return {
    objective: "Create a page.\nKeep this line exactly.", references: [], status: "paused", step: 0,
    autonomous: { revisions: ["Only do the local version."], plan: {
      understanding: "Local page only", steps: ["Build the page", "Check it works"], needs: [],
    } },
  };
}

test("unanswered requirements and unapproved drafts prevent execution", () => {
  const goal = proposal();
  goal.autonomous!.plan!.needs.push("Where is the source file?");
  assert.throws(() => approve(goal));
  assert.throws(() => instructions(goal));
});

test("approval survives a restart and changed documents stop execution", () => {
  const goal = proposal();
  const reviewed = documentText(goal);
  approve(goal);
  saveGoal("session", goal);
  const resumed = loadGoal("session")!;
  const path = resumed.autonomous!.approved!;
  assert.equal(readFileSync(path, "utf8"), reviewed);
  assert.ok(instructions(resumed).includes(goal.objective));
  writeFileSync(path, "A different task");
  assert.throws(() => instructions(resumed));
});

test("early completion, missing steps and gaps found in final review return to work", () => {
  const goal = proposal();
  approve(goal);
  function finish(second: string) {
    goal.status = "done";
    checkPlan(goal, JSON.stringify({ evidence: ["Page exists", second], missing: "" }));
    return goal.status;
  }
  assert.equal(finish(""), "continue");
  assert.match(instructions(goal), /unfinished step \(2\)/);
  assert.equal(finish("Page rendered"), "continue");
  assert.match(instructions(goal), /FINAL REVIEW/);
  assert.equal(finish("not verified"), "continue");
  assert.equal(finish("Page rendered"), "continue");
  assert.equal(finish("Checked the page again"), "done");
});

test("a request to continue cannot block work, genuine missing input gets a second check", () => {
  const goal = proposal();
  approve(goal);
  function blocked(missing: string) {
    goal.status = "blocked";
    checkPlan(goal, JSON.stringify({ evidence: ["", ""], missing }));
    return goal.status;
  }
  assert.equal(blocked(""), "continue");
  assert.equal(blocked("Missing file"), "continue");
  assert.equal(blocked("Missing file"), "blocked");
});

test("each step keeps its own work and checks after reopening a goal", () => {
  const goal = proposal();
  approve(goal);
  checkPlan(goal, JSON.stringify({
    actions: ["Created index.html", "Started checking links"],
    evidence: ["Opened the page and saw the title", ""], missing: "",
  }));
  saveGoal("details", goal);
  const resumed = loadGoal("details")!;
  assert.equal(resumed.autonomous!.actions![0], "Created index.html");
  assert.equal(resumed.autonomous!.evidence![0], "Opened the page and saw the title");
  assert.equal(resumed.autonomous!.evidence![1], "");
  assert.throws(() => checkPlan(resumed, JSON.stringify({
    actions: ["Unmatched action"], evidence: ["First", "Second"], missing: "",
  })));
});

test("partial step updates keep earlier work and explicit invalidation reopens it",()=>{
  const goal=proposal();
  approve(goal);
  checkPlan(goal,JSON.stringify({actions:["Built page",""],evidence:["Opened page",""],missing:""}));
  checkPlan(goal,JSON.stringify({actions:["","Checked links"],evidence:["","Links work"],missing:""}));
  assert.deepEqual(goal.autonomous!.evidence,["Opened page","Links work"]);
  assert.equal(goal.autonomous!.review,true);
  checkPlan(goal,JSON.stringify({actions:["","Checked links"],evidence:["unverified","Links work"],missing:""}));
  assert.deepEqual(goal.autonomous!.evidence,["","Links work"]);
  assert.equal(goal.status,"continue");
});

test("a single builder result stays with its assigned step across a switch",()=>{
  const goal=proposal();
  approve(goal);
  checkPlan(goal,JSON.stringify({actions:["Built page",""],evidence:["Opened page",""],missing:""}));
  goal.pair={step:2,assignment:"Verify links"} as NonNullable<Goal["pair"]>;
  checkPlan(goal,JSON.stringify({actions:["Checked links",""],evidence:["Links work",""],missing:""}));
  assert.deepEqual(goal.autonomous!.actions,["Built page","Checked links"]);
  assert.deepEqual(goal.autonomous!.evidence,["Opened page","Links work"]);
  assert.equal(goal.autonomous!.review,true);
});
