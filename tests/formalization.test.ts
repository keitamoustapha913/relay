import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Goal } from "../src/goals/goal.ts";
import type { Part } from "../src/goals/formalization.ts";
const home = mkdtempSync(join(tmpdir(), "relay-levels-"));
process.env.CODEX_HOME = home;
test.after(() => rmSync(home, { recursive: true, force: true }));
const { preserve, requirementList, reviewRequest } = await import("../src/goals/specification.ts");
const { applyReview, finalReview } = await import("../src/goals/coverage.ts");
const { observe, checks, observationGuide } = await import("../src/goals/observations.ts");
const { approve, approvedDocument } = await import("../src/goals/autonomous.ts");
const { saveGoal, loadGoal, handoff } = await import("../src/goals/goal.ts");
const { pairedInput } = await import("../src/pair/pair.ts");
const quote = "Create a beautiful and intuitive dashboard with a collapsible sidebar exactly 240 px wide.";
const part = (level: Part["level"], quote: string, method: Part["method"]): Part => ({ level, quote, method });
const design = part("F1", "beautiful and intuitive", "visual");
const behavior = part("F2", "collapsible sidebar", "scenario");
const width = part("F3", "exactly 240 px wide", "numeric");
const base = (s: string) => ({
  text: s,
  source: "P",
  quote: s,
  kind: "required",
  state: "specified",
  condition: "",
  exception: "",
  groups: [],
  links: [],
});
const mixed = {
  ...base(quote),
  subject: "Sidebar",
  action: "Collapse",
  object: "Navigation",
  logic: '["eq","width","240","px"]',
  parts: [design, behavior, width],
};
const review = {
  questions: [],
  findings: [],
  limitations: [],
  allowed: "A collapsible sidebar.",
  forbidden: "A fixed sidebar.",
};
function goal(objective = quote): Goal {
  const g: Goal = { objective, references: [], step: 0, status: "paused" };
  preserve(g);
  return g;
}
const form = (g: Goal) => g.specification!.requirements![0].meaning!.formalization!;
test("one requirement retains three aspects, methods and original wording across handoffs and restart", () => {
  const g = goal();
  g.autonomous = { revisions: [], plan: { understanding: "Dashboard", steps: ["Design"], needs: [] } };
  applyReview(g, [mixed], review);
  assert.deepEqual(form(g).parts, [design, behavior, width]);
  assert.match(
    requirementList(g, true),
    /F1 Judgment 1 · F2 Structured behavior 1 · F3 Local rules 1\nMixed 1 · Unclassified 0/,
  );
  approve(g);
  const frozen = approvedDocument(g);
  observe(g, [
    {
      id: "R001",
      revision: 1,
      sample: "Desktop",
      facts: '{"width":{"value":"240","unit":"px"}}',
      evidence: "Measured the sidebar.",
    },
  ]);
  saveGoal("dashboard", g);
  const restored = loadGoal("dashboard")!;
  assert.equal(approvedDocument(restored), frozen);
  const report = reviewRequest(restored, "review R001")!;
  assert.match(report, /F1 · Inspect appearance · “beautiful and intuitive”/);
  assert.match(report, /F2 · Test behavior · “collapsible sidebar”/);
  assert.match(report, /F3 · Check quantities/);
  assert.match(report, /Confirmed[\s\S]*Local checks cover only F3/);
  const model = { model: "test", modelReasoningEffort: "medium" as const };
  for (const optimized of [false, true]) {
    restored.pair = { optimized, planner: model, builder: model, assignment: "Implement" };
    assert.match(
      JSON.stringify(pairedInput(restored, "", "Workspace")),
      /Inspect appearance.*Test behavior.*Check quantities/,
    );
  }
});
test("preserves dropped quality language and ignores invented excerpts", () => {
  const g = goal();
  applyReview(
    g,
    [
      {
        ...mixed,
        text: "Sidebar exactly 240 px wide.",
        parts: [behavior, width, part("F1", "gold border", "visual")],
      },
    ],
    review,
  );
  assert.match(form(g).notes.join(" "), /did not match/);
  assert.match(JSON.stringify(handoff(g)), /F1 · Inspect appearance.*beautiful and intuitive/);
  assert.doesNotMatch(requirementList(g), /gold border/);
});
test("rejects subjective booleans and unsupported precision, then accepts a corrected proposal", async () => {
  const g = goal("Make search fast.");
  const quality = base(g.objective);
  applyReview(g, [{ ...quality, logic: '["fact","fast"]', parts: [part("F3", "fast", "logical")] }], review);
  assert.deepEqual(
    form(g).parts.map((p) => p.level),
    ["F1"],
  );
  assert.equal(observationGuide(g), "");
  const bad = {
    ...quality,
    text: "Search within 100 ms.",
    logic: '["lte","duration","100","ms"]',
    parts: [part("F3", "fast", "numeric")],
  };
  applyReview(g, [bad], review);
  assert.equal(g.specification!.review!.readiness?.state, "retry");
  assert.match(requirementList(g, true), /added measurement.*100 ms/);
  const fresh = goal(g.objective);
  let calls = 0;
  await finalReview(
    fresh,
    undefined,
    undefined,
    async (extra) => {
      if (++calls === 1) return { requirements: [bad], review };
      assert.match(extra, /100 ms/);
      return {
        requirements: [{ ...quality, parts: [part("F1", "fast", "qualitative")] }],
        review: { ...review, resolved: ["No threshold was requested."] },
      };
    },
    () => {},
  );
  assert.equal(calls, 2);
  assert.doesNotMatch(requirementList(fresh), /100 ms/);
  assert.equal(fresh.specification!.review!.readiness?.state, "ready");
});
test("optional precise rules are represented without becoming mandatory checks", () => {
  const g = goal();
  applyReview(g, [{ ...mixed, kind: "optional" }], review);
  assert.equal(form(g).parts[2].level, "F3");
  assert.match(requirementList(g), /Optional/);
  assert.equal(checks(g.specification!).length, 0);
  assert.equal(observationGuide(g), "");
});
test("F2 needs structure and F3 needs a valid expression, methods stay appropriate to the level", () => {
  const g = goal("Write a beginner-friendly guide.");
  applyReview(
    g,
    [
      {
        ...base(g.objective),
        parts: [
          part("F1", "beginner-friendly", "numeric"),
          part("F2", "guide", "scenario"),
          part("F3", "guide", "logical"),
        ],
      },
    ],
    review,
  );
  assert.deepEqual(form(g).parts, [part("F1", "beginner-friendly", "qualitative")]);
  assert.equal(form(g).notes.length, 2);
});
test("revisions retain prior judgment when the user supplies a precise definition", () => {
  const g = goal("Search should be fast.");
  applyReview(
    g,
    [{ ...base(g.objective), kind: "preference", parts: [part("F1", "fast", "qualitative")] }],
    review,
  );
  const v = "Search must finish within 200 ms.";
  g.specification!.clarifications = [v];
  applyReview(
    g,
    [
      {
        ...base(v),
        source: "V1",
        logic: '["within","start","finish","200","ms"]',
        parts: [part("F3", "within 200 ms", "time")],
      },
    ],
    {
      ...review,
      changes: [
        {
          action: "revise",
          from: ["R001"],
          targets: [1],
          reason: "User supplied the deadline.",
          source: "",
          quote: "",
        },
      ],
    },
  );
  assert.match(
    reviewRequest(g, "review R001")!,
    /Revision 1 · Search[\s\S]*F1 · Review quality[\s\S]*Revision 2 · Search[\s\S]*F3 · Measure timing/,
  );
  assert.doesNotMatch(requirementList(g), /F1 · Review quality/);
});

