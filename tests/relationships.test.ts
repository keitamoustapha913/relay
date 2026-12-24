import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { closure, connect, mapSteps, type Link } from "../src/goals/relationships.ts";
import type { Goal } from "../src/goals/goal.ts";
import type { Specification, Requirement } from "../src/goals/specification.ts";
const home = mkdtempSync(join(tmpdir(), "relay-relationships-"));
process.env.CODEX_HOME = home;
test.after(() => rmSync(home, { recursive: true, force: true }));
const { preserve, reviewRequest, requirementList } = await import("../src/goals/specification.ts");
const { applyReview } = await import("../src/goals/coverage.ts");
const { saveGoal, loadGoal, handoff } = await import("../src/goals/goal.ts");
const { approve, approvedDocument } = await import("../src/goals/autonomous.ts");
const { observe, checks } = await import("../src/goals/observations.ts");
const review = { allowed: "Export", forbidden: "Leak", questions: [], findings: [], limitations: [] };
const row = (text: string, links: Link[] = []) => ({
  text,
  quote: text,
  source: "P",
  condition: "",
  exception: "",
  kind: "required",
  groups: [],
  links,
});
const feature = "Allow admins to export records.";
const privacy = "Hide private data in exports.";
const definition = "Private data includes email.";
const logging = "Log every export.";
const exception = "Demo exports are exempt from logging.";
const auth = "All admin actions require sign-in.";
const data = [
  {
    ...row(feature, [
      { relation: "constrained_by", target: 2, evidence: privacy, basis: "explicit", applies: "always" },
      { relation: "constrained_by", target: 4 },
    ]),
    categories: ["Admin"],
  },
  row(privacy, [{ relation: "defined_by", target: 3 }]),
  { ...row(definition), kind: "definition" },
  row(logging),
  {
    ...row(exception, [
      {
        relation: "exception_to",
        target: 4,
        applies: "conditional",
        scope: "demo only",
        basis: "explicit",
        evidence: exception,
      },
    ]),
    kind: "permitted",
  },
  { ...row(auth), governs: ["admin"] },
];
function goal(items: { text: string }[] = data): Goal {
  const g: Goal = { objective: items.map((r) => r.text).join("\n"), references: [], status: "paused", step: 0 };
  preserve(g);
  return g;
}
test("a goal follows governing paths, scopes exceptions and retains evidence in approved handoffs", () => {
  const g = goal();
  g.autonomous = { revisions: [], plan: { understanding: feature, steps: ["Export"], needs: [] } };
  applyReview(g, data, review);
  const graph = g.specification!.graph!;
  const result = closure(graph, "R001");
  assert.equal(result.reached.size, 6);
  assert.deepEqual([...closure(graph, "R002").reached], ["R002", "R003"]);
  assert.equal(closure(graph, "R004").included[0].target, "R005");
  const text = reviewRequest(g, "review R001")!;
  assert.doesNotMatch(requirementList(g, true), /undefined/);
  assert.match(text, /R002 → R003 · defined by.*Private data includes email/);
  assert.match(text, /R004 → R005 · exception · conditional · demo only/);
  assert.match(text, /REL-0001 v1.*explicit.*Hide private data/);
  approve(g);
  saveGoal("links", g);
  const restored = loadGoal("links")!;
  assert.equal(approvedDocument(restored), approvedDocument(g));
  assert.match(approvedDocument(restored), /R001 · Also check through linked rules · R003, R005/);
  assert.equal(reviewRequest(restored, "review R001"), text);
});
test("new members inherit a category rule and explicit exclusions remain local", () => {
  const billing = { ...row("Manage billing."), categories: ["admin"] };
  const g = goal([...data, billing]);
  applyReview(g, data, review);
  applyReview(g, [...data, billing], review);
  assert.ok(closure(g.specification!.graph!, "R007").reached.has("R006"));
  const exempt = {
    ...data[5],
    links: [{ relation: "applies_to", target: 7, applies: "excluded", scope: "outside admin" }],
  };
  applyReview(g, [...data.slice(0, 5), exempt, billing], review);
  const graph = g.specification!.graph!;
  assert.ok(!closure(graph, "R007").reached.has("R006"));
  assert.ok(closure(graph, "R001").reached.has("R006"));
  assert.match(reviewRequest(g, "review R007")!, /excluded · outside admin/);
  assert.match(JSON.stringify(handoff(g)), /Governs all admin/);
});
test("unknown and historical links do not grant exemptions, scope or execution order", () => {
  const rows = [
    row(feature, [
      { target: 2, relation: "depends_on", applies: "unknown", scope: "unconfirmed" },
      { target: 3, relation: "derived_from" },
    ]),
    row(privacy),
    row(definition),
  ];
  const g = goal(rows);
  applyReview(g, rows, review);
  const c = closure(g.specification!.graph!, "R001");
  assert.equal(c.reached.size, 1);
  assert.equal(c.skipped.length, 1);
  assert.match(reviewRequest(g, "review R001")!, /unknown · unconfirmed/);
  assert.equal(g.specification!.review!.readiness!.state, "retry");
  assert.match(g.specification!.review!.readiness!.repair.join(" "), /applicability of R002/);
  assert.doesNotMatch(requirementList(g), /Together for/);
});
test("dependency loops terminate while mandatory ordering loops need repair", () => {
  for (const relation of ["requires_before", "depends_on"] as const) {
    const rows = [row(feature, [{ target: 2, relation }]), row(privacy, [{ target: 1, relation }])];
    const g = goal(rows);
    applyReview(g, rows, review);
    assert.equal(closure(g.specification!.graph!, "R001").included.length, 2);
    assert.equal(g.specification!.review!.readiness!.state, relation === "requires_before" ? "retry" : "notes");
  }
});
test("invalid sources and missing conditions fail before changing the registry", () => {
  const g = goal();
  applyReview(g, data, review);
  const snapshot = JSON.stringify(g.specification);
  for (const l of [
    { evidence: "Invented claim" },
    { applies: "conditional", scope: "" },
    { basis: "imaginary" },
  ]) {
    assert.throws(
      () =>
        applyReview(
          g,
          [row(feature, [{ target: 2, relation: "depends_on", ...l } as Link]), ...data.slice(1)],
          review,
        ),
      /relationship evidence/,
    );
    assert.equal(JSON.stringify(g.specification), snapshot);
  }
});
test("conflicts ask for authority, exclusions do not, and inferred replacements cannot override rules", () => {
  for (const [relation, applies, state] of [
    ["conflicts_with", "always", "input"],
    ["conflicts_with", "excluded", "ready"],
    ["supersedes", "always", "retry"],
  ] as const) {
    const rows = [
      row(feature, [{ target: 2, relation, applies, scope: "separate environments", basis: "inferred" }]),
      row(privacy),
    ];
    const g = goal(rows);
    applyReview(g, rows, review);
    assert.equal(g.specification!.review!.readiness!.state, state);
  }
});
test("reordering, changing scope, retirement and reactivation preserve permanent edge identity", () => {
  const g = goal();
  applyReview(g, data, review);
  const swap = [...data];
  [swap[2], swap[3]] = [swap[3], swap[2]];
  const rows = swap.map((r) => ({
    ...r,
    links: r.links.map((l) => ({ ...l, target: l.target === 3 ? 4 : l.target === 4 ? 3 : l.target })),
  }));
  applyReview(g, rows, review);
  assert.ok(g.specification!.graph!.edges.every((e) => e.versions.length === 1));
  const scoped = {
    ...rows[0],
    links: [{ ...rows[0].links[0], applies: "conditional", scope: "only for admins" }, rows[0].links[1]],
  };
  applyReview(g, [scoped, ...rows.slice(1)], review);
  applyReview(g, [{ ...scoped, links: [rows[0].links[1]] }, ...rows.slice(1)], review);
  applyReview(g, rows, review);
  const e = g.specification!.graph!.edges[0];
  assert.equal(e.id, "REL-0001");
  assert.deepEqual(
    e.versions.map((v) => v.active),
    [true, true, false, true],
  );
  assert.match(reviewRequest(g, "review R002")!, /REL-0001 v3.*retired/);
});
test("a revised definition invalidates downstream observations only", () => {
  const first = { ...data[0], state: "specified", logic: '["fact","exported"]' };
  const last = { ...row("Generate reports."), state: "specified", logic: '["fact","reported"]' };
  const rows = [first, ...data.slice(1), last];
  const g = goal(rows);
  applyReview(g, rows, review);
  observe(
    g,
    ["R001", "R007"].map((id) => ({
      id,
      revision: 1,
      sample: "normal",
      facts: '{"exported":true,"reported":true}',
      evidence: "checked",
    })),
  );
  const spec = g.specification!;
  assert.match(checks(spec).join(" "), /2 confirmed/);
  spec.clarifications = ["Private data includes email and phone numbers."];
  const updated = { ...row(spec.clarifications[0]), source: "V1", kind: "definition" };
  const changes = [
    { action: "revise" as const, from: ["R003"], targets: [3], reason: "Added phones", source: "", quote: "" },
  ];
  applyReview(g, [first, rows[1], updated, ...rows.slice(3)], { ...review, changes });
  assert.deepEqual(spec.graph!.affected, ["R001", "R002", "R003"]);
  assert.match(checks(spec, "R001", true).join(" "), /Unknown.*Earlier evidence/);
  assert.match(checks(spec, "R007").join(" "), /Confirmed/);
  assert.match(reviewRequest(g, "review R001")!, /Reassess affected/);
});
test("large circular graphs are traversed without recursion or repeated edges", () => {
  const size = 10000;
  const requirements: Requirement[] = Array.from({ length: size }, (_, i) => ({
    ...row("Task " + i),
    id: "R" + i,
    match: "exact",
    revision: 1,
    meaning: {
      kind: "required",
      condition: "",
      exception: "",
      links: [{ relation: "depends_on", target: ((i + 1) % size) + 1 }],
    },
  }));
  const spec: Specification = { id: "test", files: [], requirements, review: { ...review, recheck: [] } };
  connect({ id: "test", files: [] }, spec);
  const c = closure(spec.graph!, "R0");
  assert.equal(c.reached.size, size);
  assert.equal(c.included.length, size);
});
test("approved step references include nested checks and only real ordering links change scheduling", () => {
  const g = goal();
  applyReview(g, data, review);
  const stepRules = mapSteps(g.specification!, [[1], [2]], 2);
  assert.ok(stepRules[0].includes("R005"));
  assert.deepEqual(stepRules[1], ["R002", "R003"]);
  g.autonomous = {
    revisions: [],
    plan: { understanding: feature, steps: ["Export", "Privacy"], needs: [], stepRules },
  };
  approve(g);
  assert.match(approvedDocument(g), /Check applicable rules · R002, R003/);
  for (const relation of ["requires_before", "depends_on"] as const) {
    const rows = [row(feature, [{ relation, target: 2 }]), row(privacy)];
    const h = goal(rows);
    applyReview(h, rows, review);
    const jobs = rows.map(() => ({ brief: "do", files: [], after: [] as number[] }));
    mapSteps(h.specification!, [[2], [1]], 2, { strategy: "parallel", reason: "test", jobs });
    assert.deepEqual(jobs[1].after, relation === "requires_before" ? [1] : []);
    if (relation === "requires_before")
      assert.throws(() => mapSteps(h.specification!, [[1], [2]], 2), /must come before/);
    assert.throws(() => mapSteps(h.specification!, [[3]], 1), /match steps/);
  }
});

