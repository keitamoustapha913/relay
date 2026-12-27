import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { performanceMode, groupReviews, arrangeReviews } from "../src/goals/performance.ts";
import { connectedPlanner } from "../src/codex/planner.ts";
import { combinePlan, unpackPlan } from "../src/goals/combined-plan.ts";
import { jointInspection, jointEligible } from "../src/goals/joint-inspection.ts";
import { planningMemory } from "../src/goals/focus.ts";
import { workReport } from "../src/goals/work-report.ts";
import type { Goal } from "../src/goals/goal.ts";
import type { Check } from "../src/goals/verification.ts";

const original = "Record item names.";
const fresh = () =>
  ({
    objective: original,
    step: 0,
    references: [],
    autonomous: { revisions: [], approved: true },
    specification: { files: [], indexDigest: "source" },
  }) as unknown as Goal;
test("transport and reporting controls are independent and combined plans escalate", (t) => {
  const before = { ...process.env };
  t.after(() => {
    process.env = before;
  });
  process.env.RELAY_GUIDANCE = "progressive";
  process.env.RELAY_OPTIMIZATIONS = "both";
  for (const mode of ["base", "av", "aw", "both"]) {
    process.env.RELAY_PERFORMANCE = mode;
    assert.equal(performanceMode("av"), ["av", "both"].includes(mode));
    assert.equal(combinePlan(fresh()), ["aw", "both"].includes(mode));
  }
  for (const text of [
    "Every item must be recorded.",
    "Write if approved.",
    "Save data unless it is private.",
    "Record 12 names.",
  ])
    assert.equal(combinePlan({ ...fresh(), objective: text }), false);
  const old = fresh();
  old.autonomous!.revisions.push("Change the plan");
  assert.equal(combinePlan(old), false);
});
test("source-backed decisions expand only for confirmed one-to-one mappings", () => {
  const plan = () => ({
    draft: [original],
    escalate: false,
    keepReasons: ["Supported directly"],
    requirements: [{ direct: original }],
    review: { decisions: [] },
  });
  const result = unpackPlan(original, plan())!;
  assert.ok("result" in result);
  assert.deepEqual(result.result.review.decisions, [
    { outcome: "keep", targets: [1], inputs: ["A1"], source: "", quote: "", reason: "Supported directly" },
  ]);
  assert.equal(unpackPlan(original, { ...plan(), draft: ["invented"] }), undefined);
  for (const change of [
    { escalate: true },
    { review: { decisions: [{}] } },
    { requirements: [{ direct: "another" }] },
    { keepReasons: [""] },
    { draft: Array(6).fill(original) },
    { review: { recheck: ["gap"], decisions: [] } },
  ])
    assert.deepEqual(unpackPlan(original, { ...plan(), ...change })?.guidance, ["all"]);
});
test("one-pass history is available only for unchanged, tool-free work", () => {
  const m = planningMemory(),
    g = fresh();
  m.record("full response", false, true);
  assert.match(m.recall(g)!, /full response/);
  assert.equal(m.recall({ ...g, pending: ["correction"] }), undefined);
  m.record("repair", false);
  assert.equal(m.recall(g), undefined);
  const other = planningMemory();
  other.record("observations", true, true);
  assert.equal(other.recall(g), undefined);
});
test("grouping preserves every claim and separates incompatible evidence", () => {
  const job = (method: string, depth: number, claim: string) => ({
    data: JSON.stringify({ method, output: { 1: "same" }, target: { test: { depth } }, claim }),
  });
  const jobs = [job("a", 1, "first"), job("b", 2, "other"), job("a", 3, "risk"), job("a", 1, "last")];
  assert.deepEqual(groupReviews(jobs), [jobs[0], jobs[3], jobs[1], jobs[2]]);
});
test("direct ID shorthand requires eligible IDs and a real receipt", () => {
  const expand = workReport(
    [
      { id: "a", version: 2, challenge: {} },
      { id: "b", version: 1 },
    ] as Check[],
    ["a"],
  );
  const group = { directIds: ["a"], artifact: "file", method: "cat file", receipt: "" };
  const missing = expand([group], []);
  assert.ok(Array.isArray(missing));
  const [unproven] = missing;
  assert.equal(unproven.result, "unknown");
  const claims = expand([{ ...group, receipt: "first line" }], []);
  assert.ok(Array.isArray(claims));
  const [claim] = claims;
  assert.equal(claim.version, 2);
  assert.equal(claim.probe.finding, "rule held");
  for (const patch of [{ directIds: ["b"] }, { directIds: ["a", "a"] }, { passes: [] }, { result: "passed" }])
    assert.throws(() => expand([{ ...group, ...patch }], []));
});
test("joint review charges once and keeps contrary findings separate", async () => {
  const signal = new AbortController().signal;
  const schema = jointEligible({ properties: { reviews: { items: { type:"object" } } } });
  let calls = 0;
  const joint = jointInspection(
    async (prompt) => {
      calls++;
      assert.ok(prompt.indexOf("DISCOVERY") < prompt.indexOf("EVIDENCE"));
      return {
        tokens: 17,
        response: JSON.stringify({
          discovery: { findings: [{ result: "violation" }] },
          evidence: { reviews: [{ id: 0 }] },
        }),
      };
    },
    "observations",
    {},
  );
  const row = await joint.evidence("check", signal, schema);
  assert.equal(row.tokens, 17);
  assert.equal(calls, 1);
  assert.deepEqual(JSON.parse(row.response), { reviews: [{ id: 0 }] });
  assert.equal(JSON.parse(joint.findings()!).findings[0].result, "violation");
  const broken = jointInspection(async () => ({ response: '{"reviews":[]}', tokens: 4 }), "other", {});
  assert.equal((await broken.evidence("x", signal, schema)).response, "{}");
  assert.equal(broken.findings(), undefined);
  const ordinary = jointInspection(async (p) => ({ response: p, tokens: 2 }), "other", {});
  assert.equal((await ordinary.evidence("full", signal, {})).response, "full");
  assert.equal(ordinary.findings(), undefined);
});
test("one server per read-only planner, fresh process after crash, cancellation stops the turn", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "relay-connected-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cli = join(dir, "fake.mjs");
  writeFileSync(
    cli,
    `
    import {createInterface} from "node:readline";
    const emit=o=>console.log(JSON.stringify(o)), threadId=String(process.pid);
    let count=0;
    for await(const line of createInterface({input:process.stdin})){
      const {id,method,params}=JSON.parse(line);
      if(method==="initialize") emit({id,result:{}});
      if(method==="thread/start"){
        if(params.sandbox!=="read-only"||params.approvalPolicy!=="never")process.exit(2);
        const local=params.model==="local-test";
        for(const key of ["apps","browser_use","browser_use_external","computer_use","multi_agent","multi_agent_v2"])
          if(params.config["features."+key] !== (local ? false : undefined)) process.exit(5);
        if(params.config["sandbox_workspace_write.network_access"] !== false ||
           params.config["sandbox_workspace_write.writable_roots"].length ||
           "model_instructions_file" in params.config || "features.shell_tool" in params.config)process.exit(6);
        emit({id,result:{thread:{id:threadId}}});
      }
      if(method==="turn/start"){
        if(params.threadId!==threadId)process.exit(3);
        const turnId=String(++count);
        emit({id,result:{turn:{id:turnId}}});
        if(params.input[0].text==="crash")process.exit(4);
        if(params.input[0].text==="wait")continue;
        emit({method:"item/completed",params:{threadId,turnId,item:{type:"agentMessage",text:turnId}}});
        emit({method:"turn/completed",params:{threadId,turn:{id:turnId,status:"completed"}}});
      }
      if(method==="turn/interrupt")emit({method:"turn/completed",params:{threadId,turn:{id:params.turnId,status:"interrupted"}}});
    }`,
  );
  const abort = new AbortController();
  const open = (model="standard-test") => connectedPlanner(cli, { model, sandboxMode: "workspace-write" }, abort.signal);
  const priorTools = process.env.RELAY_PLANNER_TOOLS;
  t.after(() => {
    if (priorTools === undefined) delete process.env.RELAY_PLANNER_TOOLS;
    else process.env.RELAY_PLANNER_TOOLS = priorTools;
  });
  delete process.env.RELAY_PLANNER_TOOLS;
  const first = open();
  t.after(() => first.close());
  async function ask(live: typeof first, text: string) {
    const { events } = await live.thread.runStreamed(text);
    let value = "";
    for await (const e of events)
      if (e.type === "item.completed" && e.item.type === "agent_message") value = e.item.text;
    return value;
  }
  assert.equal(await ask(first, "first"), "1");
  assert.equal(await ask(first, "second"), "2");
  await assert.rejects(ask(first, "crash"));
  await first.close();
  await assert.rejects(ask(first, "closed"));
  process.env.RELAY_PLANNER_TOOLS = "local";
  const next = open("local-test");
  t.after(() => next.close());
  assert.equal(await ask(next, "fresh"), "1");
  assert.notEqual(first.thread.id, next.thread.id);
  const pending = ask(next, "wait");
  setTimeout(() => abort.abort(), 20);
  await assert.rejects(pending, /abort/i);
});

