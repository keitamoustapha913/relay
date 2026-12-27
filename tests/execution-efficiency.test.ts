import { test } from "node:test";
import assert from "node:assert/strict";
import {
  correction,
  eligible,
  contextChoice,
  recoveryKey,
  gapBrief,
} from "../src/goals/efficiency.ts";
import { requestGain } from "../src/goals/performance.ts";
import { workReport } from "../src/goals/work-report.ts";
import type { Check } from "../src/goals/verification.ts";
import type { Goal } from "../src/goals/goal.ts";
const schema = {
  properties: {
    requirements: { type: "array", items: { type: "object" } },
    steps: { type: "array" },
    review: { type: "object" },
    stepTargets: { type: "array" },
  },
  required: ["requirements", "review", "steps", "stepTargets"],
};
const old = {
  requirements: [{ text: "save" }, { text: "replace" }],
  steps: ["write"],
  stepTargets: [[1, 2]],
  review: { resolved: ["old"] },
};
test("correction reconstructs only explicit unchanged fields without mutating earlier plans or schemas", () => {
  const original = structuredClone(old),
    format = structuredClone(schema);
  const patch = correction(schema, old)!;
  const newReview = { resolved: ["changed wording"] };
  const full = patch.expand({
    requirements: [{ retain: 1 }, { text: "keep" }],
    steps: { unchanged: true },
    stepTargets: [[1], [2]],
    review: newReview,
  });
  assert.deepEqual(full, {
    requirements: [{ text: "save" }, { text: "keep" }],
    steps: ["write"],
    stepTargets: [[1], [2]],
    review: newReview,
  });
  full.requirements[0].text = "other";
  full.steps.push("more");
  assert.deepEqual(old, original);
  assert.deepEqual(schema, format);
  assert.equal(correction(schema, undefined), undefined);
  assert.ok(!patch.schema.properties.review.anyOf);
});
test("references cannot select arbitrary positions or hide changed fields", () => {
  const patch = correction(schema, old)!;
  for (const retain of [0, 2, "1", -1, 3])
    assert.throws(() => patch.expand({ requirements: [{ retain }] }));
  assert.throws(() =>
    patch.expand({ requirements: [{ retain: 1, text: "different" }] }),
  );
  assert.throws(() => patch.expand({ steps: { unchanged: false } }));
  assert.throws(() => patch.expand({ steps: { unchanged: true, extra: 1 } }));
});
test("compact findings retain authentic receipt requirements, edge checks and per-id versions", () => {
  const standard = { id: "A", version: 2, level: "F2" } as Check;
  const edge = {
    ...standard,
    id: "B",
    challenge: { limits: [] },
  } as unknown as Check;
  const expand = workReport([standard, edge], [], true);
  const normal = { id: "A", observed: "returned the requested value" };
  const boundary = {
    id: "B",
    observed: "no excess",
    attempt: "tried excess",
    reason: "rejected",
  };
  const group = {
    artifact: "output",
    source: "@E1",
    confirmed: [normal, boundary],
  };
  const result = expand([group], []);
  assert.ok(Array.isArray(result));
  assert.deepEqual(
    result.map((r) => r.version),
    [2, 2],
  );
  assert.ok(result.every((r) => r.result === "unknown"));
  assert.deepEqual(result[1].probe, {
    attempt: "tried excess",
    reason: "rejected",
    finding: "rule held",
    measurements: [],
  });
  for (const rows of [
    [normal, normal],
    [{ id: "X", observed: "x" }],
    [{ ...normal, reason: "unexpected" }],
    [{ ...boundary, attempt: "" }],
    [{ ...boundary, finding: "violation" }],
  ])
    assert.throws(() => expand([{ ...group, confirmed: rows }], []));
  for (const patch of [
    { workflow: [{}] },
    { level: "F3" },
    { challenge: { limits: [{}] } },
    { retired: true },
  ]) {
    const run = workReport([{ ...edge, ...patch } as Check], [], true);
    assert.throws(() => run([{ ...group, confirmed: [boundary] }], []));
  }
});
test("routing reuses warm small histories and avoids missing, oversized or cold ones", () => {
  assert.ok(contextChoice());
  assert.ok(
    contextChoice({ used: 50000, limit: 100000, input: 70000, cached: 0 }),
  );
  assert.equal(
    contextChoice({ used: 50000, limit: 100000, input: 70000, cached: 69000 }),
    false,
  );
  assert.ok(
    contextChoice(
      { used: 50000, limit: 100000, input: 70000, cached: 69000 },
      90000,
    ),
  );
  assert.equal(
    eligible({ autonomous: {}, guardKey: "protected" } as Goal),
    false,
  );
});
test("only exhausted unchanged unknowns can trigger another completion assessment", () => {
  const goal = { autonomous: { review: true, evidence: ["tested"] } } as Goal;
  const gap = {
    status: "unknown",
    check: { id: "A", version: 1, retried: true },
    report: { observed: "first" },
    needed: "missing proof",
  };
  const summary = {
    items: [
      gap,
      { status: "passed", built: "implemented", check: { id: "B" } },
    ],
    gaps: [gap],
  } as unknown as Parameters<typeof gapBrief>[0];
  const key = recoveryKey(goal, summary);
  assert.ok(key);
  assert.match(gapBrief(summary), /missing proof/);
  assert.match(gapBrief(summary), /"B"/);
  gap.report.observed = "second";
  assert.notEqual(recoveryKey(goal, summary), key);
  gap.check.retried = false;
  assert.equal(recoveryKey(goal, summary), undefined);
  gap.check.retried = true;
  gap.status = "failed";
  assert.equal(recoveryKey(goal, summary), undefined);
  gap.status = "unknown";
  goal.pending = ["change"];
  assert.equal(recoveryKey(goal, summary), undefined);
});
test("request diagnostics count new and repeated observations without logging content", (t) => {
  const old = process.env.RELAY_METRICS;
  t.after(() => {
    if (old === undefined) delete process.env.RELAY_METRICS;
    else process.env.RELAY_METRICS = old;
  });
  process.env.RELAY_METRICS = "1";
  const stats = requestGain();
  stats.item("commandExecution", "test", "private");
  assert.deepEqual(stats.take(), { observations: 1, distinct: 1, changes: 0 });
  stats.item("commandExecution", "test", "private");
  stats.item("commandExecution", "test", "updated");
  stats.item("fileChange");
  assert.deepEqual(stats.take(), { observations: 2, distinct: 1, changes: 1 });
});

