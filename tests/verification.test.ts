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
const { recordVerification, observe } = await import("./reviewed.ts");
const { preserve, reviewRequest } = await import("../src/goals/specification.ts");
const { applyReview } = await import("../src/goals/coverage.ts");
const { saveGoal, loadGoal, checkpointSchema } = await import("../src/goals/goal.ts");
const { approve, approvedDocument } = await import("../src/goals/autonomous.ts");
const { checkCompletion, observationGuide } = await import("../src/goals/observations.ts");
const { assessment, counts, ensureChecks, sharedChecks, verificationGuide, withVerification } = await import(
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
  const lookup = (...ids: string[]) => verificationGuide(g, false, [1], true, [], new Set(ids));
  assert.match(lookup("VER-0001"), /VER-0001/);
  assert.doesNotMatch(lookup("VER-0001"), /VER-0002|VER-0003/);
  assert.match(lookup("VER-0001"), /R003/);
  assert.match(lookup("VER-0001", "VER-0002"), /unavailable/);
  assert.doesNotMatch(lookup("VER-0002"), /VER-0002|Print/);
  assert.equal(verificationGuide(g, false, [1]), assignment);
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
const privateRule = row("Omit email addresses from the export.");
const leak = {
  targets: [1],
  focus: "behavior" as const,
  example: "The downloaded file contains the customer's email.",
  original: "forbidden" as const,
  draft: "allowed" as const,
  final: "forbidden" as const,
  why: "An export must not expose the address.",
};
function privacyGoal() {
  const g = start([privateRule]);
  applyReview(g, [privateRule], { ...review, scenarios: [leak] });
  return g;
}
test("a reviewed counterexample and ordinary pass cannot certify the actual negative case", () => {
  const g = privacyGoal();
  recordVerification(g, [proof("VER-0001", "The export showed two customer names")]);
  assert.equal(assessment(g.specification!).gaps.length, 1);
  assert.notEqual(finish(g), "done");
});

const exportProof = (includeEmail = false) => {
  const customer = { name: "Sam", email: "sample@example.invalid" };
  const output = JSON.stringify(includeEmail ? customer : { name: customer.name });
  const exposed = output.includes(customer.email);
  return {
    ...proof("VER-0002", "Exported JSON was " + output),
    artifact: "Export preview",
    method: "Read all keys in the exported JSON",
    probe: {
      attempt: "Exported a synthetic account with a populated email",
      finding: exposed ? "violation" : "rule held",
      reason: exposed ? "The private address was present" : "Only the name field was serialized",
    },
  };
};
test("an observed violation overrides a claimed pass, survives restart and can be fixed", () => {
  const g = privacyGoal();
  recordVerification(g, [proof("VER-0001", "The export showed two customer names"), exportProof(true)]);
  assert.equal(assessment(g.specification!).failed, 1);
  assert.notEqual(finish(g), "done");
  saveGoal("leak", g);
  const restored = loadGoal("leak")!;
  assert.match(reviewRequest(restored, "review")!, /Edge cases · 0\/1/);
  assert.match(reviewRequest(restored, "review R001")!, /The private address was present/);
  recordVerification(restored, [exportProof()]);
  assert.equal(finish(restored), "done");
  assert.match(reviewRequest(restored, "review")!, /Edge cases · 1\/1/);
  assert.match(reviewRequest(restored, "review R001")!, /Only the name field was serialized/);
});
test("a claimed pass cannot conceal a disclosure in the observation or explanation", () => {
  for (const [observed, reason] of [
    ["The report revealed an email address", "The private address appeared in the output"],
    ["The report revealed an email address", "Only the name appeared in the output"],
    ["Only Sam was shown", "The private address appeared in the output"],
  ]) {
    const rule = { ...row("Do not disclose email addresses."), kind: "prohibited" };
    const g = start([rule]);
    applyReview(g, [rule], { ...review, scenarios: [leak] });
    const good = exportProof();
    recordVerification(g, [
      {
        ...good,
        observed,
        probe: { ...good.probe, attempt: "Exported a contact containing an email address", reason },
      },
    ]);
    const edge = assessment(g.specification!).items.find((i) => i.check.challenge)!;
    assert.notEqual(edge.status, "passed");
    assert.match(edge.needed!, /contradict/i);
  }
});
test("hypothetical, inconclusive, missing and repeated evidence leave the edge case open", () => {
  const good = exportProof();
  for (const probe of [
    null,
    { ...good.probe, finding: "inconclusive" },
    { ...good.probe, reason: "passed" },
    { ...good.probe, attempt: leak.example },
    { ...good.probe, reason: good.observed },
  ]) {
    const g = privacyGoal();
    recordVerification(g, [{ ...good, probe }]);
    const edge = assessment(g.specification!).items.find((i) => i.check.challenge)!;
    assert.equal(edge.status, "unknown");
    assert.ok(edge.needed);
  }
  const g = privacyGoal();
  recordVerification(g, [{ ...good, observed: leak.example }]);
  assert.equal(assessment(g.specification!).passed, 0);
});
test("blocked edge checks respect permissions and skip automatic retries", () => {
  const g = privacyGoal();
  g.note = { current: "Export", verified: "", next: "", decisions: "", remaining: "" };
  recordVerification(g, [
    proof("VER-0001", "The export included both accounts"),
    { ...proof("VER-0002", "File unavailable"), result: "blocked", limitation: "Permission denied" },
  ]);
  assert.equal(finish(g), "blocked");
  assert.match(verificationGuide(g), /Permission denied/);
  assert.equal(assessment(g.specification!).gaps[0].check.retried, undefined);
});
test("only applicable, confirmed risks create checks and repeats are deduplicated", () => {
  const preference = { ...row("Prefer blue."), kind: "preference" };
  const g = start([privateRule, preference]);
  const allowed = {
    ...leak,
    original: "allowed" as const,
    final: "allowed" as const,
    example: "An export of names only",
  };
  applyReview(g, [privateRule, preference], {
    ...review,
    scenarios: [
      leak,
      { ...leak, example: "  " + leak.example + "  " },
      allowed,
      { ...leak, targets: [2], example: "The theme is green" },
      { ...leak, original: "unclear", final: "unclear", example: "An unidentified contact field" },
      { ...allowed, focus: "exception", example: "An authorized redacted preview" },
      { ...allowed, focus: "alternative", example: "A permitted alternative format" },
    ],
  });
  const cases = assessment(g.specification!).items.filter((i) => i.check.challenge);
  assert.equal(cases.length, 3);
  assert.match(verificationGuide(g), /without requiring optional behavior/);
  assert.match(JSON.stringify(withVerification(g, checkpointSchema)), /"probe"/);
  assert.doesNotMatch(JSON.stringify(withVerification(start([privateRule]), checkpointSchema)), /"probe"/);
});
test("combined risks also require joint evidence and cannot pass in isolation", () => {
  const items = [privateRule, row("Support CSV exports.")];
  const g = start(items);
  applyReview(g, items, { ...review, scenarios: [{ ...leak, focus: "combined", targets: [1, 2] }] });
  const report = {
    ...exportProof(),
    id: "VER-0003",
    observed: "The exported CSV preserved Sam but did not include the synthetic address",
    method: "Inspected the CSV header and row",
    workflow: {
      start: "A customer with a private email",
      actions: ["Selected CSV and exported the customer"],
      outcomes: [
        { requirement: "R001", observed: "No email column in the header" },
        { requirement: "R002", observed: "The CSV reader returned one customer" },
      ],
    },
  };
  recordVerification(g, [report], [1]);
  assert.equal(assessment(g.specification!).passed, 0);
  recordVerification(g, [{ ...report, workflow: null }]);
  assert.equal(assessment(g.specification!).passed, 0);
  recordVerification(g, [report]);
  assert.equal(assessment(g.specification!).passed, 1);
  assert.match(verificationGuide(g), /workflow.start/);
  assert.doesNotMatch(verificationGuide(g), /Use null for workflow when present/);
  assert.match(reviewRequest(g, "review R002")!, /Exported a synthetic account/);
});
test("an earlier approval gains edge checks on resume and retains valid original evidence", async () => {
  const g = privacyGoal();
  g.autonomous = { revisions: [], plan: { understanding: "Private exports", steps: ["Export"], needs: [] } };
  approve(g);
  const original = approvedDocument(g);
  recordVerification(g, [proof("VER-0001", "Opened the export containing Sam")]);
  const ledger = g.specification!.verification!;
  ledger.checks = ledger.checks.filter((c) => !c.challenge);
  delete ledger.challengesReviewed;
  g.status = "done";
  saveGoal("old-checks", g);
  const restored = loadGoal("old-checks")!;
  const { inspectSaved } = await import("../src/goals/completion.ts");
  inspectSaved(restored);
  assert.equal(restored.status, "paused");
  assert.equal(approvedDocument(restored), original);
  assert.equal(assessment(restored.specification!).passed, 1);
  assert.equal(assessment(restored.specification!).gaps.length, 1);
  assert.match(verificationGuide(restored), /downloaded file contains/);
});
test("an above-limit challenge needs a real input on the right side with matching units", () => {
  const text = "Files exceeding 10 MB must run in the background.";
  const rule = {
    ...row(text),
    groups: [
      {
        role: "when",
        join: "all",
        quote: "exceeding 10 MB",
        terms: [{ field: "size", operator: ">", value: "10", unit: "MB" }],
      },
    ],
  };
  const g = start([rule]);
  applyReview(g, [rule], {
    ...review,
    scenarios: [
      { ...leak, focus: "above", example: "An 11 MB file runs immediately." },
      { ...leak, focus: "below", example: "An 11 MB file runs immediately." },
    ],
  });
  const checks = assessment(g.specification!).items.filter((i) => i.check.challenge);
  assert.equal(checks.length, 1);
  const check = checks[0].check;
  const report = (attempt: string) => ({
    ...proof(check.id, "The worker queued the upload for background processing"),
    probe: {
      attempt,
      finding: "rule held",
      reason: "The upload exceeded the threshold and did not run immediately",
    },
  });
  for (const input of ["Sent 10 MB", "Sent 9 MB", "Sent 11 Mb", "Sent a large file"]) {
    recordVerification(g, [report(input)]);
    assert.equal(assessment(g.specification!).passed, 0);
  }
  const mixed = report("Uploaded 9 MB instead of the planned 11 MB.");
  recordVerification(g, [mixed]);
  assert.equal(assessment(g.specification!).passed, 0);
  const measured = (attempt: string, value: string, unit = "MB", field = "size") => {
    const item = report(attempt);
    return { ...item, probe: { ...item.probe, measurements: [{ field, value, unit }] } };
  };
  for (const item of [
    measured(mixed.probe.attempt, "9"),
    measured(mixed.probe.attempt, "11"),
    measured("Uploaded file", "10"),
    measured("Uploaded file", "11", "Mb"),
    measured("Uploaded file", "11", "MB", "cost"),
    measured("Uploaded file", "9 MB or 11"),
    report("Sent 11 MB"),
  ]) {
    recordVerification(g, [item]);
    assert.equal(assessment(g.specification!).passed, 0);
  }
  recordVerification(g, [measured("Sent 10.001 MB", "10.001")]);
  assert.match(reviewRequest(g, "review R001")!, /Measured size = 10.001 MB/);
  assert.equal(assessment(g.specification!).passed, 1);
});
test("one inspection may rule out multiple violations with distinct explanations", () => {
  const length = row("Use three words.");
  const g = start([length]);
  applyReview(g, [length], {
    ...review,
    scenarios: [
      { ...leak, focus: "below", example: "Use two words.", why: "Too short." },
      { ...leak, focus: "above", example: "Use four words.", why: "Too long." },
    ],
  });
  const count = (id: string, reason: string) => ({
    ...proof(id, "The greeting contains three words"),
    artifact: "greeting.txt",
    method: "Read and split on spaces",
    probe: { attempt: "Counted words in the saved greeting", finding: "rule held", reason },
  });
  const below = count("VER-0002", "Three words exceed the two-word example");
  recordVerification(g, [
    proof("VER-0001", "Read Good morning Sam in the file"),
    below,
    { ...below, id: "VER-0003" },
  ]);
  assert.equal(assessment(g.specification!).passed, 1);
  recordVerification(g, [count("VER-0003", "Three words are fewer than the four-word example")]);
  assert.equal(finish(g), "done");
});

test("the independent edge result must agree with the reported finding, including after resume", async () => {
  const { recordVerification: record } = await import("../src/goals/verification.ts");
  const { linkTools } = await import("../src/goals/adequacy.ts");
  const { reviewMethods } = await import("../src/goals/methods.ts");
  const { toolEvidence, snapshot } = await import("../src/goals/evidence.ts");
  const { supported } = await import("./reviewed.ts");
  for (const edge of [undefined, "ordinary", "unclear", "violation", "confirmed", "conflicting"]) {
    const g = privacyGoal(),
      s = g.specification!;
    const receipt =
      edge === "violation" ? "Export included the private contact field" : "Export contained only the name";
    const report = { ...exportProof(), receipt };
    const evidence = toolEvidence({
      type: "commandExecution",
      command: "inspect-output",
      exitCode: 0,
      aggregatedOutput: receipt,
    })!;
    linkTools([report], [evidence]);
    record(g, [report]);
    let calls = 0;
    await reviewMethods(
      s,
      async (prompt, _, schema) => {
        calls++;
        assert.match(prompt, /independently derive edge/);
        assert.ok(prompt.includes(receipt));
        assert.match(JSON.stringify(schema), /"confirmed"/);
        const verdict =
          edge === "violation"
            ? {
                ...supported,
                outcome: "violation",
                rule: "R001",
                concern: "evidence",
                edge,
                conclusion: "unsupported",
                basis: "neither",
                reason: "The output included a forbidden field.",
              }
            : { ...supported, edge: edge === "conflicting" ? "violation" : edge };
        return { response: JSON.stringify({ reviews: [{ id: 0, ...verdict }] }), tokens: 13 };
      },
      new AbortController().signal,
      snapshot(home),
    );
    assert.equal(calls, 1);
    const item = () => assessment(s).items.find((i) => i.check.challenge)!;
    assert.equal(item().status === "passed", edge === "confirmed");
    assert.equal(item().status === "failed", edge === "violation");
    if (edge === "confirmed") {
      delete item().report!.audit!.verdict.edge;
      assert.equal(item().status, "unknown");
    }
  }
});

test("boundary measurements are compared exactly and tied to the correct fields", async () => {
  const { measurementGap } = await import("../src/goals/counterexamples.ts");
  const size = { field: "size", operator: ">" as const, value: "9007199254740993", unit: "bytes" };
  const limit = { example: "large file", focus: "above" as const, limits: [size] };
  const input = { field: "size", value: "9007199254740993.00001", unit: "bytes" };
  assert.equal(measurementGap(limit, [input], "Sent file"), undefined);
  assert.ok(measurementGap(limit, [input, input], "Sent file"));
  assert.ok(measurementGap(limit, [{ ...input, value: size.value }], "Sent file"));
  assert.equal(
    measurementGap({ ...limit, focus: "equal" }, [{ ...input, value: size.value }], "Sent file"),
    undefined,
  );
  assert.equal(measurementGap({ ...limit, focus: "below" }, [{ ...input, value: "-1" }], "Measured"), undefined);
  assert.ok(measurementGap({ ...limit, limits: [size, { ...size, field: "length" }] }, [input], "Sent file"));
});

test("an exhausted verification retry leaves the adaptive builder's finished evidence intact",()=>{
  const g=start([row("Create a report.")]);
  g.autonomous={revisions:[],plan:{understanding:"Report",steps:["Write report"],needs:[]}};
  approve(g);
  g.adaptive={} as NonNullable<Goal["adaptive"]>;
  g.autonomous.evidence=["Saved report"];
  assert.equal(finish(g),"continue");
  g.autonomous.evidence=["Checked the existing report"];
  assert.equal(finish(g),"blocked");
  assert.deepEqual(g.autonomous.evidence,["Checked the existing report"]);
});

test("short structured attempts reach review but cannot prove a result or replace an explanation", async () => {
  const { policy } = await import("../src/goals/contracts.ts");
  const { recordVerification: record } = await import("../src/goals/verification.ts");
  const requirement = row("Average the two central values for even lengths.");
  for (const attempt of ["[9,2]", '{"x":1}', "[9,]", "ok", "[]", "[1,2", "{}"]) {
    const g = start([requirement]);
    const s = g.specification!;
    s.protocol = policy(g.objective);
    applyReview(g, [requirement], {
      ...review,
      scenarios: [
        { ...leak, example: "The result was rounded down to five.", why: "The true midpoint is fractional." },
      ],
    });
    const edge = s.verification!.checks.find((c) => c.challenge)!;
    const valid = attempt === "[9,2]" || attempt === '{"x":1}';
    record(g, [
      {
        ...proof(edge.id, "The midpoint was 5.5"),
        probe: {
          attempt,
          reason: "The fractional part was retained",
          finding: "rule held",
          measurements: [],
        },
      },
    ]);
    assert.equal(edge.reports[0].result, valid ? "passed" : "unknown", attempt);
    assert.notEqual(assessment(s).items.find((i) => i.check === edge)!.status, "passed");
    if (valid) {
      record(g, [
        {
          ...proof(edge.id, "The midpoint was 5.5"),
          probe: { attempt, reason: "ok", finding: "rule held", measurements: [] },
        },
      ]);
      assert.equal(edge.reports.at(-1)?.result, "unknown");
    }
  }
});

test("reporting help retains full instructions without repeating the assigned table", () => {
  const g = start([row("Users must be able to export records.")]);
  const full = verificationGuide(g, false, undefined, true);
  const help = verificationGuide(g, false, undefined, "help");
  assert.match(full, /Current checks/);
  assert.doesNotMatch(help, /Current checks/);
  assert.match(help, /Give each check a distinct finding/);
  assert.ok(full.endsWith(help.slice(help.indexOf("Give each check"))));
  assert.equal(verificationGuide(g, false, undefined, true), full);
});

test("edge probes distinguish tested inputs from required results without treating a hypothetical failure as proof", async () => {
  const { measurementGap, measurementPlan } = await import("../src/goals/counterexamples.ts");
  const input = {field:"position",operator:"<=",value:"5",unit:""} as const;
  const output = {field:"price",operator:"=",value:"20",unit:""} as const;
  const when = {role:"when" as const,join:"all" as const,quote:"next 5",terms:[input]};
  const outcome = {role:"outcome" as const,join:"all" as const,quote:"cost 20 each",terms:[output]};
  const rule = {kind:"required" as const,groups:[when,outcome]};
  const edge = {focus:"below" as const,example:"4 units cost 80",limits:[input,output]};
  const actual = [{...input,value:"4"},output];
  assert.equal(measurementGap(edge,actual,"position 4",rule,"price 20 each"),undefined);
  assert.ok(measurementGap(edge,actual,"position 4",rule,"price 19 each"));
  assert.ok(measurementGap(edge,actual,"position 4",rule,"actual price 19 instead of expected 20"));
  assert.ok(measurementGap(edge,actual,"position 4",rule,"expected price 20, got 19"));
  assert.ok(measurementGap(edge,actual,"position 4",rule,"price = 20, price = 19"));
  assert.equal(measurementGap(edge,actual,"position 4",rule,"position 4, price = 20, total 80"),undefined);
  assert.ok(measurementGap(edge,[actual[0],{...output,value:"19"}],"position 4",rule,"price 19 each"));
  assert.ok(measurementGap(edge,[input,output],"position 5",rule,"price 20 each"));
  assert.ok(measurementGap(edge,actual,"position 6",rule,"price 20 each"));
  assert.ok(measurementGap(edge,actual,"position 20",rule,"price 20 each"));
  assert.deepEqual(measurementPlan({...edge,focus:"above"},rule),edge.limits);
  assert.deepEqual(measurementPlan(edge,{...rule,kind:"prohibited"}),edge.limits);
  assert.deepEqual(measurementPlan(edge,{...rule,groups:[when,{...outcome,join:"any"}]}),edge.limits);
  assert.deepEqual(measurementPlan(edge,{...rule,groups:[when,outcome,{...when,role:"unless"}]}),edge.limits);
  assert.deepEqual(measurementPlan(edge),edge.limits);
  const percent = {...output,field:"discount",unit:"percent"};
  const member = {...rule,groups:[{...when,terms:[{...input,operator:"is" as const,value:"member"}]},{...outcome,terms:[percent]}]};
  const discount = {...edge,limits:[percent]};
  assert.equal(measurementGap(discount,[percent],"member",member,"20 percent discount"),undefined);
  assert.ok(measurementGap(discount,[percent],"member",member,"20 dollars"));
});

test("combined edge probes retain their primary rule after sorting members", async () => {
  const { primaryRule, challengeCases } = await import("../src/goals/counterexamples.ts");
  const rows = [{id:"R003"},{id:"R004"}];
  const [edge] = challengeCases(rows as Parameters<typeof challengeCases>[0], [{
    focus:"above",example:"6 units",targets:[2,1],original:"forbidden",draft:"forbidden",final:"forbidden",why:"rate"
  }], new Map(rows.map(r => [r.id,r])) as Parameters<typeof challengeCases>[2]);
  assert.equal(primaryRule("above",edge.action,rows),"R004");
  assert.equal(primaryRule("above",edge.action,rows.slice(0,1)),undefined);
  assert.equal(primaryRule("below",edge.action,rows),undefined);
});

test("an explicit clamp needs both the real crossing and the bounded output", async () => {
  const { measurementGap, measurementPlan } = await import("../src/goals/counterexamples.ts");
  for (const [operator, focus, quote, initial] of [
    ["<=", "above", "Cap the final charge at 200 cents.", "215"],
    [">=", "below", "Clamp the result to at least 200 cents.", "199.99"],
  ] as const) {
    const term = { field: "result", operator, value: "200", unit: "cents" };
    const group = { role: "outcome" as const, join: "all" as const, quote, terms: [term] };
    const rule = { kind: "constraint" as const, groups: [group] };
    const edge = { focus, limits: [term], example: "hypothetical output" };
    const before = { field: "before limit: result", value: initial, unit: term.unit };
    const after = { field: "result", value: "200", unit: term.unit };
    const attempt = before.field + " = " + initial + " cents";
    const observed = "result = 200 cents";
    const probe = (values: typeof after[], a = attempt, o = observed) =>
      measurementGap(edge, values, a, rule, o);
    assert.deepEqual(measurementPlan(edge, rule).map(t => t.field), [before.field, after.field]);
    assert.equal(probe([before, after]), undefined);
    assert.ok(probe([after]));
    assert.ok(probe([before, before]));
    assert.ok(probe([{ ...before, value: "200" }, after]));
    assert.ok(probe([before, { ...after, value: initial }]));
    assert.ok(probe([before, after], "planned " + attempt));
    assert.ok(probe([before, after], attempt, "result = " + initial + " cents instead of 200 cents"));
    assert.ok(probe([before, after], attempt, "result = 200 dollars"));
    assert.ok(probe([before, after], attempt, "before limit: result = 200 cents"));
    for (const other of [{ ...group, role: "when" as const }, { ...group, quote: "Maximum latency" }])
      assert.deepEqual(measurementPlan(edge, { ...rule, groups: [other] }), [term]);
  }
});
