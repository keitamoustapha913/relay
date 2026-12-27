import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, writeFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Goal } from "../src/goals/goal.ts";
import type { Evidence } from "../src/goals/evidence.ts";
import type { Check } from "../src/goals/verification.ts";
const root = mkdtempSync(join(tmpdir(), "relay-result-"));
const cwd = process.cwd();
process.env.CODEX_HOME = join(root, ".home");
process.env.XDG_STATE_HOME = join(root, ".state");
process.chdir(root);
test.after(() => {
  process.chdir(cwd);
  rmSync(root, { recursive: true, force: true });
});
const { toolEvidence, commandResult } = await import("../src/goals/evidence.ts");
const { nameResult, resolve, collectComparisons, comparison } = await import("../src/goals/receipts.ts");
const { eventId } = await import("../src/goals/witness.ts");
const { preserve, sourcePath } = await import("../src/goals/specification.ts");
const { workReport } = await import("../src/goals/work-report.ts");
const { evidenceMode } = await import("../src/goals/evidence-mode.ts");
function command(output = "", exitCode = 0, n = 2) {
  const t = toolEvidence(
    { type: "commandExecution", command: "node verify.cjs", cwd: root, exitCode, aggregatedOutput: output },
    "workspace-write",
  )!;
  nameResult(t, n);
  return t;
}
test("a silent status has a unique event and cannot establish an exclusion", () => {
  const a = command(),
    b = command();
  assert.equal(commandResult(a)?.exit, 0);
  assert.equal(commandResult(a)?.output, "");
  assert.ok(a.ineligibleForExclusion);
  assert.equal(resolve("@E2", [a]), evidenceMode("ax") ? a : undefined);
  if (evidenceMode("ax")) assert.notEqual(eventId(a), eventId(b));
  assert.equal(resolve("@E1", [a]), undefined);
  assert.equal(resolve("@E2", [a, b]), undefined);
  assert.equal(resolve("@method", [a, b], "node verify.cjs"), undefined);
  assert.equal(resolve("@E2", [a, command("", 1, 3)]), undefined);
  assert.equal(resolve("@E2", [command("", 2)]), undefined);
  assert.equal(resolve("@E2", [command("x".repeat(1601))]), undefined);
  assert.equal(resolve("@E2", [structuredClone(a)]), undefined);
  a.text = "replaced output";
  assert.equal(eventId(a), undefined);
  assert.equal(resolve("@E2", [a]), undefined);
});
test("dynamic and MCP tools receive references but copies cannot create proof", () => {
  for (const type of ["dynamicToolCall", "mcpToolCall"]) {
    const t = toolEvidence({
      type,
      tool: "measure",
      status: "completed",
      contentItems: [{ text: "Measured value 1234" }],
    })!;
    nameResult(t, 4);
    assert.equal(resolve("@method", [t], "measure"), evidenceMode("ax") ? t : undefined);
    assert.equal(resolve("@E4", [t]), evidenceMode("ax") ? t : undefined);
    const copy = structuredClone(t);
    nameResult(copy, 4);
    assert.equal(resolve("@E4", [copy]), undefined);
  }
});
test("only the original named workspace file can be compared, with an intact safe saved copy", () => {
  const file = join(root, "record.txt");
  writeFileSync(file, "before");
  const goal: Goal = { objective: "Edit record.txt", references: [file], step: 0, status: "continue" };
  preserve(goal);
  function collect() {
    const tools: Evidence[] = [];
    collectComparisons(goal, [{ receipt: "@F1" }, { source: "@F1" }, { receipt: "@F2" }], tools);
    return tools;
  }
  writeFileSync(file, "after");
  if (!evidenceMode("ax")) return assert.equal(collect().length, 0);
  const tools = collect();
  assert.equal(tools.length, 1);
  assert.match(tools[0].text, /before.*\n.*after/);
  assert.equal(comparison(resolve("@F1", tools)!)?.file, "record.txt");
  writeFileSync(file, "password=hidden");
  assert.equal(collect().length, 0);
  rmSync(file);
  symlinkSync("other.txt", file);
  writeFileSync("other.txt", "another file");
  assert.equal(collect().length, 0);
  const s = goal.specification!;
  writeFileSync(sourcePath(s, s.files[0]), "modified");
  assert.throws(collect, /saved copy/);
});
test("compact groups preserve separate observations and fail closed on missing or ambiguous sources", () => {
  const expand = workReport([
    { id: "a", version: 2 },
    { id: "b", version: 3 },
  ] as Check[]);
  const group = {
    artifact: "output",
    source: "node verify.cjs",
    passes: [
      { id: "a", observed: "Checked the label" },
      { id: "b", observed: "Checked the value" },
    ],
  };
  const tool = command("example data");
  if (!evidenceMode("ay")) return assert.throws(() => expand([group], [tool]));
  const results = expand([group], [tool]) as any[];
  assert.deepEqual(
    results.map((x) => [x.version, x.receipt]),
    [
      [2, "example data"],
      [3, "example data"],
    ],
  );
  assert.notEqual(results[0].observed, results[1].observed);
  if (evidenceMode("ax")) assert.equal((expand([{ ...group, source: "@E2" }], [tool]) as any[])[0].receipt, "@E2");
  for (const tools of [[], [tool, tool], [command("failed test", 1)]]) {
    const [report] = expand([group], tools) as any[];
    assert.equal(report.result, "unknown");
    assert.match(
      report.limitation,
      tools.length === 0 ? /Missing evidence/ : tools.length === 2 ? /could not link/ : /failed/,
    );
  }
  assert.throws(() => expand([{ ...group, receipt: "pretend" }], [tool]));
});

