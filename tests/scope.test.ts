import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { assignScopes, scopeLines, type CategoryRule, type Scope } from "../src/goals/scope.ts";
import { closure, mapSteps, type Link } from "../src/goals/relationships.ts";
import type { Meaning } from "../src/goals/meaning.ts";
import type { Requirement } from "../src/goals/specification.ts";
import type { Goal } from "../src/goals/goal.ts";
const home = mkdtempSync(join(tmpdir(), "relay-scope-"));
process.env.CODEX_HOME = home;
test.after(() => rmSync(home, { recursive: true, force: true }));
const { recordVerification } = await import("./reviewed.ts");
const { preserve, reviewRequest, requirementList } = await import("../src/goals/specification.ts");
const { applyReview } = await import("../src/goals/coverage.ts");
const { saveGoal, loadGoal, handoff } = await import("../src/goals/goal.ts");
const { approve, approvedDocument } = await import("../src/goals/autonomous.ts");
const { observe, checks } = await import("../src/goals/observations.ts");
const review = {
  allowed: "View a page",
  forbidden: "Ignore restrictions",
  questions: [],
  findings: [],
  limitations: [],
};
function item(text: string, categories?: string[], governs: string[] = [], allOf: string[] = []) {
  const scope: Scope = { feature: !!categories, allOf, definitions: [] };
  return {
    text,
    quote: text,
    source: "P",
    condition: "",
    exception: "",
    kind: "required" as Meaning["kind"],
    state: "specified" as const,
    categories: categories ?? [],
    governs,
    scope,
    links: [] as Link[],
  };
}
function define(child: string, parent: string, relation: CategoryRule["relation"] = "subset") {
  const r = item(child + (relation === "subset" ? " belongs to " : " is another name for ") + parent + ".");
  r.kind = "definition";
  r.scope.definitions.push({ child, parent, relation, evidence: r.quote });
  return r;
}
function make(items: ReturnType<typeof item>[]): Goal {
  const g: Goal = { objective: items.map((r) => r.text).join("\n"), references: [], status: "paused", step: 0 };
  preserve(g);
  applyReview(g, items, review);
  return g;
}
const page = item("Build the billing screen.", ["billing"]);
const dark = item("Every page supports dark mode.", undefined, ["page"]);
const auth = item("Admin pages require authentication.", undefined, ["admin page"]);
const global = item("All features support keyboard navigation.", undefined, ["*"]);
const definitions = [
  define("billing", "admin screen"),
  define("admin page", "admin screen", "equivalent"),
  define("admin page", "page"),
];
const rows = [page, dark, auth, global, ...definitions];

