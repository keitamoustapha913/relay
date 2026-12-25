import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collect, explain, stepContext } from "../src/goals/governing.ts";
import { mapSteps, connect, type Link } from "../src/goals/relationships.ts";
import type { Specification, Requirement } from "../src/goals/specification.ts";
import type { Review } from "../src/goals/meaning.ts";
import type { Goal } from "../src/goals/goal.ts";
const home = mkdtempSync(join(tmpdir(), "relay-closure-"));
process.env.CODEX_HOME = home;
test.after(() => rmSync(home, { recursive: true, force: true }));
const { recordVerification, observe } = await import("./reviewed.ts");
const { preserve, reviewRequest } = await import("../src/goals/specification.ts");
const { applyReview } = await import("../src/goals/coverage.ts");
const { saveGoal, loadGoal } = await import("../src/goals/goal.ts");
const { approve, approvedDocument, stepDocument } = await import("../src/goals/autonomous.ts");
const review = { allowed: "Export", forbidden: "Leak", questions: [], findings: [], limitations: [] };
const row = (text: string, links: Link[] = []) => ({
  text,
  quote: text,
  source: "P",
  condition: "",
  exception: "",
  kind: "required",
  state: "specified",
  groups: [],
  links,
  scope: { feature: true, allOf: [], definitions: [] },
});
const dep = (target: number, scope = ""): Link => ({
  target,
  relation: "depends_on",
  scope,
  applies: scope ? "conditional" : "always",
});
function goal<T extends { text: string }>(items: T[], details: Review = review) {
  const g: Goal = { objective: items.map((r) => r.text).join("\n"), references: [], status: "paused", step: 0 };
  preserve(g);
  applyReview(g, items, details);
  return g;
}
function plan(g: Goal, targets: number[][]) {
  const spec = g.specification!;
  g.autonomous = {
    revisions: [],
    plannedAccess: "workspace only",
    plan: {
      steps: targets.map((_, i) => "Step " + (i + 1)),
      understanding: "Build",
      needs: [],
      stepRoots: targets.map((ns) => ns.map((n) => spec.requirements![n - 1].id)),
      stepRules: mapSteps(spec, targets, targets.length),
    },
  };
  approve(g);
}
const read = (g: Goal, ids = ["R001"]) => collect(g.specification!, ids);
test("conditions flow through shared paths without duplicating duties or promoting unrelated rules", () => {
  const g = goal([
    row("Export", [dep(2, "administrators"), dep(3, "financial operations")]),
    row("Admin access", [dep(4)]),
    row("Billing", [dep(4)]),
    row("Code", [dep(5)]),
    row("Check expiry"),
    row("Unrelated"),
  ]);
  const result = read(g);
  assert.deepEqual(
    result.entries.map((e) => e.state),
    ["always", "conditional", "conditional", "conditional", "conditional"],
  );
  assert.deepEqual(
    result.entries[3].via.map((v) => v.from),
    ["R002", "R003"],
  );
  assert.equal(result.entries.filter((e) => e.row.id === "R005").length, 1);
  assert.match(explain(result).join("\n"), /administrators[\s\S]*financial operations/);
  assert.equal(read(g, ["R001", "R003"]).entries.find((e) => e.row.id === "R005")!.state, "always");
});
test("a later unconditional path upgrades downstream rules even inside a cycle", () => {
  const g = goal([
    row("Root", [dep(2, "optional path"), dep(3)]),
    row("Short", [dep(4)]),
    row("Long", [dep(5)]),
    row("Shared", [dep(2)]),
    row("Bridge", [dep(2)]),
  ]);
  const r = read(g);
  assert.equal(r.entries.length, 5);
  assert.ok(r.entries.every((e) => e.state === "always"));
});
test("unknown branches stay unresolved, excluded branches stop and verification duties retain their scope", () => {
  const g = goal([
    row("Export", [
      { ...dep(2), applies: "unknown", scope: "unknown role" },
      { ...dep(3), applies: "excluded", scope: "demo only" },
      { relation: "verified_by", target: 6 },
    ]),
    row("Role", [dep(4)]),
    row("Demo", [dep(5)]),
    row("Sign in"),
    row("Sample records"),
    row("Check file"),
  ]);
  const c = read(g);
  assert.equal(c.readiness, "Incomplete");
  const lookup = (id: string) => c.entries.find((e) => e.row.id === id);
  assert.equal(lookup("R004")!.state, "unknown");
  assert.equal(lookup("R003")!.state, "excluded");
  assert.ok(!lookup("R005"));
  assert.equal(lookup("R006")!.action, "Verify");
  assert.match(explain(c).join("\n"), /demo only/);
});
test("case facts affect only their path and cannot suppress another valid route", () => {
  const branch = (text: string, key: string) => ({
    ...row(text, [dep(3)]),
    logic: JSON.stringify(["implies", ["fact", key], ["fact", "code"]]),
  });
  const g = goal([
    branch("If admin require code.", "admin"),
    branch("If financial require code.", "financial"),
    row("Confirmation code"),
  ]);
  for (const [a, b, state] of [
    [false, true, "always"],
    [true, false, "always"],
    [false, false, "excluded"],
    [false, undefined, "unknown"],
  ] as const) {
    const c = collect(g.specification!, ["R001", "R002"], {
      facts: new Map<string, unknown>([
        ["R001", { admin: a }],
        ["R002", { financial: b }],
      ]),
    });
    assert.equal(c.entries.find((e) => e.row.id === "R003")!.state, state);
  }
});
test("missing appendix, unresolved authority and conflicts are distinguished", () => {
  const missing = goal([row("Follow Appendix C for privacy.")]);
  assert.equal(read(missing).readiness, "Incomplete");
  assert.match(reviewRequest(missing, "review R001")!, /Missing reference · Appendix C/);
  const resolved = goal([
    row("Follow Appendix C for privacy."),
    row("# Appendix C — Privacy"),
    row("Omit emails."),
  ]);
  assert.equal(read(resolved).readiness, "Complete");
  const g = goal([row("Export addresses", [{ relation: "conflicts_with", target: 2 }]), row("Omit addresses")]);
  assert.equal(read(g).readiness, "Conflicting");
  assert.equal(
    read(goal([row("Send records")], { ...review, questions: ["Which account?"] })).readiness,
    "Blocked",
  );
  assert.equal(
    read(goal([row("Send records")], { ...review, limitations: ["Only a sample"] })).readiness,
    "Complete with notes",
  );
});
test("unknown scope pairs without links and missing roots cannot claim completeness", () => {
  const g = goal([
    row("New feature"),
    { ...row("Admin access"), scope: { feature: false, allOf: [], definitions: [] }, governs: ["admin"] },
  ]);
  assert.match(read(g).issues.join(" "), /R002 applies to R001/);
  assert.equal(read(g, ["R900"]).readiness, "Incomplete");
  assert.equal(read(g, []).readiness, "Incomplete");
});
test("preserves authority and all three review methods across restart and step reuse", () => {
  const text = "Build a beautiful collapsible sidebar exactly 240 px wide.";
  const g = goal([
    {
      ...row(text, [dep(2), dep(3)]),
      action: "Collapse",
      logic: '["eq","width","240","px"]',
      parts: [
        { level: "F1", method: "visual", quote: "beautiful" },
        { level: "F2", method: "scenario", quote: "collapsible" },
        { level: "F3", method: "numeric", quote: "240 px" },
      ],
    },
    row("Navigation"),
    { ...row("Prefer blue"), kind: "preference" },
  ]);
  plan(g, [[2], [1]]);
  g.autonomous!.evidence![0] = "Checked navigation";
  saveGoal("saved", g);
  const restored = loadGoal("saved")!;
  const c = stepContext(restored, [2])!;
  const textOut = explain(c).join("\n");
  assert.match(textOut, /F1 · Inspect appearance[\s\S]*F2 · Test behavior[\s\S]*F3 · Check quantities/);
  assert.match(textOut, /reuse the result of step 1/);
  assert.match(textOut, /Recommended · Consider/);
  assert.equal(approvedDocument(restored), approvedDocument(g));
});
test("focused assignments preserve the approved source and permission boundaries and validate approval first", () => {
  const g = goal(Array.from({ length: 45 }, (_, i) => row("Feature " + (i + 1) + ".")));
  plan(
    g,
    Array.from({ length: 45 }, (_, i) => [i + 1]),
  );
  const doc = approvedDocument(g),
    brief = stepDocument(g, [1]);
  assert.ok(brief.length < doc.length);
  assert.match(brief, /workspace only[\s\S]*Step guidance[\s\S]*R001 v1/);
  assert.ok(brief.includes(g.objective));
  assert.equal(stepDocument(g, []), doc);
  appendFileSync(g.autonomous!.approved!, "changed");
  assert.throws(() => stepDocument(g, [1]), /has changed/);
});
test("ten thousand circular dependencies are collected iteratively", () => {
  const size = 10000;
  const requirements: Requirement[] = Array.from({ length: size }, (_, i) => ({
    id: "R" + i,
    revision: 1,
    quote: "Item " + i,
    text: "Task " + i,
    match: "exact",
    source: "P",
    meaning: {
      kind: "required",
      condition: "",
      exception: "",
      links: [dep(((i + 1) % size) + 1, i === 0 ? "only when active" : "")],
    },
  }));
  const spec: Specification = { id: "test", files: [], review: { ...review, recheck: [] }, requirements };
  connect({ id: "old", files: [] }, spec);
  const c = collect(spec, ["R0"]);
  assert.equal(c.entries.length, size);
  assert.equal(c.entries.at(-1)!.state, "conditional");
});
test("a task follows implements to its checks while original sources stay informational", () => {
  const g = goal([
    row("Build navigation", [{ relation: "implements", target: 2 }]),
    row("Support the keyboard", [
      { relation: "verified_by", target: 3 },
      { relation: "derived_from", target: 4 },
    ]),
    row("Tab through the screen"),
    row("Earlier design"),
  ]);
  const c = read(g);
  assert.deepEqual(
    c.entries.map((e) => e.row.id),
    ["R001", "R002", "R003"],
  );
  assert.equal(c.entries[2].action, "Verify");
});
test("sample-specific summaries are isolated from the saved plan and other samples", async () => {
  const { checks } = await import("../src/goals/observations.ts");
  const g = goal([
    { ...row("If admin require a code.", [dep(2)]), logic: '["implies",["fact","admin"],["fact","code"]]' },
    row("Validate the confirmation code."),
  ]);
  plan(g, [[1]]);
  const doc = approvedDocument(g);
  observe(
    g,
    [false, true].map((admin) => ({
      id: "R001",
      revision: 1,
      sample: String(admin),
      facts: JSON.stringify({ admin, code: true }),
      evidence: "observed",
    })),
  );
  const lines = checks(g.specification!, "R001", true).filter((l) => l.includes("Linked rules"));
  assert.match(lines[0], /2 excluded/);
  assert.match(lines[1], /2 applicable/);
  assert.equal(approvedDocument(g), doc);
  assert.equal(stepContext(g, [1])!.entries[1].state, "conditional");
});
test("changed governing rules rebuild the step and invalidate reuse hints without touching unrelated work", () => {
  const g = goal([row("Generate report", [dep(2)]), row("Use blue."), row("Write help.")]);
  assert.equal(read(g).entries[1].row.text, "Use blue.");
  g.specification!.clarifications = ["Use red."];
  applyReview(g, [row("Generate report", [dep(2)]), { ...row("Use red."), source: "V1" }, row("Write help.")], {
    ...review,
    changes: [{ action: "revise", reason: "Change color", source: "", quote: "", targets: [2], from: ["R002"] }],
  });
  const c = collect(g.specification!, ["R001"], { verified: new Map([["R002", 1]]) });
  assert.equal(c.entries[1].row.text, "Use red.");
  assert.doesNotMatch(c.entries[1].action, /reuse the result/);
  assert.deepEqual(g.specification!.graph!.affected, ["R001", "R002"]);
});
test("planner, original and lean builders reconstruct the selected step on restart", async () => {
  const { pairedInput } = await import("../src/pair/pair.ts");
  const g = goal([row("Export", [dep(2, "for administrators")]), row("Sign in"), row("Help")]);
  plan(g, [[1], [3]]);
  const model = { model: "test", modelReasoningEffort: "medium" as const };
  for (const optimized of [false, true]) {
    g.pair = { optimized, planner: model, builder: model, step: 1, assignment: "Export" };
    saveGoal("pair", g);
    const restored = loadGoal("pair")!;
    assert.match(JSON.stringify(pairedInput(restored, "", "workspace")), /Governing requirements · R001/);
    delete restored.pair!.assignment;
    restored.pair!.report = "Review progress";
    assert.match(JSON.stringify(pairedInput(restored, "", "workspace")), /Governing requirements · R001/);
  }
});