test("planning supplies small safe snapshots as original data only and refuses changed records", async () => {
  const { planningSources } = await import("../src/goals/receipts.ts");
  const file = join(root, "source.txt"),
    secret = join(root, "configuration.txt"),
    large = join(root, "large.txt");
  writeFileSync(file, "original words");
  writeFileSync(secret, "password=private_value");
  writeFileSync(large, "x".repeat(4097));
  const goal: Goal = {
    objective: "Review the files",
    references: [file, secret, large],
    status: "continue",
    step: 0,
  };
  preserve(goal);
  writeFileSync(file, "later work");
  const prompt = planningSources(goal);
  assert.match(prompt, /original words/);
  assert.doesNotMatch(prompt, /later work|private_value|x{100}/);
  const spec = goal.specification!;
  writeFileSync(sourcePath(spec, spec.files[0]), "altered");
  assert.throws(() => planningSources(goal), /changed/);
});

test("a compact pass reconstructs the ordinary claim and cannot revive rejected receipts", () => {
  if (!evidenceMode("ax") || !evidenceMode("ay")) return;
  const tool = command("example data");
  const checks = [
    { id: "A", version: 2, level: "F2" },
    { id: "B", version: 3, level: "F2", challenge: { limits: [] } },
  ] as unknown as Check[];
  const normal = { id: "A", observed: "matched" };
  const edge = {
    id: "B",
    observed: "ignored extra input",
    attempt: "supplied two arguments",
    reason: "only first appeared",
  };
  const common = { source: "@E2", artifact: "program" };
  const brief = { ...common, confirmed: [normal, edge] };
  const ordinary = {
    ...common,
    passes: [
      { ...normal, probe: null },
      {
        id: edge.id,
        observed: edge.observed,
        probe: { attempt: edge.attempt, reason: edge.reason, finding: "rule held", measurements: [] },
      },
    ],
  };
  const expand = workReport(checks, [], true);
  assert.deepEqual(expand([brief], [tool]), workReport(checks)([ordinary], [tool]));
  for (const tools of [
    [],
    [structuredClone(tool)],
    [tool, tool],
    [command("failed", 1)],
    [tool, command("different", 0, 3)],
  ]) {
    const rows = expand([brief], tools);
    assert.ok(Array.isArray(rows) && rows.every((r) => r.result === "unknown"));
  }
});

test("the small-file planning path expands on higher risk, uncertainty and retry", async (t) => {
  const old = process.env.RELAY_EFFICIENCY;
  t.after(() => {
    if (old === undefined) delete process.env.RELAY_EFFICIENCY;
    else process.env.RELAY_EFFICIENCY = old;
  });
  process.env.RELAY_EFFICIENCY = "bc";
  const { reviewGuide } = await import("../src/goals/coverage.ts");
  const file = join(root, "example.md");
  writeFileSync(file, "current");
  function guide(objective: string, topics: string[] = [], retry = false) {
    const goal: Goal = {
      objective,
      references: [file],
      step: 0,
      status: "continue",
      autonomous: { revisions: [] },
    };
    preserve(goal);
    return reviewGuide(goal, [{ text: objective, source: "P", quote: objective }], true, undefined, topics, retry);
  }
  const small = guide("Update example.md");
  assert.match(small, /Read the original saved sources/);
  assert.match(small, /Update example.md/);
  for (const full of [
    guide("Update example.md", [], true),
    guide("Update example.md", ["all"]),
    guide("Update authentication"),
  ]) {
    assert.ok(full.length > small.length);
    assert.doesNotMatch(full, /Read the original saved sources/);
  }
});

test("Agents receipt instructions and shared reports use the current turn's displayed IDs", async () => {
  const {receiptGuide} = await import("../src/goals/receipts.ts");
  const goal = {objective:"Check the output"} as Goal;
  assert.match(receiptGuide(goal,"codex"), /@E1/);
  const guide=receiptGuide(goal,"agents");
  assert.doesNotMatch(guide, /@E1|@method/);
  assert.match(guide, /ref-/);
  const result=command("example data");
  const id="ref-12345678-9ab";
  result.receiptId=id;
  assert.equal(resolve(id,[result]),result);
  assert.equal(resolve(id,[]),undefined);
  assert.equal(resolve(id,[structuredClone(result)]),undefined);
  assert.equal(resolve(id,[result, command("changed data")]),undefined);
  if(!evidenceMode("ay"))return;
  const expand=workReport([{id:"a",version:2}] as Check[]);
  const group={artifact:"output",source:id,passes:[{id:"a",observed:"Checked the label"}]};
  const [report]=expand([group],[result]) as any[];
  assert.equal(report.method,result.method);
  assert.equal(report.receipt,id);
});
test("direct evidence includes only the intact original of the same changed workspace file",async()=>{
  const {originalContext}=await import("../src/goals/receipts.ts");
  const {policy}=await import("../src/goals/contracts.ts");
  const file=join(root,"numbers.json");
  const goal:Goal={objective:"Reorder numbers.json",references:[file],step:0,status:"continue"};
  writeFileSync(file,"[9,1,1]");
  preserve(goal);
  const spec=goal.specification!;
  spec.protocol=policy(goal.objective);
  const project={root,files:new Map([["numbers.json","[1,1,9]"]]),stamps:new Map(),limited:false};
  const get=originalContext(spec);
  assert.deepEqual(get(project,"numbers.json"),{file:"numbers.json",savedAtRequest:"[9,1,1]"});
  assert.equal(get({...project,limited:true},"numbers.json"),undefined);
  assert.equal(get({...project,root:cwd},"numbers.json"),undefined);
  assert.equal(get(project,"other.json"),undefined);
  for(const text of ["[9,1,1]","secret=hidden","x".repeat(1601)])
    assert.equal(originalContext(spec)({...project,files:new Map([["numbers.json",text]])},"numbers.json"),undefined);
  writeFileSync(sourcePath(spec,spec.files[0]),"[1,1,9]");
  assert.throws(()=>originalContext(spec)(project,"numbers.json"),/saved copy/);
});

