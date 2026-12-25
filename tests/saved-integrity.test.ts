import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Goal } from "../src/goals/goal.ts";
const home = mkdtempSync(join(tmpdir(), "relay-integrity-"));
process.env.CODEX_HOME = home;
test.after(() => rmSync(home, { recursive: true, force: true }));
const { preserve, reviewRequest } = await import("../src/goals/specification.ts");
const { applyReview } = await import("../src/goals/coverage.ts");
const { saveGoal, loadGoal, directory } = await import("../src/goals/goal.ts");
const { completion, guardResume } = await import("../src/goals/completion.ts");
const { recordVerification } = await import("./reviewed.ts");
const { checkpoints, projectKey } = await import("../src/runtime/checkpoint.ts");
function goal(result = "passed") {
  const text = "Preserve the title in the report.";
  const g: Goal = { objective: text, references: [], status: "done", step: 1 };
  preserve(g);
  applyReview(
    g,
    [
      {
        text,
        quote: text,
        source: "P",
        subject: "Report",
        action: "Preserve",
        object: "Title",
        state: "specified",
        kind: "required",
        condition: "",
        exception: "",
        links: [],
        groups: [],
      },
    ],
    { questions: [], findings: [], limitations: [], allowed: "Use it", forbidden: "Break it" },
  );
  recordVerification(g, [
    {
      id: "VER-0001",
      version: 1,
      method: "Read the complete report heading",
      artifact: "report.txt",
      observed: result === "passed" ? "The report title is still present" : "The title was missing",
      result,
      implementation: "implemented",
      limitation: "",
    },
  ]);
  return g;
}
function edit(path: string, change: (data: any) => void) {
  const data = JSON.parse(readFileSync(path, "utf8"));
  change(data);
  writeFileSync(path, JSON.stringify(data));
}
test("a failed result edited to passed is blocked at load and cannot replace the original", () => {
  const g = goal("failed");
  assert.notEqual(completion(g).state, "clear");
  saveGoal("failed", g);
  const path = join(directory, "failed.json");
  edit(path, (d) => (d.specification.verification.checks[0].reports[0].result = "passed"));
  const contents = readFileSync(path, "utf8");
  const saved = loadGoal("failed")!;
  assert.equal(saved.status, "blocked");
  assert.equal(completion(saved).state, "hold");
  assert.throws(() => guardResume(saved));
  assert.throws(() => saveGoal("failed", saved));
  assert.equal(readFileSync(path, "utf8"), contents);
});
test("changes anywhere in the saved decision chain prevent reuse", () => {
  const g = goal();
  assert.equal(completion(g).state, "clear");
  saveGoal("chain", g);
  const path = join(directory, "chain.json"),
    original = readFileSync(path, "utf8");
  assert.equal(loadGoal("chain")!.status, "done");
  for (const change of [
    (d: any) => (d.specification.requirements[0].meaning.kind = "optional"),
    (d: any) => (d.specification.registry.entries[0].versions[0].authority = "optional"),
    (d: any) => delete d.specification.registry,
    (d: any) => d.specification.graph.edges.push({}),
    (d: any) => d.specification.verification.checks.pop(),
    (d: any) => d.specification.verification.checks[0].version++,
    (d: any) => (d.specification.verification.checks[0].reports[0].observed = "Missing title"),
    (d: any) => (d.specification.verification.checks[0].reports[0].audit.verdict.observed = "Missing title"),
    (d: any) => (d.specification.observations = [{}]),
    (d: any) => (d.objective = "Remove the title"),
    (d: any) => delete d.integrity,
  ]) {
    writeFileSync(path, original);
    edit(path, change);
    const saved = loadGoal("chain")!;
    assert.equal(saved.status, "blocked", String(change));
    assert.match(reviewRequest(saved, "review")!, /hold/i);
    assert.notEqual(completion(saved).state, "clear");
  }
  writeFileSync(path, "{");
  assert.equal(loadGoal("chain")!.status, "blocked");
  writeFileSync(join(directory, "other.json"), original);
  assert.equal(loadGoal("other")!.status, "blocked");
});
test("unsealed legacy evidence is reassessed and never silently promoted", () => {
  const g = goal();
  writeFileSync(join(directory, "old.json"), JSON.stringify(g));
  const saved = loadGoal("old")!;
  assert.equal(saved.status, "paused");
  assert.equal(completion(saved).state, "checks");
  assert.equal(saved.specification!.verification!.checks[0].reports.length, 1);
});
test("changed external sources block a previously completed goal", () => {
  const g = goal();
  saveGoal("original", g);
  writeFileSync(join(directory, "specifications", g.specification!.id, "request.txt"), "Altered");
  assert.equal(loadGoal("original")!.status, "blocked");
});
test("recovery checkpoints cannot bypass a changed observation", () => {
  const store = checkpoints(home);
  store.save({ goal: goal(), thread: "t", request: "Check", phase: "done", kind: "goal", readOnly: true });
  assert.equal(store.read()?.phase, "done");
  edit(
    join(directory, "recovery", projectKey(home) + ".json"),
    (d) => (d.goal.specification.verification.checks[0].reports[0].observed = "Missing title"),
  );
  assert.throws(() => store.read(), /changed|incomplete/i);
});
test("saving cannot legitimize an altered classification or a missing individual obligation", () => {
  for (const change of [
    (g: Goal) => (g.specification!.requirements![0].meaning!.kind = "optional"),
    (g: Goal) => (g.specification!.requirements![0].text = "Reworded after review"),
    (g: Goal) => g.specification!.verification!.checks.pop(),
    (g: Goal) =>
      (g.specification!.registry!.entries[0].versions[0].requirement.quote = "Different original wording"),
  ]) {
    const g = goal();
    change(g);
    saveGoal("inconsistent", g);
    const loaded = loadGoal("inconsistent")!;
    assert.notEqual(loaded.status, "done");
    assert.equal(completion(loaded).state, "hold");
  }
});
test("editing a passing observation breaks its link to the independent decision", () => {
  const g = goal();
  g.specification!.verification!.checks[0].reports[0].observed = "Missing title";
  saveGoal("mismatch", g);
  const loaded = loadGoal("mismatch")!;
  assert.equal(loaded.status, "paused");
  assert.equal(completion(loaded).state, "checks");
});
test("an intact checksum cannot replace the original reviewed meaning", async () => {
  const g = goal();
  g.specification!.requirements![0].meaning!.kind = "optional";
  assert.throws(() => guardResume(g), /changed after review/);
  const { approve } = await import("../src/goals/autonomous.ts");
  g.autonomous = { revisions: [], plan: { understanding: "Save", steps: ["Check title"], needs: [] } };
  assert.throws(() => approve(g), /not ready/);
});
test("an unchanged saved decision survives repeated loads with no new review", () => {
  const g = goal();
  saveGoal("stable", g);
  for (let i = 0; i < 2; i++) {
    const restored = loadGoal("stable")!;
    assert.equal(completion(restored).state, "clear");
    assert.equal(restored.specification!.reviews?.calls ?? 0, 0);
    saveGoal("stable", restored);
  }
});