test("correction flags unsupported behavior checks alongside other planning disagreements", async () => {
  const { capabilityAdvice } = await import("../src/goals/efficiency.ts");
  const row = (kind: string, surfaces: string[]) => ({
    parts: [{ strategy: { kind, surfaces } }],
  });
  assert.equal(
    capabilityAdvice([
      row("structural", ["filesystem"]),
      row("functionality", ["api"]),
    ]),
    "",
  );
  assert.match(
    capabilityAdvice([
      {},
      row("state", ["filesystem"]),
      row("functionality", ["structure"]),
    ]),
    /positions 2, 3/,
  );
});

test("the comparison switch preserves 5BB by default and isolates both experiments", async (t) => {
  const { efficiency } = await import("../src/goals/efficiency.ts");
  const prior = process.env.RELAY_EFFICIENCY;
  t.after(() => {
    if (prior === undefined) delete process.env.RELAY_EFFICIENCY;
    else process.env.RELAY_EFFICIENCY = prior;
  });
  delete process.env.RELAY_EFFICIENCY;
  assert.ok(!efficiency("bc") && !efficiency("bd"));
  for (const mode of ["base", "bc", "bd", "both", "invalid"]) {
    process.env.RELAY_EFFICIENCY = mode;
    assert.equal(efficiency("bc"), mode === "bc" || mode === "both");
    assert.equal(efficiency("bd"), mode === "bd" || mode === "both");
  }
});

