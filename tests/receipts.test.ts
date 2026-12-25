import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Goal } from "../src/goals/goal.ts";
import type { Evidence } from "../src/goals/evidence.ts";
import type { Check } from "../src/goals/verification.ts";
const root = mkdtempSync(join(tmpdir(), "relay-result-"));
const cwd = process.cwd();
process.env.CODEX_HOME = join(root, ".home");
process.env.XDG_STATE_HOME = join(root, ".state");
process.chdir(root);
test.after(() => {
  process.chdir(cwd);
  rmSync(root, { recursive: true, force: true });
});
const { toolEvidence, commandResult } = await import("../src/goals/evidence.ts");
const { nameResult, resolve, collectComparisons, comparison } = await import("../src/goals/receipts.ts");
const { eventId } = await import("../src/goals/witness.ts");
const { preserve, sourcePath } = await import("../src/goals/specification.ts");
const { workReport } = await import("../src/goals/work-report.ts");
const { evidenceMode } = await import("../src/goals/evidence-mode.ts");
function command(output = "", exitCode = 0, n = 2) {
  const t = toolEvidence(
    { type: "commandExecution", command: "node verify.cjs", cwd: root, exitCode, aggregatedOutput: output },
    "workspace-write",
  )!;
  nameResult(t, n);
  return t;
}
test("a silent status has a unique event and cannot establish an exclusion", () => {
  const a = command(),
    b = command();
  assert.equal(commandResult(a)?.exit, 0);
  assert.equal(commandResult(a)?.output, "");
  assert.ok(a.ineligibleForExclusion);
  assert.equal(resolve("@E2", [a]), evidenceMode("ax") ? a : undefined);
  if (evidenceMode("ax")) assert.notEqual(eventId(a), eventId(b));
  assert.equal(resolve("@E1", [a]), undefined);
  assert.equal(resolve("@E2", [a, b]), undefined);
  assert.equal(resolve("@method", [a, b], "node verify.cjs"), undefined);
  assert.equal(resolve("@E2", [a, command("", 1, 3)]), undefined);
  assert.equal(resolve("@E2", [command("", 2)]), undefined);
  assert.equal(resolve("@E2", [command("x".repeat(1601))]), undefined);
  assert.equal(resolve("@E2", [structuredClone(a)]), undefined);
  a.text = "replaced output";
  assert.equal(eventId(a), undefined);
  assert.equal(resolve("@E2", [a]), undefined);
});
test("dynamic and MCP tools receive references but copies cannot create proof", () => {
  for (const type of ["dynamicToolCall", "mcpToolCall"]) {
    const t = toolEvidence({
      type,
      tool: "measure",
      status: "completed",
      contentItems: [{ text: "Measured value 1234" }],
    })!;
    nameResult(t, 4);
    assert.equal(resolve("@method", [t], "measure"), evidenceMode("ax") ? t : undefined);
    assert.equal(resolve("@E4", [t]), evidenceMode("ax") ? t : undefined);
    const copy = structuredClone(t);
    nameResult(copy, 4);
    assert.equal(resolve("@E4", [copy]), undefined);
  }
});
test("only the original named workspace file can be compared, with an intact safe saved copy", () => {
  const file = join(root, "record.txt");
  writeFileSync(file, "before");
  const goal: Goal = { objective: "Edit record.txt", references: [file], step: 0, status: "continue" };
  preserve(goal);
  function collect() {
    const tools: Evidence[] = [];
    collectComparisons(goal, [{ receipt: "@F1" }, { source: "@F1" }, { receipt: "@F2" }], tools);
    return tools;
  }
  writeFileSync(file, "after");
  if (!evidenceMode("ax")) return assert.equal(collect().length, 0);
  const tools = collect();
  assert.equal(tools.length, 1);
  assert.match(tools[0].text, /before.*\n.*after/);
  assert.equal(comparison(resolve("@F1", tools)!)?.file, "record.txt");
  writeFileSync(file, "password=hidden");
  assert.equal(collect().length, 0);
  rmSync(file);
  symlinkSync("other.txt", file);
  writeFileSync("other.txt", "another file");
  assert.equal(collect().length, 0);
  const s = goal.specification!;
  writeFileSync(sourcePath(s, s.files[0]), "modified");
  assert.throws(collect, /saved copy/);
});
test("compact groups preserve separate observations and fail closed on missing or ambiguous sources", () => {
  const expand = workReport([
    { id: "a", version: 2 },
    { id: "b", version: 3 },
  ] as Check[]);
  const group = {
    artifact: "output",
    source: "node verify.cjs",
    passes: [
      { id: "a", observed: "Checked the label" },
      { id: "b", observed: "Checked the value" },
    ],
  };
  const tool = command("example data");
  if (!evidenceMode("ay")) return assert.throws(() => expand([group], [tool]));
  const results = expand([group], [tool]) as any[];
  assert.deepEqual(
    results.map((x) => [x.version, x.receipt]),
    [
      [2, "example data"],
      [3, "example data"],
    ],
  );
  assert.notEqual(results[0].observed, results[1].observed);
  if (evidenceMode("ax")) assert.equal((expand([{ ...group, source: "@E2" }], [tool]) as any[])[0].receipt, "@E2");
  for (const tools of [[], [tool, tool], [command("failed test", 1)]]) {
    const [report] = expand([group], tools) as any[];
    assert.equal(report.result, "unknown");
    assert.match(
      report.limitation,
      tools.length === 0 ? /Missing evidence/ : tools.length === 2 ? /could not link/ : /failed/,
    );
  }
  assert.throws(() => expand([{ ...group, receipt: "pretend" }], [tool]));
});
