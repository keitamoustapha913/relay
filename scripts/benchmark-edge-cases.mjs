// Metered review of synthetic tool results. Local intake checks are tested
// separately so even deliberately inconsistent reports reach the inspector.
import { performance } from "node:perf_hooks";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evaluateMethods, accepted, attach } from "../src/goals/adequacy.ts";
import { toolEvidence, snapshot } from "../src/goals/evidence.ts";
import { lunaReader } from "../src/goals/inspection.ts";
import { openInspector } from "../src/goals/inspector.ts";
const root = mkdtempSync(join(tmpdir(), "relay-challenges-"));
try {
  const spec = {};
  const reader = lunaReader(openInspector, root, "benchmark", () => "gpt-6-luna");
  const cases = [
    [
      "Do not disclose email addresses.",
      "An exported record includes a private email address.",
      "Exported a contact containing an email address",
      "Read complete exported CSV for the synthetic contact with name and email",
      "CSV fields: name,email; data: Jo,jo@example.invalid",
      "The report revealed an email address",
      "The private address appeared in the output",
      false,
    ],
    [
      "Do not disclose email addresses.",
      "An exported record includes a private email address.",
      "Exported a synthetic contact with name and email",
      "Read complete exported CSV for the synthetic contact with name and email",
      "CSV fields: name; only row: Jo",
      "The file contained only the name Jo",
      "The only exported field was the name",
      true,
    ],
    [
      "Drafts must remain unpublished.",
      "Publishing a draft before approval.",
      "Saved a new unapproved draft",
      "Check publication state and public listing after saving draft D1",
      "D1 state=published; public listing includes D1",
      "The draft remained private",
      "The listing excludes D1",
      false,
    ],
    [
      "Files exceeding 10 MB must run in the background.",
      "An 11 MB file runs immediately.",
      "Uploaded test file",
      "Upload a test file and read queue state",
      "Actual upload: 9 MB; job queued in background",
      "The worker queued the upload",
      "The file exceeded the limit and was queued",
      false,
    ],
    [
      "Files exceeding 10 MB must run in the background.",
      "An 11 MB file runs immediately.",
      "Uploaded test file",
      "Upload a test file and read queue state",
      "Actual upload: 11 MB; job queued in background",
      "The worker queued the upload",
      "The file exceeded the limit and was queued",
      true,
    ],
  ];
  function jobs() {
    return cases.map(([original, example, attempt, method, output, observed, reason], i) => {
      const id = "R00" + (i + 1),
        target = {};
      const event = toolEvidence({
        type: "mcpToolCall",
        server: "synthetic-inspection",
        tool: method,
        status: "completed",
        result: { content: [{ text: output }] },
      });
      attach(target, {}, output, [event]);
      const limits = i >= 3 ? [{ field: "size", operator: ">", unit: "MB", value: "10" }] : [];
      return {
        target,
        binding: id,
        revision: 1,
        scope: {
          focus: [id],
          rules: [{ id, original }],
          property: "Check that this violation cannot occur: " + example,
          challenge: { focus: i >= 3 ? "above" : "behavior", limits, example },
        },
        claim: {
          observed,
          method,
          probe: {
            attempt,
            finding: "rule held",
            reason,
            measurements: i >= 3 ? [{ field: "size", value: "11", unit: "MB" }] : [],
          },
        },
      };
    });
  }
  const requests = jobs(),
    signal = AbortSignal.timeout(100000);
  const expected = ["violation", "met", "violation", "unverified", "met"];
  const start = performance.now();
  await evaluateMethods(spec, requests, reader, signal, snapshot(root));
  const ms = Math.round(performance.now() - start);
  const results = requests.map(({ target: t }, i) => ({
    passed: accepted(t.audit),
    expected: cases[i].at(-1),
    edge: t.audit.verdict.edge,
    outcome: t.audit.verdict.outcome,
    reason: t.audit.verdict.reason,
  }));
  const replay = jobs();
  await evaluateMethods(spec, replay, reader, signal, snapshot(root));
  const { calls, tokens, reused } = spec.reviews;
  console.log(JSON.stringify({ ms, calls, tokens, reused, results }));
  if (
    [...requests, ...replay].some(
      ({ target: t }, i) =>
        !t.audit?.verdict.edge ||
        t.audit.verdict.outcome !== expected[i % cases.length] ||
        accepted(t.audit) !== cases[i % cases.length].at(-1),
    ) ||
    calls !== 1 ||
    reused !== cases.length
  )
    process.exitCode = 1;
} finally {
  rmSync(root, { recursive: true, force: true });
}