test("equivalence follows both ways, while origins and task links do not create extra obligations", () => {
  const rows = [
    row(feature, [
      { relation: "equivalent_to", target: 2 },
      { relation: "implements", target: 4 },
    ]),
    row(privacy, [{ relation: "verified_by", target: 3 }]),
    row(definition, [{ relation: "derived_from", target: 4 }]),
    row(logging),
    row(exception, [{ relation: "refines", target: 2 }]),
  ];
  const g = goal(rows);
  applyReview(g, rows, review);
  const c = closure(g.specification!.graph!, "R001");
  assert.deepEqual([...c.reached], ["R001", "R002", "R003", "R005"]);
  assert.ok(closure(g.specification!.graph!, "R002").reached.has("R001"));
  assert.equal(closure(g.specification!.graph!, "R004").reached.size, 1);
});

test("contradictory scopes and inferred exemptions require a source recheck", () => {
  const rows = [
    row(feature, [
      { relation: "applies_to", target: 2, scope: "demo", applies: "always" },
      { relation: "applies_to", target: 2, scope: "demo", applies: "excluded" },
    ]),
    row(logging),
    row(exception, [
      { relation: "exception_to", target: 2, scope: "demo", applies: "conditional", basis: "inferred" },
    ]),
  ];
  const g = goal(rows);
  applyReview(g, rows, review);
  const readiness = g.specification!.review!.readiness!;
  assert.equal(readiness.state, "retry");
  assert.match(readiness.repair.join(" "), /conflicting applicability.*authorizes an exception/);
});

