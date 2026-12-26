import test from "node:test";
import assert from "node:assert/strict";
import { planDepth, expandDirect } from "../src/goals/plan-depth.ts";
import { expandVerdict, factBook } from "../src/goals/observed-facts.ts";
import { checkData } from "../src/goals/data-checks.ts";
import type { Goal } from "../src/goals/goal.ts";
import { enabled } from "../src/goals/optimizations.ts";

const original = "Record the item name.";
const direct = {direct:original, kind:"required", feature:true, subject:"Record", action:"include", object:"name",
  checks:["Name present", "Name matches source"], surface:"structure", inspect:"Compare with the list",
  evidence:"Complete record", fault:"Incorrect name"};
test("planning and evidence switches are independent and risk always wins", t => {
  const prior = {...process.env};
  t.after(()=>{process.env=prior});
  process.env.RELAY_GUIDANCE="progressive";
  const goal = {objective:original,step:0,references:[],autonomous:{revisions:[]},
    specification:{files:[],indexDigest:"source"}} as unknown as Goal;
  const rows = [{source:"P",quote:original}];
  for (const mode of ["reference","planning","evidence","both"]) {
    process.env.RELAY_OPTIMIZATIONS=mode;
    assert.equal(enabled("evidence"),["evidence","both"].includes(mode));
    assert.equal(planDepth(goal,rows,[],false),["planning","both"].includes(mode) ? "compact":"extended");
  }
  assert.equal(planDepth(goal,rows,["verification"],false),"standard");
  for (const topics of [["logic"],["relationships"],["authority"],["all"],undefined])
    assert.equal(planDepth(goal,rows,topics,false),"extended");
  assert.equal(planDepth(goal,rows,[],true),"extended");
  assert.equal(planDepth({...goal,objective:"Delete all records."},rows,[],false),"extended");
  assert.equal(planDepth({...goal,references:["input"]},rows,[],false),"extended");
  assert.equal(planDepth({...goal,step:1},rows,[],false),"extended");
});

test("direct expansion keeps source, separate tests and fault, and never strips a qualification", () => {
  const row=expandDirect(original,direct);
  assert.equal(row.quote,original);
  assert.equal(row.source,"P");
  assert.equal(row.kind,"required");
  assert.deepEqual(row.parts,[{quote:original,level:"F2",method:"structure",checks:direct.checks,
    strategy:{kind:"structural",depth:1,surfaces:["structure"],scenarios:[direct.inspect],evidence:[direct.evidence],
      fault:direct.fault,views:[],environments:[],rubric:[]}}]);
  const full = {quote:original,condition:"only when ready",links:[1]};
  assert.equal(expandDirect(original,full),full);
  for(const changed of [{direct:"Invented"},{exception:"unless hidden"},{fault:""},{kind:"optional"},{checks:[]}])
    assert.throws(()=>expandDirect(original,{...direct,...changed}));
});

test("facts are shared within a review, not across revisions, methods or decisions", () => {
  const facts = factBook();
  const a=facts("é\r\n\n");
  assert.equal(a.bytes,5);
  assert.equal(a.lines,2);
  assert.equal(facts("").lines,0);
  assert.equal(a.compare("contains","é"),true);
  assert.equal(a.compare("exact","é"),false);
  assert.equal(a.compare("excludes","é"),false);
  assert.equal(a,facts("é\r\n\n"));
  assert.notEqual(a,facts("é\r\n"));
  assert.notEqual(a,factBook()("é\r\n\n"));
  const v=facts('[{"id":2},{"id":1}]');
  assert.equal(v.json(),v.json());
  assert.equal(checkData(v.json(),{field:"id",each:true,test:{op:"unique"}}),true);
  assert.equal(checkData(v.json(),{field:"id",each:true,test:{op:"ascending"}}),false);
  assert.throws(()=>facts('{"a":1,"a":2}').json());
  assert.equal(facts("a,b\n1,2").csv(),facts("a,b\n1,2").csv());
});

