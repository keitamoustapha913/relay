import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, symlinkSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Goal } from "../src/goals/goal.ts";
import type { Link } from "../src/goals/relationships.ts";
const home = mkdtempSync(join(tmpdir(), "relay-regression-"));
process.env.CODEX_HOME = home;
const cwd = process.cwd();
process.chdir(home);
test.after(() => {
  process.chdir(cwd);
  rmSync(home, { recursive: true, force: true });
});
const { recordVerification, observe } = await import("./reviewed.ts");
const { capture, inspect, regressionGuide } = await import("../src/goals/regression.ts");
const { preserve, reviewRequest } = await import("../src/goals/specification.ts");
const { applyReview } = await import("../src/goals/coverage.ts");
const { saveGoal, loadGoal } = await import("../src/goals/goal.ts");
const { approve, approvedDocument } = await import("../src/goals/autonomous.ts");
const { checkCompletion } = await import("../src/goals/observations.ts");
const { assessment, verificationGuide, withVerification } = await import(
  "../src/goals/verification.ts"
);
const review = { questions: [], findings: [], limitations: [], allowed: "Use it", forbidden: "Break it" };
function row(text: string, links: Link[] = []) {
  return {
    text,
    quote: text,
    source: "P",
    subject: "User",
    action: "Use",
    object: "App",
    state: "specified",
    kind: "required",
    condition: "",
    exception: "",
    links,
    groups: [],
  };
}
function start<T extends { text: string }>(items: T[], workflows: { targets: number[]; action: string }[] = []) {
  const g: Goal = { objective: items.map((r) => r.text).join("\n"), status: "paused", references: [], step: 0 };
  preserve(g);
  applyReview(g, items, { ...review, workflows });
  return g;
}
const sidebar = {
  ...row("A beautiful collapsible sidebar exactly 240 px wide."),
  parts: [
    { level: "F1", quote: "beautiful", method: "visual", checks: ["Visually coherent"] },
    {
      level: "F2",
      quote: "collapsible sidebar",
      method: "scenario",
      checks: ["Collapse the sidebar", "Expand it again"],
    },
    { level: "F3", quote: "240 px", method: "numeric", checks: [] },
  ],
  logic: '["eq","width","240","px"]',
};
const measurement = {
  id: "R001",
  revision: 1,
  sample: "Desktop",
  facts: '{"width":{"value":"240","unit":"px"}}',
  evidence: "Measured the rendered sidebar.",
};
const proof = (id: string, observed: string, version = 1) => ({
  id,
  version,
  method: "Opened the dashboard and operated the controls",
  artifact: "Dashboard preview",
  observed,
  limitation: "",
  implementation: "implemented",
  result: "passed",
});
function finish(g: Goal) {
  g.status = "done";
  checkCompletion(g);
  return g.status;
}
const journey = { targets: [1, 2], action: "Create, edit, refresh and search for the new title." };
function todo() {
  return start(
    [row("Allow creating and editing tasks."), row("Search saved tasks."), row("Show the time.")],
    [journey],
  );
}
const workflow = {
  start: "An empty task list",
  actions: ["Created Milk", "Renamed Milk to Bread", "Refreshed the page", "Searched for Bread"],
  outcomes: [
    { requirement: "R001", observed: "The Milk row changed to Bread" },
    { requirement: "R002", observed: "Search returned one row named Bread" },
  ],
};
const ok = (n: number) => ({
  ...proof(
    "VER-" + String(n).padStart(4, "0"),
    workflow.outcomes[n - 1]?.observed ??
      (n === 3 ? "The clock showed 12:45" : "The renamed task remained searchable as Bread after a reload"),
  ),
  workflow: n === 4 ? workflow : null,
});
test("joint evidence is required, survives restart and cannot come from an isolated step", () => {
  const g = todo();
  g.autonomous = {
    revisions: [],
    plan: {
      understanding: "Tasks",
      steps: ["Edit", "Search", "Review"],
      needs: [],
      stepRules: [["R001"], ["R002"], ["R003"]],
      stepRoots: [["R001"], ["R002"], ["R003"]],
    },
  };
  approve(g);
  const frozen = approvedDocument(g);
  recordVerification(g, [ok(1), ok(2), ok(3)]);
  recordVerification(g, [ok(4)], [1]);
  assert.equal(assessment(g.specification!).passed, 3);
  assert.doesNotMatch(verificationGuide(g, false, [1]), /VER-0004/);
  assert.match(reviewRequest(g, "review R002")!, /Combined workflow.*VER-0004/);
  g.autonomous.evidence = ["Created", "Found", "Clock shown"];
  assert.equal(finish(g), "continue");
  saveGoal("workflow", g);
  const restored = loadGoal("workflow")!;
  assert.equal(finish(restored), "blocked");
  recordVerification(restored, [ok(4)]);
  assert.equal(finish(restored), "done");
  assert.equal(approvedDocument(restored), frozen);
  assert.match(reviewRequest(restored, "review")!, /Combined workflows · 1\/1/);
});
test("shared code change reopens only affected checks, detects a regression and retains correction history", () => {
  const g = todo(),
    s = g.specification!;
  writeFileSync("storage.ts", "save()");
  recordVerification(g, [1, 2, 3, 4].map(ok));
  capture(g, [{ file: "storage.ts", requirements: ["R001", "R002"] }]);
  assert.equal(finish(g), "done");
  assert.equal(s.regression!.sequence, 1);
  utimesSync("storage.ts", new Date(), new Date());
  inspect(g);
  assert.equal(assessment(s).passed, 4);
  writeFileSync("storage.ts", "discard()");
  assert.equal(finish(g), "blocked");
  assert.deepEqual(
    assessment(s)
      .gaps.map((i) => i.check.id)
      .sort(),
    ["VER-0001", "VER-0002", "VER-0004"],
  );
  recordVerification(g, [ok(1), ok(2), { ...ok(4), result: "failed", observed: "Search showed the old title" }]);
  capture(g);
  assert.match(regressionGuide(g), /Regression · VER-0004/);
  saveGoal("broken", g);
  const restored = loadGoal("broken")!;
  writeFileSync("storage.ts", "saveAgain()");
  inspect(restored);
  recordVerification(restored, [ok(1), ok(2), ok(4)]);
  assert.equal(finish(restored), "done");
  assert.match(reviewRequest(restored, "review R002")!, /Regression · VER-0004@1 · Fixed/);
  assert.equal(
    assessment(restored.specification!).items.find((i) => i.check.id === "VER-0003")!.check.reports.length,
    1,
  );
});
test("a removed configuration reopens linked and combined checks even after restart", () => {
  const g = start([
    row("Export contacts.", [{ relation: "constrained_by", target: 2 }]),
    row("Hide addresses."),
    row("Print help."),
  ]);
  writeFileSync("privacy.json", "{}");
  assert.equal(assessment(g.specification!).items.length, 4);
  const outcomes = [
    { requirement: "R001", observed: "The downloaded file contains both contacts" },
    { requirement: "R002", observed: "Neither address appears in the file" },
  ];
  recordVerification(g, [
    proof("VER-0001", outcomes[0].observed),
    proof("VER-0002", outcomes[1].observed),
    proof("VER-0003", "Help printed the supported flags"),
    {
      ...proof("VER-0004", "Export retained both names while removing their street addresses"),
      workflow: {
        start: "Two contacts with addresses",
        actions: ["Exported the list and inspected the file"],
        outcomes,
      },
    },
  ]);
  assert.equal(assessment(g.specification!).passed, 4);
  capture(g, [{ file: "privacy.json", requirements: ["R002"] }]);
  saveGoal("config", g);
  rmSync("privacy.json");
  const restored = loadGoal("config")!;
  inspect(restored);
  assert.deepEqual(restored.specification!.regression!.impact?.dependent, ["R001"]);
  assert.equal(assessment(restored.specification!).passed, 1);
  assert.equal(finish(restored), "blocked");
});
test("measurement history cannot certify edited output in a fresh handoff", () => {
  const g = start([sidebar]);
  writeFileSync("theme.css", "width:240px");
  observe(g, [measurement]);
  recordVerification(g, [1, 2, 3].map(ok));
  capture(g, [{ file: "theme.css", requirements: ["R001"] }]);
  assert.equal(finish(g), "done");
  writeFileSync("theme.css", "width:245px");
  inspect(g);
  assert.equal(assessment(g.specification!).passed, 0);
  assert.match(verificationGuide(g), /outdated/);
  observe(g, [{ ...measurement, facts: measurement.facts.replace("240", "245") }]);
  capture(g);
  assert.equal(assessment(g.specification!).failed, 1);
  assert.match(regressionGuide(g), /Regression · VER-0004/);
  assert.equal(g.specification!.earlierChecks!.length, 1);
});
test("unsafe paths are ignored and access failures never trigger automatic attempts", () => {
  const g = todo();
  g.note = { current: "Tasks", verified: "", next: "", decisions: "", remaining: "" };
  writeFileSync("theme.css", "color:blue");
  symlinkSync("theme.css", "alias");
  writeFileSync(".env", "sekrit");
  capture(
    g,
    [".env", "../file", "alias", "/etc/passwd", "theme.css"].map((file) => ({ file, requirements: ["R001"] })),
  );
  assert.deepEqual(
    g.specification!.regression!.watches.map((w) => w.file),
    ["theme.css"],
  );
  recordVerification(g, [ok(1), ok(2), ok(3), { ...ok(4), result: "blocked", limitation: "Access denied" }]);
  assert.equal(finish(g), "blocked");
  assert.equal(g.specification!.regression!.failures.length, 0);
});
test("invalid positions, preferences and mismatched revisions cannot authorize new obligations or completion", () => {
  assert.throws(() => start([row("Save.")], [journey]), /workflow/);
  const g = start([row("Save."), { ...row("Prefer blue."), kind: "preference" }], [journey]);
  assert.equal(assessment(g.specification!).items.length, 1);
  const h = todo();
  recordVerification(h, [1, 2, 3, 4].map(ok));
  h.specification!.verification!.checks.at(-1)!.workflow![1].revision++;
  assert.equal(finish(h), "blocked");
});
test("a new requirement version does not turn its first failure into a regression", () => {
  const g = start([row("Save as CSV.")]);
  const spec = g.specification!;
  recordVerification(g, [ok(1)]);
  assert.equal(finish(g), "done");
  spec.clarifications = ["Save as JSON."];
  applyReview(g, [{ ...row("Save as JSON."), source: "V1" }], {
    ...review,
    workflows: [],
    changes: [{ action: "revise", from: ["R001"], targets: [1], reason: "Change format", source: "", quote: "" }],
  });
  recordVerification(g, [{ ...ok(1), version: 2, result: "failed", observed: "Output is still CSV" }]);
  capture(g);
  assert.equal(spec.regression!.failures[0].kind, "Failed revised check");
  assert.equal(finish(g), "blocked");
});
test("a saved goal reopens on change but a fresh result in the editing turn can finish", () => {
  const g = todo();
  writeFileSync("auth.ts", "original");
  recordVerification(g, [1, 2, 3, 4].map(ok));
  capture(g, [{ file: "auth.ts", requirements: ["R001"] }]);
  assert.equal(finish(g), "done");
  saveGoal("saved", g);
  writeFileSync("auth.ts", "updated");
  const saved = loadGoal("saved")!;
  assert.match(reviewRequest(saved, "review")!, /2 checks need updating/);
  assert.equal(saved.status, "paused");
  inspect(g);
  recordVerification(g, [ok(1), ok(4)]);
  checkCompletion(g);
  assert.equal(g.status, "done");
  assert.equal(g.specification!.regression!.impact!.reused, 2);
});
test("missing integrated check cannot silently lower the completion threshold", () => {
  const g = todo();
  g.specification!.verification!.checks.pop();
  recordVerification(g, [1, 2, 3].map(ok));
  assert.equal(finish(g), "blocked");
});
test("replaying a checkpoint does not create another baseline, a real edit does", () => {
  const g = todo();
  writeFileSync("tasks.ts", "one");
  recordVerification(g, [ok(1)]);
  capture(g, [{ file: "tasks.ts", requirements: ["R001"] }]);
  saveGoal("replay", g);
  const restored = loadGoal("replay")!;
  recordVerification(restored, [ok(1)]);
  capture(restored);
  const spec = restored.specification!;
  assert.equal(spec.regression!.sequence, 1);
  assert.equal(spec.verification!.checks[0].reports.length, 1);
  writeFileSync("tasks.ts", "two");
  inspect(restored);
  recordVerification(restored, [ok(1)]);
  capture(restored);
  assert.equal(spec.regression!.sequence, 2);
});

