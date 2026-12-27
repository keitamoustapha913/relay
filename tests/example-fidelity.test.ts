import test from "node:test";
import assert from "node:assert/strict";
import {
  auditScenarios,
  challengeCases,
  type Scenario,
} from "../src/goals/counterexamples.ts";
import type { Requirement } from "../src/goals/specification.ts";

const row: Requirement = {
  id: "R001",
  match: "exact",
  source: "P",
  text: "One space",
  quote: "One space",
};
function example(text: string, verdict: "allowed" | "forbidden"): Scenario {
  return {
    example: text,
    targets: [1],
    focus: "alternative",
    original: verdict,
    draft: verdict,
    final: verdict,
    why: "Exact separator",
  };
}
test("subtle whitespace changes distinguish violations from valid results", () => {
  const valid = example("Hi Ada", "allowed");
  for (const text of [
    "Hi  Ada",
    "Hi\tAda",
    "Hi\nAda",
    "Hi\r\nAda",
    "“Hi Ada ”",
    "“ Hi Ada”",
    "Hi\u00a0Ada",
  ]) {
    const bad = example(text, "forbidden");
    const cases = [valid, bad];
    assert.doesNotThrow(() => auditScenarios([row], cases));
    const checks = challengeCases([row], cases, new Map([[row.id, row]]));
    assert.deepEqual(
      checks.map((c) => c.challenge.example),
      ["Hi Ada", text],
    );
    assert.notEqual(checks[0].action, checks[1].action);
    assert.doesNotMatch(checks[1].action, /[\r\n\t]/);
  }
  assert.throws(
    () => auditScenarios([row], [valid, example(valid.example, "forbidden")]),
    /Contradictory/,
  );
});

test("only confirmed empty directories qualify as baseline evidence", async (t) => {
  const { emptyWorkspace } = await import("../src/goals/workspace-context.ts");
  const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = mkdtempSync(join(tmpdir(), "relay-empty-check-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.equal(emptyWorkspace(root), true);
  assert.equal(emptyWorkspace(join(root, "missing")), false);
  writeFileSync(join(root, ".hidden"), "");
  assert.equal(emptyWorkspace(root), false);
});
