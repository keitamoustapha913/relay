import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Goal } from "../src/goals/goal.ts";
import type { Change } from "../src/goals/registry.ts";
const home = mkdtempSync(join(tmpdir(), "relay-registry-"));
process.env.CODEX_HOME = home;
test.after(() => rmSync(home, { recursive: true, force: true }));
const { preserve, reviewRequest, requirementList } = await import("../src/goals/specification.ts");
const { applyReview, reviewGuide } = await import("../src/goals/coverage.ts");
const { approve, approvedDocument } = await import("../src/goals/autonomous.ts");
const { saveGoal, loadGoal, handoff } = await import("../src/goals/goal.ts");
const { seedRegistry } = await import("../src/goals/registry.ts");
function goal(): Goal {
  const g: Goal = {
    objective: "Create tasks. Save tasks. Use English. Create and save tasks.",
    references: [],
    status: "paused",
    step: 0,
  };
  preserve(g);
  return g;
}
const item = (quote: string, source = "P") => ({
  text: quote,
  quote,
  source,
  kind: "required",
  condition: "",
  exception: "",
  links: [],
  groups: [],
});
const create = item("Create tasks."),
  save = item("Save tasks."),
  language = item("Use English."),
  both = item("Create and save tasks.");
const decision = (
  action: Change["action"],
  from: string[],
  targets: number[],
  source = "",
  quote = "",
): Change => ({ action, from, targets, source, quote, reason: "Reviewed " + action });
const review = (...changes: Change[]) => ({
  allowed: "Create a task.",
  forbidden: "Lose a saved task.",
  questions: [],
  findings: [],
  limitations: [],
  changes,
});
const rows = (g: Goal) => g.specification!.requirements!.map((r) => [r.id, r.revision]);

test("insertion and reorder keep permanent IDs and relationship targets across restart and approval", () => {
  const g = goal();
  g.autonomous = { revisions: [], plan: { understanding: "Tasks", steps: ["Build"], needs: [] } };
  applyReview(g, [{ ...create, links: [{ relation: "requires", target: 2 }] }, save], review());
  const uid = g.specification!.registry!.entries[0].uid;
  delete g.specification!.requirements;
  delete g.specification!.review;
  assert.match(reviewGuide(g, [create, save]), /R001/);
  applyReview(g, [language, save, { ...create, links: [{ relation: "requires", target: 2 }] }], review());
  applyReview(g, [save, { ...create, links: [{ relation: "requires", target: 1 }] }, language], review());
  assert.deepEqual(rows(g), [
    ["R002", 1],
    ["R001", 1],
    ["R003", 1],
  ]);
  assert.equal(g.specification!.registry!.entries[0].uid, uid);
  assert.match(requirementList(g), /needs R002/);
  assert.match(reviewRequest(g, "review R001")!, /requires R002/);
  approve(g);
  saveGoal("approved", g);
  const restored = loadGoal("approved")!;
  assert.match(approvedDocument(restored), /R001 · Create tasks. \[P\] · Revision 1/);
  assert.equal(restored.specification!.registry!.entries[0].uid, uid);
});
test("paraphrases keep identity and a changed user instruction creates a durable revision", () => {
  const g = goal();
  applyReview(g, [create], review());
  applyReview(g, [{ ...create, text: "Allow creating tasks." }], review(decision("same", ["R001"], [1])));
  assert.deepEqual(rows(g), [["R001", 1]]);
  g.specification!.clarifications = ["Create private tasks."];
  applyReview(g, [item("Create private tasks.", "V1")], review(decision("revise", ["R001"], [1])));
  saveGoal("updated", g);
  const restored = loadGoal("updated")!;
  assert.deepEqual(rows(restored), [["R001", 2]]);
  assert.match(
    reviewRequest(restored, "review R001")!,
    /Revision 1 · Create tasks\.[\s\S]*Revision 2 · Create private tasks/,
  );
  const input = JSON.stringify(handoff(restored));
  assert.match(input, /R001 · Create private tasks. \[V1\] · Revision 2/);
  assert.doesNotMatch(input, /Reviewed revise/);
});
test("splits, merges and retirements preserve history and never recycle IDs", () => {
  const g = goal();
  applyReview(g, [both, language], review());
  applyReview(g, [create, save, language], review(decision("split", ["R001"], [1, 2])));
  assert.deepEqual(rows(g), [
    ["R003", 1],
    ["R004", 1],
    ["R002", 1],
  ]);
  assert.match(reviewRequest(g, "review R001")!, /→ R003, R004/);
  g.specification!.clarifications = ["Remove the English requirement."];
  applyReview(
    g,
    [both],
    review(
      decision("merge", ["R003", "R004"], [1]),
      decision("retire", ["R002"], [], "V1", "Remove the English requirement."),
    ),
  );
  assert.deepEqual(rows(g), [["R005", 1]]);
  assert.match(reviewRequest(g, "review R005")!, /From R003, R004/);
  assert.match(reviewRequest(g, "review R002")!, /Retired.*\n[\s\S]*Remove the English/);
  applyReview(g, [both, language], review());
  assert.deepEqual(rows(g), [
    ["R005", 1],
    ["R006", 1],
  ]);
});
test("unexplained omissions, ambiguous matches and invalid evidence cannot erase the prior registry", () => {
  const g = goal();
  applyReview(g, [create, save], review());
  const before = JSON.stringify(g.specification!.registry);
  applyReview(g, [save], review());
  assert.equal(g.specification!.review!.readiness?.state, "retry");
  assert.match(requirementList(g), /R001 · Previously reviewed requirement missing/);
  applyReview(g, [save], review(decision("uncertain", ["R001"], [])));
  assert.equal(g.specification!.review!.readiness?.state, "retry");
  for (const bad of [
    decision("retire", ["R001"], [], "V1", "Remove tasks"),
    decision("same", ["R001"], [1]),
    decision("split", ["R001"], [1, 1]),
    decision("merge", ["R001", "R099"], [1]),
  ])
    assert.throws(() => applyReview(g, [save], review(bad)), /Invalid requirement history/);
  assert.equal(JSON.stringify(g.specification!.registry), before);
  applyReview(g, [save, create], review());
  assert.deepEqual(rows(g), [
    ["R002", 1],
    ["R001", 1],
  ]);
});
test("older snapshots import at replan without changing the existing document", () => {
  const g = goal();
  applyReview(g, [create, save], review());
  delete g.specification!.registry;
  for (const r of g.specification!.requirements!) delete r.revision;
  const old = requirementList(g);
  seedRegistry(g.specification!, 0);
  assert.equal(requirementList(g), old);
  applyReview(g, [save, create], review());
  assert.deepEqual(rows(g), [
    ["R002", 1],
    ["R001", 1],
  ]);
});

