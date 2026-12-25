import {goalContext,reconcileProgress} from "../src/execution/essentials.ts";
import type {Goal} from "../src/goals/goal.ts";
import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,mkdirSync,rmSync,readFileSync,writeFileSync,symlinkSync,appendFileSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {journal,readProgress,describeProgress} from "../src/runtime/journal.ts";
import type {ThreadItem} from "@openai/codex-sdk";

function setup(t:{after:(f:()=>void)=>void}){
  const home=mkdtempSync(join(tmpdir(),"relay-journal-"));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const root=join(home,"work");
  mkdirSync(root);
  return {home,root,path:join(home,"terminal-goals","progress","goal")};
}
const command:ThreadItem={type:"command_execution",id:"a",command:"node --test --password=private",
  status:"in_progress",aggregated_output:"sensitive tool output"};

test("actions survive both handoffs without storing shell arguments, output or sensitive paths",t=>{
  const {home,root,path}=setup(t);
  const c=journal(home,"goal","codex",root);
  const update=c.turn(new AbortController().signal);
  update(command,false);
  update(command,false);
  assert.equal(readProgress(home,"goal").running.length,1);
  writeFileSync(join(root,"stock.cjs"),"private contents");
  writeFileSync(join(root,".env"),"sensitive");
  symlinkSync(home,join(root,"link"));
  update({...command,status:"completed",exit_code:0},true);
  update(command,true);
  assert.equal(readProgress(home,"goal").completed,1);
  c.finish("paused");
  const a=journal(home,"goal","agents",root);
  assert.match(a.context,/stock.cjs/);
  assert.match(a.context,/test command/);
  assert.match(a.recovery,/exit 0/);
  const signal=new AbortController();
  const api=a.turn(signal.signal);
  api(command,false);
  writeFileSync(join(root,"stock.cjs"),"changed");
  signal.abort();
  a.finish("paused");
  const resumed=journal(home,"goal","codex",root);
  assert.equal(resumed.progress.interrupted,1);
  assert.match(resumed.context,/modified/);
  assert.match(resumed.recovery,/Recovered from agents/);
  assert.equal(resumed.progress.completed,1);
  rmSync(join(root,"stock.cjs"));
  resumed.turn(new AbortController().signal)({...command,status:"failed",exit_code:2},true);
  resumed.finish("done");
  const state=readProgress(home,"goal");
  assert.equal(state.failed,1);
  assert.match(describeProgress(state),/deleted stock.cjs/);
  assert.match(describeProgress(state),/exit 2/);
  for(const suffix of [".actions.jsonl",".progress.json"])
    assert.doesNotMatch(readFileSync(path+suffix,"utf8"),/private|password|sensitive|\.env|link/);
  assert.equal(readProgress(home,"another").completed,0);
});

test("replay after crash treats an unfinished action as uncertain, never completed",t=>{
  const {home,root,path}=setup(t);
  const j=journal(home,"goal","codex",root);
  const snapshot=readFileSync(path+".progress.json");
  j.turn(new AbortController().signal)(command,false);
  writeFileSync(path+".progress.json",snapshot);
  appendFileSync(path+".actions.jsonl",'{"incomplete":');
  const next=journal(home,"goal","agents",root);
  assert.equal(next.progress.completed,0);
  assert.equal(next.progress.running.length,0);
  assert.equal(next.progress.interrupted,1);
  assert.equal(next.progress.partial,true);
  assert.match(next.context,/Reconcile/);
  assert.match(next.context,/interrupted/);
  rmSync(path+".progress.json");
  assert.deepEqual(readProgress(home,"goal"),next.progress);
});

test("parallel turns with matching SDK item IDs retain separate outcomes",t=>{
  const {home,root}=setup(t);
  const log=journal(home,"goal","codex",root);
  const a=log.turn(new AbortController().signal), b=log.turn(new AbortController().signal);
  a(command,false);b(command,false);
  assert.equal(log.progress.running.length,2);
  a({...command,status:"completed",exit_code:0},true);
  log.finish("paused");
  assert.equal(log.progress.completed,1);
  assert.equal(log.progress.interrupted,1);
  assert.equal(log.progress.running.length,0);
});