test("discovery IDs and observation numbers stay bound to the current snapshot", async () => {
  const { boundedDiscovery, inspectionSchema } = await import("../src/goals/inspection.ts");
  const make = (id: string) =>
    boundedDiscovery([{ text: "evidence" }], new Set([id])).properties.findings.items.properties;
  const first = make("R001");
  assert.deepEqual(make("R002").requirement, { type: "string", enum: ["R002"] });
  assert.deepEqual(first.requirement, { type: "string", enum: ["R001"] });
  assert.deepEqual(first.source, { type: "integer", minimum: 0, maximum: 0 });
  assert.deepEqual(first.reason, { type: "string" });
  assert.deepEqual(first.categories.items, { type: "string" });
  assert.ok(!("enum" in first.quote));
  assert.deepEqual(inspectionSchema.properties.findings.items.properties.requirement, { type: "string" });
});

test("only the same complete file and uncomplicated execution can share a discovery read", async () => {
  const { snapshotReview } = await import("../src/goals/joint-inspection.ts");
  const file = {snapshotFile:"status.txt"};
  const good = {tool:"shell",state:"completed" as const,exit:0,changes:["created status.txt"]};
  async function check(items: Parameters<typeof snapshotReview>[1], history: Parameters<typeof snapshotReview>[2], actual?:string) {
    const schema = snapshotReview({},items,history);
    let joined = false;
    const review = jointInspection(async prompt=>{
      joined=prompt.includes("DISCOVERY");
      return {response:'{"discovery":{"findings":[]},"evidence":{"reviews":[]}}',tokens:1};
    },"original observations",{},actual);
    await review.evidence("actual evidence",new AbortController().signal,schema);
    return joined;
  }
  assert.ok(await check([file,file],[good],file.snapshotFile));
  assert.equal(await check([file],[good],"other.txt"),false);
  assert.equal(await check([file],[good]),false);
  assert.equal(await check([file,{}],[good],file.snapshotFile),false);
  assert.equal(await check([file,{snapshotFile:"other.txt"}],[good],file.snapshotFile),false);
  for(const entry of [{exit:1},{overlap:true},{worker:"other"},{strategy:"pair" as const},
    {state:"interrupted" as const},{exact:true},{outcome:"unknown" as const},
    {changes:["deleted status.txt"]},{changes:["modified other.txt"]}]){
    assert.equal(await check([file],[good,{...good,...entry}],file.snapshotFile),false);
  }
});