test("shared observations preserve the action and each edge explanation without implying evidence", (t) => {
  const prior = process.env.RELAY_SHARED_OBSERVATION;
  process.env.RELAY_SHARED_OBSERVATION = "1";
  t.after(() => {
    if (prior === undefined) delete process.env.RELAY_SHARED_OBSERVATION;
    else process.env.RELAY_SHARED_OBSERVATION = prior;
  });
  const plain = { id: "A", version: 1, level: "F2" } as Check;
  const edge = {
    ...plain,
    id: "B",
    version: 3,
    challenge: { limits: [] },
  } as unknown as Check;
  const expand = workReport([plain, edge], [], true);
  const reason = "No second record appeared";
  const group = {
    artifact: "output",
    source: "@E1",
    attempt: "Read output",
    observed: "One record",
    verified: [
      { id: "A", reason: "Count matches" },
      { id: "B", reason },
    ],
  };
  const result = expand([group], []);
  assert.ok(Array.isArray(result));
  assert.deepEqual(
    result.map((r) => r.version),
    [1, 3],
  );
  assert.ok(result.every((r) => r.result === "unknown"));
  assert.equal(result[0].observed, "Read output — One record — Count matches");
  assert.deepEqual(result[1].probe, {
    attempt: "Read output",
    reason,
    measurements: [],
    finding: "rule held",
  });
  const single=expand([{...group,verified:[group.verified[1]]}],[]);
  assert.deepEqual(single,[result[1]]);
  assert.throws(()=>expand([{...group,verified:[]}],[]));
  assert.throws(()=>expand([{...group,verified:[group.verified[1],{id:"B",reason:"Different explanation"}]}],[]));
  for (const patch of [
    { verified: ["A", { id: "B", reason }] },
    { verified: [group.verified[0], group.verified[0]] },
    { verified: [{ id: "A", reason: "" }, group.verified[1]] },
    { verified: ["A", "A"] },
    { attempt: " " },
    { observed: "" },
    { result: "failed" },
    {
      verified: [group.verified[0], { id: "B", reason, finding: "violation" }],
    },
    { verified: [group.verified[0], { id: "B", reason: "" }] },
  ])
    assert.throws(() => expand([{ ...group, ...patch }], []));
  for (const patch of [
    { workflow: [{}] },
    { level: "F3" },
    { challenge: { limits: [{}] } },
    { retired: true },
  ])
    assert.throws(() =>
      workReport(
        [plain, { ...edge, ...patch } as Check],
        [],
        true,
      )([group], []),
    );
});

test("a second repair retains the revised requirement and requires a fresh review", () => {
  const first = correction(schema, old)!.expand({
    requirements: [{retain:1},{text:"retain originals"}],
    review:{resolved:["corrected scope"]},
    steps:["read","write"],
    stepTargets:[[1],[2]],
  });
  const second=correction(schema, first)!.expand({
    requirements:[{text:"save locally"},{retain:2}],
    steps:{unchanged:true},
    stepTargets:{unchanged:true},
    review:{resolved:["confirmed both corrections"]},
  });
  assert.equal(second.requirements[1].text,"retain originals");
  assert.deepEqual(second.steps,["read","write"]);
  assert.deepEqual(second.review.resolved,["confirmed both corrections"]);
});

test("short worker formats advertise only check IDs their decoder accepts", async t=>{
  const {sharedSchema}=await import("../src/goals/work-report.ts");
  const prior=process.env.RELAY_SHARED_OBSERVATION;
  process.env.RELAY_SHARED_OBSERVATION="1";
  t.after(()=>{if(prior===undefined)delete process.env.RELAY_SHARED_OBSERVATION;else process.env.RELAY_SHARED_OBSERVATION=prior});
  const checks=[
    {id:"normal",level:"F2"},{id:"edge",challenge:{limits:[]}},
    {id:"whole",workflow:[{}]},{id:"joined",workflow:[{}],challenge:{limits:[]}},
    {id:"limit",challenge:{limits:[{}]}},{id:"formal",level:"F3"},{id:"old",retired:true}
  ] as unknown as Check[];
  const formats=sharedSchema({},[],true,checks).anyOf.map(x=>x.properties as Record<string,any>);
  assert.deepEqual(formats.find(x=>x.verified)!.verified.items.properties.id.enum,["normal","edge"]);
  assert.deepEqual(formats.find(x=>x.confirmed)!.confirmed.items.anyOf.map((x:any)=>x.properties.id.enum),[["normal"],["edge"]]);
  const fullOnly=sharedSchema({},[],true,checks.slice(2));
  assert.doesNotMatch(JSON.stringify(fullOnly),/verified|confirmed|"enum":\[\]/);
});

test("scope corrections confirm only same-position reviewed cases with retained targets", async () => {
  const { planReviewFields } = await import("../src/goals/meaning.ts");
  const format = {properties:planReviewFields([]),required:["requirements","review"]};
  const previous = {...old,review:{
    scenarios:[{targets:[1],example:"unchanged"},{targets:[1,2],example:"joint"}],
    decisions:[{targets:[1],inputs:["A1"]},{targets:[],inputs:["A2"]}],
  }};
  const before = structuredClone(previous);
  assert.doesNotMatch(JSON.stringify(correction(format,previous)!.schema),/"confirm"/);
  const patch = correction(format,previous,true)!;
  assert.match(JSON.stringify(patch.schema),/"confirm"/);
  assert.doesNotMatch(JSON.stringify(format),/"confirm"/);
  const requirements=[{retain:1},{text:"revised"}];
  const review={decisions:[{confirm:1}],scenarios:[{confirm:1},{targets:[1,2],example:"corrected"}]};
  const full=patch.expand({requirements,review});
  assert.deepEqual(full.review.decisions,[previous.review.decisions[0]]);
  assert.deepEqual(full.review.scenarios,[previous.review.scenarios[0],review.scenarios[1]]);
  full.review.scenarios[0].targets.push(2);
  assert.deepEqual(previous,before);
  assert.deepEqual(review.decisions,[{confirm:1}]);
  for(const scenarios of [[{confirm:2}],[{confirm:1,extra:true}],[{confirm:1},{confirm:2}]])
    assert.throws(()=>patch.expand({requirements,review:{scenarios}}),/Rewrite/);
  assert.throws(()=>patch.expand({requirements:[{retain:1}],review}),/Rewrite/);
  assert.throws(()=>patch.expand({requirements,review:{decisions:[{confirm:1},{confirm:2}]}}),/Rewrite/);
});

