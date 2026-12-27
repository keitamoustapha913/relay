import { savedAudit } from "../benchmark/saved-audit.ts";
import { many } from "../benchmark/many-fixture.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { files, verifyFiles } from "../benchmark/files.ts";

for (const task of [...files,many])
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

test("JSON oracle distinguishes booleans, duplicate keys and rounded numbers", () => {
  const task = files.find((t) => t.id === "group")!;
  const dir = mkdtempSync(join(tmpdir(), "relay-independent-"));
  try {
    for (const [text, valid] of [
      ['{"JPY":9e0,"USD":0}', true],
      ['{"JPY":9,"USD":false}', false],
      ['{"JPY":9.0000000000000001,"USD":0}', false],
      ['{"JPY":8,"JPY":9,"USD":0}', false],
    ] as const) {
      writeFileSync(join(dir, "ledger.json"), text);
      assert.equal(!verifyFiles(task, dir).failures.length, valid);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("missing saved work fails the audit and restores the working folder", () => {
  const previous = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "relay-audit-"));
  try {
    assert.equal(savedAudit(dir).verified, false);
    assert.equal(process.cwd(), previous);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