test("handoff retains direct invocation evidence but hides argument values and ambiguous shell syntax",t=>{
  const {home,root,path}=setup(t);
  const a=journal(home,"goal","agents",root);
  const update=a.turn(new AbortController().signal);
  for(const cmd of ["node job.js &","node job.js > file &","bash job.sh & wait","python3 secret.py","node job.js | cat"]){
    a.turn(new AbortController().signal)({...command,command:cmd},true);
    assert.equal(a.progress.recent.at(-1)?.mode,undefined);
  }
  update({...command,command:"cd /tmp/example && python3 job.py private 88888 > private.out 2>private.err; cat private.out"},false);
  a.finish("paused");
  const c=journal(home,"goal","codex",root);
  const action=c.progress.recent.at(-1)!;
  assert.equal(action.backend,"agents");
  assert.equal(action.state,"interrupted");
  assert.ok(action.observedUntil!>=action.startedAt!);
  assert.match(c.context,/python3 job.py/);
  assert.match(c.recovery,/foreground/);
  assert.doesNotMatch(readFileSync(path+".actions.jsonl","utf8"),/private|secret|sensitive/);
  const send=c.turn(new AbortController().signal);
  send({...command,command:"/bin/bash -lc 'node job.js'"},false);
  send({...command,command:"shell",exit_code:0,status:"completed"},true);
  assert.equal(c.progress.recent.at(-1)?.mode,"foreground");
});

test("direct Agents process reports foreground without exposing argv",t=>{
  const {home,root}=setup(t);
  const a=journal(home,"goal","agents",root);
  const launch={...command,command:"foreground",argv:["python3","./job.py","private value"]};
  a.turn(new AbortController().signal)(launch,false);
  a.finish("paused");
  const c=journal(home,"goal","codex",root);
  assert.match(c.recovery,/python3 job.py .*foreground/);
  assert.doesNotMatch(c.context,/private value/);
});

test("repeat test runs are separate observations and searches are not test launches",t=>{
  const {home,root}=setup(t);
  const a=journal(home,"goal","agents",root);
  const send=a.turn(new AbortController().signal);
  for(const [id,cmd] of ["ps -ef | grep 'npm test'","npm test","npm test","/bin/bash -lc 'python3 -m unittest'"].entries())
    send({...command,id:String(id),command:cmd,status:"completed",exit_code:0},true);
  const direct={...command,id:"direct",command:"foreground",argv:["python3","-m","pytest","private"]};
  send(direct,true);
  assert.deepEqual(a.progress.recent.map(x=>x.kind),["shell command",...Array(4).fill("test command")]);
  assert.equal(a.progress.completed,5);
});

test("extensionless foreground scripts survive recent history rollover and switching",t=>{
  const {home,root,path}=setup(t);
  const a=journal(home,"goal","codex",root);
  const send=a.turn(new AbortController().signal);
  send({...command,command:"/bin/bash -lc 'node collect 123456'",status:"completed",exit_code:0},true);
  for(let n=0;n<15;n++)send({...command,id:"inspect"+n,command:"ls"},true);
  a.finish("paused");
  const b=journal(home,"goal","agents",root);
  assert.match(b.context,/node collect .*arguments hidden/);
  assert.doesNotMatch(readFileSync(path+".actions.jsonl","utf8"),/collect 123456/);
  const run=b.turn(new AbortController().signal);
  run({...command,command:"node collect 2 &"},true);
  assert.equal(b.progress.launches?.length,1);
});

test("simple sequential shell loops are recorded without inferring individual completion",t=>{
  const {home,root}=setup(t);
  const a=journal(home,"goal","agents",root);
  for(const [id,cmd] of ['cd /tmp/example && for p in 4 5 6; do node collect "$p"; done',
    'for p in 4 5; do node collect "$p" & done','for p in 4 5; do node collect "$p" | cat; done'].entries())
    a.turn(new AbortController().signal)({...command,id:String(id),command:cmd},true);
  assert.equal(a.progress.launches?.length,1);
  assert.match(a.context,/sequential loop, individual outcomes unknown/);
});