test("an ordinary completion flag cannot turn visual quality into a local check", () => {
  const g = goal();
  applyReview(g, [{ ...mixed, parts: [design, behavior], logic: '["fact","dashboard_designed"]' }], review);
  assert.deepEqual(form(g).parts, [design, behavior]);
  assert.equal(observationGuide(g), "");
});
test("a narrow final quotation must not silently drop a retained design goal", () => {
  const g = goal();
  const narrow = { ...mixed, quote: width.quote, text: "Sidebar exactly 240 px wide.", parts: [width] };
  const decision = {
    inputs: ["A1"],
    targets: [1],
    outcome: "keep" as const,
    reason: "Keep",
    source: "",
    quote: "",
  };
  applyReview(g, [narrow], { ...review, decisions: [decision] }, undefined, [base(quote)]);
  assert.match(requirementList(g, true), /beautiful.*lost when shortening/);
  assert.equal(g.specification!.review!.readiness?.state, "retry");
  const split = goal();
  applyReview(
    split,
    [narrow, { ...base(design.quote), parts: [design] }],
    { ...review, decisions: [{ ...decision, targets: [1, 2] }] },
    undefined,
    [base(quote)],
  );
  assert.equal(split.specification!.review!.readiness?.state, "ready");
});

test("updating review methods refreshes history without changing requirement identity", () => {
  const g = goal();
  applyReview(g, [mixed], review);
  const uid = g.specification!.registry!.entries[0].uid;
  applyReview(g, [{ ...mixed, parts: [design, { ...behavior, method: "structure" }, width] }], review);
  const report = reviewRequest(g, "review R001")!;
  assert.match(report, /F2 · Inspect structure/);
  assert.doesNotMatch(report, /F2 · Test behavior/);
  assert.equal(g.specification!.registry!.entries[0].uid, uid);
  assert.equal(g.specification!.requirements![0].revision, 1);
});

test("older approved documents keep their previous rendering and never acquire guessed levels on load", () => {
  const g = goal();
  g.autonomous = { revisions: [], plan: { understanding: "Dashboard", steps: ["Design"], needs: [] } };
  applyReview(g, [mixed], review);
  // Legacy records predate the reviewed requirement checksum.
  delete g.specification!.registry!.reviewedDigest;
  delete g.specification!.requirements![0].meaning!.formalization;
  delete g.specification!.registry!.entries[0].versions[0].requirement.meaning!.formalization;
  approve(g);
  saveGoal("older", g);
  const restored = loadGoal("older")!;
  assert.equal(approvedDocument(restored), approvedDocument(g));
  assert.doesNotMatch(requirementList(restored, true), /Formalization ·|Suggested checks ·/);
});

test("the summary counts a requirement once per level and excludes background", () => {
  const g = goal();
  applyReview(
    g,
    [
      { ...mixed, parts: [design, part("F1", "intuitive", "qualitative"), behavior, width] },
      { ...base("dashboard"), kind: "context" },
    ],
    review,
  );
  assert.match(requirementList(g, true), /F1 Judgment 1 · F2 Structured behavior 1 · F3 Local rules 1/);
});

test("restoring a missing adjective expands the existing visual check", () => {
  const g = goal();
  applyReview(g, [{ ...mixed, parts: [part("F1", "beautiful", "visual"), behavior, width] }], review);
  assert.deepEqual(form(g).parts, [part("F1", quote, "visual"), behavior, width]);
});
