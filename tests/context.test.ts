import { planningMemory, workSummary } from "../src/goals/focus.ts";
import { guidanceDelivery, requestLine } from "../src/goals/guidance.ts";
import type { Goal } from "../src/goals/goal.ts";

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { boundedHistory, historyBudget, pendingHistory } from "../src/execution/context.ts";
import { sessionData } from "../src/execution/session.ts";
import type { Message } from "../src/sharing/conversation.ts";

const user = (text:string):Message => ({who:"You", text, time:1, agents:true});
const reply = (text:string):Message => ({who:"Relay", text, time:2, agents:true});
const large = [user("Original direction"), user("Earlier constraint"),
  ...Array.from({length:120}, (_,i) => reply("archived".repeat(200)+i)),
  user("Updated direction"), reply("Latest result")];

test("bounded replay preserves user directions and recent results without editing the transcript", () => {
  const snapshot = structuredClone(large);
  const window = boundedHistory(large);
  assert.ok(Buffer.byteLength(JSON.stringify(window)) <= historyBudget);
  assert.deepEqual(window.filter(m => m.who === "You"),large.filter(m => m.who === "You"));
  assert.deepEqual(window.slice(-2),large.slice(-2));
  assert.deepEqual(large,snapshot);
  const small = large.slice(-2);
  assert.equal(boundedHistory(small),small);
});

test("oversized and escaped Unicode turns remain valid and bounded", () => {
  const text = '😀"\n'.repeat(50000);
  const window = boundedHistory([user("begin"+text+"end"),reply("recent"+text+"tail")]);
  assert.ok(Buffer.byteLength(JSON.stringify(window)) <= historyBudget);
  assert.ok(window.every(m => m.text.isWellFormed()));
  assert.ok(window[1].text.startsWith("begin") && window[1].text.endsWith("end"));
  assert.ok(window[2].text.startsWith("recent") && window[2].text.endsWith("tail"));
});

test("native replay respects prior replies and persisted handoffs across repeated switches", t => {
  const home=mkdtempSync(join(tmpdir(),"relay-context-"));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const state=sessionData(home,"one");
  const native:Message={who:"Relay",text:"already native",time:5};
  const messages=[...large,native,...large];
  assert.deepEqual(pendingHistory(messages),boundedHistory(large));
  state.markSynced(messages);
  const restored=sessionData(home,"one");
  assert.deepEqual(restored.pending(messages),[]);
  assert.deepEqual(restored.pending([...messages,user("next")]),[user("next")]);
  assert.deepEqual(restored.pending([...messages,user("next"),native]),[]);
  assert.deepEqual(restored.pending([user("edited")]),[user("edited")]);
  assert.deepEqual(sessionData(home,"other").pending(messages),boundedHistory(large));
  assert.deepEqual(restored.history(messages),boundedHistory(messages));
});

test("repeated manual compaction reuses the summary, preserves the transcript, and limits replay", async t => {
  const home=mkdtempSync(join(tmpdir(),"relay-compact-"));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const state=sessionData(home,"one");
  const messages=structuredClone(large);
  for (const round of [1,2]) {
    const snapshot=structuredClone(messages);
    await state.compact({async *run(request){
      assert.ok(Buffer.byteLength(JSON.stringify(request.history)) <= historyBudget);
      if (round === 2) assert.ok(request.history.some(m=>m.text==="summary 1"));
      yield {type:"item.completed",item:{type:"agent_message",id:"a",text:"summary "+round}};
    }},messages,new AbortController().signal);
    assert.deepEqual(messages,snapshot);
    messages.push(...large);
  }
  assert.ok(state.history(messages).some(m=>m.text==="summary 2"));
  messages[0]=user("Corrected original");
  const rebuilt=state.history(messages);
  assert.ok(rebuilt.some(m=>m.text==="Corrected original"));
  assert.ok(!rebuilt.some(m=>m.text==="summary 2"));
});

test("repeated reconstructions retain an older correction under sustained pressure",()=>{
  const messages=[user("original"),user("one"),user("two"),user("Correction: keep the revised owner")];
  for(let round=0;round<4;round++){
    for(let i=0;i<80;i++)messages.push(user("progress "+i+".".repeat(500)),reply("archive ".repeat(1200)));
    const copy=boundedHistory(messages);
    assert.ok(Buffer.byteLength(JSON.stringify(copy))<=historyBudget);
    assert.ok(copy.includes(messages[3]));
    assert.ok(copy.includes(messages.at(-1)!));
  }
});

