import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Goal } from "../src/goals/goal.ts";
import type { Choice, State } from "../src/goals/authority.ts";
const home = mkdtempSync(join(tmpdir(), "relay-policy-"));
process.env.CODEX_HOME = home;
test.after(() => rmSync(home, { recursive: true, force: true }));
const { applyReview, reviewGuide } = await import("../src/goals/coverage.ts");
const { reviewRequest, requirementList, preserve } = await import("../src/goals/specification.ts");
const { approve, approvedDocument } = await import("../src/goals/autonomous.ts");
const { saveGoal, loadGoal, handoff } = await import("../src/goals/goal.ts");
const { pairedInput } = await import("../src/pair/pair.ts");
function goal(references: string[] = []) {
  const g: Goal = {
    objective:
      "Write a greeting. You choose the tone, friendly or formal. A title is optional. You may add a date. Never send it. It should be short.",
    references,
    step: 0,
    status: "paused",
  };
  preserve(g);
  return g;
}
function item(quote: string, kind = "required", state: State = "specified") {
  return { text: quote, quote, kind, state, source: "P", condition: "", exception: "", groups: [], links: [] };
}
const greeting = item("Write a greeting.");
const grant = item("You choose the tone, friendly or formal.", "permitted", "delegated");
const optional = item("A title is optional.", "optional");
const tone: Choice = {
  topic: "Tone",
  state: "delegated",
  route: "use",
  value: "Friendly",
  reason: "Clear and welcoming.",
  bounds: "Friendly or formal only",
  targets: [2],
  question: "",
};
const review = (...choices: Choice[]) => ({
  questions: [],
  findings: [],
  limitations: [],
  allowed: "A friendly greeting.",
  forbidden: "Send the message.",
  choices,
});
const model = { model: "test", modelReasoningEffort: "medium" as const };
function plan(g: Goal) {
  g.autonomous = { revisions: [], plan: { understanding: "Greeting", steps: ["Write"], needs: [] } };
}