test("hierarchy, equivalent names and project-wide rules reach plans, compaction and approved sessions", () => {
  const g = make(rows);
  const spec = g.specification!;
  assert.deepEqual(mapSteps(spec, [[1]], 1), [["R001", "R002", "R003", "R004"]]);
  assert.match(reviewRequest(g, "review R001")!, /S-R002 → R001 · always · page · inherited through billing/);
  assert.match(requirementList(g, true), /Always 3 · Conditional 0 · Excluded 0 · Unknown 0/);
  assert.match(JSON.stringify(handoff(g)), /Scope S-R004 · every feature/);
  g.autonomous = {
    revisions: [],
    plan: { understanding: page.text, steps: ["Build"], needs: [], stepRules: mapSteps(spec, [[1]], 1) },
  };
  approve(g);
  saveGoal("billing", g);
  const restored = loadGoal("billing")!;
  assert.equal(approvedDocument(restored), approvedDocument(g));
  assert.match(approvedDocument(restored), /Check applicable rules · R001, R002, R003, R004/);
});
test("new members inherit previous rules with the same scope identity across reordering", () => {
  const help = item("Create a public help page.", ["page"]);
  const g = make(rows);
  g.specification!.clarifications = [help.text];
  applyReview(g, [{ ...help, source: "V1" }, ...rows], review);
  assert.deepEqual([...closure(g.specification!.graph!, "R008").reached], ["R008", "R002", "R004"]);
  assert.match(reviewRequest(g, "review R002")!, /Scope S-R002 v1/);
  assert.match(reviewRequest(g, "review R008")!, /S-R003 → R008 · unknown/);
});
test("OR categories and all required dimensions are checked together", () => {
  const labels = ["role:admin", "data:personal", "environment:production"];
  const rule = item(
    "Protect administrative exports or reports containing private data in production.",
    undefined,
    ["operation:report", "operation:export"],
    labels,
  );
  const yes = item("Export user data.", ["operation:export", ...labels]);
  const no = item("Generate reports.", ["operation:report", ...labels.slice(0, 2)]);
  const g = make([yes, no, rule, item("Add download.", [])]);
  const report = requirementList(g, true);
  assert.match(report, /Always 1 · Conditional 0 · Excluded 0 · Unknown 2/);
  assert.match(report, /Missing categories · R004/);
  assert.match(
    report,
    /\(operation:export or operation:report\) and data:personal and environment:production and role:admin/,
  );
  assert.deepEqual(mapSteps(g.specification!, [[2]], 1), [["R002"]]);
});
test("a documented exclusion affects one rule only, an inferred exclusion requires review", () => {
  const help = item("Public help is exempt from authentication.", ["page"]);
  help.links = [
    {
      target: 3,
      relation: "constrained_by",
      basis: "explicit",
      scope: "public help",
      applies: "excluded",
      evidence: help.quote,
    },
  ];
  const g = make([help, dark, auth]);
  assert.match(requirementList(g, true), /Always 1 · Conditional 0 · Excluded 1 · Unknown 0/);
  assert.deepEqual(mapSteps(g.specification!, [[1]], 1), [["R001", "R002"]]);
  help.links[0].basis = "inferred";
  const h = make([help, dark, auth]);
  assert.equal(h.specification!.review!.readiness!.state, "retry");
  assert.match(reviewRequest(h, "review R001")!, /S-R003 → R001 · unknown/);
});
test("runtime applicability uses exact phase 4J boundaries and missing facts remain unknown", () => {
  const r = {
    ...item("Process uploads over 10 MB in the background.", undefined, ["upload"]),
    condition: "over 10 MB",
    logic: '["implies",["gt","size","10","MB"],["fact","background"]]',
  };
  const g = make([r, item("Upload a file.", ["upload"])]);
  assert.match(requirementList(g, true), /Conditional 1/);
  observe(
    g,
    ["10", "10.1", ""].map((size, i) => ({
      id: "R001",
      revision: 1,
      sample: "file " + i,
      evidence: "Measured",
      facts: JSON.stringify(size ? { size: { value: size, unit: "MB" }, background: true } : { background: true }),
    })),
  );
  const report = checks(g.specification!, "R001", true).join("\n");
  assert.match(report, /file 0.*\n.*Applies to this case · No/);
  assert.match(report, /file 1.*\n.*Applies to this case · Yes/);
  assert.match(report, /file 2.*\n.*Applies to this case · Unknown/);
  assert.match(report, /Reported rule checks · Unknown/);
});
test("a change from admin to all pages affects newly covered work and preserves the earlier scope", () => {
  const g = make([
    page,
    auth,
    ...definitions,
    item("Add home page.", ["page"]),
    item("Write report.", ["report"]),
  ]);
  const spec = g.specification!;
  const update = item("All pages require authentication.", undefined, ["page"]);
  spec.clarifications = [update.quote];
  applyReview(
    g,
    [
      page,
      { ...update, source: "V1" },
      ...definitions,
      item("Add home page.", ["page"]),
      item("Write report.", ["report"]),
    ],
    {
      ...review,
      changes: [{ action: "revise", from: ["R002"], targets: [2], reason: "Expand", source: "", quote: "" }],
    },
  );
  assert.match(reviewRequest(g, "review R002")!, /S-R002 v1 · \(admin page\)[\s\S]*S-R002 v2 · \(page\)/);
  assert.ok(spec.graph!.affected.includes("R006"));
  assert.ok(!spec.graph!.affected.includes("R007"));
});
test("unverified definitions and circular parent categories never silently extend scope", () => {
  const rule = define("x", "y");
  const g = make([rule, define("y", "x")]);
  assert.equal(g.specification!.review!.readiness!.state, "retry");
  rule.scope.definitions[0].evidence = "invented";
  assert.throws(() => make([rule]), /original wording/);
});
test("deep category inheritance and many members do not recurse", () => {
  const count = 10000;
  const members: Requirement[] = Array.from({ length: count }, (_, i) => ({
    id: "R" + i,
    text: "Page",
    quote: "Page",
    source: "P",
    match: "exact",
    meaning: item("Page", ["c0"]),
  }));
  const top = item("Rule", undefined, ["c" + count]);
  top.scope.definitions = Array.from({ length: count }, (_, i) => ({
    child: "c" + i,
    parent: "c" + (i + 1),
    relation: "subset",
    evidence: "Rule",
  }));
  members.push({ id: "Rtop", source: "P", match: "exact", text: "Rule", quote: "Rule", meaning: top });
  assignScopes(members, { ...review, recheck: [] });
  assert.match(scopeLines(members, true).join("\n"), /Always 10000/);
});
test("an exception is attached to one governing rule and cannot exclude an unrelated obligation", () => {
  const help = item("Help is exempt from sign-in.", ["page", "admin page"]);
  const exemption = item("The public help page is exempt from sign-in.", undefined, ["help"]);
  exemption.links = [
    { relation: "exception_to", target: 3, basis: "explicit", evidence: exemption.quote, applies: "always" },
    { relation: "applies_to", target: 1, basis: "explicit", applies: "always", evidence: exemption.quote },
  ];
  help.links = [
    {
      relation: "constrained_by",
      target: 3,
      basis: "explicit",
      applies: "excluded",
      evidence: help.quote,
      scope: "help exemption",
    },
  ];
  const g = make([help, dark, auth, exemption]);
  assert.match(
    requirementList(g, true),
    /Scope · 2 rules[\s\S]*Always 1 · Conditional 0 · Excluded 1 · Unknown 0/,
  );
  assert.match(requirementList(g, true), /Exception to R003 · R004/);
  help.links[0].target = 2;
  const h = make([help, dark, auth, exemption]);
  assert.equal(h.specification!.review!.readiness!.state, "retry");
});
test("conflicting coverage claims need review before approval", () => {
  const help = item("Help page.", ["page"]);
  help.links = [
    {
      relation: "constrained_by",
      target: 2,
      basis: "explicit",
      applies: "excluded",
      evidence: help.quote,
      scope: "exempt",
    },
  ];
  const rule = {
    ...dark,
    links: [
      { relation: "applies_to", target: 1, basis: "explicit", applies: "always", evidence: dark.quote } as Link,
    ],
  };
  const g = make([help, rule]);
  assert.equal(g.specification!.review!.readiness!.state, "retry");
  assert.match(reviewRequest(g, "review R001")!, /S-R002 → R001 · unknown/);
});
test("an explicit exception waives only its named duty and conditional exceptions stay conditional", () => {
  const help = item("Public help page.", ["page", "admin page"]);
  const exemption = item("Help is exempt from authentication.");
  exemption.links = [
    { relation: "exception_to", target: 3, basis: "explicit", evidence: exemption.quote, applies: "always" },
    { relation: "applies_to", target: 1, basis: "explicit", applies: "always", evidence: exemption.quote },
  ];
  const g = make([help, dark, auth, exemption]);
  assert.match(reviewRequest(g, "review R001")!, /S-R003 → R001 · excluded · Authorized exception/);
  assert.ok(!closure(g.specification!.graph!, "R001").reached.has("R003"));
  exemption.condition = "during a demo";
  const h = make([help, dark, auth, exemption]);
  assert.match(reviewRequest(h, "review R001")!, /S-R003 → R001 · conditional/);
  assert.ok(closure(h.specification!.graph!, "R001").reached.has("R003"));
});