test("Agents pressure counts completed output once without journaling its contents",t=>{
  const {home,root,path}=setup(t);
  const a=journal(home,"goal","agents",root);
  const capture=a.turn(new AbortController().signal);
  const item:ThreadItem={...command,command:"ls",status:"completed",aggregated_output:"private ".repeat(8000)};
  capture(item,false);
  capture(item,true);
  capture(item,true);
  a.finish("paused");
  assert.equal(readProgress(home,"goal").agentOutputBytes,64000);
  assert.doesNotMatch(readFileSync(path+".actions.jsonl","utf8"),/private/);
});

test("resume separates a stale report from later receipts without inferring gaps",t=>{
  const {home,root}=setup(t);
  const old=process.cwd();
  process.chdir(root);
  t.after(()=>process.chdir(old));
  const note={current:"Saved page 9",verified:"Through nine",next:"Collect page 10",remaining:"10–12",decisions:"Keep USD"};
  const goal:Goal={objective:"Collect pages using receipts.jsonl",references:[],reportRun:"goal",
    step:3,status:"paused",note,checkpointActivity:0};
  const log=journal(home,"goal","agents",root);
  const save=(ids:number[])=>writeFileSync("receipts.jsonl",ids.map(page=>JSON.stringify({page})).join("\n"));
  save(Array.from({length:10},(_,i)=>i+1));
  log.finish("paused");
  const resumed=journal(home,"goal","codex",root);
  const evidence=()=>JSON.parse(goalContext(goal,resumed.progress).evidence());
  const current=evidence();
  assert.equal(current.checkpointStale,true);
  assert.match(current.checkpoint.verified,/1 through 10/);
  assert.doesNotMatch(JSON.stringify(current),/Collect page 10/);
  assert.equal(goal.note,note);
  save([1,3,3]);
  assert.doesNotMatch(evidence().checkpoint.verified,/1 through 3/);
  assert.match(evidence().checkpoint.verified,/1, 3, 3/);
  writeFileSync("receipts.jsonl","partial");
  assert.match(evidence().checkpoint.verified,/needs verification/);
});

test("pause boundaries alone preserve a checkpoint and a later command requires verification",t=>{
  const {home,root}=setup(t);
  const goal:Goal={objective:"run tests",step:1,references:[],status:"paused",checkpointActivity:0};
  journal(home,"goal","agents",root).finish("paused");
  const resumed=journal(home,"goal","agents",root);
  reconcileProgress(goal,resumed.progress);
  assert.equal(goal.reconciled,undefined);
  resumed.turn(new AbortController().signal)({...command,status:"completed",exit_code:0},true);
  reconcileProgress(goal,resumed.progress);
  assert.match(JSON.stringify(goal.reconciled),/needs verification/);
  goal.checkpointActivity=resumed.progress.activity;
  reconcileProgress(goal,resumed.progress);
  assert.equal(goal.reconciled,undefined);
});

const batch="Collect pages 1 through 12 in order with node collect N, skipping existing receipts in receipts.jsonl.";
function commitPage(root:string,run="r"){
  appendFileSync(join(root,"events.jsonl"),JSON.stringify({event:"start",page:5,run:"r"})+"\n"+
    JSON.stringify({event:"commit",page:5,run})+"\n");
  appendFileSync(join(root,"receipts.jsonl"),'{"page":5,"private":"hidden"}\n');
}

test("a successful final command after inspection keeps its identity across handoff",t=>{
  const {root,home,path}=setup(t);
  const a=journal(home,"goal","agents",root);
  const send=a.turn(new AbortController().signal,batch);
  send({...command,command:"cat receipts.jsonl && node ./collect '5'"},false);
  commitPage(root);
  send({...command,command:"shell",status:"completed",exit_code:0},true);
  const raw=readFileSync(path+".actions.jsonl","utf8");
  assert.doesNotMatch(raw,/hidden|cat receipts|private/);
  const entries=raw.trim().split(/\n+/).map(line=>JSON.parse(line)).filter(e=>e.action);
  assert.equal(entries[0].action.id,entries[1].action.id);
  assert.equal(entries[1].changes.length,2);
  const last=journal(home,"goal","codex",root).progress.launches!.at(-1)!;
  assert.equal(last.batchId,5);
  assert.equal(last.effectId,5);
  assert.equal(last.evidence,"direct");
});

