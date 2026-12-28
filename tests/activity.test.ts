import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripVTControlCharacters as strip } from "node:util";
import type { ThreadItem } from "@openai/codex-sdk";

const home = mkdtempSync(join(tmpdir(), "relay-activity-"));
process.env.CODEX_HOME = home;
after(() => rmSync(home, {recursive:true, force:true}));
const { Activity, readReports } = await import("../src/terminal/activity.ts");

test("group repeated activity, keep failures distinct and hide private command text", () => {
  const feed = new Activity("run", () => null);
  feed.start("Looking for files", "Builder");
  const item: ThreadItem = {type:"command_execution", id:"1", command:"/bin/bash -lc 'cat private.txt'", aggregated_output:"sensitive", status:"in_progress"};
  feed.update(item,false);
  assert.match(strip(feed.rows(80,6).join("")),/Builder · Reading a file/);
  feed.update({...item,status:"completed",exit_code:0},true);
  feed.update({...item,id:"2",status:"completed",exit_code:0},true);
  feed.update({...item,id:"3",status:"failed",exit_code:1},true);
  const rows = strip(feed.rows(80,6).join("\n"));
  assert.match(rows,/✓ Builder · Read file contents ×2/);
  assert.match(rows,/! Builder · Reading a file — unsuccessful/);
  assert.doesNotMatch(rows,/private|sensitive/);
  for (let i=0;i<60;i++) feed.update({...item,command:i%2?"ls":"npm test",status:"completed"},true);
  assert.equal(feed.recent.length,50);
  assert.equal(feed.rows(80,15).length,6);
  feed.key("g",true);
  assert.equal(feed.rows(80,15).length,15);
  feed.key("up");
  assert.equal(feed.offset,1);
  feed.key("escape");
  assert.equal(feed.expanded,false);
});

test("reports are private, deduplicated and restored by session and goal", () => {
  const id = () => "s1";
  const feed = new Activity("a",id);
  feed.stepReport(1,"Greeting","Added a welcome message","Read it back.");
  feed.stepReport(1,"Greeting","Added a welcome message","Read it back.");
  assert.equal(readReports(id()).length,1);
  assert.equal(statSync(join(home,"terminal-goals","s1.reports.jsonl")).mode & 0o777, 0o600);
  const next = new Activity("b",id);
  assert.equal(next.latest, undefined);
  next.update({type:"agent_message",id:"a",phase:"commentary",text:"Report: The message fits on mobile."},true);
  assert.equal(readReports(id()).length,2);
  assert.equal(readReports("other").length,0);
  const resumed = new Activity("a",id);
  assert.match(resumed.latest!.text, /welcome message\. Check · Read it back/);
  assert.equal(resumed.byStep.get(1)?.title,"Step 1 · Greeting");
  resumed.checkpoint({objective:"Help",step:2,status:"blocked",references:[],note:{
    current:"Working",verified:"",next:"Please sign in.",remaining:"",decisions:""}},false);
  assert.equal(readReports(id()).at(-1)?.title,"Needs attention");
});

test("saved reports retain complete actions, checks, paragraphs and long titles", () => {
  const feed = new Activity("run", () => "full");
  const title = "Build the board. " + "Detailed instructions. ".repeat(20);
  const action = "Created a test file. ".repeat(40) + "Saved changes.";
  const check = "Chrome passed.\n\nFirefox verification is pending.";
  feed.stepReport(1, title, action, check);
  const [report] = readReports("full");
  assert.equal(report.title, "Step 1 · " + title.trim());
  assert.equal(report.text, action + " Check · " + check);
  assert.ok(feed.rows(32, 6).length <= 6);
});