test("an out-of-scope sample cannot establish or fail the behavior of covered cases", () => {
  const rule = {
    ...item("If logged in, show settings.", undefined, ["account"]),
    logic: '["implies",["fact","logged_in"],["fact","settings"]]',
  };
  const g = make([rule, item("Account.", ["account"])]);
  const sample = (logged_in: boolean, settings: boolean) =>
    observe(g, [
      {
        id: "R001",
        revision: 1,
        sample: "account",
        facts: JSON.stringify({ logged_in, settings }),
        evidence: "Viewed account",
      },
    ]);
  sample(false, false);
  assert.match(checks(g.specification!, "R001", true).join(" "), /Unknown.*Applies to this case · No/);
  sample(true, false);
  assert.match(checks(g.specification!, "R001", true).join(" "), /Failed.*Applies to this case · Yes/);
  sample(true, true);
  assert.match(checks(g.specification!, "R001", true).join(" "), /Confirmed.*Applies to this case · Yes/);
});

const { recordDiscoveries, assessment, verificationGuide, withVerification } = await import(
  "../src/goals/verification.ts"
);
const { toolEvidence } = await import("../src/goals/evidence.ts");
const { reviewMethods } = await import("../src/goals/methods.ts");
async function reviewExclusion(g: Goal) {
  const { supported } = await import("./reviewed.ts");
  await reviewMethods(
    g.specification!,
    async () => ({ response: JSON.stringify({ reviews: [{ id: 0, ...supported }] }), tokens: 1 }),
    new AbortController().signal,
  );
}
async function verifiedExclusion(g: Goal, report: typeof discovered) {
  const evidence = report.artifact + " | " + report.feature + " | " + report.absent[0] + "=false";
  const result = toolEvidence({
    type: "commandExecution",
    command: 'node -e "checkCategory()"',
    exitCode: 0,
    aggregatedOutput: evidence,
  })!;
  recordDiscoveries(g, [{ ...report, evidence }], undefined, [result]);
  await reviewExclusion(g);
}
const discovered: import("../src/goals/discovery.ts").Discovery = {
  requirement: "R001",
  feature: "Invoice preview",
  artifact: "preview.ts",
  categories: ["billing"],
  absent: [],
  evidence: "The preview uses the billing screen layout in preview.ts",
};
test("a new screen inherits reviewed rules without editing the approval or requirements", () => {
  const g = make(rows);
  g.autonomous = {
    revisions: [],
    plan: {
      understanding: page.text,
      steps: ["Build"],
      needs: [],
      stepRules: mapSteps(g.specification!, [[1]], 1),
    },
  };
  approve(g);
  const before = approvedDocument(g);
  const count = assessment(g.specification!).items.length;
  recordDiscoveries(g, [discovered]);
  assert.equal(assessment(g.specification!).items.length, count + 3);
  assert.equal(approvedDocument(g), before);
  saveGoal("discovered", g);
  const restored = loadGoal("discovered")!;
  recordDiscoveries(restored, [discovered]);
  assert.equal(assessment(restored.specification!).items.length, count + 3);
  assert.match(verificationGuide(restored), /Invoice preview/);
  assert.match(reviewRequest(restored, "review R003")!, /Invoice preview/);
  assert.equal(approvedDocument(restored), before);
});

