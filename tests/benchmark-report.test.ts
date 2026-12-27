import test from "node:test";
import assert from "node:assert/strict";
import { usage } from "../benchmark/report.ts";

const info = {
  mode: "relay",
  run: "test",
  model: "primary",
  effort: "medium",
  permissions: "workspace-write",
} as const;
function session(id: string, model = "primary", scope = "workspace-write", effort = "medium", cached = 5) {
  return [
    {
      type: "turn_context",
      payload: { model, effort, approval_policy: "never", sandbox_policy: { type: scope } },
    },
    {
      type: "token_usage_record",
      payload: {
        model,
        response_id: id,
        usage: { input_tokens: 10, cached_input_tokens: cached, output_tokens: 2, total_tokens: 12 },
      },
    },
  ]
    .map((r) => JSON.stringify(r))
    .join("\n");
}
test("Count every request including read-only planning and independent review", () => {
  assert.deepEqual(
    usage(info, [
      session("a"),
      session("b", "primary", "read-only"),
      session("c", "gpt-6-luna", "read-only", "low"),
    ]),
    {
      fresh: 15,
      cached: 15,
      output: 6,
      requests: 3,
      byPosition: {
        "planner.opening": { fresh: 5, cached: 5, output: 2, requests: 1 },
        "worker.opening": { fresh: 5, cached: 5, output: 2, requests: 1 },
        "inspector.opening": { fresh: 5, cached: 5, output: 2, requests: 1 },
      },
      byRole: {
        planner: { fresh: 5, cached: 5, output: 2, requests: 1 },
        worker: { fresh: 5, cached: 5, output: 2, requests: 1 },
        inspector: { fresh: 5, cached: 5, output: 2, requests: 1 },
      },
    },
  );
});
test("Reject unmeasured, duplicate or unmatched requests", () => {
  for (const sessions of [
    [],
    [session("a"), session("a")],
    [session("b", "other")],
    [session("a", "primary", "danger-full-access")],
    [session("c", "primary", "workspace-write", "high")],
    [session("a", "primary", "workspace-write", "medium", 11)],
  ])
    assert.throws(() => usage(info, sessions));
  assert.throws(() => usage({ ...info, mode: "codex" }, [session("a", "primary", "read-only")]));
});

import { profile } from "../benchmark/profile.ts";
test("Time approval separately and count interrupted inspections without nested spans", () => {
  const log = [
    "planning.start",
    "plan.read.start",
    "plan.read.end",
    "planning.end",
    "approval.wait",
    "approval.answer",
    "worker.start",
    "worker.end",
    "inspection.start",
  ]
    .map((stage, i) => "relay-metric " + JSON.stringify({ stage, at: i * 10 }))
    .join("\n");
  const attempt = { start: 0, elapsedMs: 100 };
  assert.deepEqual(profile(log, attempt), { planning: 30, approval: 10, worker: 10, inspection: 20 });
  assert.throws(() => profile(log.replace("planning.start", "planning.unknown"), attempt));
  assert.throws(() => profile(log, { ...attempt, elapsedMs: 50 }));
});

import { completionCounts } from "../benchmark/profile.ts";
test("Count only complete final recorded checks, separate from independent quality", () => {
  const marker = "Completion checks passed · All recorded mandatory checks passed.";
  const row = "Built 2/2 (100%) · Checks passed 7/7 (100%) · 0 failed · 0 blocked";
  const complete = row + "\n" + marker;
  assert.deepEqual(completionCounts(complete), { requirements: 2, checks: 7 });
  for (const partial of [
    row,
    marker,
    complete.replace("7/7", "0/0"),
    complete.replace("7/7", "6/7"),
    complete.replace("0 blocked", "1 blocked"),
    complete.replace("2/2", "1/2"),
  ])
    assert.equal(completionCounts(partial), undefined);
});

