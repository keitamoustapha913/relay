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
  assert.throws(() => applyReview(g, [greeting, optional], review({ ...omit, targets: [1] })), /Invalid decision #1.*optional or permitted target/);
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

const { completion, inspectSaved } = await import("../src/goals/completion.ts");
const { assessment } = await import("../src/goals/verification.ts");
const { finalReview } = await import("../src/goals/coverage.ts");
const must = "Users must be able to export records.";
const may = "Users may export records.";
const should = "Users should export records.";
function request(objective: string) {
  const g: Goal = { objective, references: [], step: 0, status: "paused" };
  preserve(g);
  return g;
}
test("quoted obligation strength wins over a conflicting classification, even with agreeing drafts", () => {
  for (const [text, kind] of [
    [must, "optional"],
    [must, "permitted"],
    [must, "preference"],
    [must, "context"],
    [must, "prohibited"],
    [may, "required"],
    [may, "constraint"],
    [should, "required"],
    ["Export is optional.", "required"],
    ["Users must not export records.", "required"],
    ["Users must not export records.", "optional"],
    ["Users MUST NOT export records.", "constraint"],
    ["Export is mandatory.", "preference"],
  ]) {
    const g = request(text);
    const r = item(text, kind);
    plan(g);
    applyReview(
      g,
      [r],
      {
        ...review(),
        decisions: [
          { inputs: ["A1", "B1"], targets: [1], outcome: "keep", source: "", quote: "", reason: "Both agree." },
        ],
      },
      { first: [r], second: [r], reason: "independent", ms: 1, unmatched: 0 },
    );
    assert.equal(g.specification!.review!.readiness!.state, "retry", text + " " + kind);
    assert.throws(() => approve(g), /not ready/);
    assert.equal(completion(g).state, "hold");
    assert.match(reviewRequest(g, "review")!, /Still to verify/);
    if (text === may) assert.equal(assessment(g.specification!).items.length, 0);
  }
});
test("zero obligations require investigation when a binding sentence disappears", () => {
  const text = "A title is optional.";
  const g = request(must + " " + text);
  applyReview(g, [item(text, "optional")], review());
  assert.equal(completion(g).state, "hold");
  assert.match(completion(g).reason, /no mandatory/i);
});

test("valid authority categories and truly nonbinding requests remain usable", () => {
  for (const [text, kind, required] of [
    [must, "required", 1],
    [must, "constraint", 1],
    ["Users must not send data.", "prohibited", 1],
    [may, "permitted", 0],
    [should, "preference", 0],
    ["A title is optional.", "optional", 0],
    ["Export is not required.", "optional", 0],
    ["For example, users must sign in.", "example", 0],
    ["Users must fill in the optional field when applicable.", "required", 1],
    ["Extend the function with an optional second argument.", "required", 1],
    ["An optional field is required for archived records.", "constraint", 1],
    ["Adding an optional second argument is optional.", "optional", 0],
    ["Adding a second argument is not optional.", "required", 1],
  ] as const) {
    const g = request(text);
    applyReview(g, [item(text, kind)], review());
    assert.equal(g.specification!.review!.readiness!.state, "ready", text);
    assert.equal(assessment(g.specification!).required.length, required);
    assert.equal(completion(g).state, required ? "checks" : "clear");
  }
});

test("qualified SHOULD needs a sourced convention, never a reviewer assertion", () => {
  const definition = "In this specification, SHOULD means MUST.";
  const g = request(definition + " " + should);
  applyReview(g, [item(should)], { ...review(), resolved: ["SHOULD is mandatory here."] });
  assert.equal(completion(g).state, "hold");
  const valid = request(g.objective);
  applyReview(valid, [item(definition, "definition"), item(should)], review());
  assert.equal(completion(valid).state, "checks");
  assert.equal(assessment(valid.specification!).required.length, 1);
});

test("an authorized revision can replace the last obligation with permission", () => {
  const g = request(must);
  applyReview(g, [item(must)], review());
  g.specification!.clarifications = [may];
  applyReview(g, [{ ...item(may, "permitted"), source: "V1" }], {
    ...review(),
    changes: [
      {
        action: "revise",
        from: ["R001"],
        targets: [1],
        reason: "User made export discretionary.",
        source: "",
        quote: "",
      },
    ],
  });
  assert.equal(completion(g).state, "clear");
  assert.equal(g.specification!.requirements![0].revision, 2);
  assert.equal(assessment(g.specification!).required.length, 0);
});

test("the read-only retry must actually fix the classification", async () => {
  for (const correct of [true, false]) {
    let calls = 0;
    const g = request(must);
    await finalReview(
      g,
      undefined,
      undefined,
      async (extra) => {
        calls++;
        if (calls === 2) assert.match(extra, /source says required/);
        return {
          requirements: [item(must, correct && calls === 2 ? "required" : "optional")],
          review: { ...review(), resolved: ["Rechecked export."] },
        };
      },
      () => {},
    );
    assert.equal(calls, 2);
    assert.equal(completion(g).state, correct ? "checks" : "hold");
  }
});

test("a stale readiness flag cannot hide a saved downgrade", () => {
  const g = request(must);
  applyReview(g, [item(must)], review());
  g.specification!.requirements![0].meaning!.kind = "optional";
  g.status = "done";
  saveGoal("downgrade", g);
  const old = loadGoal("downgrade")!;
  inspectSaved(old);
  assert.equal(old.status, "paused");
  assert.match(completion(old).reason, /source says required/);
});

test("a short quote cannot hide a modal when another required check survives", () => {
  for (const [text, kind] of [
    [must, "optional"],
    [may, "required"],
  ]) {
    const g = request("Save changes. " + text);
    applyReview(g, [item("Save changes."), item("export records.", kind)], review());
    assert.equal(completion(g).state, "hold", text);
  }
});

test("zero-obligation scan includes preserved text files even if all their rows disappeared", () => {
  const path = join(home, "policy.md");
  writeFileSync(path, must);
  const g: Goal = { objective: "A title is optional.", references: [path], step: 0, status: "paused" };
  preserve(g);
  writeFileSync(path, "Changed live file.");
  applyReview(g, [item(g.objective, "optional")], review());
  assert.equal(completion(g).state, "hold");
  assert.match(completion(g).reason, /F1/);
});

test("mixed strengths require distinct quotations and location hints select the right clause", () => {
  const text = "Users must save and may export.";
  const g = request(text);
  applyReview(g, [item(text, "permitted")], review());
  assert.equal(completion(g).state, "hold");
  const valid = request(text);
  applyReview(valid, [item("Users must save"), item("may export.", "permitted")], review());
  assert.equal(completion(valid).state, "checks");
  const repeated = request("Guests may sign in.\r\nAdmins must sign in.");
  applyReview(
    repeated,
    [
      { ...item("sign in.", "permitted"), source: "P@1" },
      { ...item("sign in."), source: "P@2" },
    ],
    review(),
  );
  assert.equal(completion(repeated).state, "checks");
});

test("an optional input does not make neighboring constraints optional", () => {
  const change = "Extend the existing label function with an optional second argument for the prefix";
  const invariant = "keeping current callers and trimming behavior working";
  const g = request(change + ", " + invariant + ".");
  applyReview(g, [item(change, "required"), item(invariant, "constraint")], review());
  assert.equal(assessment(g.specification!).required.length, 2);
  assert.equal(completion(g).state, "checks");
  for (const text of ["Adding a second argument is not optional.", "Users must support an optional attachment."]) {
    const bad = request(text);
    applyReview(bad, [item(text, "optional")], review());
    assert.equal(completion(bad).state, "hold");
  }
});