test("a malformed shared discovery gets one separate correction and preserves exact file endings", async t => {
  const {fileReviewTrial}=await import("../benchmark/file-review.ts");
  const prior=process.env.RELAY_PERFORMANCE;
  t.after(()=>{if(prior===undefined)delete process.env.RELAY_PERFORMANCE;else process.env.RELAY_PERFORMANCE=prior;});
  process.env.RELAY_PERFORMANCE="both";
  for(const recover of [false,true]){
    const prompts:string[]=[];
    const result=await fileReviewTrial(true,"Ready\nOffline",false,async p=>{
      prompts.push(p);
      const invalid = {findings:[{line:99,requirement:"R001",result:"violation",reason:"Invalid citation"}]};
      const payload=prompts.length===1 ? {discovery:invalid,evidence:{reviews:[]}} : recover ? {findings:[]} : invalid;
      return {response:JSON.stringify(payload),tokens:1};
    });
    assert.equal(prompts.length,2);
    assert.match(prompts[0],/DISCOVERY/);
    assert.ok(prompts[0].includes('Exact observed text, including line endings: ["status.txt","Ready\\nOffline"]'));
    assert.match(prompts[1],/Use only listed line indices/);
    assert.doesNotMatch(prompts[1],/EVIDENCE\n/);
    assert.equal(result.pending,!recover);
  }
});

test("computed file cases require an unchanged reading and explicit agreement on every byte", t=>{
  const before = {...process.env};
  t.after(()=>{process.env=before;});
  process.env.RELAY_FILE_EXAMPLES="1";
  const request="Write note.txt containing exactly one line that says Ready 🦊! End the line with a single CRLF newline.";
  const plan=()=>({
    draft:[request],keepReasons:["Exact text and line ending"],escalate:false,
    requirements:[{direct:request}],exactContents:"Ready 🦊!\r\n",
    review:{decisions:[],scenarios:[{example:"Additional planner case"}]}
  });
  const result=unpackPlan(request,plan())!;
  assert.ok("result" in result);
  const cases=result.result.review.scenarios;
  assert.equal(cases.length,10);
  assert.equal(cases.at(-1).example,"Additional planner case");
  for (const c of cases.slice(0,-1)){
    const actual=JSON.parse(c.example.slice("note.txt = ".length));
    assert.equal(c.original,actual===plan().exactContents?"allowed":"forbidden");
    assert.equal(c.original,c.draft);
    assert.equal(c.original,c.final);
  }
  for(const change of [{draft:["Write note.txt"]},{exactContents:"Ready 🦊!\n"},{requirements:[{direct:request,links:[]}]},{keepReasons:[]}]){
    assert.deepEqual(unpackPlan(request,{...plan(),...change})?.guidance,["all"]);
  }
  const declined=unpackPlan(request,{...plan(),exactContents:null})!;
  assert.ok("result" in declined);
  assert.equal(declined.result.review.scenarios.length,1);
  process.env.RELAY_FILE_EXAMPLES="0";
  assert.deepEqual(unpackPlan(request,plan())?.guidance,["all"]);
});