test("independent review corrections cannot confirm disputed or joint entries",async()=>{
  const {planReviewFields}=await import("../src/goals/meaning.ts");
  const format={properties:planReviewFields([]),required:["requirements","review"]};
  const previous={...old,review:{
    scenarios:[{targets:[1],example:"same"},{targets:[1,2],example:"joint"}],
    decisions:[{targets:[2],inputs:["A2"]}]
  }};
  const patch=correction(format,previous,false,[2])!;
  const requirements=[{retain:1},{retain:2}];
  const scenarios=[{confirm:1},{targets:[1,2],example:"changed"}];
  assert.deepEqual(patch.expand({requirements,review:{scenarios}}).review.scenarios,
    [previous.review.scenarios[0],scenarios[1]]);
  assert.throws(()=>patch.expand({requirements,review:{scenarios:[{confirm:1},{confirm:2}]}}),/Rewrite/);
  assert.throws(()=>patch.expand({requirements,review:{decisions:[{confirm:1}]}}),/Rewrite/);
  assert.equal(correction(format,previous,false,[3]),undefined);
});

test("only unaffected joint tests can be confirmed in a targeted repair", async () => {
  const {planReviewFields}=await import("../src/goals/meaning.ts");
  const format={properties:planReviewFields([]),required:["requirements","review"]};
  const requirements=[{retain:1},{retain:2},{retain:3}];
  const workflows=[{targets:[1,3],action:"inspect"},{targets:[1,2],action:"compare"},{targets:[],action:"general"}];
  const previous={...old,requirements:[...old.requirements,{text:"check"}],review:{workflows,choices:[{targets:[1]}]}};
  const patch=correction(format,previous,false,[2])!;
  const fields=patch.schema.properties.review.properties;
  assert.deepEqual(fields.workflows.items.anyOf[0].properties.confirm.enum,[1]);
  assert.doesNotMatch(JSON.stringify(fields.choices),/"confirm"/);
  const expand=(items: unknown[],reqs:unknown[]=requirements) =>
    patch.expand({requirements:reqs,review:{workflows:items}}).review.workflows;
  const repaired=[{confirm:1},{...workflows[1],action:"updated"},workflows[2]];
  const result=expand(repaired);
  assert.deepEqual(result,[workflows[0],...repaired.slice(1)]);
  assert.ok("targets" in result[0]);
  result[0].targets.push(2);
  assert.deepEqual(workflows[0].targets,[1,3]);
  assert.throws(()=>expand([{confirm:1},{confirm:2},workflows[2]]),/Rewrite/);
  assert.throws(()=>expand([workflows[0],workflows[1],{confirm:3}]),/Rewrite/);
  assert.throws(()=>expand(repaired.slice(0,2)),/Rewrite/);
  assert.throws(()=>expand(repaired,[requirements[0],old.requirements[1],requirements[2]]),/Rewrite/);
  assert.throws(()=>expand([{confirm:1,action:"new"},...workflows.slice(1)]),/Rewrite/);
  for(const scope of [false,true]) {
    const field=correction(format,previous,scope)!.schema.properties.review.properties.workflows;
    assert.doesNotMatch(JSON.stringify(field),/"confirm"/);
  }
  const all=correction(format,previous,false,[1])!;
  assert.doesNotMatch(JSON.stringify(all.schema.properties.review.properties.workflows),/"confirm"/);
});

test("short confirmations cannot bypass human, stale or two-method review", () => {
  const check={id:"A",version:2,level:"F2"} as Check;
  const group={artifact:"output",source:"@E1",confirmed:[{id:"A",observed:"One result"}]};
  for(const override of [{outdated:true},{method:"human"}]){
    assert.throws(()=>workReport([{...check,...override} as Check],[],true)([group],[]),/full report/);
  }
  assert.throws(()=>workReport([check],[],true,["A"])([group],[]),/full report/);
});