test("copying the same finding across separate checks and their workflow cannot finish the goal", () => {
  const g = todo();
  recordVerification(
    g,
    [1, 2, 4].map((n) => proof("VER-000" + n, "The dashboard displayed the expected information.")),
  );
  recordVerification(g, [ok(3)]);
  assert.equal(assessment(g.specification!).passed, 1);
  assert.notEqual(finish(g), "done");
});

test("a single test can cover the whole journey and its parts, including after a restart", () => {
  const g = todo();
  recordVerification(g, [4, 2, 1, 3].map(ok));
  saveGoal("journey", g);
  const restored = loadGoal("journey")!;
  assert.equal(finish(restored), "done");
  for (const id of ["R001", "R002"]) {
    const lines = reviewRequest(restored, "review " + id)!;
    assert.match(lines, /Started with · An empty task list/);
    assert.match(lines, /4\. Searched for Bread/);
    assert.match(lines, /R001 · The Milk row changed to Bread/);
    assert.match(lines, /R002 · Search returned one row named Bread/);
    assert.match(lines, /Together · The renamed task remained searchable/);
  }
});

test("incomplete or copied workflow details cannot certify an interaction", () => {
  const [first, second] = workflow.outcomes;
  for (const trace of [
    null,
    {},
    { ...workflow, start: "" },
    { ...workflow, actions: [] },
    { ...workflow, actions: ["All checks passed"] },
    { ...workflow, outcomes: [first] },
    { ...workflow, outcomes: [first, second, second] },
    { ...workflow, outcomes: [first, { ...second, requirement: "R099" }] },
    { ...workflow, outcomes: [first, { ...second, requirement: "R001" }] },
    { ...workflow, outcomes: [first, { ...second, observed: "R002: THE MILK ROW changed to Bread!" }] },
    { ...workflow, outcomes: [first, { ...second, observed: "Works as expected." }] },
    { ...workflow, outcomes: [first, { ...second, observed: ok(4).observed }] },
  ]) {
    const g = todo();
    recordVerification(g, [ok(1), ok(2), ok(3), { ...ok(4), workflow: trace }]);
    assert.equal(assessment(g.specification!).passed, 3, JSON.stringify(trace));
    assert.equal(assessment(g.specification!).gaps[0].status, "unknown");
    assert.ok(assessment(g.specification!).gaps[0].needed);
    recordVerification(g, [ok(4)]);
    assert.equal(finish(g), "done");
  }
});