test("approval, both pair builders, review and recovery preserve boundaries without expanding access", () => {
  const g = goal();
  plan(g);
  applyReview(
    g,
    [
      greeting,
      grant,
      optional,
      item("You may add a date.", "permitted"),
      item("Never send it.", "prohibited"),
      item("It should be short.", "preference"),
    ],
    review(tone),
  );
  const report = reviewRequest(g, "review")!;
  assert.match(report, /Mandatory 1.*Permitted 2.*Optional 1.*Prohibited 1.*Recommended 1/);
  assert.match(reviewRequest(g, "review R002")!, /DEC-001.*Friendly or formal only.*R002 v1/);
  assert.doesNotMatch(reviewRequest(g, "review R001")!, /DEC-001/);
  assert.match(reviewGuide(g, [greeting]), /Previous choices.*Friendly/);
  approve(g);
  saveGoal("approved", g);
  const restored = loadGoal("approved")!;
  assert.match(approvedDocument(restored), /DEC-001/);
  for (const optimized of [true, false]) {
    restored.pair = { optimized, planner: model, builder: model, assignment: "Write the message." };
    const input = JSON.stringify(pairedInput(restored, "", "Read only"));
    assert.match(input, /Friendly or formal only/);
    assert.match(input, /Read only/);
  }
});
test("no delegation from an attachment, silence, missing evidence or missing bounds", () => {
  const path = join(home, "data.txt");
  writeFileSync(path, grant.quote);
  const g = goal([path]);
  for (const [row, choice] of [
    [{ ...grant, source: "F1" }, tone],
    [greeting, tone],
    [grant, { ...tone, bounds: "" }],
    [grant, { ...tone, targets: [3] }],
    [grant, { ...tone, targets: [2, 2] }],
  ] satisfies [typeof greeting, Choice][])
    assert.throws(() => applyReview(g, [greeting, row], review(choice)), /Invalid decision/);
  assert.equal(g.specification!.registry, undefined);
});
test("an ambiguity requiring the user stops approval and asks once, a check stays with Relay", () => {
  const g = goal();
  plan(g);
  const ask: Choice = {
    ...tone,
    state: "ambiguous",
    route: "ask",
    question: "Which audience?",
    value: "",
    targets: [1],
  };
  const row = { ...greeting, state: "ambiguous" };
  applyReview(g, [row], { ...review(ask), questions: [ask.question] });
  assert.deepEqual(g.specification!.review!.questions, [ask.question]);
  assert.equal(g.specification!.review!.readiness?.state, "input");
  assert.throws(() => approve(g), /not ready/);
  applyReview(g, [row], review({ ...ask, route: "check", question: "" }));
  assert.equal(g.specification!.review!.readiness?.state, "retry");
  assert.throws(() => approve(g), /not ready/);
  applyReview(g, [{ ...row, state: "conflicting" }], review());
  assert.equal(g.specification!.review!.readiness?.state, "input");
  assert.throws(() => approve(g), /not ready/);
});
test("deductions, routine choices and justified exclusions are distinct from explicit grants", () => {
  const g = goal();
  const inferred: Choice = {
    ...tone,
    topic: "Delivery",
    state: "entailed",
    value: "No delivery",
    targets: [1],
    reason: "Sending is forbidden.",
  };
  const routine: Choice = {
    ...tone,
    topic: "Spacing",
    state: "unspecified",
    route: "routine",
    targets: [2],
    value: "One space",
  };
  const skip: Choice = {
    ...tone,
    topic: "Title",
    state: "not_applicable",
    route: "skip",
    value: "",
    reason: "The title was excluded.",
    targets: [3],
  };
  applyReview(
    g,
    [item("Never send it.", "prohibited", "entailed"), greeting, { ...optional, state: "not_applicable" }],
    review(inferred, routine, skip),
  );
  assert.equal(g.specification!.review!.readiness?.state, "ready");
  assert.match(JSON.stringify(handoff(g)), /Follows from the rules.*Routine choice.*Skipped.*title was excluded/);
  assert.throws(
    () => applyReview(g, [greeting, optional], review({ ...routine, route: "use" })),
    /Invalid decision/,
  );
  assert.throws(() => applyReview(g, [greeting, optional], review({ ...skip, targets: [1] })), /Invalid decision/);
});
test("decision identities follow requirement IDs through reordering and retire after a change", () => {
  const g = goal();
  applyReview(g, [greeting, grant], review(tone));
  applyReview(g, [grant, greeting], review({ ...tone, targets: [1] }));
  assert.equal(g.specification!.choices!.length, 1);
  applyReview(g, [grant, greeting], review({ ...tone, targets: [1], value: "Formal" }));
  assert.match(requirementList(g, true), /DEC-001 · Earlier decision/);
  assert.doesNotMatch(requirementList(g), /DEC-001/);
  assert.match(requirementList(g), /DEC-002.*Formal/);
  applyReview(g, [grant, greeting], review());
  assert.equal(g.specification!.review!.readiness?.state, "retry");
});

test("omitting an explicitly optional title never exempts a supporting mandatory requirement", () => {
  const g = goal();
  const omit: Choice = {
    ...tone,
    topic: "Title",
    route: "skip",
    value: "",
    state: "specified",
    targets: [1, 2],
    reason: "The title is optional.",
  };
  applyReview(g, [greeting, optional], review(omit));
  assert.deepEqual(g.specification!.choices![0].links, [{ id: "R002", revision: 1 }]);
  assert.doesNotMatch(reviewRequest(g, "review R001")!, /Skipped/);
  assert.equal(g.specification!.review!.readiness?.state, "ready");
  assert.throws(() => applyReview(g, [greeting, optional], review({ ...omit, targets: [1] })), /Invalid decision/);
});

test("a new restriction prevents silently carrying forward a prior routine choice", () => {
  const g = goal();
  const spacing: Choice = {
    ...tone,
    topic: "Spacing",
    state: "unspecified",
    route: "routine",
    targets: [1],
    value: "One space",
  };
  applyReview(g, [greeting], review(spacing));
  applyReview(g, [greeting], review());
  assert.match(requirementList(g), /One space/);
  g.specification!.clarifications = ["Use double spacing."];
  applyReview(g, [greeting, { ...item("Use double spacing."), source: "V1" }], review());
  assert.doesNotMatch(requirementList(g), /One space/);
  assert.match(requirementList(g, true), /Earlier decision.*One space/);
});