test("Separate new sessions, subsequent turns and within-turn requests without losing tokens", () => {
  const within = session("b", "primary", "workspace-write", "medium", 9).split("\n")[1];
  const result = usage(info, [[session("a"), within, session("c")].join("\n"), session("d")]);
  assert.deepEqual(result.byPosition, {
    "worker.opening": { fresh: 10, cached: 10, output: 4, requests: 2 },
    "worker.nextTurn": { fresh: 5, cached: 5, output: 2, requests: 1 },
    "worker.withinTurn": { fresh: 1, cached: 9, output: 2, requests: 1 },
  });
  for (const key of ["requests", "fresh", "cached", "output"] as const)
    assert.equal(
      Object.values(result.byPosition).reduce((n, r) => n + r[key], 0),
      result[key],
    );
});

import { inspectionRounds } from "../benchmark/profile.ts";
test("separate later inspections and interrupted work without double counting", () => {
  const log = [
    "start",
    "evidence.start",
    "evidence.end",
    "discovery.start",
    "discovery.end",
    "end",
    "start",
    "evidence.start",
  ]
    .map((stage, i) => "relay-metric " + JSON.stringify({ stage: "inspection." + stage, at: i * 10 }))
    .join("\n");
  const attempt = { start: 0, elapsedMs: 100 };
  assert.deepEqual(inspectionRounds(log, attempt), [
    { ms: 50, evidenceMs: 10, discoveryMs: 10, unfinished: false },
    { ms: 40, evidenceMs: 30, discoveryMs: 0, unfinished: true },
  ]);
  assert.throws(() => inspectionRounds(log.replace("evidence.end", "discovery.end"), attempt));
  assert.throws(() => inspectionRounds(log.replace("inspection.start", "other.start"), attempt));
});

test("snapshot diagnostics separate mixed calls, new turns and independent readers",async()=>{
 const {planningReads}=await import("../benchmark/planning-reads.ts");
 const [turn,usage]=session("a","primary","read-only").split("\n");
 const path="/home/example/.codex/terminal-goals/specifications/12345678-1234-1234-1234-123456789abc/F1.js";
 const tool=(cmd:string)=>JSON.stringify({type:"response_item",payload:{type:"custom_tool_call",name:"exec",input:"text((await tools.exec_command({cmd:'"+cmd+"'})).output)"}});
 const read=tool("cat "+path);
 const mixed=tool("cat "+path+" main.js");
 const result=planningReads([[turn,read,usage,mixed,usage,read,tool("pwd"),usage,read,turn,usage].join("\n"),[turn,read,usage].join("\n"),session("b"),session("c","gpt-6-luna","read-only","low")]);
 assert.deepEqual(result,{requests:5,tokens:60,mentions:4,only:2,repeated:1,onlyTokens:24,onlyFresh:10,onlyOutput:4});
});

test("read-only workers with a scoped writer still count toward execution cost", async () => {
  const {planningReads}=await import("../benchmark/planning-reads.ts");
  const meta=JSON.stringify({type:"session_meta",payload:{thread_source:"terminal_builder",dynamic_tools:[{name:"relay_edit_file"}]}});
  const data=meta+"\n"+session("a","primary","read-only");
  assert.equal(usage(info,[data]).byRole.worker.requests,1);
  assert.equal(planningReads([data]).requests,0);
  assert.throws(()=>usage(info,[meta+"\n"+session("b")]));
});

test("activity report separates request intervals, planner shutdown and joint response costs", async () => {
  const { activityProfile } = await import("../benchmark/profile.ts");
  const usage = { fresh: 8, cached: 4, input: 12, output: 6, observations: 2, intervalMs: 10 };
  const log = [
    { stage: "planner.usage", ...usage },
    { stage: "planner.close.end", ms: 5 },
    { stage: "worker.usage", ...usage },
    { stage: "worker.usage", ...usage, intervalMs: 12 },
    { stage: "inspection.joint", tokens: 30, ignored: "private" },
  ]
    .map((row) => "relay-metric " + JSON.stringify(row))
    .join("\n");
  const result = activityProfile(log)!;
  assert.deepEqual(result.planner, [{ ms: 10, fresh: 8, cached: 4, output: 6, observations: 2 }]);
  assert.deepEqual(
    result.worker.map((i) => i.ms),
    [10, 12],
  );
  assert.deepEqual(result.plannerCloseMs, [5]);
  assert.deepEqual(result.jointResponseTokens, [30]);
  assert.ok(!JSON.stringify(result).includes("private"));
  assert.equal(activityProfile(""), undefined);
  assert.throws(() => activityProfile(log.replace('"input":12', '"input":10')));
  assert.throws(() => activityProfile(log.replace('"ms":5', '"ms":-1')));
});

