import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { performanceMode, groupReviews } from "../src/goals/performance.ts";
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
  const open = () => connectedPlanner(cli, { sandboxMode: "workspace-write" }, abort.signal);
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
  const next = open();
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
