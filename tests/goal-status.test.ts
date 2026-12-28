import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Goal } from "../src/goals/goal.ts";
import { acceptGoal, closed, goalStatus } from "../src/goals/status.ts";
import { chatMode, modeReport } from "../src/terminal/mode.ts";
import { outcome, reportsForDisplay, restoredMessages } from "../src/terminal/outcome.ts";
import { checkpoints } from "../src/runtime/checkpoint.ts";

const blocked: Goal = {
  status:"blocked", reportRun:"kanban", objective:"Build a board", step:2, references:[],
  autonomous:{approved:"plan.md", revisions:[], plan:{understanding:"Build", steps:["Build","Verify"],needs:[]},
    evidence:["Logic tests passed", "Browser rendering remains unverified."]},
  note:{current:"Built the app. Implementation is complete.", verified:"Logic tests passed.",
    remaining:"Rendering could not be verified in the sandbox.",decisions:"",next:"Open index.html."},
};

test("a full set of reports with restricted checks is not a full set of passes",()=>{
  assert.deepEqual(goalStatus(blocked),{implementation:"Complete",verification:"Restricted by permissions",canAccept:true,accepted:false});
  const report=outcome(blocked);
  assert.match(report,/Implementation · Complete\nVerification · Restricted by permissions/);
  assert.match(report,/\/goal accept/);
  assert.match(report,/\/goal resume/);
  assert.doesNotMatch(report,/2 of 2 steps checked|Task complete/);
  const old = {run:"kanban",title:"Needs attention",time:1,text:"Blocked · 2 of 2 steps checked"};
  assert.equal(reportsForDisplay([old],blocked)[0].text,report);
  const mode=chatMode(blocked,{phase:"blocked",kind:"goal",thread:"id",request:"Build",goal:blocked,readOnly:true});
  assert.equal(mode.detail,"Verification pending");
  assert.match(modeReport(mode,{name:"Board",access:"workspace",model:"Astra",remaining:"?"}),/\/goal accept/);
});

test("acceptance closes the goal and retains every gap and original evidence",()=>{
  const result=acceptGoal(blocked);
  assert.ok(closed(result));
  assert.equal(blocked.status,"blocked");
  assert.equal(result.status,"accepted");
  assert.ok(result.acceptedAt);
  assert.deepEqual(result.note,blocked.note);
  assert.deepEqual(result.autonomous,blocked.autonomous);
  const text=outcome(result);
  assert.match(text,/Goal accepted by user/);
  assert.match(text,/Rendering could not be verified/);
  assert.doesNotMatch(text,/Verification · Passed|\/goal resume|\/goal accept|Task complete/);
  assert.equal(chatMode(result).command,"/goal");
  const messages=[{who:"Relay" as const,text,run:"kanban",time:1}];
  assert.deepEqual(restoredMessages(messages,result),messages);
  assert.throws(()=>acceptGoal(result),/already/);
});

test("unfinished, unapproved, failed, paused and completed goals cannot be accepted",()=>{
  const withNote=(changes:Partial<Goal["note"]>)=>({...blocked,note:{...blocked.note!,...changes}});
  for (const goal of [
    {...blocked,status:"paused" as const}, {...blocked,status:"done" as const},
    {...blocked,autonomous:{...blocked.autonomous!,approved:undefined}},
    withNote({current:"Created the board, still need to implement archive."}),
    withNote({remaining:"Missing credentials for deployment."}),
    withNote({remaining:"Could not run database migrations."}),
    withNote({remaining:"Browser verification pending. Still need to fix storage."}),
    withNote({verified:"Two tests failed."}),
    withNote({current:"Implementation failed."}),
  ]) assert.throws(()=>acceptGoal(goal),/outstanding verification/);
  assert.equal(goalStatus(withNote({verified:"Unit tests failed."})).verification,"Failed");
  assert.equal(goalStatus(withNote({current:"Implementation failed."})).implementation,"Failed");
  const partial=withNote({remaining:"Browser verification pending."});
  assert.equal(goalStatus(partial).verification,"Partial");
  assert.equal(goalStatus(acceptGoal(partial)).verification,"Partial");
});

test("/goal accept survives restart, records one decision and closes only the matching checkpoint",t=>{
  const dir=mkdtempSync(join(tmpdir(),"relay-accept-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const root=join(dir,"terminal-goals"), id="local-1234";
  for(const name of ["local","stable-goals"]) mkdirSync(join(root,name),{recursive:true});
  writeFileSync(join(root,"local",id),JSON.stringify({id,cwd:dir,preview:"Board",updatedAt:12345678}));
  const file=join(root,"stable-goals",id+".json");
  writeFileSync(file,JSON.stringify(blocked));
  const store=checkpoints(dir,dir);
  store.save({phase:"paused",thread:"other",request:"Earlier task",kind:"prompt",readOnly:true,reportRun:"other"});
  store.save({phase:"blocked",thread:id,request:"Build",kind:"goal",readOnly:true,goal:blocked});
  const run=(commands:string)=>execFileSync(process.execPath,[resolve("src/agent.ts")],{
    env:{PATH:process.env.PATH,HOME:dir,CODEX_HOME:dir},cwd:dir,encoding:"utf8",timeout:15000,
    input:"/resume\n1\n"+commands+"\n/exit\n",
  });
  const first=run("/goal accept\n/goal accept\n/goal resume");
  assert.match(first,/Goal accepted by user/);
  assert.match(first,/already been accepted/);
  assert.match(first,/No unfinished goal/);
  assert.equal(store.read("other")?.phase,"paused");
  assert.equal(store.read(id),undefined);
  const saved=JSON.parse(readFileSync(file,"utf8"));
  assert.equal(saved.status,"accepted");
  assert.deepEqual(saved.autonomous,blocked.autonomous);
  const second=run("/goal status\n/reports");
  assert.match(second,/Goal accepted by user/);
  assert.match(second,/Verification · Restricted by permissions/);
  const reports=readFileSync(join(root,id+".reports.jsonl"),"utf8").trim().split("\n");
  assert.equal(reports.length,1);
  assert.equal(JSON.parse(reports[0]).title,"Goal accepted");
});
