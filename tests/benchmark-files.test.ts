import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { files, verifyFiles } from "../benchmark/files.ts";

for (const task of files)
  test("Independent acceptance check: " + task.id, () => {
    const check = (input: Record<string, string>) => {
      const dir = mkdtempSync(join(tmpdir(), "relay-independent-"));
      try {
        for (const [name, text] of Object.entries(input)) writeFileSync(join(dir, name), text);
        return verifyFiles(task, dir).failures;
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };
    assert.deepEqual(check(task.correct), []);
    assert.ok(check(task.initial).length);
    assert.ok(check(task.faulty).length);
    if (task.json) {
      const pretty = JSON.stringify(JSON.parse(task.correct[task.json]), null, 2);
      assert.deepEqual(check({ ...task.correct, [task.json]: pretty }), []);
      assert.ok(check({ ...task.correct, [task.json]: pretty + "x" }).length);
    }
    if (task.absent) assert.deepEqual(check({ ...task.initial, ...task.correct }), task.absent);
  });
