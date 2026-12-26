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

test("quoted batch excerpts are exact after removing only added delimiters",async()=>{
  const {policy}=await import("../src/goals/contracts.ts");
  const objective="Collect pages 1 through 12 in order with node collect N, skipping existing receipts in receipts.jsonl.";
  const g:Goal={objective,references:[],step:0,status:"paused",reviewDiagnostics:[]};
  preserve(g);
  g.specification!.protocol=policy(objective);
  const quotes=["Collect pages 1 through 12 in order","with node collect N","skipping existing receipts in receipts.jsonl"];
  const proposal={...review,requirements:quotes.map(text=>({...item(text),quote:JSON.stringify(text)}))};
  assert.ok(await briefReview(g,async()=>proposal));
  assert.deepEqual(g.specification!.requirements?.map(r=>r.quote),quotes);
  assert.ok(g.specification!.requirements?.every(r=>r.match==="exact"));
  assert.equal(proposal.requirements[0].quote,JSON.stringify(quotes[0]));
  assert.deepEqual(g.reviewDiagnostics,["brief:normalized-quotes","brief:accepted"]);
});

test("literal quotes survive and altered source wording is never repaired by guessing",async()=>{
  const {sourceExcerpt}=await import("../src/goals/review-error.ts");
  assert.equal(sourceExcerpt('"OK"','Write "OK" to stdout.'),'"OK"');
  assert.equal(sourceExcerpt('“page 10”',"Collect page 10"),"page 10");
  assert.equal(sourceExcerpt('"page 11"',"Collect page 10"),'"page 11"');
  const g=task();
  g.reviewDiagnostics=[];
  assert.equal(await briefReview(g,async()=>({...review,requirements:[item('"Save the file."'),item('"Set owner to violet."')]})),false);
  assert.equal(g.specification!.requirements,undefined);
  assert.equal(g.reviewDiagnostics.at(-1),"brief:source-mismatch");
});

test("malformed review JSON reports a recoverable error without exposing the response", async () => {
  const { parseReview, ReviewValidationError } = await import("../src/goals/review-error.ts");
  for (const raw of ["{private", "null", "[]", "false"]) {
    assert.throws(() => parseReview(raw), (error) =>
      error instanceof ReviewValidationError && !error.message.includes("private"));
  }
  assert.deepEqual(parseReview('{"requirements":[]}'), { requirements: [] });
});

test("repair a mismatched citation once before escalating to full review", async () => {
  const g = task();
  let calls = 0;
  assert.ok(await briefReview(g, async prompt => {
    if (++calls === 1) return { ...review, requirements: [item("Save file."), review.requirements[1]] };
    assert.match(prompt, /citation did not match/);
    return review;
  }));
  assert.equal(calls, 2);
  assert.equal(g.specification!.requirements?.[0].quote, "Save the file.");
});

test("the local batch verdict is limited to the agreed literal criteria", async () => {
  const { localBatchClaim } = await import("../src/goals/ledger-facts.ts");
  const {policy} = await import("../src/goals/contracts.ts");
  const g=task(), s=g.specification!;
  const request="Process orders 4 to 7 in order with python3 work.py N, skipping existing receipts in saved.jsonl.";
  s.protocol=policy(request);
  s.brief=true;
  assert.ok(localBatchClaim(s,"with python3 work.py N"));
  assert.equal(localBatchClaim(s,"check the totals"),false);
  s.protocol=policy(request+" Check the totals.");
  assert.equal(localBatchClaim(s,"with python3 work.py N"),false);
  s.protocol=policy(request);
  s.clarifications=["Reverse the order."];
  assert.equal(localBatchClaim(s,"in order"),false);
});

test("stored run descriptions cannot certify a batch without current journal evidence", async () => {
  const {fromJournal, journalRuns} = await import("../src/goals/ledger-facts.ts");
  const s = task().specification!;
  const runs = journalRuns([{id:1,state:"completed",exit:0}]);
  const spec = {...s,inspection:{batchRuns:runs}} as typeof s;
  assert.equal(fromJournal(spec),true);
  assert.equal(fromJournal(structuredClone(spec)),false);
});

test("the brief and final audits agree on separated batch citations", async () => {
  const {policy}=await import("../src/goals/contracts.ts");
  const {passageAudit}=await import("../src/goals/specification.ts");
  const objective="Collect pages 1 through 12 in order with node collect N, skipping existing receipts in receipts.jsonl.";
  const g:Goal={objective,references:[],step:0,status:"paused"};
  preserve(g);
  g.specification!.protocol=policy(objective);
  const quotes=["Collect pages 1 through 12","in order","with node collect N","skipping existing receipts in receipts.jsonl"];
  assert.ok(await briefReview(g,async()=>({...review,requirements:quotes.map(q=>item(q))})));
  assert.deepEqual(passageAudit(g,[]).gaps,[]);
  assert.deepEqual(g.specification!.requirements?.map(r=>r.quote),quotes);
});

