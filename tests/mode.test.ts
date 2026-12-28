import { test } from "node:test";
import assert from "node:assert/strict";
import { stripVTControlCharacters as strip } from "node:util";
import { chatMode, goalMode, modeLine, modeReport } from "../src/terminal/mode.ts";
import { cells } from "../src/terminal/ui.ts";
import type { Goal } from "../src/goals/goal.ts";
import { remoteTerminal } from "../src/terminal/io.ts";
import { createTerminal } from "../src/terminal/terminal.ts";

const status = {name:"My board", access:"workspace", model:"Current model", remaining:"92%"};
const goal: Goal = {
  status:"done", step:5, reportRun:"run", references:[], objective:"Build a board",
  pair:{optimized:true, planner:{model:"A"}, builder:{model:"B"}},
  autonomous:{revisions:[], approved:"plan", evidence:["Checked","Tested"]},
};

test("a completed goal is history while normal chat receives the next prompt", () => {
  const mode = chatMode(goal, {phase:"done", kind:"prompt", request:"follow up", thread:"one", readOnly:false});
  assert.equal(mode.label,"Normal chat");
  const text = modeReport(mode, status);
  assert.match(text,/regular request/);
  assert.match(text,/Goal completed[\s\S]*Optimized Planner \+ Builder/);
  assert.match(text,/Planner · A[\s\S]*Builder · B[\s\S]*2 of 2 steps checked/);
  assert.doesNotMatch(modeReport(chatMode(),status), /Goal completed|Planner/);
});

test("paused checkpoints offer the right command without claiming the goal is running", () => {
  const paused = {...goal, status:"paused" as const};
  const work = {phase:"paused" as const,kind:"goal" as const,goal:paused,request:goal.objective,thread:"one",readOnly:false};
  const mode = chatMode(paused,work);
  assert.equal(mode.command,"/goal resume");
  assert.match(modeReport(mode,status), /continue.*resumes/);
  assert.equal(chatMode(paused,{...work,kind:"pair"}).command,"/recover");
  assert.equal(chatMode(paused,{...work,phase:"running"}).detail,"Goal interrupted");
  assert.equal(chatMode(paused,{...work,phase:"blocked"}).detail,"Goal blocked");
});

test("active tasks, approval and normal chat have distinct indicators on resize", () => {
  const modes = [chatMode(),chatMode(goal),goalMode(goal),goalMode(goal,true),goalMode({...goal,autonomous:undefined})];
  assert.deepEqual(modes.map(m => m.label),["Normal chat","Normal chat","Goal running","Plan review","Pair running"]);
  for (const mode of modes) for (const width of [8, 24, 40, 80, 110]) {
    const line = modeLine(mode,width);
    assert.ok(cells(line)<=width);
    if (width>=24) assert.ok(strip(line).includes(mode.label));
  }
  assert.match(modeReport(goalMode(goal), status, "Builder · Step 2"), /Messages guide this goal.*\nBuilder · Step 2/);
});

test("the mode stays above the draft and the status command is selectable",async () => {
  let screen="";
  const client=remoteTerminal(frame=>{screen=strip(frame);},()=>{});
  const terminal=createTerminal();
  try {
    const prompt=terminal.prompt(status,"15 tokens",false,chatMode(goal));
    const reply=terminal.ask(prompt,"commands");
    client.input.write("/sta");
    assert.match(screen,/\/status/);
    client.resize(46,12);
    assert.match(screen.split("\r\n").at(-2)!,/Normal chat.*Goal completed/);
    client.input.write("\r");
    assert.equal(await reply,"/status");
  } finally {terminal.close();}
});

test("the goal picker explains autonomy and keeps the workflow choices distinct", async () => {
  let screen = "";
  const client = remoteTerminal(frame => { screen = strip(frame); }, () => {});
  const terminal = createTerminal();
  try {
    client.resize(80,24);
    for (const [key, name] of [["2","Single model"],["3","Planner + Builder"],["4","Optimized Pair"],["6","Delegate"]]) {
      const reply = terminal.ask("Goal mode › ", "goalModes");
      assert.match(screen, /All modes run autonomously/);
      assert.match(screen.replace(/\s+/g," "), /For modes 2–6, approve the plan once/);
      assert.ok(screen.includes(name));
      client.input.write(key + "\r");
      assert.equal(await reply, name);
    }
    assert.equal(goalMode({...goal,pair:undefined}).detail, "Single model");
  } finally { terminal.close(); }
});