test("tool diagnostics distinguish repeated calls, tool results and non-tool responses", async () => {
  const { toolActivity } = await import("../benchmark/profile.ts");
  const item = (type: string) =>
    JSON.stringify({
      type: "response_item",
      payload: { type, name: "exec", input: "private" },
    });
  const call = item("custom_tool_call");
  const usage = session("a").split("\n")[1];
  const result = toolActivity([
    [call, call, usage, item("custom_tool_call_output"), usage].join("\n"),
    [call, usage, call].join("\n"),
  ]);
  assert.deepEqual(result, {
    invocations: 4,
    repeated: 2,
    unmatched: 1,
    outputTokens: { withTools: 4, withoutTools: 2 },
  });
});

test("worker reports count actual use of shared evidence without exporting prose", async () => {
  const { reportActivity } = await import("../benchmark/profile.ts");
  const verification = [
    { verified: [{}, {}] },
    { combined: [{}, {}, {}] },
    { passes: [{ workflow: {} }, null] },
    { workflow: {} },
    null,
  ];
  const text = JSON.stringify({ status: "done", verification, current: "private" });
  const message = (role: string, text: string) =>
    JSON.stringify({ type: "response_item", payload: { role, type: "message", content: [{ text }] } });
  const result = reportActivity([
    [message("user", text), message("assistant", "{invalid"), message("assistant", text)].join("\n"),
  ]);
  assert.deepEqual(result, [
    {
      characters: text.length,
      verificationCharacters: JSON.stringify(verification).length,
      sharedObservations: 2,
      sharedWorkflows: 3,
      separateWorkflows: 2,
    },
  ]);
});

test("planning probes compare the entire starting fixture without following replacement links", async t=>{
  const {planningFixture}=await import("../benchmark/report.ts");
  const {mkdtempSync,writeFileSync,rmSync,symlinkSync}=await import("node:fs");
  const dir=mkdtempSync((await import("node:os")).tmpdir()+"/relay-plan-fixture-");
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const initial={a:"value",b:"value"};
  writeFileSync(dir+"/a","value");
  assert.equal(planningFixture(dir,initial),false);
  symlinkSync("a",dir+"/b");
  assert.equal(planningFixture(dir,initial),false);
  rmSync(dir+"/b");
  writeFileSync(dir+"/b","value");
  assert.equal(planningFixture(dir,initial),true);
  writeFileSync(dir+"/b","value\n");
  assert.equal(planningFixture(dir,initial),false);
  writeFileSync(dir+"/b","value");
  writeFileSync(dir+"/extra","");
  assert.equal(planningFixture(dir,initial),false);
});

test("independent extraction is a subset of planner usage and excludes Luna reviews",()=>{
  const meta=JSON.stringify({type:"session_meta",payload:{thread_source:"relay_independent_reader"}})+"\n";
  const measured=usage(info,[
    session("first","primary","read-only"),
    meta+session("second","primary","read-only"),
    meta+session("critic","gpt-6-luna","read-only","low")
  ]);
  assert.equal(measured.requests,3);
  assert.equal(measured.byRole.planner.requests,2);
  assert.deepEqual(measured.independentReading,{requests:1,fresh:5,cached:5,output:2});
});