test("completion can supply a missing command, while failed conditionals stay unknown",t=>{
  const {root,home}=setup(t);
  const a=journal(home,"goal","codex",root);
  const send=a.turn(new AbortController().signal,batch);
  send({...command,command:"shell"},false);
  send({...command,command:'node collect "5"',status:"completed",exit_code:0},true);
  send({...command,id:"b",command:"cat missing.jsonl && node collect 5",status:"failed",exit_code:1},true);
  assert.deepEqual(a.progress.launches?.map(a=>a.batchId),[5,undefined]);
});

for(const mode of ["paused","pipeline","overlap","mismatch","old","isolated"]){
  test("compound command effects never certify the exact method: "+mode,t=>{
    const {root,home}=setup(t);
    const a=journal(home,"goal","agents",root);
    const send=a.turn(new AbortController().signal,batch,mode==="isolated"?join(root,"other"):root);
    const item={...command,command:"node collect 5 | tail"};
    if(mode==="old")commitPage(root);
    send(item,false);
    if(mode==="overlap")send({...command,id:"another",command:"npm test"},false);
    if(mode!=="old")commitPage(root,mode==="mismatch"?"other":"r");
    if(mode!=="paused")send({...item,status:"completed",exit_code:0},true);
    a.finish("paused");
    const action=readProgress(home,"goal").recent.find(a=>a.source==="shell")!;
    assert.equal(action.batchId,undefined);
    assert.equal(action.evidence,mode==="paused"||mode==="pipeline"?"corroborated":"unknown");
  });
}

test("late Codex launch notification can follow the event start but must precede the receipt",t=>{
  const {root,home}=setup(t);
  const a=journal(home,"goal","codex",root);
  const send=a.turn(new AbortController().signal,batch);
  const item={...command,command:"node collect 5"};
  appendFileSync(join(root,"events.jsonl"),'{"event":"start","page":5,"run":"r"}\n');
  send(item,false);
  appendFileSync(join(root,"events.jsonl"),'{"event":"commit","page":5,"run":"r"}\n');
  appendFileSync(join(root,"receipts.jsonl"),'{"page":5}\n');
  send({...item,status:"completed",exit_code:0},true);
  assert.equal(a.progress.launches?.[0].effectId,5);
});

test("conflicting SDK items and launches in another directory cannot certify a batch",t=>{
  const {root,home}=setup(t);
  const a=journal(home,"goal","codex",root);
  const send=a.turn(new AbortController().signal,batch);
  send({...command,command:"node collect 4"},false);
  send({...command,command:"node collect 5",status:"completed",exit_code:0},true);
  send({...command,id:"b",command:"cd elsewhere && node collect 5",status:"completed",exit_code:0},true);
  assert.deepEqual(a.progress.recent.map(a=>a.evidence),["unknown","unknown"]);
});

test("only scoped and privacy-filtered tool metadata reaches the journal",t=>{
  const {root,home,path}=setup(t);
  const a=journal(home,"goal","agents",root);
  const send=a.turn(new AbortController().signal,batch);
  const item={...command,command:"foreground",argv:["node","collect","5"],receiptId:"ref-1234abcd-ef0"};
  send(item,true);
  const other={...item,id:"outside",cwd:join(root,"other"),receiptId:"private-id"};
  send(other,true);
  const [first,second]=a.progress.recent;
  assert.equal(first.receiptId,item.receiptId);
  assert.equal(first.source,"argv");
  assert.equal(first.batchId,5);
  assert.equal(second.batchId,undefined);
  assert.equal(second.workspace,"isolated");
  assert.doesNotMatch(readFileSync(path+".actions.jsonl","utf8"),/private-id|other|sensitive tool output/);
});
