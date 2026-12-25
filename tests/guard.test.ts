import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {guard} from "../src/runtime/guard.ts";
const signal=new AbortController().signal;
function setup(t:{after:(f:()=>void)=>void}){
  const dir=mkdtempSync(join(tmpdir(),"relay-guard-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test("commits before cancellation survive handoff, restart and missing external evidence",async t=>{
  const dir=setup(t);
  const calls:number[][]=[];
  const committed=new Set<number>();
  const controller=new AbortController();
  const op={
    reconcile:(ids:number[])=>ids.map(id=>committed.has(id)?"confirmed" as const:"absent" as const),
    async launch(ids:number[],s:AbortSignal){
      calls.push(ids);
      committed.add(ids[0]);
      controller.abort();
      s.throwIfAborted();
      return "ok";
    }
  };
  await assert.rejects(guard(dir,"codex","a",op).execute([1,2],controller.signal),/abort/i);
  committed.clear();
  const resumed=guard(dir,"agents","a",op);
  await assert.rejects(resumed.execute([1,2],signal),/1=confirmed/);
  await assert.rejects(resumed.execute([2,2],signal),/repeated/);
  assert.equal(await resumed.execute([2],signal),"ok");
  await assert.rejects(guard(dir,"codex","b",op).execute([2],signal),/confirmed/);
  assert.deepEqual(calls,[[1,2],[2]]);
  assert.match(readFileSync(join(dir,"operations.jsonl"),"utf8"),/interrupted/);
});

test("unknown effects, external commits and concurrent attempts cannot launch",async t=>{
  const dir=setup(t);
  const {promise,resolve}=Promise.withResolvers<string>();
  let launches=0;
  const op={
    reconcile:(ids:number[])=>ids.map(id=>id===1?"unknown" as const:id===2?"confirmed" as const:"absent" as const),
    async launch(){launches++;return promise;}
  };
  const a=guard(dir,"agents","one",op);
  await assert.rejects(a.execute([1],signal),/unknown/);
  await assert.rejects(a.execute([2],signal),/confirmed/);
  const pending=a.execute([3],signal);
  await assert.rejects(guard(dir,"codex","two",op).execute([3],signal),/concurrent/);
  resolve("finished");await pending;
  assert.equal(launches,1);
  writeFileSync(join(dir,"operations.jsonl"),"{");
  await assert.rejects(a.execute([4],signal),SyntaxError);
  assert.equal(launches,1);
});

import {agentsAdapter} from "../src/execution/agents.ts";
import type {Model} from "@openai/agents";

test("scripted Agents duplicate request reaches guard without invoking its executor",async t=>{
  const dir=setup(t);
  let called=false,step=0;
  const batch=guard(dir,"agents","test",{
    reconcile:ids=>ids.map(id=>id===2?"confirmed":"absent"),
    async launch(){called=true;return "Exit 0\n";}
  });
  const model:Model={
    async getResponse(){throw Error("unexpected non-streaming request");},
    async *getStreamedResponse(){
      yield {type:"response_done",response:{id:"r"+step,usage:{inputTokens:1,outputTokens:1,totalTokens:2},
        output:step++===0?[{type:"function_call",id:"a",callId:"a",name:"relay_batch",status:"completed",arguments:'{"ids":[2,3,4]}'}]:
          [{type:"message",role:"assistant",status:"completed",content:[{type:"output_text",text:"finished"}]}]}};
    }
  };
  const events=await Array.fromAsync(agentsAdapter("test",model).run({
    prompt:"test",instructions:"",sandbox:"read-only",history:[],
    guard:{key:"test",guide:()=>"",call:(_,args,s)=>batch.execute(args.ids,s)}
  },signal));
  assert.match(JSON.stringify(events),/2=confirmed/);
  assert.equal(called,false);
});

import {goalTurn} from "../src/goals/goal-turn.ts";

test("Codex tool RPC rejects a duplicate before launch even when server and client request IDs overlap",async t=>{
  const dir=setup(t),cli=join(dir,"fixture.cjs");
  writeFileSync(cli,`
    const send=message=>console.log(JSON.stringify(message));
    require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
      const {id,method,result,params}=JSON.parse(line);
      if(method==="initialize")send({id,result:{}});
      if(method==="thread/start"){
        if(!params.dynamicTools.some(t=>t.name==="relay_batch"))process.exit(1);
        send({id,result:{thread:{id:"thread"}}});
      }
      if(method==="turn/start"){
        send({id,result:{turn:{id:"turn"}}});
        send({id:1,method:"item/tool/call",params:{threadId:"thread",tool:"relay_batch",arguments:{ids:[2,3]}}});
      }
      if(!method&&result){
        if(result.success||!result.contentItems[0].text.includes("2=confirmed"))process.exit(1);
        send({method:"turn/completed",params:{threadId:"thread",turn:{status:"completed"}}});
      }
    });
  `);
  let launched=false;
  const batch=guard(dir,"codex","test",{
    reconcile:ids=>ids.map(id=>id===2?"confirmed":"absent"),
    async launch(){launched=true;return "success";}
  });
  await goalTurn(cli,null,{sandboxMode:"read-only"},undefined,[],signal,{
    protected:true,guard:{key:"test",guide:()=>"",call:(_,args,s)=>batch.execute(args.ids,s)},
    chat:[],pending:[],draft:"",notice:""
  },()=>{},()=>{});
  assert.equal(launched,false);
  assert.match(readFileSync(join(dir,"operations.jsonl"),"utf8"),/blocked/);
});