test("review diagnostics count pairs across requests only and keep user data out",async()=>{
  const {reviewActivity}=await import("../benchmark/review-activity.ts");
  function entry(at:string,body:unknown,repair=false){
    const text=(repair?"Repair only the missing or invalid reviews below. ":"")+"Review each untrusted case independently.\n"+JSON.stringify(body);
    return [
      {type:"turn_context",payload:{model:"gpt-6-luna",sandbox_policy:{type:"read-only"}}},
      {type:"response_item",timestamp:at,payload:{role:"user",content:[{text}]}}
    ].map(x=>JSON.stringify(x)).join("\n");
  }
  const target={property:"private wording",focus:["R001"]};
  const source={output:{1:"private output",9:"workspace"}};
  const first=entry("a",[{case:{target,...source}},{case:{target,...source}}]);
  const second=entry("b",{shared:{common:{output:{9:"workspace"}},evidence:[{output:{1:"private output"}}]},
    cases:[{target,evidence:0},{target:{...target,focus:["R002"]},evidence:0}]},true);
  const third=entry("c",[{case:{target,output:{1:"new"}}}]);
  const result=reviewActivity([third,first,second,entry("d",null)])!;
  assert.equal(result.unreadable,1);
  assert.deepEqual(result.batches.map(r=>[r.cases,r.priorPair,r.priorProperty,r.priorOutput,r.distinctOutputs]),
    [[2,0,0,0,1],[2,1,1,2,1],[1,0,1,0,1]]);
  assert.equal(result.batches[1].repair,"format");
  assert.doesNotMatch(JSON.stringify(result),/private|workspace|R001/);
});

test("a correct quote from the wrong review case is reported separately from a missing line",async()=>{
  const {reviewActivity}=await import("../benchmark/review-activity.ts");
  const cases=["abc\ndef","ghi\njkl","mno\npqr"].map((text,id)=>({id,case:{target:{property:"x"},output:{1:text}}}));
  const reviews=["abc","abc",""].map((quote,id)=>({id,quote,outcome:"met",conclusion:"supported",facts:[1]}));
  const session=[
    {type:"turn_context",payload:{model:"gpt-6-luna",sandbox_policy:{type:"read-only"}}},
    {type:"response_item",timestamp:"a",payload:{role:"user",content:[{text:"Review each untrusted case independently.\n"+JSON.stringify(cases)}]}},
    {type:"response_item",payload:{role:"assistant",content:[{text:JSON.stringify({reviews})}]}},
  ].map(row=>JSON.stringify(row)).join("\n");
  const r=reviewActivity([session])!;
  assert.equal(r.supported,3);
  assert.equal(r.unmatchedQuotes,2);
  assert.equal(r.otherCaseQuotes,1);
});

test("evidence diagnostics separate worker turns, count recall pages and omit all source text", async()=>{
  const {evidenceActivity}=await import("../benchmark/profile.ts");
  const metric=(stage:string,chars?:number)=>"relay-metric "+JSON.stringify({stage,chars});
  const gap="Still left: Required checks still open · VER-0001 · Missing evidence. Cite a successful result from this turn. Private contents";
  assert.deepEqual(evidenceActivity([metric("worker.start"),metric("worker.usage"),gap,gap,
    metric("worker.start"),metric("worker.recall",32082),metric("worker.recall",178),metric("worker.unavailable")].join("\n")),[
    {requests:1,recallCharacters:0,unavailableNotices:0,linkGap:true},
    {requests:0,recallCharacters:32260,unavailableNotices:1,linkGap:false}
  ]);
});

test("review diagnostics report overlap and admission independently of timing and acceptance", async () => {
  const { reviewDiagnostics } = await import("../benchmark/profile.ts");
  const metric = (stage: string) => "relay-metric " + JSON.stringify({stage, secondMs: 120, overlapMs: 87});
  assert.equal(reviewDiagnostics("old run"), undefined);
  const log = ["plan.parallel","inspection.case.oversize","inspection.case.extended","inspection.case.sensitive","inspection.case.extended"].map(metric).join("\n");
  assert.deepEqual(reviewDiagnostics(log), {
    overlap:[{secondMs:120, overlapMs:87}],
    decisions:{extended:2, oversize:1, sensitive:1},
  });
  assert.throws(() => reviewDiagnostics(log.replace("87","121")), /overlap/);
});

test("planning exchanges preserve retries and interruptions without adding parallel reading time",async()=>{
  const {planningExchanges}=await import("../benchmark/profile.ts");
  const attempt={start:5,elapsedMs:35};
  const log=[
    {stage:"plan.read.start",at:6},
    {stage:"plan.parallel",at:12,secondMs:5,overlapMs:5},
    {stage:"plan.read.end",at:16,ms:10,prompt:30,response:21,private:"exclude"},
    {stage:"plan.combined.start",at:20},
  ].map(row=>"relay-metric "+JSON.stringify(row)).join("\n");
  assert.deepEqual(planningExchanges(log,attempt),[
    {kind:"read",ms:10,promptChars:30,responseChars:21},
    {kind:"combined",ms:20,interrupted:true},
  ]);
  assert.throws(()=>planningExchanges(log.replace("plan.read.end","plan.combined.end"),attempt));
  assert.throws(()=>planningExchanges(log.replace('"response":21','"response":-1'),attempt));
  assert.throws(()=>planningExchanges(log,{start:5,elapsedMs:14}));
  assert.deepEqual(planningExchanges("",attempt),[]);
});