test("old unstructured workflow passes need evidence and keep their original history", () => {
  const g = todo();
  recordVerification(g, [1, 2, 3, 4].map(ok));
  const check = assessment(g.specification!).items.find((i) => i.check.workflow)!.check;
  delete check.reports[0].workflow;
  g.note = { current: "Tasks", verified: "", next: "", decisions: "", remaining: "" };
  saveGoal("legacy", g);
  const restored = loadGoal("legacy")!;
  assert.equal(assessment(restored.specification!).passed, 3);
  assert.match(verificationGuide(restored), /Show the starting state/);
  assert.match(reviewRequest(restored, "review R002")!, /Still needed · Show the starting state/);
  assert.equal(finish(restored), "continue");
  recordVerification(restored, [ok(4)]);
  assert.equal(finish(restored), "done");
  assert.equal(assessment(restored.specification!).items.find((i) => i.check.workflow)!.check.reports.length, 2);
});

test("duplicate findings across turns are flagged until corrected, without masking failures", () => {
  const g = todo();
  recordVerification(g, [ok(1), ok(3), ok(4)]);
  recordVerification(g, [{ ...ok(2), observed: "R002: THE MILK row changed to Bread!" }]);
  assert.equal(assessment(g.specification!).passed, 2);
  assert.match(verificationGuide(g), /separately from VER-0001/);
  recordVerification(g, [ok(2)]);
  assert.equal(finish(g), "done");
  recordVerification(g, [{ ...ok(4), workflow: null, result: "failed", observed: "The old title appeared" }]);
  assert.equal(assessment(g.specification!).failed, 1);
});