const { completion } = await import("../src/goals/completion.ts");
const { capture, inspect } = await import("../src/goals/regression.ts");
const proof = (id: string, observed: string, version = 1) => ({
  id,
  version,
  method: "Opened the screen with a keyboard",
  artifact: "preview.ts",
  implementation: "implemented",
  result: "passed",
  observed,
  limitation: "",
});
test("passing the original checks cannot certify a newly found feature", () => {
  const g = make([page, global]);
  recordVerification(g, [
    proof("VER-0001", "The billing screen showed the account"),
    proof("VER-0002", "Tab focused the account button"),
  ]);
  assert.equal(completion(g).state, "clear");
  recordDiscoveries(g, [discovered]);
  const a = completion(g);
  assert.equal(a.state, "checks");
  assert.equal(a.checks.passed, 2);
  const check = a.checks.gaps[0].check;
  assert.match(check.expected, /Invoice preview/);
  const report = {
    ...proof(check.id, "The invoice preview opened from the keyboard without a mouse"),
    workflow: {
      start: "The preview button has focus",
      actions: ["Pressed Enter", "Pressed Tab"],
      outcomes: [
        { requirement: "R001", observed: "The invoice amount was shown" },
        { requirement: "R002", observed: "Focus moved to Close" },
      ],
    },
  };
  recordVerification(g, [report], [1]);
  assert.equal(completion(g).state, "checks");
  recordVerification(g, [report]);
  assert.equal(completion(g).state, "clear");
  recordDiscoveries(g, [{ ...discovered, feature: "Receipt preview" }]);
  assert.equal(completion(g).checks.gaps.length, 1);
  assert.match(completion(g).checks.gaps[0].check.expected, /Receipt preview/);
});