test("inspection packing saves a call only across identical evidence without losing a claim", () => {
  const job = (size:number, method="a", depth=2) => ({
    data: JSON.stringify({method,output:{1:"shared"},target:{test:{depth}},claim:"x".repeat(size)}),
    size,
  });
  type Job = ReturnType<typeof job>;
  function take(queue: Job[]) {
    let length = 0;
    while (queue.length && length + queue[0].size <= 10) length += queue.shift()!.size;
    return {payload:"x".repeat(length)};
  }
  const jobs = [job(3),job(7),job(2),job(8)];
  const kept = jobs.slice();
  arrangeReviews(kept,take);
  assert.deepEqual(kept,jobs);
  const a=job(3), b=job(8), c=job(5), d=job(2);
  const packed=[a,b,c,d];
  arrangeReviews(packed,take);
  assert.deepEqual(packed,[b,c,a,d]);
  assert.ok(packed.every((item,i)=>item===[b,c,a,d][i]));
  for (const boundary of [job(8,"other"),job(8,"a",3)]) {
    const separate=[a,boundary,c,d];
    arrangeReviews(separate,take);
    assert.deepEqual(separate,[a,boundary,c,d]);
  }
});

test("an exact proposal needs full agreement on bytes and an unchanged empty workspace", async t => {
  const { exactProposal } = await import("../src/goals/exact-proposal.ts");
  const dir = mkdtempSync(join(tmpdir(), "relay-exact-"));
  const old = process.env.RELAY_FILE_EXAMPLES;
  t.after(() => {
    rmSync(dir, {recursive:true,force:true});
    if (old === undefined) delete process.env.RELAY_FILE_EXAMPLES;
    else process.env.RELAY_FILE_EXAMPLES = old;
  });
  process.env.RELAY_FILE_EXAMPLES = "1";
  const request = "Write note.txt containing exactly one line that says Ready 🦊! End the line with a single CRLF newline.";
  const candidate = exactProposal(request,dir)!;
  const answer = {complete:true,path:"note.txt",contents:"Ready 🦊!\r\n",reason:"The exact file is the sole requirement."};
  const plan = candidate.expand(answer)!;
  assert.ok("result" in plan);
  const result = plan.result as {review:{scenarios:unknown[]},stepTargets:number[][]};
  assert.deepEqual(plan.requirements,[{quote:request,text:request,source:"P"}]);
  assert.equal(result.review.scenarios.length,9);
  assert.deepEqual(result.stepTargets,[[1]]);
  for (const patch of [{complete:false},{complete:"true"},{contents:"Ready 🦊!\n"},{path:"NOTE.txt"},{reason:" "},{extra:true}])
    assert.equal(candidate.expand({...answer,...patch}), undefined);
  assert.equal(exactProposal(request+" Send it by email.",dir),undefined);
  assert.equal(exactProposal("File status.txt must be nonempty",dir),undefined);
  assert.ok(exactProposal('File status.txt must contain exactly "done".',dir));
  writeFileSync(join(dir,"other"),"changed");
  assert.equal(candidate.expand(answer),undefined);
  assert.equal(exactProposal(request,dir),undefined);
});

test("locally decoded proposal cannot hide disagreement through duplicate fields",async()=>{
  const {parsePlanningReply}=await import("../src/goals/quote-reading.ts");
  const answer={complete:true,path:"guide.txt",contents:"A\n",reason:"The requested contents are exact."};
  assert.deepEqual(parsePlanningReply(JSON.stringify(answer)),answer);
  for(const response of ["", "not json", JSON.stringify(answer)+" extra",
    '{"complete":false,"complete":true}', '{"path":"wrong","p\\u0061th":"guide.txt"}'])
    assert.equal(parsePlanningReply(response),undefined);
});

test("numbered planning replies require valid guidance and whole in-range citations or explicit wording",async()=>{
  const {validReading}=await import("../src/goals/quote-reading.ts");
  const {topics}=await import("../src/goals/guidance.ts");
  const row={text:"Do not change the report.",source:"P",quote:"Keep the report."};
  const answer={requirements:[6,row,1],guidance:["authority"]};
  assert.ok(validReading(answer,6,topics));
  for (const patch of [{extra:1},{guidance:null},{guidance:["unknown"]},{requirements:[]},
    ...[0,7,2.4,"1",null,{...row,extra:1},{...row,source:""},{...row,text:null}].map(r=>({requirements:[1,r]}))])
    assert.equal(validReading({...answer,...patch},6,topics),false);
});