test("a failed recheck can be retried without losing history or reserving tentative IDs", async () => {
  const { finalReview } = await import("../src/goals/coverage.ts");
  const g = goal();
  applyReview(g, [create, save], review());
  const before = JSON.stringify(g.specification!.registry);
  let calls = 0;
  await finalReview(
    g,
    undefined,
    undefined,
    async () => {
      calls++;
      return { requirements: [language, save], review: review() };
    },
    () => {},
  );
  assert.equal(calls, 2);
  assert.equal(JSON.stringify(g.specification!.registry), before);
  assert.match(requirementList(g), /Draft 1 · Use English/);
  saveGoal("incomplete", g);
  const restored = loadGoal("incomplete")!;
  applyReview(restored, [save, create, language], review());
  assert.deepEqual(rows(restored), [
    ["R002", 1],
    ["R001", 1],
    ["R003", 1],
  ]);
});
test("subject, action and object appear in requirement history without implying verification", () => {
  const g = goal();
  applyReview(g, [{ ...create, subject: "User", action: "Create", object: "Task" }], review());
  const report = reviewRequest(g, "review R001")!;
  assert.match(report, /Subject · User\nAction · Create\nObject · Task/);
  assert.match(report, /No evidence recorded/);
});

test("initial plans repair only redundant draft matches and never convert draft IDs to history", async () => {
  const { reliability } = await import("../src/goals/reliability.ts");
  const { ReviewValidationError } = await import("../src/goals/review-error.ts");
  const g = goal();
  const proposal = (target: number) => ({
    ...review(decision("same", ["A1"], [target], "P", create.quote)),
    decisions: [
      {
        inputs: ["A1"],
        outcome: "keep" as const,
        targets: [1],
        source: "",
        quote: "",
        reason: "The original asks for creation.",
      },
    ],
  });
  const apply = (target: number) => applyReview(g, [create], proposal(target), undefined, [create]);
  if (!reliability("az")) return assert.throws(() => apply(1), /Invalid requirement history/);
  assert.throws(() => apply(2), ReviewValidationError);
  assert.equal(g.specification!.registry, undefined);
  apply(1);
  assert.deepEqual(rows(g), [["R001", 1]]);
  assert.deepEqual(g.specification!.review!.changes, []);
  assert.throws(() => apply(1), ReviewValidationError);
  assert.deepEqual(rows(g), [["R001", 1]]);
});

test("corruption in saved history does not invite a model repair", async () => {
  const { reliability } = await import("../src/goals/reliability.ts");
  if (!reliability("az")) return;
  const { ReviewValidationError } = await import("../src/goals/review-error.ts");
  const g = goal();
  applyReview(g, [create], review());
  g.specification!.registry!.reviewedDigest = "altered";
  assert.throws(
    () => applyReview(g, [save], review()),
    (e: unknown) =>
      e instanceof Error && !(e instanceof ReviewValidationError) && /history changed/.test(e.message),
  );
});
