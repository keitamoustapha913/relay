import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Goal } from "../src/goals/goal.ts";
import type { Link } from "../src/goals/relationships.ts";
const home = mkdtempSync(join(tmpdir(), "relay-verification-"));
process.env.CODEX_HOME = home;
test.after(() => rmSync(home, { recursive: true, force: true }));
const { preserve, reviewRequest } = await import("../src/goals/specification.ts");
const { applyReview } = await import("../src/goals/coverage.ts");
const { saveGoal, loadGoal, checkpointSchema } = await import("../src/goals/goal.ts");
const { approve, approvedDocument } = await import("../src/goals/autonomous.ts");
const { observe, checkCompletion, observationGuide } = await import("../src/goals/observations.ts");
const { assessment, counts, ensureChecks, recordVerification, sharedChecks, verificationGuide, withVerification } = await import(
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
function start<T extends { text: string }>(items: T[]) {
  const g: Goal = { objective: items.map((r) => r.text).join("\n"), status: "paused", references: [], step: 0 };
  preserve(g);
  applyReview(g, items, review);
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
test("mixed checks separate interpretation, authority, implementation and observed behavior", () => {
  const g = start([sidebar]),
    s = g.specification!;
  assert.deepEqual(
    assessment(s).items.map((i) => i.check.id),
    ["VER-0001", "VER-0002", "VER-0003", "VER-0004"],
  );
  assert.ok(withVerification(g, checkpointSchema).required.includes("verification"));
  observe(g, [measurement]);
  assert.equal(assessment(s).rows[0].verification, "partially verified");
  assert.equal(finish(g), "blocked");
  recordVerification(g, [
    proof("VER-0001", "Consistent spacing and alignment in the rendered view"),
    proof("VER-0002", "Sidebar shrank to icons"),
    { ...proof("VER-0003", "The second click did nothing"), result: "failed" },
  ]);
  const a = assessment(s);
  assert.equal(a.built, 1);
  assert.equal(a.passed, 3);
  assert.equal(a.failed, 1);
  assert.equal(finish(g), "blocked");
  assert.match(counts(a), /Built 1\/1.*Checks passed 3\/4 \(75%\)/);
  assert.match(
    reviewRequest(g, "review R001")!,
    /Understanding · reviewed[\s\S]*Authority · Mandatory[\s\S]*Implementation · implemented[\s\S]*Verification · failed/,
  );
  recordVerification(g, [proof("VER-0003", "Click restored all sidebar labels")]);
  assert.equal(finish(g), "done");
  assert.equal(s.registry!.entries[0].versions[0].verification.status, "passed");
  assert.match(reviewRequest(g, "review R001")!, /second click did nothing[\s\S]*restored all sidebar labels/);
});
test("unsupported claims, missing artifacts and fabricated check IDs never pass", () => {
  const g = start([sidebar]);
  recordVerification(g, [
    proof("VER-0001", "All tests passed"),
    { ...proof("VER-0002", "Collapsed on click"), artifact: "" },
    proof("VER-0003", "Restored labels", 9),
    proof("VER-0004", "Width looks good"),
    proof("VER-9999", "Complete"),
  ]);
  assert.equal(assessment(g.specification!).passed, 0);
  assert.equal(finish(g), "blocked");
});
test("a shared mandatory rule is counted once, including in scoped builder guidance", () => {
  const feature = row("Export data.", [{ relation: "constrained_by", target: 3 }]);
  const report = row("Print a report.", [{ relation: "constrained_by", target: 3 }]);
  const g = start([
    feature,
    report,
    row("Hide personal details."),
    { ...row("Prefer blue."), kind: "preference" },
  ]);
  g.autonomous = {
    revisions: [],
    plan: {
      understanding: "Privacy",
      steps: ["Export", "Print"],
      needs: [],
      stepRules: [
        ["R001", "R003"],
        ["R002", "R003"],
      ],
      stepRoots: [["R001"], ["R002"]],
    },
  };
  approve(g);
  const frozen = approvedDocument(g);
  assert.match(reviewRequest(g, "review R001")!, /Linked checks · R003.*\nVER-0003/);
  const assignment = verificationGuide(g, false, [1]);
  assert.match(assignment, /VER-0003/);
  assert.doesNotMatch(assignment, /VER-0002/);
  recordVerification(
    g,
    [
      proof("VER-0001", "Export produced expected data"),
      proof("VER-0002", "Fake report result"),
      proof("VER-0003", "Inspected both outputs with no personal details"),
    ],
    [1],
  );
  assert.equal(assessment(g.specification!).passed, 2);
  recordVerification(g, [proof("VER-0002", "Print preview showed an anonymized report")], [2]);
  g.autonomous.evidence = ["Inspected export", "Inspected print"];
  assert.equal(assessment(g.specification!).items.length, 3);
  assert.equal(finish(g), "done");
  assert.equal(approvedDocument(g), frozen);
  assert.doesNotMatch(reviewRequest(g, "review R001")!, /Not tracked per requirement|No evidence recorded/);
});
test("a conditional rule requires evidence for an applicable case", () => {
  const rule = {
    ...row("Exports above 10 MB require background processing."),
    condition: "above 10 MB",
    scope: { feature: true, allOf: [], definitions: [] },
    logic: '["implies",["gt","size","10","MB"],["fact","queued"]]',
  };
  const g = start([rule]);
  observe(g, [{ ...measurement, facts: '{"size":{"value":"10","unit":"MB"}}' }]);
  assert.equal(assessment(g.specification!).passed, 0);
  assert.equal(finish(g), "blocked");
  observe(g, [
    {
      ...measurement,
      sample: "large",
      facts: '{"size":{"value":"11","unit":"MB"},"queued":true}',
      evidence: "Checked the job queue.",
    },
  ]);
  assert.equal(finish(g), "done");
});
test("blocked checks survive restart and never retry a denied operation", () => {
  const g = start([row("Render the report.")]);
  g.note = { current: "Report", verified: "", next: "", decisions: "", remaining: "" };
  recordVerification(g, [
    { ...proof("VER-0001", "No preview available"), result: "blocked", limitation: "Permission denied" },
  ]);
  assert.equal(finish(g), "blocked");
  saveGoal("blocked", g);
  const restored = loadGoal("blocked")!;
  assert.equal(finish(restored), "blocked");
  assert.match(reviewRequest(restored, "review R001")!, /Permission denied/);
  assert.match(verificationGuide(restored), /Permission denied/);
});
test("revisions invalidate linked evidence, preserve unrelated checks and reject stale reports", () => {
  const feature = row("Filter private data.", [{ relation: "defined_by", target: 2 }]);
  const definition = { ...row("Private means email."), kind: "definition" };
  const other = row("Provide a theme switch.");
  const g = start([feature, definition, other]),
    s = g.specification!;
  recordVerification(g, [proof("VER-0001", "Email was hidden"), proof("VER-0002", "Changed to dark theme")]);
  const next = "Private means email and IP addresses.";
  s.clarifications = [next];
  applyReview(g, [feature, { ...definition, source: "V1", quote: next, text: next }, other], {
    ...review,
    changes: [{ action: "revise", from: ["R002"], targets: [2], reason: "Includes IP", source: "", quote: "" }],
  });
  const a = assessment(s);
  assert.equal(a.passed, 1);
  assert.equal(a.gaps[0].check.version, 2);
  assert.equal(a.gaps[0].status, "outdated");
  recordVerification(g, [proof("VER-0001", "Earlier behavior only")]);
  assert.equal(finish(g), "blocked");
  recordVerification(g, [proof("VER-0001", "Removed both addresses", 2)]);
  assert.equal(finish(g), "done");
  assert.match(reviewRequest(g, "review R001")!, /Earlier check · VER-0001 v1[\s\S]*Email was hidden/);
});
test("a limited retry survives resumption and advisory checks never block", () => {
  const g = start([row("Create a report."), { ...row("Prefer blue."), kind: "preference" }]);
  g.note = { current: "Report", verified: "", next: "", decisions: "", remaining: "" };
  assert.equal(finish(g), "continue");
  saveGoal("retry", g);
  const restored = loadGoal("retry")!;
  assert.equal(finish(restored), "blocked");
  recordVerification(restored, [proof("VER-0001", "Opened the completed report")]);
  assert.equal(finish(restored), "done");
});
test("legacy approvals can start tracking without editing the approval", () => {
  const g = start([row("Export contacts.")]);
  g.autonomous = { revisions: [], plan: { understanding: "Contacts", steps: ["Export"], needs: [] } };
  delete g.specification!.verification;
  approve(g);
  const original = approvedDocument(g);
  ensureChecks(g.specification);
  assert.equal(assessment(g.specification!).gaps.length, 1);
  assert.equal(approvedDocument(g), original);
});
test("an explicit exclusion needs a reviewed basis and stays outside the denominator", () => {
  const g = start([row("Export contacts."), row("No email delivery for this edition.")]);
  const second = { ...row("No email delivery for this edition."), state: "not_applicable" };
  applyReview(g, [row("Export contacts."), second], {
    ...review,
    choices: [
      {
        topic: "Email delivery",
        route: "skip",
        state: "not_applicable",
        targets: [2],
        value: "",
        reason: "Excluded from this edition.",
        bounds: "",
        question: "",
      },
    ],
  });
  const a = assessment(g.specification!);
  assert.equal(a.items.length, 1);
  assert.equal(a.rows[1].verification, "not applicable");
  assert.match(reviewRequest(g, "review R002")!, /Not applicable · Excluded from this edition/);
});
test("a local rule cannot be passed by a model claim and can report an access barrier", () => {
  const g = start([{ ...row("Width equals 240 px."), logic: '["eq","width","240","px"]' }]);
  const claim = proof("VER-0001", "Width was measured as 240 px");
  recordVerification(g, [claim]);
  assert.equal(assessment(g.specification!).passed, 0);
  recordVerification(g, [{ ...claim, result: "blocked", limitation: "Preview is unavailable" }]);
  assert.equal(assessment(g.specification!).blocked, 1);
  observe(g, [measurement]);
  assert.equal(finish(g), "done");
});
test("matching cases are preserved on reread and unrelated changes", () => {
  const g = start([sidebar, row("Print the page.")]);
  recordVerification(g, [proof("VER-0002", "Collapsed to icons")]);
  applyReview(g, [row("Print the page."), sidebar], review);
  assert.equal(assessment(g.specification!).passed, 1);
  assert.equal(g.specification!.verification!.checks.length, 5);
});
test("an unanswered interpretation question prevents completion even with passing evidence", () => {
  const g = start([row("Print report.")]);
  applyReview(g, [row("Print report.")], { ...review, questions: ["Which report?"] });
  recordVerification(g, [proof("VER-0001", "Reviewed the print preview")]);
  assert.equal(assessment(g.specification!).passed, 1);
  assert.equal(finish(g), "blocked");
});
test("a sibling pass cannot conceal a failure of a shared check", () => {
  for (const reverse of [false, true]) {
    const g = start([row("Mask emails.")]);
    const reports = [
      proof("VER-0001", "No emails in export"),
      { ...proof("VER-0001", "Report still contained email"), result: "failed" },
    ];
    recordVerification(g, reverse ? reports.reverse() : reports);
    assert.equal(assessment(g.specification!).failed, 1);
    assert.equal(finish(g), "blocked");
  }
});
test("a change to expectations cannot add an unsupported numeric target", () => {
  const text = "Build a responsive sidebar.";
  const g = start([
    {
      ...row(text),
      parts: [{ level: "F1", method: "visual", quote: text, checks: ["Sidebar must be 200 px wide."] }],
    },
  ]);
  assert.equal(g.specification!.review!.readiness!.state, "retry");
});

test("shared verification waits for an approved integration step covering both workers", () => {
  const g = start([sidebar, row("Export data.")]);
  const jobs = [[], [], [1, 2]].map(after => ({after, files: [], brief: "Inspect"}));
  g.autonomous = {revisions: [], plan: {
    understanding: "Combine", needs: [], steps: ["A", "B", "Review"],
    schedule: {strategy: "parallel", reason: "Independent", jobs},
    stepRules: [["R001", "R002"], ["R001"], ["R001", "R002"]],
  }};
  const deferred = sharedChecks(g, [1, 2]);
  assert.deepEqual([...deferred], ["R001"]);
  const worker = verificationGuide(g, false, [1], deferred);
  assert.match(worker, /R002/);
  assert.doesNotMatch(worker, /R001/);
  assert.equal(observationGuide(g, false, deferred), "");
  assert.match(observationGuide(g), /width/);
  assert.match(verificationGuide(g, false, [3]), /R001/);
  jobs[2].after = [1];
  assert.equal(sharedChecks(g, [1, 2]).size, 0);
  jobs[2].after = [1, 2];
  g.autonomous.plan!.stepRules![2] = ["R002"];
  assert.equal(sharedChecks(g, [1, 2]).size, 0);
});

test("a reviewer sees prior proof separately and can still report regressions", () => {
  const g = start([sidebar]);
  const pass = proof("VER-0002", "Sidebar shrank to icons");
  recordVerification(g, [pass]);
  const [history, pending] = verificationGuide(g, false, [1]).split("Current checks");
  assert.match(history, /Sidebar shrank to icons/);
  assert.doesNotMatch(pending, /VER-0002/);
  assert.match(pending, /VER-0003/);
  recordVerification(g, [{...pass, result: "failed", observed: "Sidebar no longer collapses"}]);
  assert.equal(assessment(g.specification!).failed, 1);
  assert.match(verificationGuide(g, false, [1]), /Sidebar no longer collapses/);
});
