import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { reviewBatch } from "../src/goals/review-batch.ts";
import { verifiedArtifacts } from "../src/goals/artifact-review.ts";
import { digest } from "../src/goals/evidence.ts";
import type { Goal } from "../src/goals/goal.ts";
import type { assessment } from "../src/goals/verification.ts";
test("review IDs cannot be duplicated or reassigned, and malformed findings stay unresolved", () => {
  const validate = (r: unknown) => {
    const row = r as { valid: boolean };
    if (!row.valid) throw Error();
    return row.valid;
  };
  const run = (reviews: unknown[]) => reviewBatch(JSON.stringify({ reviews }), 4, validate);
  const result = run([
    { id: 1, valid: true },
    { id: 3, valid: true },
    { id: 2, outcome: "violation" },
    { id: 3, valid: true },
    { id: 0 },
  ]);
  assert.deepEqual([...result.valid], [[1, true]]);
  assert.deepEqual([...result.disputed], [2, 3]);
  assert.throws(() => run([{ id: 4, valid: true }]));
  assert.throws(() => run([{ id: "0", valid: true }]));
});

test("only current, named and directly verified work products can substitute for a document outline", () => {
  const cwd = process.cwd(),
    root = mkdtempSync(join(tmpdir(), "relay-artifact-"));
  try {
    process.chdir(root);
    const file = "deliverable.dat",
      text = "verified result",
      hash = digest(text);
    writeFileSync(file, text, { mode: 0o600 });
    const watch = {
      file,
      ids: ["R001"],
      digest: createHash("sha256").update(String(0o100600)).update(text).digest("hex"),
    };
    const source = { source: "P", quote: "Update deliverable.dat", match: "exact", id: "R001" };
    const context = { source: "F1", quote: "previous", match: "exact", id: "R002", meaning: { kind: "context" } };
    const inputs = [[file, hash]];
    const check = { level: "F2", requirement: "R001", reports: [{ audit: { run: { inputs } } }] };
    const scan = { touched: [file], files: [[file, hash]], issues: [], limited: false };
    const spec = {
      files: [{ original: join(root, file), copy: "F1.dat", digest: digest("previous") }],
      requirements: [source, context],
      regression: { watches: [watch] },
      inspection: scan,
    };
    const summary = { items: [{ check, status: "passed" }], gaps: [] };
    const covered = () =>
      verifiedArtifacts(
        { specification: spec } as unknown as Goal,
        summary as unknown as ReturnType<typeof assessment>,
      ).has("F1");
    assert.equal(covered(), true);
    context.meaning.kind = "required";
    assert.equal(covered(), false);
    summary.items.push({ check: { ...check, requirement: "R002" }, status: "passed" });
    watch.ids.push("R002");
    assert.equal(covered(), true);
    context.quote = "prev";
    assert.equal(covered(), false);
    context.meaning.kind = "context";
    scan.limited = true;
    assert.equal(covered(), false);
    scan.limited = false;
    source.quote = "Update other-deliverable.dat";
    assert.equal(covered(), false);
    source.quote = "Update deliverable.dat";
    inputs[0][1] = "stale";
    assert.equal(covered(), false);
    inputs[0][1] = hash;
    assert.equal(covered(), true);
    writeFileSync(file, "changed result");
    assert.equal(covered(), false);
    rmSync(file);
    assert.equal(covered(), false);
  } finally {
    process.chdir(cwd);
    rmSync(root, { recursive: true, force: true });
  }
});
