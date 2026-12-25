import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Goal } from "../src/goals/goal.ts";
const home = mkdtempSync(join(tmpdir(), "relay-brief-"));
process.env.CODEX_HOME = home;
test.after(() => rmSync(home, { recursive: true, force: true }));
const { preserve } = await import("../src/goals/specification.ts");
const { briefReview, briefEligible } = await import("../src/goals/brief-review.ts");
const { checkpoint, goalTitle, handoff } = await import("../src/goals/goal.ts");
function task() {
  const goal:Goal={objective:"Save the file. Set owner to amber.",references:[],status:"paused",step:0};
  preserve(goal);
  return goal;
}
function item(text:string,source="P",previous="") {
  return {text,quote:text,source,previous,kind:"required"};
}
const review={complex:false,allowed:"Save with the requested owner",forbidden:"Skip saving",
  requirements:[item("Save the file."),item("Set owner to amber.")]};
test("short review and correction keep unaffected items and stable IDs",async()=>{
  const goal=task();
  assert.ok(await briefReview(goal,async()=>review));
  const spec=goal.specification!;
  spec.clarifications=["Set owner to violet."];
  assert.ok(await briefReview(goal,async()=>({...review,replacements:{R001:"",R002:"Set owner to violet."},additions:[]})));
  assert.deepEqual(spec.requirements!.map(r=>[r.id,r.text]),[["R001","Save the file."],["R002","Set owner to violet."]]);
  assert.doesNotMatch(goalTitle(goal),/amber/);
});
test("complex work and invalid sources fall back without mutating saved state",async()=>{
  const goal=task();
  const original=structuredClone(goal);
  assert.equal(await briefReview(goal,async()=>({...review,complex:true})),false);
  assert.equal(await briefReview(goal,async()=>({...review,requirements:[item("Invented quote")]})),false);
  assert.equal(await briefReview(goal,async()=>({...review,requirements:[item("Save the file.")]})),false);
  assert.deepEqual(goal,original);
  assert.equal(briefEligible({...goal,objective:"Deploy to production"}),false);
});
test("only completed checkpoints carry the full reply separately from next",()=>{
  const answer="ok ".repeat(310)+"CLOSED";
  const note={status:"done",current:"Finished",verified:"checked",decisions:"",remaining:"",next:"",finalAnswer:answer};
  const done=checkpoint(task(),JSON.stringify(note));
  assert.equal(done.finalAnswer,answer);
  assert.equal(done.note!.next,"");
  assert.equal(checkpoint(done,JSON.stringify({...note,status:"blocked"})).finalAnswer,undefined);
});
test("one correction can replace two references to the same value and add a field",async()=>{
  const goal=task();
  assert.ok(await briefReview(goal,async()=>({...review,requirements:[
    ...review.requirements,item("amber"),
  ]})));
  const spec=goal.specification!;
  const quote='Correction: set owner to "violet" and add a review field.';
  spec.clarifications=[quote];
  assert.ok(await briefReview(goal,async(_,schema)=>{
    assert.ok(!JSON.stringify(schema).includes("violet"));
    return {...review,replacements:{R001:"Save the file.",R002:"Set owner to violet.",R003:"Use violet."},
      additions:[{text:"Add a review field.",kind:"required"}]};
  }));
  assert.equal(spec.requirements![0].source,"P");
  assert.deepEqual(spec.requirements!.map(r=>r.text),["Save the file.","Set owner to violet.","Use violet.","Add a review field."]);
});
test("handoff includes the entire saved list even if the workspace file changes",async()=>{
  const path=join(home,"pages.txt");
  writeFileSync(path,"1\n2\n3\n4\n");
  const goal:Goal={objective:"Process pages.txt in order.",references:[path],status:"paused",step:0};
  preserve(goal);
  assert.ok(await briefReview(goal,async()=>({...review,requirements:[item(goal.objective)]})));
  writeFileSync(path,"1\n2\n");
  const input=handoff(goal)[0];
  assert.ok(input.type==="text" && input.text.includes('4 entries): ["1","2","3","4"]'));
});

import type { Model } from "@openai/agents";
test("Agents can finish a dozen separate calls before a default goal checkpoint",async()=>{
  const {agentsAdapter}=await import("../src/execution/agents.ts");
  const {defaultGoalSchema}=await import("../src/goals/goal.ts");
  let calls=0;
  const model:Model={
    async getResponse(){throw Error("unexpected non-streaming request");},
    async *getStreamedResponse(){
      const id="call"+calls;
      yield {type:"response_done",response:{id,usage:{inputTokens:1,outputTokens:1,totalTokens:2},
        output:calls<12?[{type:"function_call",id,callId:id,name:"relay_batch",status:"completed",arguments:'{"ids":[1]}'}]:
          [{type:"message",role:"assistant",status:"completed",content:[{type:"output_text",text:'{"finalAnswer":"finished"}'}]}]}};
    }
  };
  await Array.fromAsync(agentsAdapter("test",model).run({
    prompt:"test",instructions:"",sandbox:"read-only",history:[],schema:defaultGoalSchema,
    guard:{key:"test",guide:()=>"",call:async()=>{calls++;return "ok";}}
  },new AbortController().signal));
  assert.equal(calls,12);
});

test("partial receipt claims are retried once and duplicate claims are blocked",async()=>{
  const {checkReceipts}=await import("../src/goals/receipt-check.ts");
  const path=join(home,"items.txt");
  writeFileSync(path,"1\n2\n3\n");
  const g:Goal={objective:"Process each item in items.txt using receipts.jsonl to avoid duplicates.",references:[path],status:"done",step:1,finalAnswer:"complete",note:{current:"done",verified:"claimed",remaining:"",decisions:"",next:""}};
  preserve(g);
  assert.ok(await briefReview(g,async()=>({...review,requirements:[item(g.objective)]})));
  const attempt=(ids:number[])=>{
    writeFileSync(join(home,"receipts.jsonl"),ids.map(item=>JSON.stringify({item})).join("\n"));
    g.status="done";
    checkReceipts(g,home);
    return g.status;
  };
  assert.equal(attempt([1,2]),"continue");
  assert.equal(g.finalAnswer,undefined);
  assert.match(g.note!.remaining,/3/);
  assert.equal(attempt([1,2]),"blocked");
  assert.equal(attempt([1,1,2,3]),"blocked");
  assert.equal(attempt([1,2,3]),"done");
});