test("unknown membership requires evidence and is reassessed without weakening known matches", () => {
  const g = make([page, auth, global, ...definitions]);
  recordDiscoveries(g, [{ ...discovered, categories: [] }]);
  const unresolved = () => assessment(g.specification!).items.filter((i) => i.check.uncertainScope);
  assert.equal(unresolved().length, 1);
  const first = unresolved()[0].check;
  recordVerification(g, [proof(first.id, "The screen seems public")]);
  assert.equal(unresolved()[0].status, "unknown");
  recordDiscoveries(g, [discovered]);
  assert.equal(unresolved().length, 0);
  const before = assessment(g.specification!).items.filter((i) => i.check.discovery);
  assert.equal(before.length, 2);
  assert.equal(before.find((i) => i.check.id === first.id)?.check.version, 2);
  recordDiscoveries(g, [
    { ...discovered, categories: [], absent: ["admin page", "*"], evidence: "This screen has a public heading" },
  ]);
  assert.equal(assessment(g.specification!).items.filter((i) => i.check.discovery).length, 2);
});

test("a supported exclusion is revisited after an artifact changes", async () => {
  const g = make([page, auth]);
  const dir = mkdtempSync(join(home, "artifact-"));
  writeFileSync(join(dir, "preview.ts"), "public");
  const report = { ...discovered, categories: ["public"], absent: ["admin page"] };
  recordDiscoveries(g, [{ ...report, evidence: "unknown" }]);
  assert.equal(
    assessment(g.specification!).items.some((i) => i.check.uncertainScope),
    true,
  );
  await verifiedExclusion(g, report);
  assert.match(reviewRequest(g, "review R002")!, /Invoice preview.*outside/);
  assert.equal(
    assessment(g.specification!).items.some((i) => i.check.discovery),
    false,
  );
  capture(g, [], dir);
  writeFileSync(join(dir, "preview.ts"), "admin only");
  inspect(g, dir);
  assert.ok(assessment(g.specification!).items.some((i) => i.check.uncertainScope));
});

test("discovery is limited to scoped goals and assigned work", () => {
  const g = make([page, auth]);
  const schema = (g: Goal) => withVerification(g, { required: [], properties: {} }).required;
  assert.ok(schema(g).includes("discoveries"));
  assert.ok(!schema(make([page])).includes("discoveries"));
  g.autonomous = {
    revisions: [],
    plan: { understanding: "Build", steps: ["Check"], needs: [], stepRules: [["R002"]] },
  };
  recordDiscoveries(g, [discovered], [1]);
  recordDiscoveries(g, [{ ...discovered, requirement: "R999" }]);
  assert.equal(g.specification!.discoveries, undefined);
});

test("a conditional rule applies even when it is itself the only approved requirement", () => {
  const rule = {
    ...item("Require a second factor for production admin endpoints.", undefined, ["admin"], ["endpoint"]),
    condition: "in production",
    exception: "during recovery",
  };
  const g = make([rule]);
  recordDiscoveries(g, [{ ...discovered, feature: "Settings", categories: ["admin"] }]);
  assert.ok(assessment(g.specification!).items.some((i) => i.check.uncertainScope));
  recordDiscoveries(g, [{ ...discovered, feature: "Settings", categories: ["endpoint"] }]);
  const checks = assessment(g.specification!).items.filter((i) => i.check.discovery);
  assert.equal(checks.length, 1);
  assert.match(checks[0].check.expected, /when in production.*except during recovery/);
  assert.equal(checks[0].check.workflow, undefined);
  assert.match(reviewRequest(g, "review R001")!, /Settings.*conditional/);
});

test("broadening a rule also covers an earlier discovery without a second report", async () => {
  const g = make([page, auth, ...definitions]);
  await verifiedExclusion(g, { ...discovered, categories: ["page"], absent: ["admin page"] });
  assert.ok(!assessment(g.specification!).items.some((i) => i.check.discovery));
  const update = item("All pages require authentication.", undefined, ["page"]);
  g.specification!.clarifications = [update.quote];
  applyReview(g, [page, { ...update, source: "V1" }, ...definitions], {
    ...review,
    changes: [{ action: "revise", from: ["R002"], targets: [2], reason: "Expand", source: "", quote: "" }],
  });
  const match = assessment(g.specification!).items.find((i) => i.check.discovery)!;
  assert.match(match.check.expected, /Invoice preview.*All pages/);
  assert.equal(match.check.workflow?.find((p) => p.id === "R002")?.revision, 2);
});

