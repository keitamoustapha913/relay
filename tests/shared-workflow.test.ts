import test from "node:test";
import assert from "node:assert/strict";
import { workReport, sharedSchema } from "../src/goals/work-report.ts";
import type { Check } from "../src/goals/verification.ts";
import { expandWorkflow } from "../src/goals/shared-workflow.ts";

const members = ["read", "filter", "save"].map((id) => ({
  id,
  revision: 1,
  effective: 2,
}));
const checks = [
  { id: "A", version: 2, workflow: members, level: "F2" },
  {
    id: "B",
    version: 5,
    workflow: members.slice(1),
    level: "F2",
    challenge: { limits: [] },
  },
] as unknown as Check[];
const group = {
  source: "@E1",
  artifact: "records",
  start: "Three records including one private row",
  actions: [
    "Load the mixed dataset",
    "Run filter and save",
    "Read all exported rows",
  ],
  outcomes: [
    {
      requirement: "save",
      observed: "The saved file contained both public rows",
    },
    { requirement: "read", observed: "All three identifiers loaded" },
    { requirement: "filter", observed: "The private identifier was excluded" },
  ],
  combined: [
    { id: "A", observed: "The public identifiers survived the round trip" },
    {
      id: "B",
      observed: "The saved data excludes the private row",
      attempt: "Export a mixed set",
      reason: "The private marker was absent from every field",
    },
  ],
};
test("shared workflows reproduce separate explicit reports and still need evidence", (t) => {
  for (const key of ["RELAY_SHARED_OBSERVATION", "RELAY_SHARED_WORKFLOW"]) {
    const original = process.env[key];
    t.after(() => {
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    });
    process.env[key] = "1";
  }
  const schema = sharedSchema({}, [], true, checks);
  assert.match(JSON.stringify(schema), /"combined"/);
  const expand = workReport(checks, [], true);
  const reports = expand([group], []);
  const passes = group.combined.map(({ id, observed, attempt, reason }, i) => ({
    id,
    observed,
    workflow: {
      start: group.start,
      actions: group.actions,
      outcomes: members
        .slice(i)
        .map((m) => group.outcomes.find((o) => o.requirement === m.id)),
    },
    probe: attempt
      ? { attempt, reason, finding: "rule held", measurements: [] }
      : null,
  }));
  const separate = { source: group.source, artifact: group.artifact, passes };
  assert.deepEqual(reports, expand([separate], []));
  assert.ok(Array.isArray(reports));
  assert.deepEqual(
    reports.map((x) => [x.version, x.result]),
    [
      [2, "unknown"],
      [5, "unknown"],
    ],
  );
  assert.ok(JSON.stringify(group).length < JSON.stringify(separate).length);
  process.env.RELAY_SHARED_WORKFLOW = "0";
  assert.throws(() => expand([group], []));
  assert.doesNotMatch(
    JSON.stringify(sharedSchema({}, [], true, checks)),
    /"combined"/,
  );
});

test("shared workflows cannot erase contrary detail or mix revisions and unsupported checks", () => {
  const [a, b] = group.combined;
  for (const patch of [
    { combined: [a, a] },
    { combined: [a, { ...b, reason: "" }] },
    { combined: [a, { ...b, finding: "violation" }] },
    { outcomes: group.outcomes.slice(1) },
    { outcomes: [...group.outcomes, group.outcomes[0]] },
    {
      outcomes: [
        ...group.outcomes,
        { requirement: "other", observed: "contradiction" },
      ],
    },
    { actions: [] },
    { limitation: "incomplete" },
  ])
    assert.throws(() => expandWorkflow({ ...group, ...patch }, checks));
  for (const patch of [
    { retired: true },
    { outdated: true },
    { method: "human" },
    { level: "F3" },
    { challenge: { limits: [{}] } },
    { workflow: [{ ...members[1], effective: 3 }, members[2]] },
  ])
    assert.throws(() =>
      expandWorkflow(group, [checks[0], { ...checks[1], ...patch } as Check]),
    );
});

test("combined outcome choices exclude definitions and retired or unrelated members", async()=>{
  const {workflowShape}=await import("../src/goals/shared-workflow.ts");
  const extra={...checks[0],id:"C",workflow:[{...members[0],id:"unrelated"}]};
  const form=workflowShape([...checks,{...extra,retired:true}]);
  const outcomes= form.properties.outcomes as {maxItems:number;items:{properties:{requirement:{enum:string[]}}}};
  assert.deepEqual(outcomes.items.properties.requirement.enum,["read","filter","save"]);
  assert.equal(outcomes.maxItems,3);
  const added=(requirement:string)=>({...group,outcomes:[...group.outcomes,{requirement,observed:"Extra"}]});
  assert.throws(()=>expandWorkflow(added("definition"),checks),/Unassigned/);
  assert.throws(()=>expandWorkflow(added("unrelated"),[...checks,extra]),/Unassigned/);
  assert.equal(expandWorkflow(group,checks).passes.length,2);
});