test("compact verdicts bind every citation to its own witnessed output", () => {
  const row={confirmed:"met_relevant_adequate_complete", id:0, basis:"primary", citations:{allFrom:1},
    facts:[1], observed:"All the requested values are present", reason:"Full read"};
  const data = (depth=1,key=1)=>JSON.stringify({target:{test:{depth,required:["one","two"]}},output:{[key]:"full data"}});
  const expanded=expandVerdict(row,data());
  assert.deepEqual(expanded.citations,[1,1]);
  assert.throws(()=>expandVerdict(row,data(3)));
  assert.throws(()=>expandVerdict(row,data(1,2)));
  for(const error of [{missing:"not tested"},{outcome:"violation"},{facts:[]},{basis:"neither"},{confirmed:"maybe"}])
    assert.throws(()=>expandVerdict({...row,...error},data()));
  const conflict={id:0,outcome:"conflict",reason:"Contrary evidence"};
  assert.equal(expandVerdict(conflict),conflict);
});

test("multi-line discovery requests a single line without changing the shared schema", async t => {
  const { discoverySchema } = await import("../src/goals/inspection.ts");
  const prior = {...process.env};
  t.after(() => {process.env=prior});
  process.env.RELAY_OPTIMIZATIONS="both";
  const quote = (text:string) => discoverySchema([{text}]).properties.findings.items.properties.quote;
  const single = quote("one line\n");
  const multiple = quote("first\nsecond");
  assert.ok("pattern" in multiple && typeof multiple.pattern === "string");
  const pattern = new RegExp(multiple.pattern);
  assert.ok(pattern.test("first"));
  assert.ok(!pattern.test("first\r\nsecond"));
  assert.ok(!("pattern" in single));
  process.env.RELAY_OPTIMIZATIONS="reference";
  assert.equal(quote("first\nsecond"),single);
});

test("linked structural proposals preserve scope evidence, source excerpts and checks",()=>{
 const old=process.env.RELAY_LINKED_PLAN;
 process.env.RELAY_LINKED_PLAN="1";
 try{
  const links=[{relation:"applies_to",target:1,scope:"document",basis:"explicit",applies:"always",evidence:original}];
  const proposal={...direct,links,categories:["document"],views:["semantic"],text:"A specified property",partQuote:original.slice(0,6)};
  const expanded=expandDirect(original,proposal);
  assert.deepEqual(expanded.links,links);
  assert.equal(expanded.text,proposal.text);
  assert.deepEqual(expanded.categories,proposal.categories);
  assert.deepEqual((expanded.parts as {strategy:{views:string[]}}[])[0].strategy.views,proposal.views);
  assert.equal(expanded.quote,original);
  assert.equal((expanded.parts as {quote:string}[])[0].quote,proposal.partQuote);
  for(const changed of [{partQuote:"invented"}, {condition:"when ready"},{text:""},{links:null},{kind:"optional"}])
    assert.throws(()=>expandDirect(original,{...proposal,...changed}));
  process.env.RELAY_LINKED_PLAN="0";
  assert.throws(()=>expandDirect(original,proposal));
 }finally{
  if(old===undefined)delete process.env.RELAY_LINKED_PLAN;else process.env.RELAY_LINKED_PLAN=old;
 }
});

test("history confirmations keep every citation and refuse missing or competing evidence", async()=>{
  const {historyEligible,historyGuide}=await import("../src/goals/observed-facts.ts");
  const {jointInspection}=await import("../src/goals/joint-inspection.ts");
  const input={recentTools:["prior result"],target:{test:{depth:2,required:["name","content"]}},output:{1:"ok"}};
  const data=JSON.stringify(input);
  const row={confirmed:"met_relevant_adequate_complete",id:0,basis:"primary",citations:[1,1],
    facts:[1],observed:"Both properties present",reason:"Full read"};
  assert.equal(historyEligible(data),true);
  assert.equal(expandVerdict(row,data).outcome,"met");
  for(const patch of [{basis:"both"},{citations:{allFrom:1}},{citations:[1]},{concern:"conflict"}])
    assert.throws(()=>expandVerdict({...row,...patch},data));
  for(const patch of [{alternative:{}},{gaps:["missing"]},{target:{...input.target,priorFailure:"bad"}},{target:{test:{...input.target.test,depth:3}}}]){
    const changed=JSON.stringify({...input,...patch});
    assert.equal(historyEligible(changed),false);
    assert.throws(()=>expandVerdict(row,changed));
  }
  const joint=jointInspection(async p=>({response:p,tokens:1}),"discovery",{});
  const schema={properties:{reviews:{items:{anyOf:[{}]}}}};
  assert.equal((await joint.evidence(historyGuide,new AbortController().signal,schema)).response,historyGuide);
});