test("receipt notice distinguishes unavailable evidence without disclosing its contents",async()=>{
 const {receiptNotice}=await import("../src/goals/receipts.ts");
 const item={type:"commandExecution",status:"completed",exitCode:0,cwd:root,command:"cat test.txt",aggregatedOutput:"some output"};
 const observed=toolEvidence(item,"workspace-write")!;
 nameResult(observed,1);
 assert.equal(receiptNotice(1,item,[observed]),undefined);
 if(!evidenceMode("ax"))return;
 const hidden={...item,command:"cat .codex/private-file",aggregatedOutput:"private content"};
 assert.equal(toolEvidence(hidden),undefined);
 const message=receiptNotice(2,hidden,[observed])!;
 assert.match(message,/@E2 is unavailable/);
 assert.doesNotMatch(message,/private-file|private content|\.codex/);
 assert.equal(receiptNotice(2,{...item,exitCode:1},[]),undefined);
});

test("workspace comparison requires complete independent inventories and tracks net changes",async t=>{
 const {snapshot}=await import("../src/goals/evidence.ts");
 const {compareWorkspace,workspaceComparison}=await import("../src/goals/workspace-comparison.ts");
 const dir=mkdtempSync(join(tmpdir(),"relay-scope-"));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const file=join(dir,"input.txt");
 writeFileSync(file,"before");
 const compare=compareWorkspace(snapshot(dir))!;
 writeFileSync(file,"after");
 writeFileSync(join(dir,"extra.txt"),"extra");
 const next=snapshot(dir);
 compare(next);
 assert.deepEqual(workspaceComparison(next)?.changed,["extra.txt","input.txt"]);
 assert.equal(workspaceComparison(structuredClone(next)),undefined);
 assert.equal(compareWorkspace({...next,limited:true}),undefined);
 rmSync(file);
 const removed=snapshot(dir);
 compare(removed);
 assert.deepEqual(workspaceComparison(removed)?.changed,["extra.txt","input.txt"]);
 writeFileSync(join(dir,".env"),"sensitive");
 const hidden=snapshot(dir);
 compare(hidden);
 assert.equal(workspaceComparison(hidden),undefined);
 assert.equal(compareWorkspace(hidden),undefined);
});

test("exact output fragments link to one complete witnessed event, never a partial or competing match",t=>{
 const old=process.env.RELAY_OUTPUT_QUOTE;
 process.env.RELAY_OUTPUT_QUOTE="1";
 t.after(()=>{if(old===undefined)delete process.env.RELAY_OUTPUT_QUOTE;else process.env.RELAY_OUTPUT_QUOTE=old});
 if(!evidenceMode("ax")||!evidenceMode("ay"))return;
 const event=(n:number,command:string,aggregatedOutput:string)=>{
  const item=toolEvidence({type:"commandExecution",cwd:root,command,aggregatedOutput,status:"completed",exitCode:0},"workspace-write")!;
  nameResult(item,n);
  return item;
 };
 const run=event(5,"node test.js","12 examples passed\n1 error found");
 const other=event(7,"cat file.txt","file contents");
 const expand=workReport([{id:"a",version:2} as Check]);
 const get=(source:string,tools:Evidence[])=>{
  const result=expand([{artifact:"main.js",source,passes:[{id:"a",observed:"examples checked"}]}],tools);
  assert.ok(Array.isArray(result));
  return result[0];
 };
 const source="@output:12 examples passed";
 const second=event(6,"node other.js","12 examples passed\n0 errors found");
 const ambiguous=get(source,[run,second]);
 assert.equal(ambiguous.result,"unknown");
 assert.match(ambiguous.limitation,/multiple results/);
 assert.equal(get("@output:12 examples passed\n1 error found",[run,second]).receipt,"@E5");
 const report=get(source,[other,run]);
 assert.equal(report.receipt,"@E5");
 assert.equal(resolve(report.receipt,[other,run])?.text,"12 examples passed\n1 error found");
 for(const tools of [[other],[{...run}],[run,event(6,"node other.js","12 examples passed")],[run,event(6,"node test.js","failed again")],[run,event(6,"node other.js","12 examples passed"+"x".repeat(1700))]])
   assert.equal(get(source,tools).result,"unknown");
 for(const invalid of ["@output:passed","@output:12 EXAMPLES passed","@output:@E5"])
   assert.equal(get(invalid,[run]).result,"unknown");
});