test("a documented replacement can reference historical context without retiring any other rule", () => {
  const update = "Use the new export instead of the old export.";
  const rows = [
    {
      ...row(update, [
        { relation: "supersedes", target: 2, evidence: update, applies: "always", basis: "explicit" },
      ]),
      state: "specified",
    },
    { ...row("Old export."), kind: "context" },
    row(privacy),
  ];
  const g = goal(rows);
  applyReview(g, rows, review);
  assert.equal(g.specification!.review!.readiness!.state, "ready");
  assert.match(reviewRequest(g, "review R001")!, /replaces R002/);
  assert.equal(g.specification!.registry!.entries.filter((e) => !e.closed).length, 3);
});

test("category matches never widen conditional restrictions supplied on the feature", () => {
  const items = [
    {
      ...row(feature, [{ relation: "constrained_by", target: 2, scope: "except demos", applies: "conditional" }]),
      categories: ["exports"],
    },
    { ...row(logging), governs: ["exports"], exception: "demos" },
    { ...row("Export billing records."), categories: ["exports"] },
  ];
  const g = goal(items);
  applyReview(g, items, review);
  const graph = g.specification!.graph!;
  assert.equal(graph.edges.length, 2);
  for (const id of ["R001", "R003"]) {
    const c = closure(graph, id);
    assert.equal(c.included.length, 1);
    assert.equal(c.included[0].edge.versions[0].applies, "conditional");
  }
});