const { checkCompletion } = await import("../src/goals/observations.ts");
const { assessment } = await import("../src/goals/verification.ts");
function reportAll(g: Goal) {
  recordVerification(
    g,
    assessment(g.specification!).items.map(({ check }) => ({
      id: check.id,
      version: check.version,
      method: "Inspected the exported rows",
      artifact: "Export preview",
      implementation: "implemented",
      result: "passed",
      observed:
        check.requirement === "R001" ? "Both contacts appeared in the export" : "The columns contained names only",
      limitation: "",
    })),
  );
  g.status = "done";
  checkCompletion(g);
}
const uncertain: Link = {
  target: 2,
  relation: "constrained_by",
  applies: "unknown",
  scope: "Does privacy cover this export?",
};
test("an unresolved mandatory connection prevents approval and completion even when all checks pass", () => {
  const g = goal([row("Export contacts.", [uncertain]), row("Hide private fields.")]);
  assert.equal(g.specification!.review!.readiness!.state, "retry");
  assert.throws(() => plan(g, [[1], [2]]), /not ready/);
  delete g.autonomous;
  reportAll(g);
  assert.equal(assessment(g.specification!).gaps.length, 0);
  assert.equal(g.status, "blocked");
  assert.match(reviewRequest(g, "review")!, /Completion on hold.*R002/);
});
test("known conditions, exclusions and unrelated suggestions do not prevent completion", () => {
  for (const applies of ["conditional", "excluded", "unknown"] as const) {
    const g = goal([
      row("Export contacts.", [{ ...uncertain, applies }]),
      { ...row("Hide private fields."), kind: applies === "unknown" ? "preference" : "required" },
    ]);
    reportAll(g);
    assert.equal(g.status, "done", applies);
  }
});
test("a missing definition used by mandatory work blocks a saved result even with old ready flag", () => {
  const g = goal([
    row("Export data.", [{ target: 2, relation: "defined_by" }]),
    { ...row("Follow Appendix C for privacy."), kind: "definition" },
  ]);
  g.specification!.review!.readiness = { state: "ready", repair: [], warnings: [] };
  reportAll(g);
  assert.equal(g.status, "blocked");
  g.status = "done";
  saveGoal("unsafe", g);
  const restored = loadGoal("unsafe")!;
  assert.match(reviewRequest(restored, "review")!, /Completion on hold.*Appendix C/);
  assert.equal(restored.status, "paused");
});
test("failed checks override old plan evidence in dependent step guidance", () => {
  const g = goal([row("Export contacts.", [dep(2)]), row("Hide private fields.")]);
  plan(g, [[2], [1]]);
  g.autonomous!.evidence![0] = "Privacy checked";
  recordVerification(g, [
    {
      id: "VER-0002",
      version: 1,
      method: "Read the export",
      artifact: "Export preview",
      implementation: "implemented",
      result: "failed",
      observed: "Private data visible",
      limitation: "",
    },
  ]);
  assert.doesNotMatch(explain(stepContext(g, [2])!).join("\n"), /reuse the result of step 1/);
});
test("an earlier approval with an unresolved rule keeps only independent mapped work available", async () => {
  const { guardResume } = await import("../src/goals/completion.ts");
  const g = goal([
    row("Export contacts.", [{ ...uncertain, applies: "always", scope: "" }]),
    row("Hide private fields."),
    row("Write help."),
    row("Review the result."),
  ]);
  plan(g, [[1], [2], [3], [1, 4]]);
  const v = g.specification!.graph!.edges[0].versions.at(-1)!;
  v.applies = "unknown";
  v.scope = "Does privacy cover this export?";
  // Simulate a coherent older record. Changing just the graph is corruption.
  delete g.specification!.graph!.digest;
  delete g.specification!.registry!.reviewedDigest;
  delete v.review;
  Object.assign(g.specification!.requirements![0].meaning!.links[0], { applies: v.applies, scope: v.scope });
  guardResume(g);
  assert.deepEqual(g.autonomous!.execution!.hold!.allowed, [2, 3]);
  guardResume(g);
  assert.equal(g.autonomous!.execution!.history.length, 1);
});