test("flat workspace activity catches reverted writes without exposing temporary names",async t=>{
 const {snapshot}=await import("../src/goals/evidence.ts");
 const {compareWorkspace,workspaceComparison}=await import("../src/goals/workspace-comparison.ts");
 const dir=mkdtempSync(join(tmpdir(),"relay-activity-"));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const file=join(dir,"input.txt");
 writeFileSync(file,"before");
 const compare=compareWorkspace(snapshot(dir),true)!;
 t.after(compare.close);
 writeFileSync(file,"after");
 writeFileSync(file,"before");
 const temp=join(dir,".private");
 writeFileSync(temp,"secret");
 rmSync(temp);
 const now=snapshot(dir);
 for(let i=0;i<50;i++){
   await new Promise(resolve=>setTimeout(resolve,10));
   compare(now);
   if(workspaceComparison(now)?.activity?.otherNames)break;
 }
 const result=workspaceComparison(now)!;
 assert.deepEqual(result.changed,[]);
 assert.deepEqual(result.activity?.observed,["input.txt"]);
 assert.equal(result.activity?.otherNames,1);
 assert.doesNotMatch(JSON.stringify(result),/private|secret/);
 compare.close();
 compare(now);
 assert.equal(workspaceComparison(now)?.activity,undefined);
});

test("sandbox-like metadata events remain counted and cannot hide other temporary changes", {skip:process.platform!=="linux"}, async t=>{
 const {snapshot}=await import("../src/goals/evidence.ts");
 const {compareWorkspace,workspaceComparison}=await import("../src/goals/workspace-comparison.ts");
 const {mkdirSync,rmdirSync}=await import("node:fs");
 const dir=mkdtempSync(join(tmpdir(),"relay-metadata-"));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const compare=compareWorkspace(snapshot(dir),true)!;
 t.after(compare.close);
 const sample=async (names:number)=>{
   const now=snapshot(dir);
   for(let i=0;i<50;i++){
     await new Promise(resolve=>setTimeout(resolve,10));
     compare(now);
     if(workspaceComparison(now)?.activity?.otherNames===names)break;
   }
   return workspaceComparison(now)!.activity!;
 };
 for(const name of [".agents",".aws",".codex",".git"]){
   mkdirSync(join(dir,name));
   rmdirSync(join(dir,name));
 }
 const result=await sample(3);
 assert.equal(result.otherNames,3);
 assert.match(result.metadataPattern!,/does not prove origin/);
 writeFileSync(join(dir,".aws"),"private");
 rmSync(join(dir,".aws"));
 writeFileSync(join(dir,"temp"),"other");
 rmSync(join(dir,"temp"));
 const more=await sample(4);
 assert.equal(more.otherNames,4);
 assert.equal(more.metadataPattern,undefined);
 assert.doesNotMatch(JSON.stringify(more),/\.aws|private/);
});

