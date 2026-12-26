import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { digest, snapshot, toolEvidence } from "../src/goals/evidence.ts";
import { commandText, identicalReads, metadataOnly, repeatGuard, routine } from "../src/goals/routine.ts";

const root = mkdtempSync(join(tmpdir(), "relay-observation-"));
test.after(() => rmSync(root, { recursive: true, force: true }));
function event(command: string, aggregatedOutput: string, exitCode = 0, cwd = root, access = "workspace-write") {
  return toolEvidence(
    {
      type: "commandExecution",
      command,
      cwd,
      exitCode,
      status: exitCode ? "failed" : "completed",
      aggregatedOutput,
    },
    access,
  )!;
}
test("count real bytes and LF endings, including Unicode and a missing final newline", () => {
  const text = "Résumé\r\nTwo";
  writeFileSync(join(root, "result.txt"), text);
  chmodSync(join(root, "result.txt"), 0o640);
  const now = snapshot(root);
  for (const [cmd, out] of [
    ["wc -l", "1 result.txt"],
    ["wc -lc", " 1  13 result.txt"],
    ["wc -cl", "1 13 result.txt"],
    ["stat -c %s", "13"],
    ["stat -c %a", "640"],
    ["stat -c '%n %F'", "result.txt regular file"],
    ["sha256sum", digest(text) + "  result.txt"],
  ]) {
    const tool = event(cmd + " result.txt", out + "\n");
    assert.ok(metadataOnly(tool, now), cmd);
    assert.ok(!metadataOnly(event(cmd + " result.txt", out + " wrong"), now));
    assert.ok(!metadataOnly(structuredClone(tool), now));
  }
  assert.ok(metadataOnly(event("/bin/bash -lc 'wc -c result.txt'", "13 result.txt"), now));
  for (const obs of [
    event("wc -l result.txt", "2 result.txt"),
    event("wc -l result.txt", "1 result.txt", 1),
    event("wc -l result.txt", "1 result.txt", 0, "/tmp"),
    event("echo 1 result.txt", "1 result.txt"),
    event("wc -l result.txt && pwd", "1 result.txt"),
    event("wc -l result.txt", "1 another.txt"),
  ])
    assert.equal(metadataOnly(obs, now), false);
  assert.equal(metadataOnly(event("wc -l result.txt", "1 result.txt"), { ...now, limited: true }), false);
});
test("status messages need actual initial and final states and a matching safe operation", async () => {
  const before = snapshot(root);
  const missing = event(
    "/bin/bash -lc 'ls -ld memo.txt'",
    "ls: cannot access 'memo.txt': No such file or directory",
    2,
  );
  const denied = event("/bin/bash -lc 'ls -ld memo.txt'", "ls: cannot access 'memo.txt': Permission denied", 2);
  const absent = event("test -e memo.txt || echo 'memo.txt is missing'", "memo.txt is missing");
  const earlier = event(
    "if test -e memo.txt || test -L memo.txt; then ls -ld memo.txt; else echo 'memo.txt is absent'; fi",
    "memo.txt is absent",
  );
  // Put the subsequent creation beyond the filesystem timestamp tick.
  await new Promise((resolve) => setTimeout(resolve, 15));
  writeFileSync(join(root, "memo.txt"), "Example\n");
  const now = snapshot(root);
  const cmd = "set -C; printf 'Example\\n' > memo.txt && test -s memo.txt && echo 'Saved memo.txt'";
  assert.ok(routine(earlier, "memo.txt", before, now));
  assert.ok(routine(missing, "memo.txt", before, now));
  assert.ok(!routine(denied, "memo.txt", before, now));
  assert.ok(routine(absent, "memo.txt", before, now));
  assert.ok(!routine(absent, "memo.txt", now, now));
  assert.ok(routine(event(cmd, "Saved memo.txt"), "memo.txt", before, now));
  assert.ok(!routine(event("echo 'Saved memo.txt'", "Saved memo.txt"), "memo.txt", before, now));
  assert.ok(!routine(event(cmd.replace("Example", "Another"), "Saved memo.txt"), "memo.txt", before, now));
  const diag =
    "if [ ! -e memo.txt ] && [ ! -L memo.txt ]; then set -C; printf 'Example\\n' > memo.txt && stat -c '%n %F' memo.txt; else echo 'Already exists'; fi";
  assert.ok(routine(event(diag, "memo.txt regular file"), "memo.txt", before, now));
  assert.ok(!routine(event(diag, "memo.txt wrong"), "memo.txt", before, now));
});
test("only identical authenticated reads can share the latest receipt", () => {
  const first = event("cat memo.txt", "Example\n");
  assert.ok(identicalReads([first, event("cat memo.txt", "Example\n")]));
  for (const other of [
    event("cat memo.txt", "Example"),
    event("cat memo.txt", "Example\n", 1),
    event("cat memo.txt", "Example\n", 0, root, "read-only"),
    event("cat other.txt", "Example\n"),
    structuredClone(first),
  ])
    assert.ok(!identicalReads([first, other]));
  const cli = event("node run.mjs", "Example\n");
  assert.ok(!identicalReads([cli, cli]));
});
test("one repeat reminder per turn, with changed inputs and edits breaking the streak", () => {
  const guard = repeatGuard(),
    item = { type: "commandExecution" };
  const a = event("cat memo.txt", "Example\n");
  assert.equal(guard(item, a), undefined);
  guard({ type: "fileChange" });
  assert.equal(guard(item, a), undefined);
  assert.equal(guard(item, event("cat memo.txt", "Change\n")), undefined);
  assert.equal(guard(item, a), undefined);
  assert.match(guard(item, a)!, /Reuse/);
  assert.equal(guard(item, a), undefined);
  const second = repeatGuard(),
    failure = event("node check.mjs", "Failed with error", 1);
  second(item, failure);
  assert.match(second(item, failure)!, /failed twice/);
  const third = repeatGuard(),
    testRun = event("node check.mjs", "Test passed");
  third(item, testRun);
  assert.equal(third(item, testRun), undefined);
});