const { collect, explain } = await import("../src/goals/governing.ts");
const { stepDocument } = await import("../src/goals/autonomous.ts");
const service = item("Build a reporting service.");
const mfa = item("Every administrative endpoint requires MFA.", undefined, ["admin"]);
mfa.links.push({ relation: "defined_by", target: 3 });
const meaning = item("MFA means a password plus a second factor.");
meaning.kind = "definition";
const endpoint = {
  ...discovered,
  feature: "Administrative export",
  artifact: "export.ts",
  categories: ["admin"],
  evidence: "The export route is registered under /admin.",
};

test("a discovered endpoint brings its rule and definition into the live handoff", () => {
  const g = make([service, mfa, meaning]);
  const spec = g.specification!;
  const context = () => collect(spec, ["R001"]);
  assert.deepEqual(
    context().entries.map((e) => e.row.id),
    ["R001"],
  );
  const graph = JSON.stringify(spec.graph);
  recordDiscoveries(g, [endpoint]);
  assert.deepEqual(
    context().entries.map((e) => e.row.id),
    ["R001", "R002", "R003"],
  );
  assert.match(explain(context()).join("\n"), /Via R001.*Administrative export.*export.ts/);
  assert.match(JSON.stringify(handoff(g)), /Administrative export.*MFA means/);
  assert.equal(JSON.stringify(spec.graph), graph);
  assert.equal(spec.requirements!.length, 3);
  assert.equal(assessment(spec).items.filter((i) => i.check.discovery).length, 1);
});

test("revising a discovered rule's definition reopens the service and its combined check", () => {
  const g = make([service, mfa, meaning]);
  recordDiscoveries(g, [endpoint]);
  const updated = {
    ...meaning,
    source: "V1",
    text: "MFA means a password plus a hardware key.",
    quote: "MFA means a password plus a hardware key.",
  };
  g.specification!.clarifications = [updated.quote];
  applyReview(g, [service, mfa, updated], {
    ...review,
    changes: [
      { action: "revise", from: ["R003"], targets: [3], reason: "Change second factor", source: "", quote: "" },
    ],
  });
  assert.ok(g.specification!.changes!.at(-1)!.effective.R001 > 1);
  assert.ok(
    assessment(g.specification!)
      .items.find((i) => i.check.discovery)!
      .check.workflow!.some((p) => p.id === "R001" && p.effective > 1),
  );
});

test("approved work keeps the new path after saving, and a changed dependency reopens the step", async () => {
  const { affectedSteps } = await import("../src/goals/changes.ts");
  const g = make([service, mfa, meaning]);
  g.autonomous = {
    revisions: [],
    plan: {
      understanding: service.text,
      steps: ["Build"],
      needs: [],
      stepRoots: [["R001"]],
      stepRules: [["R001"]],
    },
  };
  approve(g);
  const approved = approvedDocument(g);
  recordDiscoveries(g, [endpoint]);
  saveGoal("endpoint", g);
  const restored = loadGoal("endpoint")!;
  assert.equal(approvedDocument(restored), approved);
  assert.deepEqual(restored.autonomous!.plan!.stepRules, [["R001"]]);
  assert.match(stepDocument(restored, [1]), /Administrative export.*export.ts[\s\S]*MFA means a password/);
  assert.deepEqual([...affectedSteps(restored, ["R003"], [])], [1]);
  const dir = mkdtempSync(join(home, "dependency-"));
  writeFileSync(join(dir, "auth.ts"), "one");
  capture(restored, [{ file: "auth.ts", requirements: ["R002"] }], dir);
  writeFileSync(join(dir, "auth.ts"), "two");
  inspect(restored, dir);
  assert.ok(restored.specification!.regression!.impact!.dependent.includes("R001"));
});

test("discovered paths follow prerequisites and evaluate only the named exception", () => {
  const exception = { ...item("Demo endpoints may skip MFA."), logic: '["fact","demo"]' };
  exception.kind = "permitted";
  exception.links.push({
    relation: "exception_to",
    target: 2,
    basis: "explicit",
    scope: "demo",
    applies: "conditional",
    evidence: exception.quote,
  });
  const guarded = { ...mfa, links: [...mfa.links, { relation: "depends_on", target: 5 } as Link] };
  const g = make([service, guarded, meaning, exception, item("Configure authentication."), global]);
  recordDiscoveries(g, [endpoint]);
  const view = (demo: boolean) =>
    collect(g.specification!, ["R001"], { facts: new Map([["R002", { demo }]]) }).entries;
  const state = (demo: boolean, id: string) => view(demo).find((e) => e.row.id === id)?.state;
  assert.equal(state(false, "R005"), "always");
  assert.ok(view(false).some((e) => e.row.id === "R004"));
  assert.equal(state(true, "R002"), "excluded");
  assert.equal(state(true, "R005"), "excluded");
  assert.equal(state(true, "R006"), "always");
});