test("only goals with combined checks request workflow details from the builder", () => {
  function schema(g: Goal) {
    return JSON.stringify(withVerification(g, { required: [], properties: {} }));
  }
  assert.doesNotMatch(schema(start([row("Print help.")])), /"workflow"/);
  const fields = JSON.parse(schema(todo())).properties.verification.items;
  assert.ok(fields.required.includes("workflow"));
  const [empty, trace] = fields.properties.workflow.anyOf;
  assert.equal(empty.type, "null");
  assert.deepEqual(trace.required, ["start", "actions", "outcomes"]);
  assert.deepEqual(trace.properties.outcomes.items.required, ["requirement", "observed"]);
});
test("a later pass cannot erase a failure on the same implementation", () => {
  const g = start([row("Search saved tasks.")]);
  writeFileSync("broken.ts", "throw Error()");
  recordVerification(g, [{ ...ok(1), result: "failed", observed: "Search crashed." }]);
  capture(g, [{ file: "broken.ts", requirements: ["R001"] }]);
  recordVerification(g, [ok(1)]);
  capture(g);
  assert.match(assessment(g.specification!).gaps[0].needed!, /unchanged/);
  assert.equal(g.specification!.regression!.failures[0].resolved, undefined);
  saveGoal("unchanged",g);
  const resumed=loadGoal("unchanged")!;
  assert.notEqual(finish(resumed),"done");
  writeFileSync("broken.ts","return matches");
  inspect(resumed);
  assert.notEqual(finish(resumed),"done");
  recordVerification(resumed,[ok(1)]);
  assert.equal(finish(resumed),"done");
});