test("correction counts belong only to the completed planner exchange",async()=>{
  const {planningExchanges}=await import("../benchmark/profile.ts");
  const attempt={start:5,elapsedMs:35};
  const log=[
    {stage:"plan.read.start",at:6},
    {stage:"plan.read.end",at:16,ms:10,prompt:30,response:21},
    {stage:"plan.correction",at:17,reused:4},
  ].map(row=>"relay-metric "+JSON.stringify(row)).join("\n");
  assert.equal(planningExchanges(log,attempt)[0].reused,4);
  assert.throws(()=>planningExchanges(log.split("\n")[2],attempt));
  assert.throws(()=>planningExchanges(log.replace('"reused":4','"reused":-2'),attempt));
  assert.throws(()=>planningExchanges(log+"\n"+log.split("\n")[2],attempt));
});

import { usageAudit } from "../benchmark/usage-audit.ts";

test("usage accounting flags interruptions even when earlier responses were recorded", () => {
  const event = (type:string, turn_id="a") => JSON.stringify({ type:"event_msg",payload:{type,turn_id} });
  const start = event("task_started");
  const context = JSON.stringify({type:"turn_context",payload:{turn_id:"a"}});
  const response = JSON.stringify({type:"token_usage_record",payload:{}});
  const end = event("task_complete");
  const complete = [start,context,response,response,end].join("\n");
  assert.equal(usageAudit([complete],"done").complete,true);
  assert.equal(usageAudit([complete],"timeout").complete,false);
  for (const partial of [
    [start,context,response], [start,context,response,event("turn_aborted")],
    [start,context,end], [start,context,response,event("task_complete","b")],
    [start,context,response,start,context,response,end], [context,response,end]
  ]) {
    const audit = usageAudit([complete,partial.join("\n")],"done");
    assert.equal(audit.complete,false);
  }
  const interrupted = usageAudit([[start,context,event("turn_aborted")].join("\n")],"timeout");
  assert.equal(interrupted.unmeasured,1);
  assert.equal(interrupted.issues.aborted,1);
});

test("latency records only matched completed turns with valid first token timings",()=>{
  function sample(ms:number|null,id="a"){
    return [{type:"task_started",turn_id:"a"},{type:"task_complete",turn_id:id,
      duration_ms:500,time_to_first_token_ms:ms}].map(payload=>JSON.stringify({type:"event_msg",payload})).join("\n");
  }
  const audit=usageAudit([sample(0),sample(411),sample(null),sample(-1),sample(501),sample(20,"b")],"done");
  assert.deepEqual(audit.latency.map(t=>t.firstTokenMs),[0,411]);
});

test("approval cannot overlap work or be missing, duplicated or unfinished in completed trials",()=>{
  const attempt={start:0,elapsedMs:1000,approved:true,status:"done"};
  const log=(stages:string[])=>stages.map((stage,i)=>"relay-metric "+JSON.stringify({stage,at:i*10})).join("\n");
  const plan=["planning.start","planning.end"];
  const approval=["approval.wait","approval.answer"];
  const valid=log([...plan,...approval,"worker.start","worker.end"]);
  assert.equal(profile(valid,attempt).approval,10);
  assert.throws(()=>profile(valid.replace('"at":40','"at":25'),attempt),/order/);
  assert.throws(()=>profile(log([...plan,"worker.start",...approval,"worker.end"]),attempt),/Overlapping/);
  assert.throws(()=>profile(log(plan),attempt),/approval/);
  assert.throws(()=>profile(log([...plan,...approval,...approval]),attempt),/approval/);
  assert.throws(()=>profile(log([...plan,...approval,"inspection.start"]),attempt),/Incomplete/);
});