const { checkCompletion } = await import("../src/goals/observations.ts");
const { recordVerification } = await import("../src/goals/verification.ts");
const { inspectSaved } = await import("../src/goals/completion.ts");
function verifiedPair() {
  const rows = [
    row(feature, [{ target: 2, relation: "constrained_by", basis: "explicit", evidence: privacy }]),
    row(privacy),
  ];
  const g = goal(rows);
  applyReview(g, rows, review);
  recordVerification(
    g,
    [1, 2].map((n) => ({
      id: "VER-000" + n,
      version: 1,
      method: "Read the exported records",
      artifact: "export.csv",
      observed: n === 1 ? "The CSV contained both requested records" : "Only the public identifiers remained",
      result: "passed",
      implementation: "implemented",
      limitation: "",
    })),
  );
  g.status = "done";
  checkCompletion(g);
  assert.equal(g.status, "done");
  return g;
}
test("a missing endpoint revision blocks completion, approval and reuse after restart", () => {
  const g = verifiedPair();
  g.specification!.graph!.edges[0].versions[0].toVersion = 99;
  checkCompletion(g);
  assert.equal(g.status, "blocked");
  g.autonomous = { revisions: [], plan: { understanding: feature, steps: ["Export"], needs: [] } };
  assert.throws(() => approve(g), /REL-0001/);
  g.status = "done";
  saveGoal("invalid", g);
  const restored = loadGoal("invalid")!;
  inspectSaved(restored);
  assert.equal(restored.status, "blocked");
  assert.match(reviewRequest(restored, "review R001")!, /REL-0001.*R002.*99/);
});
test("duplicate IDs, altered evidence, missing links and accidental history edits cannot certify work", () => {
  for (const fault of [
    "duplicate",
    "quote",
    "scope",
    "missing",
    "revision",
    "empty",
    "source",
    "target",
    "type",
    "retired",
  ]) {
    const g = verifiedPair(),
      graph = g.specification!.graph!,
      edge = graph.edges[0],
      v = edge.versions[0];
    switch (fault) {
      case "duplicate":
        graph.edges.push(structuredClone(edge));
        break;
      case "quote":
        v.evidence = "Unsupported quote";
        break;
      case "scope":
        v.scope = "Only on weekends";
        break;
      case "missing":
        graph.edges = [];
        break;
      case "revision":
        v.revision = 7;
        break;
      case "empty":
        edge.versions = [];
        break;
      case "source":
        v.source = "V88";
        break;
      case "target":
        edge.to = edge.from;
        break;
      case "type":
        edge.type = "requires_before";
        break;
      case "retired":
        v.active = false;
        break;
    }
    checkCompletion(g);
    assert.equal(g.status, "blocked", fault);
    assert.match(reviewRequest(g, "review")!, /relationship/i);
  }
});
test("evidence-only corrections keep the requirement ID and reopen only the affected check", () => {
  const g = verifiedPair(),
    spec = g.specification!;
  applyReview(
    g,
    [
      row(feature, [{ relation: "constrained_by", target: 2, basis: "explicit", evidence: "private data" }]),
      row(privacy),
    ],
    review,
  );
  const e = spec.graph!.edges[0];
  assert.equal(e.versions.length, 2);
  assert.equal(spec.requirements![0].revision, 1);
  assert.deepEqual(spec.graph!.affected, ["R001"]);
  assert.match(reviewRequest(g, "review R002")!, /REL-0001 v2.*Evidence changed/);
  assert.equal(spec.verification!.checks.filter((c) => !c.retired && c.reports.length).length, 1);
});
test("an existing but superseded endpoint revision cannot certify the current result", () => {
  const g = verifiedPair(),
    s = g.specification!;
  s.clarifications = ["Remove email and phone numbers."];
  applyReview(
    g,
    [row(feature, [{ relation: "constrained_by", target: 2 }]), { ...row(s.clarifications[0]), source: "V1" }],
    {
      ...review,
      changes: [
        { action: "revise", from: ["R002"], targets: [2], source: "", quote: "", reason: "Updated privacy" },
      ],
    },
  );
  const v = s.graph!.edges[0].versions.at(-1)!;
  assert.equal(v.toVersion, 2);
  assert.match(reviewRequest(g, "review R002")!, /Requirement revision changed/);
  delete s.graph!.digest;
  v.toVersion = 1;
  assert.match(reviewRequest(g, "review")!, /REL-0001.*R002 revision 1.*outdated/);
});
test("a scope edit never consumes the permanent ID of another surviving scope", () => {
  const rows = (...scopes: string[]) => [
    row(
      feature,
      scopes.map((scope) => ({ target: 2, scope, applies: "conditional", relation: "depends_on" })),
    ),
    row(privacy),
  ];
  const g = goal(rows("internal", "external"));
  applyReview(g, rows("internal", "external"), review);
  applyReview(g, rows("partners", "internal"), review);
  const edges = g.specification!.graph!.edges;
  assert.equal(edges[0].versions.at(-1)!.scope, "internal");
  assert.equal(edges[1].versions.at(-1)!.scope, "partners");
  assert.equal(edges[1].versions.at(-1)!.review!.reason.includes("Applicability changed"), true);
});
test("an unchanged review and restart retain the same history and earlier edits are detected", () => {
  const g = verifiedPair(),
    s = g.specification!;
  const rows = [
    row(feature, [
      { relation: "constrained_by" as const, target: 2, basis: "explicit" as const, evidence: "private data" },
    ]),
    row(privacy),
  ];
  applyReview(g, rows, review);
  const before = structuredClone(s.graph!.edges);
  applyReview(g, rows, review);
  saveGoal("history", g);
  const restored = loadGoal("history")!;
  assert.deepEqual(restored.specification!.graph!.edges, before);
  assert.match(reviewRequest(restored, "review R001")!, /Supported.*Evidence changed/);
  restored.specification!.graph!.edges[0].versions[0].evidence = "invented history";
  assert.match(reviewRequest(restored, "review")!, /history has changed/);
});