test("automatic summaries preserve corrections, reject echoes and advance only under new pressure",async t=>{
  const home=mkdtempSync(join(tmpdir(),"relay-auto-"));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const state=sessionData(home,"trial");
  const messages=[user("Project KESTREL, audit ORBIT-729"),reply("record ".repeat(12000))];
  const signal=new AbortController().signal;
  const adapter=(text:string)=>({async *run(){
    yield {type:"item.completed" as const,item:{type:"agent_message" as const,id:"a",text}};
  }});
  await state.autoCompact(adapter("Project KESTREL, audit ORBIT-729"),messages,signal);
  assert.equal(state.read().summary?.fallback,false);
  assert.equal(await state.autoCompact(adapter("unused"),messages,signal),undefined);
  messages.push(user("Correction: set owner to violet"),reply("record ".repeat(12000)));
  await state.autoCompact(adapter("ARCHIVED"),messages,signal);
  assert.equal(state.read().summary?.fallback,true);
  assert.match(JSON.stringify(state.history(messages)),/violet/);
  assert.doesNotMatch(JSON.stringify(state.history(messages)),/ARCHIVED/);
  assert.match(state.read().summary!.text,/ORBIT-729/);
  const progress={run:"test",bytes:historyBudget,evidence:()=>"seven committed"};
  await state.autoCompact(adapter("Dropped the audit code"),messages,signal,progress);
  assert.equal(state.read().summary!.fallback,false);
  assert.equal(state.read().summary!.text,"Dropped the audit code");
  assert.deepEqual(state.read().compactions?.at(-1),{
    outcome:"supplemented",through:messages.length,missingCodes:1,hasEvidence:true,excludedReports:0,acknowledgements:0
  });
  assert.match(JSON.stringify(state.history(messages)),/ORBIT-729/);
  assert.match(JSON.stringify(state.history(messages)),/seven committed/);
  assert.equal(await state.autoCompact(adapter("unused"),messages,signal,progress),undefined);
  progress.bytes+=historyBudget;
  await state.autoCompact(adapter("ACK"),messages,signal,progress);
  assert.equal(state.read().summary!.fallback,true);
  assert.equal(state.read().summary!.text,"");
  assert.match(JSON.stringify(state.history(messages)),/seven committed/);
  assert.match(JSON.stringify(state.history(messages)),/ORBIT-729/);
  assert.equal(await state.autoCompact(adapter("unused"),messages,signal,progress),undefined);
});

test("compaction requests unique identifiers and records bounded outcomes without rejected output",async t=>{
  const home=mkdtempSync(join(tmpdir(),"relay-outcomes-"));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const state=sessionData(home,"trial");
  const messages=[user("ORBIT-729, ORBIT-729 and RIVER-93")];
  const signal=new AbortController().signal;
  for(const text of ["ORBIT-729 and RIVER-93","ORBIT-729 and RIVER-930"," ","private".repeat(900),"ACK"]){
    await state.compact({async *run(request){
      assert.equal(request.instructions.match(/ORBIT-729/g)?.length,1);
      assert.match(request.instructions,/RIVER-93/);
      yield {type:"item.completed",item:{type:"agent_message",id:"a",text}};
    }},messages,signal);
  }
  const saved=sessionData(home,"trial").read();
  assert.deepEqual(saved.compactions?.map(x=>[x.outcome,x.reason,x.missingCodes]),[
    ["accepted",undefined,0],["supplemented",undefined,1],
    ["fallback","empty",2],["fallback","oversized",2],["fallback","one-word",2]
  ]);
  assert.doesNotMatch(JSON.stringify(saved),/private/);
  state.save({compactions:Array(50).fill(saved.compactions![0])});
  await state.compact({async *run(){
    yield {type:"item.completed",item:{type:"agent_message",id:"a",text:"A new summary"}};
  }},messages,signal);
  assert.equal(state.read().compactions?.length,50);
  assert.equal(state.read().compactions?.at(-1)?.outcome,"supplemented");
});

test("goal compaction separates the narrative from prior and current execution records",async t=>{
  const home=mkdtempSync(join(tmpdir(),"relay-narrative-"));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const state=sessionData(home,"trial");
  const messages=[user("Read in order"),reply("record ".repeat(12000))];
  for(const n of [1,2]){
    await state.autoCompact({async *run(request){
      assert.match(request.instructions,/Omit progress reports/);
      assert.doesNotMatch(request.instructions,/Preserve completed/);
      assert.doesNotMatch(JSON.stringify(request),/receipt count/);
      yield {type:"item.completed",item:{type:"agent_message",id:"a",text:"Read in order"}};
    }},messages,new AbortController().signal,{run:"goal",bytes:n*historyBudget,evidence:()=>"receipt count "+n});
    assert.match(JSON.stringify(state.history(messages)),new RegExp("receipt count "+n));
  }
  assert.doesNotMatch(JSON.stringify(state.history(messages)),/receipt count 1/);
});