test("nontrivial wording gaps return to the SDK before execution",async()=>{
  const {policy}=await import("../src/goals/contracts.ts");
  for (const [objective,quotes] of [
    ["Save the file, never include emails.",["Save the file"]],
    ["Use Python 3.12.",["Use Python 3","12."]],
    ["Save to config.json.",["Save to config","json."]],
    ["Set temperature to -5.",["Set temperature to","5."]],
    ["Return exactly OK.",["Return exactly OK"]],
    ["Run npm test -- --watch",["Run npm test","watch"]],
    ["Keep `red, blue` unchanged.",["Keep `red","blue` unchanged."]],
  ] as const) {
    const g:Goal={objective,references:[],step:0,status:"paused",reviewDiagnostics:[]};
    preserve(g);
    g.specification!.protocol=policy(objective);
    assert.equal(await briefReview(g,async()=>({...review,requirements:quotes.map(q=>item(q))})),false,objective);
    assert.equal(g.specification!.requirements,undefined);
    assert.match(g.reviewDiagnostics?.at(-1) ?? "",/^brief:(wording-gap|review-blocked)$/,objective);
  }
});

test("small named verification scripts are included as data in brief review",async()=>{
  const files=["check-a.cjs","check-b.cjs"].map(name=>join(home,name));
  for (const file of files) writeFileSync(file,"require('assert').ok(true)");
  const objective="Verify with node check-a.cjs and node check-b.cjs.";
  const goal:Goal={objective,references:files,status:"paused",step:0};
  preserve(goal);
  assert.ok(await briefReview(goal,async prompt=>{
    assert.match(prompt,/require\('assert'\)/);
    return {...review,requirements:[item(objective)]};
  }));
  assert.equal(briefEligible({...goal,objective:"Read check-a.cjs and check-b.cjs."}),false);
});

test("adaptive local checks use the reviewed jobs as approval steps",async()=>{
  const {makePlan}=await import("../src/goals/autonomous.ts");
  const files=["test-x.js","test-y.js"].map(name=>join(home,name));
  for (const file of files) writeFileSync(file,"require('assert').ok(true)");
  const objective="Use parallel strategy. Verify with node test-x.js and node test-y.js.";
  const role={model:"demo",modelReasoningEffort:"medium"} as const;
  const goal:Goal={objective,references:files,status:"paused",step:0,autonomous:{revisions:[]},
    adaptive:{planner:role,builder:role,plannerTokens:0,builderTokens:0,planningMs:0,executionMs:0,calls:0,overlapMs:0}};
  preserve(goal);
  const jobs=["x","y"].map(key=>({files:[key+".js"],brief:"Implement and check "+key,after:[]}));
  const thread={async runStreamed(input:{text:string}[],{outputSchema}:any){
    if(outputSchema.properties.complex)assert.match(input[0].text,/pair uses a planner and a builder/);
    assert.ok(!outputSchema.properties.steps);
    const reply=outputSchema.properties.complex ? {...review,requirements:[item(objective)]} :
      {understanding:objective,needs:[],permissionGap:"",stepTargets:[[1],[1]],schedule:{strategy:"parallel",reason:"Independent",jobs}};
    return {events:[{type:"item.completed",item:{type:"agent_message",text:JSON.stringify(reply)}}]};
  }};
  const plan=await makePlan(thread as unknown as Parameters<typeof makePlan>[0],goal,"workspace",undefined,undefined,true);
  assert.deepEqual(plan.steps.slice(0,2),jobs.map(j=>j.brief));
  assert.deepEqual(plan.schedule?.jobs[2].after,[1,2]);
  assert.deepEqual(plan.schedule?.jobs[2].files,[]);
  assert.deepEqual(plan.stepRoots?.[2],["R001"]);
  assert.equal(plan.schedule?.depth,"short");
});

test("whole-request citations keep file scope separate when all duties are verbatim sentences",async()=>{
  const goal=task();
  const sentences=["Write the result.","Only edit result.js."];
  goal.objective=sentences.join(" ");
  preserve(goal);
  const requirements=sentences.map(text=>({...item(text),quote:goal.objective}));
  assert.ok(await briefReview(goal,async()=>({...review,requirements})));
  assert.deepEqual(goal.specification!.requirements!.map(r=>r.quote),sentences);
});