test("a missing label stays open for verification and an exclusion applies to only that feature", async () => {
  const g = make([service, mfa, meaning]);
  const view = () => collect(g.specification!, ["R001"]).entries.find((e) => e.row.id === "R002");
  recordDiscoveries(g, [{ ...endpoint, categories: [] }]);
  assert.equal(view()?.state, "unknown");
  assert.equal(completion(g).state, "checks");
  await verifiedExclusion(g, { ...endpoint, categories: [], absent: ["admin"] });
  assert.equal(view(), undefined);
  recordDiscoveries(g, [
    { ...endpoint, feature: "Admin import" },
    { ...endpoint, feature: "Admin settings" },
  ]);
  assert.equal(view()?.state, "always");
  assert.equal(view()?.via.length, 2);
});

test("a completed step cannot bypass a hold on a discovered prerequisite", async () => {
  const { safeSteps } = await import("../src/goals/partial.ts");
  const g = make([service, mfa, meaning, item("Write a guide.")]);
  g.autonomous = {
    revisions: [],
    evidence: ["Service built", ""],
    plan: {
      understanding: service.text,
      steps: ["Build service", "Write guide"],
      needs: [],
      stepRoots: [["R001"], ["R004"]],
      stepRules: [["R001"], ["R004"]],
    },
  };
  const safe = () => safeSteps(g, [2], new Set(["R003"]), new Set());
  assert.ok(safe().includes(1));
  recordDiscoveries(g, [endpoint]);
  assert.deepEqual(safe(), [2]);
});

test("contradictory evidence cannot remove an administrative endpoint check or allow completion", () => {
  const g = make([service, mfa, meaning]);
  const spec = g.specification!;
  recordVerification(g, [
    proof("VER-0001", "The service returned a formatted report"),
    proof("VER-0002", "The admin route requested the second factor"),
  ]);
  assert.equal(completion(g).state, "clear");
  recordDiscoveries(g, [
    {
      ...endpoint,
      feature: "Admin export",
      categories: [],
      absent: ["Admin"],
      evidence: "This is an administrative endpoint.",
    },
  ]);
  assert.equal(completion(g).state, "checks");
  assert.deepEqual(spec.discoveries![0].absent, []);
  const pending = assessment(spec).gaps.find((i) => i.check.discovery)!;
  assert.equal(pending.status, "unknown");
  assert.match(reviewRequest(g, "review R002")!, /exclusion rejected/i);
  assert.ok(collect(spec, ["R001"]).entries.some((e) => e.row.id === "R003"));
  recordVerification(g, [proof(pending.check.id, "The original checks already passed")]);
  assert.equal(completion(g).state, "checks");
  recordDiscoveries(g, [{ ...endpoint, feature: "Admin export" }]);
  const check = assessment(spec).gaps.find((i) => i.check.discovery)!.check;
  assert.equal(check.uncertainScope, false);
  assert.equal(completion(g).state, "checks");
});

test("irrelevant, tentative and conflicting evidence cannot establish an exclusion", () => {
  for (const evidence of [
    "The export works and downloads a complete report.",
    "This may be a public-only route.",
    "This export is registered under the public router only.",
    "The route is registered in the public-only router but it also serves administrators.",
    "This is not registered in the public-only router.",
    "No admin label was found.",
    "This is an administrative endpoint. This export is registered under the public router only.",
  ]) {
    const g = make([service, mfa, meaning]);
    recordDiscoveries(g, [{ ...endpoint, categories: [], absent: ["admin"], evidence }]);
    assert.ok(
      assessment(g.specification!).gaps.some((i) => i.check.uncertainScope),
      evidence,
    );
  }
});

test("later conflicting evidence reopens an exclusion even when the reported labels stay the same", async () => {
  const g = make([service, mfa, meaning]);
  const report = { ...endpoint, categories: [], absent: ["admin"] };
  await verifiedExclusion(g, report);
  assert.ok(!assessment(g.specification!).items.some((i) => i.check.discovery));
  recordDiscoveries(g, [{ ...report, evidence: "This is an administrative endpoint." }]);
  assert.ok(assessment(g.specification!).items.some((i) => i.check.uncertainScope));
  assert.deepEqual(g.specification!.discoveries![0].absent, []);
});