test("goal summaries exclude progress, fulfilled acknowledgements and earlier generated instructions",async t=>{
  const home=mkdtempSync(join(tmpdir(),"relay-history-"));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const state=sessionData(home,"trial");
  const messages:Message[]=[user("Remember ORBIT-729. Reply only READY."),reply("READY"),
    {...user("Collect pages in order"),run:"goal"},
    {...reply("Six pages collected"),run:"goal"},
    {...reply("Page nine is done"),run:"goal",kind:"checkpoint"},
    {...reply("Use integer cents"),run:"goal",kind:"discussion"},
    {...user("Correction: keep the currency in USD"),run:"goal"}];
  const before=structuredClone(messages);
  for(const n of [1,2]){
    await state.autoCompact({async *run(request){
      const input=JSON.stringify(request.history);
      assert.doesNotMatch(input,/Six pages|Page nine|READY|quoted history|Saved historical/);
      assert.match(input,/ORBIT-729/);
      assert.match(input,/integer cents/);
      assert.match(input,/currency in USD/);
      yield {type:"item.completed",item:{type:"agent_message",id:"a",text:"Earlier quoted history ORBIT-729"}};
    }},messages,new AbortController().signal,{run:"goal",bytes:n*historyBudget,evidence:()=>"ten receipts"});
    assert.equal(state.read().compactions?.at(-1)?.excludedReports,2);
    assert.equal(state.read().compactions?.at(-1)?.acknowledgements,1);
    assert.doesNotMatch(JSON.stringify(state.read().summary?.directions),/READY/);
  }
  assert.deepEqual(messages,before);
});

function freshGoal(): Goal {
  return {
    objective: "Check the work", references: [], status: "continue", step: 0,
    specification: { id: "spec", files: [] },
    autonomous: { approved: "plan", revisions: [] },
  };
}

test("focused work can recall both original planner responses once without changing the saved goal", () => {
  const goal = freshGoal();
  const before = structuredClone(goal);
  const memory = planningMemory();
  memory.record("original understanding", false);
  assert.equal(memory.recall(goal), undefined);
  memory.record("reviewed plan", false);
  const recall = memory.recall(goal)!;
  assert.match(recall, /original understanding\nreviewed plan$/);
  const deliver = guidanceDelivery(() => recall);
  const item = { type: "agentMessage", text: requestLine };
  assert.equal(deliver({...item, phase:"final_answer"}), undefined);
  if (!["original","concise"].includes(process.env.RELAY_GUIDANCE ?? "")) assert.equal(deliver(item), recall);
  assert.equal(deliver(item), undefined);
  assert.deepEqual(goal, before);
});

test("incomplete or tool-dependent planning, changes and resumed work retain native context", () => {
  for (const usedTools of [true,false]) {
    const memory = planningMemory();
    memory.record("draft",usedTools);
    memory.record("plan",false);
    const goal = freshGoal();
    if (usedTools) assert.equal(memory.recall(goal),undefined);
    assert.equal(memory.recall({...goal,step:1}),undefined);
    assert.equal(memory.recall({...goal,references:["input"]}),undefined);
    assert.equal(memory.recall({...goal,pending:["keep existing data"]}),undefined);
    assert.equal(memory.recall({...goal,autonomous:{...goal.autonomous!,revisions:["clarification"]}}),undefined);
    memory.record("replanning",false);
    assert.equal(memory.recall(goal),undefined);
  }
});

test("a worker checkpoint reaches the parent once across save, reload and compaction boundaries", t => {
  const home = mkdtempSync(join(tmpdir(),"relay-focused-"));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const goal = freshGoal();
  goal.autonomous!.actions = ["Preserved existing data"];
  goal.autonomous!.evidence = ["Read the complete result"];
  const native: Message = {who:"Relay",text:"Plan",time:1};
  const worker: Message = {who:"Relay",text:"Finished",time:2,workerSummary:workSummary(goal)};
  const history = [native,worker];
  const saved = JSON.stringify(history);
  const data = sessionData(home,"main");
  const pending = data.pending(JSON.parse(saved));
  assert.equal(pending.length,1);
  assert.match(pending[0].text,/Preserved existing data/);
  assert.match(pending[0].text,/Read the complete result/);
  assert.equal(pending[0].workerSummary,undefined);
  assert.deepEqual(data.history(history),[native,...pending]);
  assert.deepEqual(data.pending([...history,native]),[]);
  data.markSynced(history);
  assert.deepEqual(sessionData(home,"main").pending(JSON.parse(saved)),[]);
  assert.equal(JSON.stringify(history),saved);
});
