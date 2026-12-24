import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Goal } from "../src/goals/goal.ts";
import type { Link } from "../src/goals/relationships.ts";
const home = mkdtempSync(join(tmpdir(), "relay-changes-"));
process.env.CODEX_HOME = home;
test.after(() => rmSync(home, { recursive: true, force: true }));
const { preserve, reviewRequest } = await import("../src/goals/specification.ts");
const { applyReview } = await import("../src/goals/coverage.ts");
const { observe, checks, checkCompletion } = await import("../src/goals/observations.ts");
const { reuseMeasurements, linkFiles, affectedSteps } = await import("../src/goals/changes.ts");
const { reviseApproved } = await import("../src/goals/revision.ts");
const { approve, approvedDocument, stepDocument } = await import("../src/goals/autonomous.ts");
const { saveGoal, loadGoal } = await import("../src/goals/goal.ts");
const review = { questions: [], findings: [], limitations: [], allowed: "Fast", forbidden: "Slow" };
function row(text: string, links: Link[] = []) {
  return {
    text,
    quote: text,
    state: "specified",
    kind: "required",
    source: "P",
    condition: "",
    exception: "",
    groups: [],
    links,
  };
}
function limit(n: number, source = "P", op = "lte") {
  return {
    ...row("Respond in at most " + n + " ms."),
    source,
    logic: JSON.stringify([op, "latency", String(n), "ms"]),
    scope: { feature: true, allOf: [], definitions: [] },
  };
}
const revised = {
  action: "revise" as const,
  from: ["R001"],
  targets: [1],
  reason: "Limit updated",
  source: "",
  quote: "",
};
function start(rows: { text: string }[]) {
  const g: Goal = { objective: rows.map((r) => r.text).join("\n"), status: "paused", references: [], step: 0 };
  preserve(g);
  applyReview(g, rows, review);
  return g;
}
function sample(value: number, revision = 1) {
  return {
    id: "R001",
    revision,
    sample: "response",
    facts: JSON.stringify({ latency: { value: String(value), unit: "ms" } }),
    evidence: "Measured " + value + " ms",
  };
}
const proof = [{ id: "R001", sample: "response", reason: "Same build, environment and test." }];
for (const [value, n, status] of [
  [180, 300, "Valid"],
  [420, 300, "Failed"],
  [420, 800, "Valid"],
] as const) {
  test("reassess " + value + " ms against " + n + " ms", () => {
    const g = start([limit(500)]),
      s = g.specification!;
    observe(g, [sample(value)]);
    const next = limit(n, "V1");
    s.clarifications = [next.text];
    applyReview(g, [next], { ...review, changes: [revised] });
    const c = s.changes![0];
    assert.equal(c.direct[0].kind, n < 500 ? "Strengthened" : "Relaxed");
    reuseMeasurements(s, c, []);
    assert.equal(c.checks[0].status, "Outdated");
    reuseMeasurements(s, c, proof);
    assert.equal(c.checks[0].status, status);
    assert.equal(s.observations![0].stale, true);
    assert.equal(s.observations![1].reusedFrom, 1);
    assert.match(checks(s)[0], status === "Valid" ? /Confirmed/ : /Failed/);
    g.status = "done";
    checkCompletion(g);
    assert.equal(g.status, status === "Valid" ? "done" : "blocked");
    observe(g, [sample(150, 2)]);
    assert.match(reviewRequest(g, "review R001")!, /Superseded.*Measured/);
    applyReview(g, [next], review);
    assert.equal(s.changes!.length, 1);
  });
}
test("a pass without a number cannot be reused, even with confirmation", () => {
  const g = start([limit(500)]),
    s = g.specification!;
  observe(g, [{ ...sample(180), facts: "{}", evidence: "Passed" }]);
  s.clarifications = [limit(300).text];
  applyReview(g, [limit(300, "V1")], { ...review, changes: [revised] });
  reuseMeasurements(s, s.changes![0], proof);
  assert.match(checks(s)[0], /Unknown/);
});
test("definition reaches tests through related rules and keeps independent work", () => {
  const rows = [
    { ...row("Private means email."), kind: "definition" },
    row("Remove private data.", [
      { relation: "defined_by", target: 1 },
      { relation: "verified_by", target: 3 },
    ]),
    row("Test exports."),
    row("Dark mode."),
    row("Optional report.", [{ relation: "depends_on", target: 2, applies: "conditional", scope: "if exported" }]),
  ];
  const g = start(rows),
    s = g.specification!;
  s.clarifications = ["Private means email and IP."];
  applyReview(g, [{ ...row(s.clarifications[0]), kind: "definition", source: "V1" }, ...rows.slice(1)], {
    ...review,
    changes: [revised],
  });
  const c = s.changes![0];
  assert.deepEqual(c.indirect, ["R002", "R003"]);
  assert.deepEqual(c.possible, ["R005"]);
  assert.equal(c.effective.R002, 2);
  assert.equal(s.requirements![1].revision, 1);
  assert.equal(c.effective.R004, undefined);
  assert.match(reviewRequest(g, "review R002")!, /CHG-0001[\s\S]+Effective revision 2/);
});
test("editorial revision retains results, addition and retirement have their own history", () => {
  const g = start([limit(500)]),
    s = g.specification!;
  observe(g, [sample(180)]);
  const updated = { ...limit(500, "V1"), text: "Respond within 500 ms.", quote: "Respond within 500 ms." };
  s.clarifications = [updated.text];
  applyReview(g, [updated], { ...review, changes: [{ ...revised, action: "same" }] });
  assert.equal(s.changes![0].direct[0].kind, "Editorial");
  assert.match(checks(s)[0], /Confirmed/);
  s.clarifications.push("Remove response limit. Use a dark theme.");
  applyReview(g, [{ ...row("Use a dark theme."), source: "V2" }], {
    ...review,
    changes: [{ ...revised, action: "retire", targets: [], source: "V2", quote: "Remove response limit." }],
  });
  assert.deepEqual(
    s.changes![1].direct.map((d) => d.kind),
    ["Retired", "Added"],
  );
  assert.match(reviewRequest(g, "review")!, /1 added · 1 retired/);
});
const rows = [
  limit(500),
  row("Dark mode."),
  row("Show response time.", [{ relation: "depends_on", target: 1 }]),
  row("Document behavior."),
];
function live() {
  const g = start(rows);
  const roots = rows.map((_, i) => ["R00" + (i + 1)]);
  g.autonomous = {
    revisions: [],
    plan: { understanding: "Chat", steps: rows.map((r) => r.text), needs: [], stepRoots: roots, stepRules: roots },
  };
  approve(g);
  g.autonomous.evidence = ["500 ms checked", "Theme checked", "Display checked", "Docs checked"];
  linkFiles(g, [
    { step: 3, files: ["view.ts", "../no"] },
    { step: 4, files: ["view.ts", "README.md"] },
  ]);
  return g;
}
const correction = limit(300, "V1");
const decision = () => ({
  outcome: "apply" as const,
  authority: correction.text,
  explanation: "New limit",
  requirements: ["R001"],
  affected: [],
  independent: [],
  revise: true,
  reuse: proof,
});
const response = () => ({
  requirements: [correction, ...rows.slice(1)],
  review: {
    ...review,
    changes: [revised],
    decisions: rows.map((_, i) => ({
      inputs: ["A" + (i + 1)],
      outcome: i ? ("keep" as const) : ("correct" as const),
      targets: [i + 1],
      reason: "Checked wording",
      source: "",
      quote: "",
    })),
  },
});
test("live correction survives restart and preserves the original approval and independent work", async () => {
  const g = live(),
    path = g.autonomous!.approved!,
    original = approvedDocument(g);
  observe(g, [sample(180)]);
  assert.deepEqual(affectedSteps(g, ["R001"], []), [1, 3, 4]);
  const c = await reviseApproved(g, [correction.text], decision(), async () => response());
  assert.ok(c);
  assert.equal(readFileSync(path, "utf8"), original);
  assert.deepEqual(g.autonomous!.evidence, ["", "Theme checked", "", ""]);
  assert.equal(c.steps[0].evidence, "500 ms checked");
  saveGoal("revised", g);
  const restored = loadGoal("revised")!;
  assert.match(stepDocument(restored, [1]), /300 ms[\s\S]+CHG-0001/);
  assert.match(reviewRequest(restored, "review R003")!, /view.ts/);
  assert.doesNotMatch(reviewRequest(restored, "review R003")!, /\.\.\/no/);
  restored.status = "done";
  checkCompletion(restored);
  assert.equal(restored.status, "continue");
  appendFileSync(path, "Changed");
  assert.throws(() => approvedDocument(restored), /saved plan/);
});
test("failed review cannot replace the last usable plan or consume evidence", async () => {
  const g = live(),
    before = JSON.stringify(g);
  await assert.rejects(
    reviseApproved(g, [correction.text], decision(), async () => {
      throw new Error("interrupted");
    }),
  );
  assert.equal(JSON.stringify(g), before);
});
test("missing evidence triggers one recovery and cannot be accepted after a restart", async () => {
  const g = live();
  await reviseApproved(g, [correction.text], decision(), async () => response());
  g.autonomous!.evidence!.fill("Checked each step");
  g.status = "done";
  checkCompletion(g);
  assert.equal(g.status, "continue");
  saveGoal("retry", g);
  const restored = loadGoal("retry")!;
  restored.status = "done";
  checkCompletion(restored);
  assert.equal(restored.status, "blocked");
  // Step summaries alone no longer prove the three nonnumeric requirements.
  const { recordVerification } = await import("../src/goals/verification.ts");
  const observed = new Map([
    ["R002", "Theme changed to dark"],
    ["R003", "Display showed 180 ms"],
    ["R004", "Help page describes the response time"],
  ]);
  recordVerification(
    restored,
    restored
      .specification!.verification!.checks.filter((c) => !c.retired && c.level !== "F3")
      .map((c) => ({
        id: c.id,
        version: c.version,
        artifact: "Demo screen",
        method: "Inspected the rendered page",
        observed: observed.get(c.requirement),
        result: "passed",
        implementation: "implemented",
        limitation: "",
      })),
  );
  observe(restored, [sample(180, 2)]);
  restored.status = "done";
  checkCompletion(restored);
  assert.equal(restored.status, "done");
  assert.equal(restored.specification!.changes![0].verified, true);
});
test("new deliverables require a revised approval even when the initial decision said apply", async () => {
  const g = live(),
    frozen = approvedDocument(g);
  const message = correction.text + " Add a mobile app.";
  const result = response();
  const changed = {
    requirements: [...result.requirements, { ...row("Add a mobile app."), source: "V1" }],
    review: {
      ...result.review,
      decisions: [
        ...result.review.decisions,
        { inputs: [], outcome: "add" as const, targets: [5], reason: "New request", source: "", quote: "" },
      ],
    },
  };
  await reviseApproved(g, [message], decision(), async () => changed);
  assert.equal(g.autonomous!.execution!.change, message);
  assert.equal(approvedDocument(g), frozen);
  assert.equal(g.specification!.changes, undefined);
});
test("default goal corrections are recorded before continuing", async () => {
  const { reviseDefault } = await import("../src/goals/revision.ts");
  const g = start(rows);
  const c = await reviseDefault(g, [correction.text], async () => response());
  assert.equal(c!.id, "CHG-0001");
  assert.equal(g.status, "continue");
  assert.deepEqual(g.specification!.clarifications, [correction.text]);
});
test("an explicitly equivalent time limit preserves elapsed-time evidence", () => {
  const a = { ...row("Finish within 60 minutes."), logic: '["within","start","finish","60","minutes"]' };
  const b = { ...row("Finish within 1 hour."), source: "V1", logic: '["within","start","finish","1","hour"]' };
  const g = start([a]),
    s = g.specification!;
  observe(g, [
    { ...sample(180), facts: '{"start":0,"finish":3550000}', evidence: "Measured the start and finish" },
  ]);
  s.clarifications = [b.text];
  applyReview(g, [b], { ...review, changes: [{ ...revised, action: "same" }] });
  assert.equal(s.requirements![0].revision, 1);
  assert.match(checks(s)[0], /Confirmed/);
});
test("two live corrections keep the same approval, with the newest version active", async () => {
  const g = live(),
    approved = g.autonomous!.approved!;
  await reviseApproved(g, [correction.text], decision(), async () => response());
  const newest = limit(200, "V2");
  const reply = response();
  await reviseApproved(g, [newest.text], { ...decision(), authority: newest.text }, async () => ({
    ...reply,
    requirements: [newest, ...rows.slice(1)],
  }));
  assert.equal(g.autonomous!.approved, approved);
  assert.deepEqual(
    g.specification!.changes!.map((c) => c.id),
    ["CHG-0001", "CHG-0002"],
  );
  assert.equal(g.specification!.requirements![0].revision, 3);
  assert.match(approvedDocument(g), /200 ms/);
  g.autonomous!.plan!.steps[0] = "Replace the entire plan";
  assert.throws(() => approvedDocument(g), /saved plan/);
});
test("an unresolved governing link during a correction holds affected work under the original approval", async () => {
  const g = live(),
    original = approvedDocument(g);
  g.autonomous!.evidence![1] = "";
  let attempts = 0;
  await reviseApproved(g, [correction.text], { ...decision(), independent: [2, 3, 4] }, async () => {
    attempts++;
    const draft = response();
    return {
      ...draft,
      requirements: [
        {
          ...correction,
          links: [
            { relation: "constrained_by", target: 3, applies: "unknown", scope: "Does the display limit apply?" },
          ],
        },
        ...rows.slice(1),
      ],
    };
  });
  assert.equal(attempts, 2);
  assert.equal(approvedDocument(g), original);
  assert.equal(g.autonomous!.execution!.change, undefined);
  assert.deepEqual(g.autonomous!.execution!.hold!.allowed, [2]);
  assert.equal(g.status, "continue");
});