test("a repeated summary preserves verified joint evidence but never masks fresh information", async () => {
  const { linkTools } = await import("../src/goals/adequacy.ts");
  for (const variant of ["summary", "failure", "observation", "receipt", "tool", "outdated", "limitation"]) {
    const g = todo();
    recordVerification(g, [1, 2, 3, 4].map(ok));
    const joint = g.specification!.verification!.checks.find((c) => c.workflow)!;
    assert.equal(assessment(g.specification!).passed, 4);
    const summary = { ...ok(4), workflow: null, receipt: "" };
    if (variant === "failure") summary.result = "failed";
    if (variant === "observation") summary.observed += " But the search was empty.";
    if (variant === "receipt") summary.receipt = "Unexpected result";
    if (variant === "limitation") summary.limitation = "Could not see search results.";
    if (variant === "outdated") joint.outdated = true;
    if (variant === "tool")
      linkTools([summary], [{ kind: "observed", artifact: "search", text: "Empty", failed: true }]);
    recordVerification(g, [summary]);
    assert.equal(joint.reports.length, variant === "summary" ? 1 : 2, variant);
    assert.equal(assessment(g.specification!).passed, variant === "summary" ? 4 : 3, variant);
  }
});

test("recovery validates linked files in the saved project even when opened from elsewhere", async () => {
  const {checkpoints}=await import("../src/runtime/checkpoint.ts");
  const project=mkdtempSync(join(home,"other-project-"));
  const file=join(project,"result.txt");
  writeFileSync(file,"first");
  const g=todo();
  recordVerification(g,[ok(1),ok(2),ok(3),ok(4)]);
  assert.equal(finish(g),"done");
  capture(g,[{file:"result.txt",requirements:["R001"]}],project);
  const store=checkpoints(home,project);
  store.save({goal:g,thread:"other",phase:"done",kind:"goal",request:g.objective,readOnly:false});
  assert.equal(store.read()?.phase,"done");
  writeFileSync(join(home,"result.txt"),"first");
  writeFileSync(file,"changed");
  assert.equal(store.read()?.phase,"paused");
});
