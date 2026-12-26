import test from "node:test";
import assert from "node:assert/strict";
import {compactionResult, pressureWatch, recoveryInput} from "../src/codex/pressure.ts";

test("measure usable headroom after compaction, including growing summaries",()=>{
  assert.equal(compactionResult(26160,{used:37327,limit:24700}).fresh,true);
  assert.equal(compactionResult(26160,{used:37327,limit:24700}).freed,-11167);
  assert.equal(compactionResult(44000,{used:29000,limit:60800}).fresh,false);
  assert.equal(compactionResult(44000,undefined).fresh,false);
});

const read={type:"commandExecution",command:"cat activity.txt",aggregatedOutput:"start",exitCode:0};
test("recover on the same observations across ineffective native compactions",()=>{
  const watch=pressureWatch();
  watch.usage(44184,38000);
  for(const restart of [false,true]){
    watch.item(read,true);
    watch.item({...read,command:"cat result.txt",exitCode:1},true);
    assert.equal(watch.item({type:"contextCompaction"},true),restart);
  }
});
test("no automatic retry during active work, normal repetition, edits or changing observations",()=>{
  for(const change of ["busy","test","write","different","headroom"]){
    const watch=pressureWatch();
    watch.usage(27000,24700);
    watch.item(read,true);
    watch.item({type:"contextCompaction"},true);
    if(change==="headroom")watch.usage(3000,24700);
    if(change==="test")watch.item({...read,command:"npm test"},true);
    if(change==="write")watch.item({type:"fileChange"},true);
    watch.item({...read,aggregatedOutput:change==="different"?"pass":"start"},true);
    if(change==="busy")watch.item({...read,id:"busy"},false);
    assert.equal(watch.item({type:"contextCompaction"},true),false,change);
  }
});
test("fresh Codex input retains corrections and current assignment without old archive or duplicates",()=>{
  const input=[{type:"text" as const,text:"Active assignment"},{type:"text" as const,text:"Active assignment"}];
  const next=recoveryInput(input,[{who:"You",text:"A".repeat(48000),time:1},{who:"You",text:"Correction: use blue",time:2}]);
  assert.ok(JSON.stringify(next).length<4000);
  assert.match(JSON.stringify(next),/Correction: use blue/);
  assert.equal(JSON.stringify(next).match(/Active assignment/g)?.length,1);
  assert.equal(input.length,2);
});

test("native recovery waits for the interrupted turn to finish and leaves the goal signal live",async t=>{
  const {mkdtempSync,writeFileSync,rmSync}=await import("node:fs");
  const {tmpdir}=await import("node:os");
  const {join}=await import("node:path");
  const {goalTurn}=await import("../src/goals/goal-turn.ts");
  const {ContextStall}=await import("../src/codex/pressure.ts");
  const home=mkdtempSync(join(tmpdir(),"relay-pressure-"));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const cli=join(home,"events.mjs");
  writeFileSync(cli,`
    import {createInterface} from "node:readline";
    const emit=o=>console.log(JSON.stringify(o));
    const event=(method,params)=>emit({method,params:{threadId:"parent",...params}});
    for await(const line of createInterface({input:process.stdin})){
      const {id,method}=JSON.parse(line);
      if(id===1)emit({id,result:{}});
      if(id===2)emit({id,result:{thread:{id:"parent"}}});
      if(id===3){
        emit({id,result:{turn:{id:"active"}}});
        event("thread/tokenUsage/updated",{tokenUsage:{last:{totalTokens:27000},modelContextWindow:24700}});
        for(let i=0;i<2;i++){
          event("item/completed",{item:${JSON.stringify(read)}});
          event("item/completed",{item:{type:"contextCompaction"}});
        }
      }
      if(method==="turn/interrupt")event("turn/completed",{turn:{status:"interrupted"}});
    }
  `);
  const signal=AbortSignal.timeout(3000);
  await assert.rejects(goalTurn(cli,"parent",{},undefined,[],signal,
    {pending:[],draft:"",chat:[],notice:""},()=>{},()=>{},undefined,"shared",undefined,()=>""),
    ContextStall);
  assert.equal(signal.aborted,false);
});

test("native compaction restores each private check once without consuming user messages",async t=>{
  const {mkdtempSync,writeFileSync,rmSync}=await import("node:fs");
  const {tmpdir}=await import("node:os");
  const {join}=await import("node:path");
  const {goalTurn}=await import("../src/goals/goal-turn.ts");
  const home=mkdtempSync(join(tmpdir(),"relay-check-"));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const cli=join(home,"events.mjs");
  writeFileSync(cli,`
    import {createInterface} from "node:readline";
    const emit=o=>console.log(JSON.stringify(o));
    const event=(method,params)=>emit({method,params:{threadId:"worker",...params}});
    for await(const line of createInterface({input:process.stdin})){
      const {id,method,params}=JSON.parse(line);
      if(id===1)emit({id,result:{}});
      if(id===2)emit({id,result:{thread:{id:"worker"}}});
      if(id===3){
        emit({id,result:{turn:{id:"active"}}});
        event("item/completed",{item:{type:"contextCompaction"}});
        event("thread/compacted",{});
      }
      if(method==="turn/steer"){
        emit({id,result:{}});
        event("item/completed",{item:{type:"agentMessage",text:params.input[0].text}});
        event("turn/completed",{turn:{status:"completed"}});
      }
    }
  `);
  const result=await goalTurn(cli,null,{},undefined,[],AbortSignal.timeout(3000),
    {workerChecks:[{tool:"node test.js",exact:true,exit:0,wallMs:12034}],pending:[],draft:"",chat:[],notice:""},
    ()=>{},()=>{},undefined,"isolated",home);
  assert.match(result.response,/node test.js.*12034/);
  assert.equal(result.included,0);
  assert.deepEqual(result.unsent,[]);
});