test("saved unsupported exclusions are checked again and reopen previously completed work", async () => {
  const { inspectSaved } = await import("../src/goals/completion.ts");
  const g = make([service, mfa, meaning]);
  recordVerification(g, [
    proof("VER-0001", "The reporting service generated a summary"),
    proof("VER-0002", "The sign-in test prompted for both factors"),
  ]);
  g.specification!.discoveries = [
    { ...endpoint, categories: [], absent: ["admin"], evidence: "This is an administrative endpoint." },
  ];
  g.status = "done";
  saveGoal("old-exclusion", g);
  const restored = loadGoal("old-exclusion")!;
  assert.notEqual(completion(restored).state, "clear");
  assert.equal(
    collect(restored.specification!, ["R001"]).entries.find((e) => e.row.id === "R002")?.state,
    "unknown",
  );
  inspectSaved(restored);
  assert.equal(restored.status, "paused");
  assert.equal(completion(restored).state, "checks");
  assert.equal(assessment(restored.specification!).gaps.filter((i) => i.check.uncertainScope).length, 1);
  inspectSaved(restored);
  assert.equal(restored.specification!.verification!.checks.length, 3);
});

test("a measured exclusion is tied to the exact feature, artifact and category, never to a builder assertion alone", async () => {
  const g = make([
    item("Create a study report."),
    item("Every chart has a legend.", undefined, ["chart"]),
    item("Every table has a caption.", undefined, ["table"]),
    global,
  ]);
  const evidence = "results.md | Findings | chart=false";
  const report = {
    requirement: "R001",
    artifact: "results.md",
    feature: "Findings",
    categories: [],
    absent: ["chart", "table", "*"],
    evidence,
    observedBy: "fabricated",
  };
  const observe = (text: string, command = 'node -e "checkCategory()"', exitCode = 0) =>
    toolEvidence({ type: "commandExecution", command, exitCode, aggregatedOutput: text })!;
  const record = (...tools: ReturnType<typeof observe>[]) => recordDiscoveries(g, [report], undefined, tools);
  const states = () =>
    collect(g.specification!, ["R001"])
      .entries.map((e) => [e.row.id, e.state])
      .sort();
  record();
  assert.deepEqual(g.specification!.discoveries![0].absent, []);
  record(observe(evidence.replace("Findings", "Introduction")));
  assert.deepEqual(g.specification!.discoveries![0].absent, []);
  record(observe(evidence), observe(evidence.replace("false", "true")));
  assert.deepEqual(g.specification!.discoveries![0].absent, []);
  for (const tool of [
    observe(evidence, "node check.mjs", 1),
    observe(evidence, "echo " + evidence),
    observe(evidence + "\n" + "x".repeat(1650)),
  ]) {
    record(tool);
    assert.deepEqual(g.specification!.discoveries![0].absent, []);
  }
  record(observe(evidence));
  await reviewExclusion(g);
  assert.deepEqual(g.specification!.discoveries![0].absent, ["chart"]);
  assert.deepEqual(states(), [
    ["R001", "always"],
    ["R003", "unknown"],
    ["R004", "always"],
  ]);
  saveGoal("measured", g);
  assert.match(reviewRequest(loadGoal("measured")!, "review R002")!, /outside[\s\S]*Command output/);
});

test("a local property follows the deliverable while a genuinely global rule still covers the destination", () => {
  const content = item("Write an explanation.", ["explanation"]);
  const property = item("Keep the explanation short.");
  const destination = item("Save it in notes.md.", ["file"]);
  property.kind = "constraint";
  property.links.push({
    relation: "applies_to",
    target: 1,
    scope: "Length of the explanation",
    basis: "explicit",
    applies: "always",
    evidence: property.quote,
  });
  const universal = item("All features support keyboard navigation.", undefined, ["*"]);
  const g = make([content, property, destination, universal]);
  const spec = g.specification!;
  assert.deepEqual(
    mapSteps(spec, [[1], [3]], 2).map((row) => row.sort()),
    [
      ["R001", "R002", "R004"],
      ["R003", "R004"],
    ],
  );
  assert.equal(spec.review?.readiness?.repair.length, 0);
});
