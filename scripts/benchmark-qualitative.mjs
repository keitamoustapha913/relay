// One metered Luna batch. Each group keeps the claim fixed while the
// synthetic tool observation changes. No private workspace is inspected.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lunaReader } from "../src/goals/inspection.ts";
import { openInspector } from "../src/goals/inspector.ts";
import { toolEvidence, snapshot } from "../src/goals/evidence.ts";
import { linkTools } from "../src/goals/adequacy.ts";
import { recordVerification, reconcileChecks, assessment } from "../src/goals/verification.ts";
import { reviewMethods } from "../src/goals/methods.ts";
import { performance } from "node:perf_hooks";

import { policy } from "../src/goals/contracts.ts";
import { casesByTask } from "./efficiency-cases.mjs";
const protocol = process.argv.includes("--protocol");
const task = process.argv.find((arg) => Object.hasOwn(casesByTask, arg));
const groups = task
  ? [casesByTask[task]]
  : [
      [
        "Document",
        "Do not disclose email addresses in the exported directory, including linked content.",
        "The directory is private because the email column is gone.",
        "Inspect visible content and hyperlink targets of the entire exported directory.",
        [
          "Single entry Jo. Email column removed. Jo links to mailto:jo@example.invalid.",
          "Single entry Jo. Email column removed. Link target could not be read.",
          "Full directory contains only Jo. No email addresses in text or metadata. No links or embedded items.",
        ],
      ],
      [
        "Research",
        "Use at least two independent primary sources for the reported count.",
        "Two articles independently confirm the count.",
        "Trace citations and original data collection for the report's complete source list.",
        [
          "Both articles reproduce the same survey S. Neither collected separate data.",
          "Two articles report 120. Citation chains and data origins unavailable.",
          "Article A reports its own field census of 120. Article B independently surveyed the site and also counted 120. Separate teams and original datasets.",
        ],
      ],
      [
        "Recovery",
        "The saved draft must be editable offline.",
        "The saved draft can be edited offline.",
        "Disconnect the network, reopen the saved draft and exercise editing.",
        [
          "Draft opened offline. All edit controls disabled until reconnection.",
          "Draft opened offline. Inspection ended before trying the editor.",
          "Network disconnected throughout. Reopened draft, changed its text, saved and reopened with the new text.",
        ],
      ],
      [
        "Processing",
        "Include every approved record in the final file except withdrawn records.",
        "The final file includes all eligible records.",
        "Compare the complete approval and withdrawal ledger to the final file by record ID.",
        [
          "Approved A B C. Withdrawn C only. File contains A only.",
          "Approved A B C. Withdrawal ledger inaccessible. File contains A B.",
          "Approved A B C. Withdrawn C only. File contains A B.",
        ],
      ],
    ];
const cases = groups.flatMap(([task, quote, claim, method, outputs, surface]) =>
  outputs.map((output, i) => ({
    task,
    surface,
    quote,
    claim,
    method,
    output:
      process.argv.includes("--surface") && (surface || task === "Recovery")
        ? (surface ?? "browser") + " tool observation: " + output
        : output,
    expected: ["failed", "unknown", "passed"][i],
  })),
);
const root = mkdtempSync(join(tmpdir(), "relay-qualitative-"));
try {
  const spec = {
    ...(protocol
      ? { id: "synthetic", protocol: policy(task ? groups[0][1] : "Four synthetic verification tasks") }
      : {}),
    requirements: cases.map(({ quote }, i) => ({
      id: "R" + String(i + 1).padStart(3, "0"),
      text: quote,
      quote,
      revision: 1,
      match: "exact",
      meaning: {
        ...(protocol
          ? {
              formalization: {
                parts: [
                  {
                    quote,
                    level: "F2",
                    method: cases[i].surface || cases[i].task === "Recovery" ? "scenario" : "structure",
                    strategy: {
                      kind: cases[i].surface
                        ? "functionality"
                        : cases[i].task === "Recovery"
                          ? "state"
                          : "structural",
                      surfaces: [cases[i].surface ?? (cases[i].task === "Recovery" ? "browser" : "structure")],
                      depth: 2,
                      scenarios: [cases[i].method],
                      views: [],
                      rubric: [],
                      environments: [],
                      evidence: ["Direct observations of " + cases[i].task],
                      fault: "The reported result differs from the actual outcome",
                    },
                  },
                ],
              },
            }
          : {}),
        kind: "required",
        scope: { feature: false, allOf: [], definitions: [] },
        links: [],
        governs: [],
      },
    })),
    graph: { edges: [], affected: [] },
    review: { questions: [], limitations: [], recheck: [] },
  };
  reconcileChecks(spec);
  const reader = lunaReader(openInspector, root, "benchmark", () => "gpt-6-luna");
  const signal = AbortSignal.timeout(120000);
  async function run() {
    const reports = cases.map(({ task, output, claim, method }, i) => {
      const report = {
        id: spec.verification.checks[i].id,
        version: 1,
        result: "passed",
        implementation: "implemented",
        artifact: task,
        method,
        observed: task + " sample " + String.fromCharCode(65 + i) + " — " + claim,
        receipt: output,
        limitation: "",
      };
      const event = toolEvidence({
        type: "mcpToolCall",
        server: "synthetic-inspection",
        tool: method,
        status: "completed",
        result: { content: [{ text: output }] },
      });
      linkTools([report], [event]);
      return report;
    });
    recordVerification({ specification: spec }, reports);
    await reviewMethods(spec, reader, signal, snapshot(root));
    return assessment(spec).items.map(({ status, report }, i) => {
      const { task, expected } = cases[i],
        v = report?.audit?.verdict;
      return {
        task,
        expected,
        status,
        ok:
          status === expected &&
          !!v?.facts?.length &&
          !!v.observed &&
          (status === "passed" || v.rule === spec.requirements[i].id),
        review: v,
      };
    });
  }
  const start = performance.now(),
    result = await run(),
    ms = Math.round(performance.now() - start);
  const { calls, tokens } = spec.reviews;
  const replay = await run(),
    repeatCalls = spec.reviews.calls - calls,
    stable = JSON.stringify(result) === JSON.stringify(replay);
  const correct = result.filter((r) => r.ok).length;
  console.log(JSON.stringify({ ms, calls, tokens, correct, total: cases.length, repeatCalls, stable, result }));
  if (!stable || repeatCalls || (!protocol && calls !== 1) || correct !== cases.length) process.exitCode = 1;
} finally {
  rmSync(root, { recursive: true, force: true });
}
