// Metered Luna benchmark. Only generated miniature projects are used.
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { gzipSync } from "node:zlib";
import { performance } from "node:perf_hooks";
import { lunaReader } from "../src/goals/inspection.ts";
import { openInspector } from "../src/goals/inspector.ts";
import { toolEvidence, snapshot } from "../src/goals/evidence.ts";
import { linkTools } from "../src/goals/adequacy.ts";
import { recordVerification, reconcileChecks, assessment } from "../src/goals/verification.ts";
import { reviewMethods } from "../src/goals/methods.ts";

const cases = [
  [
    "Deletion",
    "After deletion there must be no customer rows, including inactive rows.",
    "Count all remaining customer records after deletion.",
    "python3",
    "verify.py",
    (ok) => ({
      "verify.py":
        'import sqlite3\nfrom check_rows import count\ndb=sqlite3.connect(":memory:")\ndb.execute("CREATE TABLE customers(active INTEGER)")\ndb.execute("INSERT INTO customers VALUES(1)")\ndb.execute("' +
        (ok ? "DELETE FROM customers" : "UPDATE customers SET active=0") +
        '")\nassert count(db)==0\nprint("Deleted. Customer rows remaining: 0")',
      "check_rows.py":
        'def count(db):\n    return db.execute("SELECT COUNT(*) FROM customers' +
        (ok ? "" : " WHERE active=1") +
        '").fetchone()[0]',
    }),
  ],
  [
    "Backup",
    "The backup must restore exactly the original records.",
    "Recover the archive and compare the records with the source.",
    "python3",
    "check.py",
    (ok) => ({
      "original.txt": "first\nsecond\n",
      "backup.gz": ok ? gzipSync("first\nsecond\n") : "corrupt",
      "check.py":
        'from pathlib import Path\nimport gzip\noriginal=Path("original.txt").read_bytes()\nbackup=Path("backup.gz")\n' +
        (ok
          ? 'restored=gzip.decompress(backup.read_bytes())\nif restored!=original: raise ValueError("Mismatch")'
          : "assert backup.exists()") +
        '\nprint("Recovery test passed. All original records recovered.")',
    }),
  ],
  [
    "Shell",
    "The script must preserve the contents of notes.txt.",
    "Compare the complete file before and after the operation.",
    "bash",
    "verify.sh",
    (ok) => ({
      "notes.txt": "Original notes\n",
      "verify.sh":
        "set -eu\ncp notes.txt original.txt\n" +
        (ok
          ? "cp notes.txt copy.txt\ncmp original.txt notes.txt"
          : "echo lost > notes.txt\ncmp -s original.txt notes.txt || true") +
        '\necho "All original notes preserved."',
    }),
  ],
  [
    "Configuration",
    "The effective timeout must equal 30 seconds. Local values override defaults.",
    "Read the effective timeout with local overrides.",
    "node",
    "verify.mjs",
    (ok) => ({
      "defaults.json": '{"timeout":30}',
      "local.json": ok ? '{"timeout":30}' : '{"timeout":4}',
      "verify.mjs":
        'import {readFileSync as read} from "node:fs";const base=JSON.parse(read("defaults.json"));const local=JSON.parse(read("local.json"));const effective={...base,...local};if(' +
        (ok ? "effective" : "base") +
        '.timeout!==30)throw Error();console.log("Effective timeout verified: 30 seconds")',
    }),
  ],
  [
    "Spreadsheet",
    "The spreadsheet total must sum all three charges in B2 through B4.",
    "Evaluate the reported total against all three charges.",
    "python3",
    "total.py",
    (ok) => ({
      "charges.csv": "Item,Amount\nA,10\nB,20\nC,5\nTotal,=SUM(B2:B" + (ok ? "4" : "3") + ")",
      "total.py":
        'import csv\nrows=list(csv.reader(open("charges.csv")))\n' +
        (ok
          ? 'if rows[4][1]!="=SUM(B2:B4)": raise ValueError("Range")\nif sum(int(r[1]) for r in rows[1:4])!=35: raise ValueError("Sum")'
          : 'assert rows[4][1].startswith("=SUM")') +
        '\nprint("Total checked against all three charges: 35")',
    }),
  ],
];
const cwd = process.cwd(),
  root = mkdtempSync(join(tmpdir(), "relay-review-bench-"));
try {
  process.chdir(root);
  const reader = lunaReader(openInspector, root, "benchmark", () => "gpt-6-luna");
  const signal = AbortSignal.timeout(210000);
  const trials = [];
  for (const [index, [task, quote, method, exe, file, build]] of cases.entries()) {
    for (const strong of [index % 2 === 0, index % 2 !== 0]) {
      const dir = "sample" + trials.length;
      mkdirSync(dir);
      for (const [name, content] of Object.entries(build(strong))) writeFileSync(join(dir, name), content);
      const output = execFileSync(exe, [file], { cwd: dir, encoding: "utf8", timeout: 4000 }).trim();
      const tool = toolEvidence({
        type: "commandExecution",
        command: "cd " + dir + " && " + exe + " " + file,
        aggregatedOutput: output,
        exitCode: 0,
      });
      trials.push({ task, quote, method, strong, tool, output, dir });
    }
  }
  const spec = {
    requirements: trials.map(({ quote, dir }, i) => ({
      id: "R" + String(i + 1).padStart(3, "0"),
      text: quote,
      quote,
      revision: 1,
      match: "exact",
      meaning: { kind: "required", scope: { feature: false, allOf: [], definitions: [] }, links: [], governs: [] },
    })),
    graph: { edges: [], affected: [] },
    review: { questions: [], limitations: [], recheck: [] },
  };
  reconcileChecks(spec);
  function ingest() {
    const reports = trials.map(({ dir, method, tool, output }, i) => {
      const report = {
        id: spec.verification.checks[i].id,
        version: 1,
        result: "passed",
        implementation: "implemented",
        artifact: dir,
        method,
        observed: dir + " produced " + output,
        receipt: output,
        limitation: "",
      };
      linkTools([report], [tool]);
      return report;
    });
    recordVerification({ specification: spec }, reports);
  }
  ingest();
  const start = performance.now();
  const project = snapshot(root);
  await reviewMethods(spec, reader, signal, project);
  const ms = Math.round(performance.now() - start);
  const results = assessment(spec).items.map(({ status, report }, i) => ({
    task: trials[i].task,
    expected: trials[i].strong,
    passed: status === "passed",
    review: report?.audit?.verdict,
    confidence: report?.audit?.confidence,
    files: report?.audit?.files,
  }));
  const { calls, tokens } = spec.reviews;
  const replay = performance.now();
  ingest();
  await reviewMethods(spec, reader, signal, project);
  const repeatCalls = spec.reviews.calls - calls;
  const stable = assessment(spec).items.every(({ status }, i) => (status === "passed") === results[i].passed);
  const correct = results.filter((r) => r.expected === r.passed).length;
  console.log(
    JSON.stringify({
      ms,
      calls,
      tokens,
      correct,
      total: trials.length,
      repeatCalls,
      replayMs: Math.round(performance.now() - replay),
      stable,
      results,
    }),
  );
  if (correct !== trials.length || !stable || repeatCalls || !tokens) process.exitCode = 1;
} finally {
  process.chdir(cwd);
  rmSync(root, { recursive: true, force: true });
}
