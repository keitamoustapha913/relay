import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { goalInput } from "../src/goals/goal-input.ts";
import { referenceInputs } from "../src/goals/goal.ts";

const folder = mkdtempSync(join(tmpdir(), "input-test-"));
const notes = join(folder, "page notes.md");
const image = join(folder, "page design.png");
for (const path of [notes, image]) writeFileSync(path, "");
test.after(() => rmSync(folder, { recursive: true, force: true }));

test("plain text and requested output paths do not require existing files", () => {
  for (const objective of ["building HTML page", "Create ~/Downloads/todo/new-file.html", "Make a page."]) {
    assert.deepEqual(goalInput(objective), { objective, references: [] });
  }
});

test("paths work alone and inline, including drops and pasted file links", () => {
  for (const path of [notes, image]) {
    assert.deepEqual(goalInput(path).references, [path]);
    for (const input of [path, '"' + path + '"', "'" + path + "'", path.replaceAll(" ", "\\ "), pathToFileURL(path).href]) {
      assert.deepEqual(goalInput("Use " + input + " as a guide.").references, [path]);
    }
  }
});

test("a mixed request preserves the prompt and attaches each image once", () => {
  const objective = 'Make the page using @"' + notes + '".\nMatch "' + image + '" and "' + image + '".';
  const parsed = goalInput(objective);
  assert.equal(parsed.objective, objective);
  assert.deepEqual(parsed.references, [notes, image]);
  assert.deepEqual(referenceInputs({ ...parsed, step: 0, status: "paused" }), [{ type: "local_image", path: image }]);
});
