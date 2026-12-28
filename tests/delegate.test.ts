import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Codex } from "@openai/codex-sdk";
import { Director, delegation, directorSetup, type Ledger } from "../src/delegate/run.ts";
import { readProposal, finishGoal, executionRequest } from "../src/delegate/goal.ts";
import type { Goal } from "../src/goals/goal.ts";
import { chatMode, goalMode } from "../src/terminal/mode.ts";

const defaults = () => delegation(
  {model:"gpt-6.3-astra", modelReasoningEffort:"medium"},
  {model:"gpt-6-luna", modelReasoningEffort:"medium"},
);

test("Delegate chat and goal review keep the Director isolated", () => {
  const state = defaults();
  const setup = directorSetup(state);
  assert.deepEqual(setup.environments, []);
  assert.equal(setup.ephemeral, true);
  assert.equal(setup.isolatedDynamicTools,true);
  assert.deepEqual(setup.dynamicTools.map(t=>t.name),["luna"]);
  assert.match(setup.baseInstructions,/First ask Luna to inspect .* read-only/);
  const mode = chatMode(undefined,undefined,state);
  assert.equal(mode.label,"Delegate chat");
  assert.equal(mode.command,"/delegate off");
  assert.equal(chatMode().label,"Normal chat");
});

test("Delegate needs approval and evidence for each step", () => {
  const goal:Goal = {delegate:defaults(),step:0,status:"paused",objective:"Build",references:[],
    autonomous:{revisions:[],plan:readProposal('{"understanding":"Build","steps":["Create","Test"],"needs":[]}')}};
  assert.equal(goalMode(goal,true).label,"Plan review");
  assert.throws(()=>executionRequest(goal),/approval/);
  assert.throws(()=>readProposal('{"steps":[]}'),/incomplete/);
  const reply={summary:"Created",evidence:["File exists"],blocker:"",next:"Test"};
  finishGoal(goal,JSON.stringify(reply));
  assert.equal(goal.status,"blocked");
  assert.equal(goal.step,1);
  finishGoal(goal,JSON.stringify({...reply,evidence:["File exists","Test passed"]}));
  assert.equal(goal.status,"done");
  assert.equal(goal.step,2);
});

// A local app-server stand-in makes the Director exercise the real stdio protocol.
const server = `
import {createInterface} from "node:readline";
const send = x=>console.log(JSON.stringify(x));
let count = 0, prompt;
function assign() {
  const access = prompt==="inspect" ? "read-only" : "workspace";
  send({method:"item/tool/call",id:55,params:{tool:"luna",arguments:{instruction:prompt,access}}});
}
for await (const line of createInterface({input:process.stdin})) {
  const {id,method,params,result}=JSON.parse(line);
  if (method==="initialize") send({id,result:{}});
  if (method==="thread/start") send({id,result:{thread:{id:"isolated"}}});
  if (method==="turn/start") {
    prompt=params.input[0].text;
    send({id,result:{}});
    assign();
  }
  if (id===55) {
    if(prompt==="loop") {assign();continue;}
    const text=result.contentItems[0].text;
    send({method:"thread/tokenUsage/updated",params:{tokenUsage:{last:{inputTokens:7,cachedInputTokens:1,outputTokens:3,totalTokens:10}}}});
    send({method:"item/completed",params:{item:{type:"agentMessage",text:++count+" "+text}}});
    send({method:"turn/completed",params:{turn:{status:"completed"}}});
  }
}`;

test("unchanged assignments and reports, persistent threads, permissions and round cap", {timeout:10000}, async t=>{
  const dir=mkdtempSync(join(tmpdir(),"relay-delegate-"));
  const file=join(dir,"server.mjs");
  writeFileSync(file,server);
  const state=defaults();
  const engine=new Director(file,dir,state);
  t.after(async()=>{ await engine.close(); rmSync(dir,{recursive:true,force:true}); });
  const calls:unknown[]=[];
  function worker(id:string|null, options:any) {
    return { async runStreamed(prompt:string) {
      calls.push([id,options.sandboxMode,options.networkAccessEnabled,prompt]);
      return {events:[
        {type:"thread.started", thread_id:"same-worker"},
        {type:"item.completed",item:{type:"agent_message",text:"Report\n"+prompt}},
        {type:"turn.completed",usage:{input_tokens:calls.length*11,cached_input_tokens:0,output_tokens:calls.length}}
      ]};
    }};
  }
  t.mock.method(Codex.prototype,"startThread",options=>worker(null,options));
  t.mock.method(Codex.prototype,"resumeThread",worker);
  const ledger:Ledger={};
  const hooks={signal:new AbortController().signal,readOnly:false,save(){},history:()=>"",event(){}};
  assert.equal(await engine.run(state,ledger,"inspect",hooks),"1 Report\ninspect");
  for (const flags of [{planning:true},{readOnly:true}]) {
    assert.match(await engine.run(state,ledger,"write",{...hooks,...flags}),/Only read-only/);
  }
  const task="Make changes\n  keep whitespace  ";
  assert.equal(await engine.run(state,ledger,task,hooks),"4 Report\n"+task);
  assert.deepEqual(calls,[[null,"read-only",false,"inspect"],["same-worker","workspace-write",false,task]]);
  assert.equal(state.directorTokens,40);
  assert.equal(state.executorTokens,24);
  await assert.rejects(engine.run(state,ledger,"loop",hooks),/round limit/);
  assert.equal(calls.length,12);
});

test("cancelling during an assignment closes the Director and interrupts the Executor", {timeout:5000}, async t=>{
  const dir=mkdtempSync(join(tmpdir(),"relay-delegate-"));
  const file=join(dir,"server.mjs");
  writeFileSync(file,server);
  const state=defaults();
  const engine=new Director(file,dir,state);
  t.after(async()=>{ await engine.close(); rmSync(dir,{recursive:true,force:true}); });
  const control=new AbortController();
  t.mock.method(Codex.prototype,"startThread",()=>({
    async runStreamed(_prompt:string, {signal}:{signal:AbortSignal}) {
      control.abort();
      signal.throwIfAborted();
    }
  }));
  await assert.rejects(engine.run(state,{},"inspect",{
    signal:control.signal,readOnly:true,save(){},history:()=>"",event(){}
  }),{name:"AbortError"});
  assert.equal(control.signal.aborted,true);
});