test("interleaved identical reads get a single reminder without skipping tools", () => {
  const item = { type: "commandExecution" },
    guard = repeatGuard();
  const first = event("cat first", "First observation");
  const second = event("cat second", "Other observation");
  assert.equal(guard(item, first), undefined);
  assert.equal(guard(item, second), undefined);
  assert.match(guard(item, first)!, /Reuse/);
  assert.equal(guard(item, second), undefined);
  const corrected = repeatGuard();
  corrected(item, first);
  corrected({ type: "correction" });
  assert.equal(corrected(item, first), undefined);
});

test("terminal formatting yields a limited transcript, never a byte-exact receipt", async () => {
  const { commandResult } = await import("../src/goals/evidence.ts");
  const viewer =
    "\x1b[?1049h\x1b[22;0;0t\x1b[?1h\x1b=\r   1 Example\r\n\x1b[7mresult 1-1 (END)\x1b[27m\x1b[K";
  const evidence = event("less result", viewer);
  assert.equal(evidence.text, "1 Example\nresult 1-1 (END)");
  const last = event(
    "less result",
    "\x1b[24;1H\x1b[K\x1b[7mresult 1-1/1 (END)\x1b[27m\x1b[K\r\x1b[K\x1b[?1l\x1b>\x1b[?1049l\x1b[23;0;0t",
  );
  assert.equal(last.text, "result 1-1/1 (END)");
  assert.ok(evidence.ineligibleForExclusion);
  assert.match(evidence.details!.presentation, /transcript/);
  assert.equal(commandResult(evidence), undefined);
  assert.equal(event("check", "\x1b[31mFAILURE\x1b[0m\r\nvalid text", 1).failed, true);
});

test("unsafe sequences, hidden secrets and truncated output cannot become proof", () => {
  for (const text of [
    "\x1b]52;c;example\x07visible text",
    "\x1b[8mhidden data\x1b[0m",
    "pass\x1b[31mword=private",
    "before\x1b[2Jafter",
    "\x1b[31mabc\x00defgh",
  ])
    assert.equal(event("check", text), undefined);
  assert.ok(event("check", "\x1b[32m" + "X".repeat(1601)).incomplete);
});

import { workReport } from "../src/goals/work-report.ts";
import type { Check } from "../src/goals/verification.ts";

test("double-quoted Codex wrappers link only one complete successful observation", () => {
  const cmd = String.raw`python3 -c 'print("one\ntwo")'`;
  const wrapped = String.raw`/bin/bash -lc "python3 -c 'print(\"one\\ntwo\")'"`;
  assert.equal(commandText(wrapped), cmd);
  const expand = workReport([{ id: "VER-0001", version: 1 } as Check]);
  const report = [{ source: cmd, artifact: "stdout", passes: [{ id: "VER-0001", observed: "two lines" }] }];
  const output = event(wrapped, "one\ntwo\n");
  const first = (tools: typeof output[]) => {
    const rows = expand(report, tools);
    assert.ok(Array.isArray(rows));
    return rows[0];
  };
  assert.equal(first([output]).receipt, "one\ntwo");
  assert.equal(first([output, output]).result, "unknown");
  assert.equal(first([event(wrapped, "one\ntwo\n", 1)]).result, "unknown");
  for (const raw of ['/bin/bash -lc "cat $FILE"', '/bin/bash -lc "cat a" && "cat b"', '/bin/sh -c "cat `pwd`"'])
    assert.equal(commandText(raw), raw);
});