test("kernel observations distinguish directory cycles, restored edits and withheld temporary files", {skip: process.platform!=="linux" || !existsSync("/usr/bin/python3")}, async t=>{
  const {snapshot}=await import("../src/goals/evidence.ts");
  const {compareWorkspace,workspaceComparison}=await import("../src/goals/workspace-comparison.ts");
  const {mkdirSync,rmdirSync,renameSync}=await import("node:fs");
  const dir=mkdtempSync(join(tmpdir(),"relay-kernel-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,"input.txt");
  writeFileSync(file,"before");
  const compare=compareWorkspace(snapshot(dir),true,true)!;
  t.after(compare.close);
  await compare.ready;
  async function sample(){
    const now=snapshot(dir);
    await compare.sample(now);
    return workspaceComparison(now)!;
  }
  for(const name of [".agents",".aws",".codex",".git"]){
    mkdirSync(join(dir,name));
    rmdirSync(join(dir,name));
  }
  const clean=(await sample()).kernelEvents!;
  assert.equal(clean.matchingCyclesPerMetadataDirectory,1);
  assert.equal(clean.directoryNames,4);
  assert.deepEqual(clean.fileNames,[]);
  assert.equal(clean.otherFileNames,0);
  writeFileSync(file,"after");
  writeFileSync(file,"before");
  for(const name of [".aws","private-name"]){
    writeFileSync(join(dir,name),"secret contents");
    rmSync(join(dir,name));
  }
  const restored=await sample();
  assert.deepEqual(restored.changed,[]);
  assert.deepEqual(restored.kernelEvents?.fileNames,["input.txt"]);
  assert.equal(restored.kernelEvents?.otherFileNames,2);
  assert.equal(restored.kernelEvents?.matchingCyclesPerMetadataDirectory,undefined);
  assert.doesNotMatch(JSON.stringify(restored),/private-name|secret contents|\.aws/);
  renameSync(dir,dir+"-moved");
  renameSync(dir+"-moved",dir);
  assert.equal((await sample()).kernelEvents,undefined);
});

test("both planning sessions see the preserved source, without sharing drafts or trusting the live file", async t => {
  const { planningInput } = await import("../src/goals/planning-input.ts");
  const { independentReading } = await import("../src/goals/independent.ts");
  const file = join(root, "example.cjs");
  writeFileSync(file, "module.exports = 123456;");
  const goal: Goal = {
    objective: "Review the exported value.",
    references: [file],
    autonomous: { revisions: [] },
    status: "continue", step: 0,
  };
  preserve(goal);
  writeFileSync(file, "module.exports = 987654;");
  const prior = process.env.RELAY_PLAN_SOURCES;
  t.after(() => {
    if (prior === undefined) delete process.env.RELAY_PLAN_SOURCES;
    else process.env.RELAY_PLAN_SOURCES = prior;
  });
  process.env.RELAY_PLAN_SOURCES = "0";
  assert.doesNotMatch(JSON.stringify(planningInput(goal,"first")), /123456/);
  process.env.RELAY_PLAN_SOURCES = "1";
  const { strategySources } = await import("../src/goals/receipts.ts");
  assert.deepEqual(strategySources(goal), [["F1", "example.cjs", "module.exports = 123456;"]]);
  const first = JSON.stringify(planningInput(goal,"first"));
  assert.match(first,/module.exports = 123456/);
  assert.doesNotMatch(first,/987654/);
  const draft = {text:"PRIVATE_DRAFT",quote:"exported value",source:"P"};
  let second = "";
  const result = await independentReading(goal, Array(6).fill(draft), "parent", {
    home: root, options: {}, start() {},
    open: () => ({ id:null, async runStreamed(input:unknown) {
      second = JSON.stringify(input);
      async function* events() {
        yield {type:"item.completed",item:{type:"agent_message",text:JSON.stringify({requirements:[{...draft,text:"Separate"}]})}};
      }
      return {events:events()};
    }} as unknown as import("../src/execution/workflows.ts").SessionThread),
  });
  assert.equal(result?.second[0].text, "Separate");
  assert.match(second,/module.exports = 123456/);
  assert.doesNotMatch(second,/PRIVATE_DRAFT|987654/);
  assert.ok(second.includes(sourcePath(goal.specification!,goal.specification!.files[0])));
  writeFileSync(sourcePath(goal.specification!,goal.specification!.files[0]),"altered");
  assert.throws(()=>planningInput(goal,"retry"), /changed/);
  assert.throws(()=>strategySources(goal), /changed/);
});

test("direct checks request the literal method reference and require a unique witnessed command",async()=>{
  if (!evidenceMode("ax")) return;
  const {sharedSchema,compactReportGuide}=await import("../src/goals/work-report.ts");
  const schema=sharedSchema({receipt:{type:"string"}},["A"]);
  const shape=schema.anyOf.find(s=>"directIds" in s.properties);
  assert.deepEqual(shape?.properties.receipt,{type:"string",enum:["@method"]});
  assert.match(compactReportGuide(),/receipt='@method'/);
  const expand=workReport([{id:"A",version:1} as Check],["A"]);
  const group={directIds:["A"],artifact:"data",method:"node verify.cjs",receipt:"@method"};
  const good=command("success");
  const result=expand([group],[good]);
  assert.ok(Array.isArray(result));
  assert.equal(result[0].receipt,"@method");
  assert.equal(result[0].result,"passed");
  for(const tools of [[],[good,command("success")],[command("failed",1)],[structuredClone(good)]]){
    const missing=expand([group],tools);
    assert.ok(Array.isArray(missing));
    assert.equal(missing[0].result,"unknown");
    assert.equal(missing[0].method,group.method);
  }
});

test("live planning match is per file, transient and never exposes replacement bytes", async t => {
  const {planningInput}=await import("../src/goals/planning-input.ts");
  for (const name of ["RELAY_PLAN_SOURCES","RELAY_LIVE_MATCH"]) {
    const prior=process.env[name];
    t.after(()=>{if(prior===undefined)delete process.env[name];else process.env[name]=prior;});
    process.env[name]="1";
  }
  const {planningSources}=await import("../src/goals/receipts.ts");
  const a=join(root,"match.txt"), b=join(root,"other.txt");
  writeFileSync(a,"résumé\n");
  writeFileSync(b,"original");
  const g:Goal={objective:"Review the files.",references:[a,b],autonomous:{revisions:[]},status:"continue",step:0};
  preserve(g);
  assert.doesNotMatch(JSON.stringify(planningInput(g,"independent")),/byte for byte/);
  assert.match(JSON.stringify(planningInput(g,"plan",true)),/byte for byte/);
  assert.doesNotMatch(planningSources(g),/byte for byte/);
  assert.match(planningSources(g,true),/F1, F2 with these originals byte for byte/);
  writeFileSync(b,"REPLACED");
  const previous=process.env.RELAY_GUARDED_STEP;
  t.after(()=>{if(previous===undefined)delete process.env.RELAY_GUARDED_STEP;else process.env.RELAY_GUARDED_STEP=previous;});
  process.env.RELAY_GUARDED_STEP="1";
  assert.doesNotMatch(planningSources(g),/same guarded operation/);
  const partial=planningSources(g,true);
  assert.match(partial,/same guarded operation before writing. Stop on mismatch. Keep independent readback/);
  assert.match(partial,/F1 with these originals byte for byte/);
  assert.doesNotMatch(partial,/REPLACED/);
  writeFileSync(a,"résumé\r\n");
  assert.doesNotMatch(planningSources(g,true),/byte for byte/);
  assert.doesNotMatch(planningSources(g,true),/same guarded operation/);
  rmSync(a);
  writeFileSync(b,"résumé\n");
  symlinkSync(b,a);
  assert.doesNotMatch(planningSources(g,true),/byte for byte/);
  rmSync(b);
  assert.doesNotMatch(planningSources(g,true),/byte for byte/);
});

test("restricted independent reading requires all verified originals and excludes planner context", async t=>{
  const {bundledReading}=await import("../src/goals/planning-input.ts");
  const {independentReading}=await import("../src/goals/independent.ts");
  const prior=process.env.RELAY_SOURCE_READER;
  t.after(()=>{
    if(prior===undefined)delete process.env.RELAY_SOURCE_READER;
    else process.env.RELAY_SOURCE_READER=prior;
  });
  const a=join(root,"source-one.md"), b=join(root,"source-two.txt");
  function create(second: string, path=b) {
    writeFileSync(a,"First original.");
    writeFileSync(path,second);
    const g:Goal={objective:"Review the files.",references:[a,path],autonomous:{revisions:[]},status:"continue",step:0};
    preserve(g);
    return g;
  }
  const g=create("Second original.");
  process.env.RELAY_SOURCE_READER="0";
  assert.equal(bundledReading(g,"read"),undefined);
  delete process.env.RELAY_SOURCE_READER;
  writeFileSync(a,"Changed live file.");
  const item={text:"Review",quote:"Review",source:"P"};
  let seen=false;
  const result=await independentReading(g,[{...item,text:"PRIVATE_DRAFT"}],"parent",{
    options:{model:"planner",modelReasoningEffort:"medium"},home:root,start(){},
    open(){throw Error("unexpected regular session");},
    openBundled(opts){
      assert.equal(opts.model,"planner");
      assert.equal(opts.modelReasoningEffort,"medium");
      assert.equal(opts.networkAccessEnabled,false);
      assert.equal(opts.sandboxMode,"read-only");
      assert.equal(opts.approvalPolicy,"never");
      return {id:null,async runStreamed(input:unknown){
        seen=true;
        const text=JSON.stringify(input);
        assert.match(text,/First original/);
        assert.match(text,/Second original/);
        assert.doesNotMatch(text,/PRIVATE_DRAFT|Changed live file/);
        async function* events(){
          yield {type:"item.completed",item:{type:"agent_message",text:JSON.stringify({requirements:[item]})}};
        }
        return {events:events()};
      }} as unknown as import("../src/execution/workflows.ts").SessionThread;
    }
  });
  assert.ok(seen && result?.second.length===1);
  g.autonomous!.revisions.push("Change the scope.");
  assert.equal(bundledReading(g,"read"),undefined);
  for(const other of [create("x".repeat(4096)),create("password=example"),create("picture",join(root,"test.png")),create("text",join(root,"test.pdf")),create("")])
    assert.equal(bundledReading(other,"read"),undefined);
  const damaged=create("Second.");
  writeFileSync(sourcePath(damaged.specification!,damaged.specification!.files[1]),"tampered");
  assert.throws(()=>bundledReading(damaged,"read"),/changed/);
});

test("fresh worker inputs only expose unchanged verified originals after approval", async t => {
  const old=process.env.RELAY_WORKER_SOURCES;
  t.after(()=>{if(old===undefined)delete process.env.RELAY_WORKER_SOURCES;else process.env.RELAY_WORKER_SOURCES=old;});
  const {workerSources}=await import("../src/goals/receipts.ts");
  const a=join(root,"worker.txt"), b=join(root,"changed.txt");
  writeFileSync(a,"résumé\n");
  writeFileSync(b,"original content");
  const g:Goal={objective:"Review the files.",references:[a,b],autonomous:{revisions:[]},status:"continue",step:0};
  preserve(g);
  process.env.RELAY_WORKER_SOURCES="1";
  assert.equal(workerSources(g),"");
  g.autonomous!.approved=new Date().toISOString();
  assert.match(workerSources(g),/original content/);
  writeFileSync(b,"REPLACED");
  const partial=workerSources(g);
  assert.match(partial,/résumé/);
  assert.doesNotMatch(partial,/REPLACED|original content|changed.txt/);
  assert.equal(workerSources({...g,step:1}),"");
  assert.equal(workerSources({...g,pending:["stop"]}),"");
  rmSync(a);
  symlinkSync(b,a);
  assert.equal(workerSources(g),"");
});

test("mandatory isolated readings overlap without leaking the draft, suppressing failure or duplicating the reader",async t=>{
  const {overlapReadings}=await import("../src/goals/independent.ts");
  const prior=process.env.RELAY_SOURCE_READER;
  delete process.env.RELAY_SOURCE_READER;
  t.after(()=>{if(prior!==undefined) process.env.RELAY_SOURCE_READER=prior;});
  const references=["first.txt","second.txt"].map(name=>join(root,name));
  references.forEach((f,i)=>writeFileSync(f,"Original "+i));
  function setup(paths:string[], objective="Review both files."){
    const g:Goal={objective,references:paths,autonomous:{revisions:[]},status:"continue",step:0};
    preserve(g);
    return g;
  }
  const g=setup(references);
  const item={text:"Review",quote:"Review",source:"P"};
  const draft={requirements:[{...item,text:"PRIVATE_DRAFT"}]};
  let runs=0, linked="", child="second", aborted=false;
  const replies:string[]=[], ids:string[]=[], structured:boolean[]=[];
  const reader:import("../src/goals/independent.ts").Reader={
    options:{},home:root,start(){},open(){throw Error("unexpected regular session");},
    onReading(id){linked=id;},
    openBundled(opts){
      assert.equal(opts.networkAccessEnabled,false);
      assert.equal(opts.sandboxMode,"read-only");
      runs++;
      return {id:null,async runStreamed(input:unknown,{signal,outputSchema}:{signal:AbortSignal,outputSchema?:unknown}){
        structured.push(!!outputSchema);
        signal.addEventListener("abort",()=>{aborted=true});
        assert.doesNotMatch(JSON.stringify(input),/PRIVATE_DRAFT/);
        async function* events(){
          yield {type:"thread.started",thread_id:ids.shift()??child};
          yield {type:"item.completed",item:{type:"agent_message",text:replies.shift()??JSON.stringify({requirements:[item]})}};
          yield {type:"turn.completed",usage:{input_tokens:10,output_tokens:2}};
        }
        return {events:events()};
      }} as unknown as import("../src/execution/workflows.ts").SessionThread;
    }
  };
  const joined=await overlapReadings(g,reader,undefined,async start=>{
    start("first"); start("first");
    assert.equal(runs,1);
    return draft;
  });
  assert.equal(linked,"second");
  assert.deepEqual(joined.reading?.first,draft.requirements);
  assert.deepEqual(joined.reading?.second,[item]);
  assert.equal(joined.reading?.tokens,12);
  assert.equal(joined.reading?.unmatched,0);
  const lone=await overlapReadings(setup([]),reader,undefined,async start=>{start("first");return draft;});
  assert.equal(lone.reading,undefined);
  assert.equal(runs,1);
  const previous = process.env.RELAY_OVERLAP_READINGS;
  try {
    process.env.RELAY_OVERLAP_READINGS="1";
    const clauses=Array.from("abcdef",name=>'File '+name+'.txt must contain exactly "Review".');
    for (const list of [clauses.slice(1),[...clauses,"Explain the result."],clauses]) {
      const current=setup([],list.join(" "));
      const pair=await overlapReadings(current,reader,undefined,async start=>{
        start("first");
        assert.equal(runs,list===clauses?2:1);
        return draft;
      });
      assert.equal(!!pair.reading,list===clauses);
      if(pair.reading) assert.equal(pair.reading.first.length,1);
    }
    const env={...process.env};
    try {
      process.env.RELAY_PASSAGE_READING="1";
      process.env.RELAY_READER_FORMAT="local";
      const run=()=>overlapReadings(setup([],clauses.join(" ")),reader,undefined,async start=>{
        start("first");return draft;
      });
      const valid='{"requirements":[1,2,3,4,5,6]}';
      replies.push(valid);
      const result=await run();
      assert.equal(structured.at(-1),false);
      assert.equal(result.reading?.tokens,12);
      assert.equal(result.reading?.second.length,6);
      for(const invalid of ['{"requirements":[7]}','{"requirements":[1],"requirements":[2]}']){
        replies.push(invalid,valid);
        ids.push("second","retry");
        const retried=await run();
        assert.equal(retried.reading?.tokens,24);
        assert.equal(retried.reading?.second.length,6);
        assert.deepEqual(structured.slice(-2),[false,true]);
      }
      replies.push("invalid");
      await assert.rejects(run(),/reused/);
    } finally {
      for(const key of ["RELAY_PASSAGE_READING","RELAY_READER_FORMAT"]){
        if(env[key]===undefined)delete process.env[key];
        else process.env[key]=env[key];
      }
    }
  } finally {
    if(previous===undefined)delete process.env.RELAY_OVERLAP_READINGS;
    else process.env.RELAY_OVERLAP_READINGS=previous;
  }
  child="first";
  await assert.rejects(overlapReadings(g,reader,undefined,async start=>{start("first");return draft;}),/reused/);
  child="second";
  await assert.rejects(overlapReadings(g,reader,undefined,async start=>{start("first");throw Error("primary failed")}),/primary failed/);
  assert.equal(aborted,true);
});

test("preserved structural context requires a complete exact match with the validated original", async () => {
  const { originalContext } = await import("../src/goals/receipts.ts");
  const { policy } = await import("../src/goals/contracts.ts");
  const path = join(root, "unchanged.py");
  const text = "def greet(): return 'hello'\n";
  const goal:Goal={objective:"Keep unchanged.py intact.",references:[path],step:0,status:"continue"};
  writeFileSync(path,text);
  preserve(goal);
  const spec = goal.specification!;
  spec.protocol = policy(goal.objective);
  const project={root,files:new Map([["unchanged.py",text]]),stamps:new Map(),limited:false};
  const get=()=>originalContext(spec,true);
  assert.deepEqual(get()(project,"unchanged.py"),{file:"unchanged.py",savedAtRequest:text});
  assert.equal(get()({...project,limited:true},"unchanged.py"),undefined);
  assert.equal(get()({...project,files:new Map([["unchanged.py",text.trim()]])},"unchanged.py"),undefined);
  writeFileSync(sourcePath(spec,spec.files[0]),"altered");
  assert.throws(()=>get()(project,"unchanged.py"),/saved copy/);
});

test("receipt index exposes only available numbers and sizes once per tool position", async (t) => {
  const { receiptIndex } = await import("../src/goals/receipts.ts");
  const old = process.env.RELAY_RECEIPT_INDEX;
  t.after(() => {
    if (old === undefined) delete process.env.RELAY_RECEIPT_INDEX;
    else process.env.RELAY_RECEIPT_INDEX = old;
  });
  const ask = { type: "agentMessage", text: "Relay guidance: receipts" };
  const lookup = receiptIndex();
  process.env.RELAY_RECEIPT_INDEX = "0";
  assert.equal(lookup(ask, [], 0), undefined);
  if (!evidenceMode("ax")) return;
  process.env.RELAY_RECEIPT_INDEX = "1";
  assert.equal(lookup({ ...ask, phase: "final_answer" }, [], 0), undefined);
  assert.equal(lookup({ ...ask, type: "commandExecution" }, [], 0), undefined);
  assert.match(lookup(ask, [], 0)!, /none/);
  const a = command("first", 0, 1);
  const b = command("second", 0, 2);
  const list = lookup(ask, [a,b], 2)!;
  assert.match(list, /@E2/);
  assert.doesNotMatch(list, /@E1|first|second|verify.cjs/);
  assert.equal(lookup(ask, [a,b], 2), undefined);
  assert.match(lookup(ask, [a,b,command("",1,3)], 3)!, /none/);
  assert.match(receiptIndex()(ask, [], 2)!, /none/);
  assert.match(receiptIndex()(ask, [command()], 2)!, /@E2 \(0 chars, 0 lines\)/);
});

test("one long command gets one reference across waits without exposing its contents", async t => {
  const { longCommandNotice } = await import("../src/goals/receipts.ts");
  const old = process.env.RELAY_RECEIPT_INDEX;
  t.after(() => {
    if (old === undefined) delete process.env.RELAY_RECEIPT_INDEX;
    else process.env.RELAY_RECEIPT_INDEX = old;
  });
  const notify = longCommandNotice();
  const item = { type: "commandExecution", status: "completed", exitCode: 0, durationMs: 30000 };
  const result = command("confidential measurements", 0, 3);
  process.env.RELAY_RECEIPT_INDEX = "0";
  assert.equal(notify(3,item,[result]), undefined);
  if (!evidenceMode("ax")) return;
  process.env.RELAY_RECEIPT_INDEX = "1";
  for (const change of [{durationMs:29999},{durationMs:undefined},{status:"inProgress"},{exitCode:1},{type:"agentMessage"}])
    assert.equal(notify(3,{...item,...change},[result]), undefined);
  assert.equal(notify(3,item,[]), undefined);
  assert.equal(notify(3,item,[command("",0,3)]), undefined);
  assert.equal(notify(3,item,[result,command("different result",0,4)]), undefined);
  const notice = notify(3,item,[result])!;
  assert.match(notice, /@E3/);
  assert.doesNotMatch(notice, /confidential|measurements|verify.cjs/);
  assert.equal(notify(4,item,[result,command("second event",0,4)]), undefined);
  assert.equal(resolve("@E3",[result,command("changed later",0,4)]),undefined);
});

test("a protected name in a comparison withholds the command and explains why without disclosing it", async t => {
  const { receiptNotice } = await import("../src/goals/receipts.ts");
  const old = process.env.RELAY_RECEIPT_INDEX;
  t.after(() => {
    if (old === undefined) delete process.env.RELAY_RECEIPT_INDEX;
    else process.env.RELAY_RECEIPT_INDEX = old;
  });
  if (!evidenceMode("ax")) return;
  process.env.RELAY_RECEIPT_INDEX = "1";
  const item = { type:"commandExecution", command:'python3 -c \'import os; assert ".codex" in os.listdir()\'',
    status:"completed", exitCode:0, aggregatedOutput:"private content" };
  assert.equal(toolEvidence(item, "workspace-write"),undefined);
  const notice = receiptNotice(4,item,[])!;
  assert.match(notice,/privacy filter/);
  assert.match(notice,/inventory separate/);
  assert.doesNotMatch(notice,/private content|\.codex|python3|listdir/);
  assert.doesNotMatch(receiptNotice(4,{...item,command:"ls -A"},[])!,/privacy filter/);
});

test("a negative test needs a successful observer, including the actual cause and status", async () => {
  if (!evidenceMode("ax")) return;
  const {spawnSync}=await import("node:child_process");
  const check = (status:number, reason:string) => {
    const script = `const {spawnSync}=require("node:child_process");
const start=performance.now();
const result=spawnSync(process.execPath, ["-e", 'console.error("${reason}"); process.exit(${status})'], {encoding:"utf8"});
console.log(result.status, result.stderr.trim(), performance.now()-start);
if(result.status !== 7 || result.stderr.trim() !== "missing input") process.exit(1);`;
    const run=spawnSync(process.execPath,["-e",script],{encoding:"utf8",cwd:root});
    const tool=toolEvidence({type:"commandExecution",command:"node -e "+JSON.stringify(script),
      status:run.status===0?"completed":"failed",exitCode:run.status,aggregatedOutput:run.stdout,cwd:root},"workspace-write")!;
    nameResult(tool,1);
    return resolve("@E1",[tool]);
  };
  assert.match(check(7,"missing input")!.text,/^7 missing input /);
  assert.equal(check(0,"missing input"),undefined);
  assert.equal(check(7,"access denied"),undefined);
  assert.equal(check(8,"missing input"),undefined);
  assert.equal(resolve("@E1",[command("missing input",7,1)]),undefined);
});

test("withheld evidence warns once per verification turn even without experimental receipt options", async () => {
  const { receiptWarnings } = await import("../src/goals/receipts.ts");
  if (!evidenceMode("ax")) return;
  const item = { type: "commandExecution", command: "node -e 'console.log([\".codex\"])'",
    status: "completed", exitCode: 0, aggregatedOutput: "withheld material" };
  const ordinary = { ...item, command: "ls" };
  for (const extended of [false, true]) {
    const warn = receiptWarnings(extended);
    assert.equal(warn(1, { ...item, exitCode: 1 }, []), undefined);
    assert.equal(!!warn(2, ordinary, []), extended);
    const notice = warn(3, item, [])!;
    assert.match(notice, /@E3 is unavailable.*privacy filter/);
    assert.doesNotMatch(notice, /\.codex|withheld material|node|console/);
    assert.equal(warn(4, item, []), undefined);
    assert.equal(warn(5, ordinary, []), undefined);
  }
});

test("scoped writers get one early warning for unusable shell evidence without exposing command details",async()=>{
  if (!evidenceMode("ax")) return;
  const {workerReceiptWarnings}=await import("../src/goals/receipts.ts");
  const item={type:"commandExecution",command:"node -e '"+ "x".repeat(2000)+"'",
    status:"completed",exitCode:0};
  const warn=workerReceiptWarnings(true,true);
  assert.equal(workerReceiptWarnings(true,false)(1,item,[]),undefined);
  assert.equal(warn(1,{...item,exitCode:1},[]),undefined);
  const notice=warn(2,item,[])!;
  assert.match(notice,/@E2 is unavailable.*read-only check/);
  assert.doesNotMatch(notice,/node|xxx/);
  assert.equal(warn(3,item,[]),undefined);
});
