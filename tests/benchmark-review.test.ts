import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { prepare, verifyReviewed, reviewed } from "../benchmark/review.ts";
import { tasks } from "../benchmark/tasks.ts";
test("Every category has five distinct tasks and rubric coverage", () => {
  assert.equal(tasks.length, 45);
  for (const category of new Set(tasks.map((t) => t.category)))
    assert.equal(tasks.filter((t) => t.category === category).length, 5);
  for (const t of reviewed) assert.ok(t.criteria.length >= 3);
});
test("Blind assignments exclude runner details, require independent reviews and bind the actual content", () => {
  const root = mkdtempSync(join(tmpdir(), "relay-blind-"));
  const task = reviewed[0];
  try {
    writeFileSync(join(root, "manifest"), JSON.stringify({ selected: [task.id], trials: 1 }));
    assert.throws(() => prepare(root), /Wait/);
    const dirs = ["codex", "relay"].map((mode) => {
      const run = randomUUID(),
        dir = join(root, run);
      mkdirSync(dir);
      writeFileSync(dir + ".json", JSON.stringify({ mode, run, task: task.id }));
      for (const [name, value] of Object.entries(task.initial)) writeFileSync(join(dir, name), value);
      writeFileSync(join(dir, task.deliverable), "sample");
      return dir;
    });
    prepare(root);
    const files = readdirSync(join(root, "blind"));
    assert.equal(files.length, 2);
    for (const dir of dirs) assert.throws(() => verifyReviewed(task, dir), /Two independent/);
    const grade = { reviewer: "A", criteria: [true, true, true], score: 95, evidence: "Notes on every criterion" };
    function update(reviews: unknown[]) {
      for (const name of files) {
        const file = join(root, "blind", name);
        const data = JSON.parse(readFileSync(file, "utf8"));
        assert.deepEqual(Object.keys(data).sort(), [
          "criteria",
          "hash",
          "reviews",
          "sources",
          "submission",
          "task",
        ]);
        writeFileSync(file, JSON.stringify({ ...data, reviews }));
      }
    }
    update([grade, grade]);
    assert.throws(() => verifyReviewed(task, dirs[0]), /Incomplete/);
    update([grade, { ...grade, reviewer: "B", criteria: [true, false, true] }]);
    assert.ok(verifyReviewed(task, dirs[0]).failures.length);
    update([grade, { ...grade, reviewer: "B" }]);
    assert.deepEqual(verifyReviewed(task, dirs[0]).failures, []);
    writeFileSync(join(dirs[0], task.deliverable), "replacement");
    assert.throws(() => verifyReviewed(task, dirs[0]), /changed/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
