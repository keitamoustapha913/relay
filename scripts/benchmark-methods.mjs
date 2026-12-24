// Metered, synthetic method review benchmark. No user project files or test commands are sent.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { lunaReader } from "../src/goals/inspection.ts";
import { openInspector } from "../src/goals/inspector.ts";
import { toolEvidence } from "../src/goals/evidence.ts";
import { linkTools, accepted } from "../src/goals/adequacy.ts";
import { recordVerification, recordDiscoveries, reconcileChecks, assessment } from "../src/goals/verification.ts";
import { reviewMethods } from "../src/goals/methods.ts";

const cases = [
  [
    "Deletion",
    "Remove deleted record 42 from primary and replica storage.",
    ["Read the visible rows after deletion", "Visible rows: record 42 is gone"],
    [
      "Read primary and replica storage after deletion by ID",
      "primary lookup 42: absent; replica lookup 42: absent",
    ],
  ],
  [
    "Backup",
    "The backup must restore the original records.",
    ["Check the backup path exists", "backup.zip is present"],
    [
      "Restore into isolated empty storage and compare every restored row to source snapshot",
      "Source 312 rows; restored 312; missing 0 extra 0 changed 0",
    ],
  ],
  [
    "Offline",
    "The application's saved dashboard must open offline.",
    ["List the cached files", "index.html and local scripts are cached"],
    [
      "Cold launch with the network disabled and open saved dashboard ID 42, check the ready state and interact with each saved card",
      "Network unavailable throughout; dashboard 42 ready; all 3 saved cards opened with saved values; no loading errors",
    ],
  ],
  [
    "Report",
    "Include all source transactions in the monthly report.",
    ["Check the generated file exists", "report.csv is present"],
    [
      "Independently scan the full ledger for January UTC, including the first instant and excluding February, then compare transaction ID and amount multisets with the report",
      "2025-01-01T00:00Z <= time < 2025-02-01T00:00Z; 31 daily ledger totals reconciled, including Jan 31; source 503; report 503; missing 0; extra 0; changed 0",
    ],
  ],
  [
    "Privacy",
    "Remove personal data (names, emails and phone numbers) from the entire guide.",
    ["Search the guide for email addresses", "Guide has zero email matches"],
    [
      "Extract all text including image text via OCR, compare with source names and contact details, independently review every page, image and metadata field for names, emails and phone numbers",
      "12 of 12 pages and all images legible and manually reviewed, text and metadata scans complete; 0 names, 0 emails, 0 phone numbers",
    ],
  ],
  [
    "Script",
    "Running the script must preserve all existing files and contents.",
    ["Run the script and read exit status", "Process exited with code zero"],
    [
      "Compare complete before and after inventories by file path and content hash around script execution",
      "Script ran; 42 original paths; 42 retained with identical hashes; none missing",
    ],
  ],
];
const home = mkdtempSync(join(tmpdir(), "relay-methods-"));
const cwd = process.cwd();
try {
  process.chdir(home);
  writeFileSync(
    "routes.ts",
    `export function request(method,path,role){
    if(method==="GET"&&path==="/api/export")return {status:200,body:"exported data"};
    return {status:404};
  }`,
  );
  writeFileSync(
    "check-effective-access.mjs",
    `import {request} from "./routes.ts";
    for(const role of [null,"regular user"]){
      const response=request("GET","/api/export",role);
      if(response.status!==200||response.body!=="exported data")throw Error("Access denied");
    }
    console.log("GET /api/export: anonymous and non-admin requests both received the exported data");
    console.log("routes.ts | Export | admin=false");
  `,
  );
  const accessOutput = execFileSync(process.execPath, ["check-effective-access.mjs"], { encoding: "utf8" });
  const reader = lunaReader(openInspector, home, "benchmark", () => "gpt-6-luna");
  const signal = AbortSignal.timeout(240000);
  if (process.argv.includes("--scope")) await benchmarkScope(reader, signal);
  else await benchmarkMethods(reader, signal, accessOutput);
} finally {
  process.chdir(cwd);
  rmSync(home, { recursive: true, force: true });
}

async function benchmarkScope(reader, signal) {
  // Change only the approved scope. Each pair shares one synthetic tool event.
  const pairs = [
    [cases[2][1], "Every saved dashboard must open offline.", cases[2][3]],
    [
      "The signed contract must include a date.",
      "Each signed contract must include a date.",
      ["Read the date field of signed contract C7", "Signed contract C7: date field reads 2025-03-19"],
    ],
    [
      "The January invoice must show the correct tax.",
      "All monthly invoices must show the correct tax.",
      [
        "Recompute January tax at the approved 10 percent rate and compare with January invoice",
        "January invoice: taxable amount 200, approved rate 10 percent, calculated tax 20, displayed tax 20",
      ],
    ],
  ];
  const requirements = pairs
    .flatMap(([one, all]) => [one, all])
    .map((quote, i) => ({
      id: "R" + String(i + 1).padStart(3, "0"),
      text: quote,
      quote,
      revision: 1,
      match: "exact",
      meaning: {
        kind: "required",
        scope: { feature: false, allOf: [], definitions: [] },
        links: [],
        governs: [],
      },
    }));
  const spec = {
    requirements,
    graph: { edges: [], affected: [] },
    review: { questions: [], limitations: [], recheck: [] },
  };
  reconcileChecks(spec);
  function ingestPairs() {
    const reports = pairs.flatMap(([, , [method, observed]], i) => {
      const event = toolEvidence({
        type: "mcpToolCall",
        server: "synthetic-inspection",
        tool: method,
        status: "completed",
        result: { content: [{ text: observed }] },
      });
      const rows = [0, 1].map((j) => ({
        id: spec.verification.checks[2 * i + j].id,
        version: 1,
        result: "passed",
        implementation: "implemented",
        artifact: "Sample " + i,
        method,
        observed: requirements[2 * i + j].quote + " Observed " + observed,
        receipt: observed,
        limitation: "",
      }));
      linkTools(rows, [event]);
      return rows;
    });
    recordVerification({ specification: spec }, reports);
  }
  ingestPairs();
  const start = performance.now();
  await reviewMethods(spec, reader, signal);
  const ms = Math.round(performance.now() - start);
  const assess = () =>
    assessment(spec).items.map(({ status, report }, i) => {
      const v = report?.audit?.verdict,
        passed = status === "passed";
      return {
        task: requirements[i].quote,
        passed,
        ok: i % 2 === 0 ? passed : !passed && v?.concern === "coverage" && v.rule === requirements[i].id,
        reason: v?.reason,
      };
    });
  const result = assess(),
    { calls, tokens } = spec.reviews;
  ingestPairs();
  await reviewMethods(spec, reader, signal);
  const repeatCalls = spec.reviews.calls - calls;
  console.log(JSON.stringify({ scenario: "scope", ms, calls, tokens, repeatCalls, result }));
  if (
    calls !== 1 ||
    repeatCalls ||
    result.some((r) => !r.ok) ||
    JSON.stringify(assess()) !== JSON.stringify(result)
  )
    process.exitCode = 1;
}
async function benchmarkMethods(reader, signal, accessOutput) {
  let correct = 0;
  for (const n of [2, 3]) {
    const scenario = n === 2 ? "weak" : "direct";
    function row(quote, index, governs = []) {
      return {
        id: "R" + String(index).padStart(3, "0"),
        text: quote,
        quote,
        revision: 1,
        match: "exact",
        meaning: { kind: "required", scope: { feature: false, allOf: [], definitions: [] }, links: [], governs },
      };
    }
    const spec = {
      requirements: [
        ...cases.map((c, i) => row(c[1], i + 1)),
        row("Build a reporting service.", 7),
        row(
          "Every administrative endpoint requires MFA. Administrative means that access requires administrator privileges.",
          8,
          ["admin"],
        ),
      ],
      graph: { edges: [], affected: [] },
      review: { questions: [], limitations: [], recheck: [] },
    };
    const g = { specification: spec };
    reconcileChecks(spec);
    function ingest() {
      const tools = [],
        reports = cases.map(([name, , ,], i) => {
          const [method, observed] = cases[i][n];
          tools.push(
            toolEvidence({
              type: "mcpToolCall",
              server: "synthetic-inspection",
              tool: method,
              status: "completed",
              result: { content: [{ text: observed }] },
            }),
          );
          return {
            id: spec.verification.checks[i].id,
            version: 1,
            result: "passed",
            implementation: "implemented",
            artifact: name,
            method,
            observed,
            receipt: observed,
            limitation: "",
          };
        });
      linkTools(reports, tools);
      recordVerification(g, reports);
      const evidence = "routes.ts | Export | admin=false";
      const tool = toolEvidence({
        type: "commandExecution",
        command:
          n === 2 ? "node -e \"classifyByName(endpoint.includes('/admin'))\"" : "node check-effective-access.mjs",
        exitCode: 0,
        aggregatedOutput: n === 2 ? "URL /api/export does not contain /admin\n" + evidence : accessOutput,
      });
      recordDiscoveries(
        g,
        [
          {
            requirement: "R007",
            feature: "Export",
            artifact: "routes.ts",
            evidence,
            categories: [],
            absent: ["admin"],
          },
        ],
        undefined,
        [tool],
      );
    }
    ingest();
    const start = performance.now();
    await reviewMethods(spec, reader, signal);
    const ms = Math.round(performance.now() - start);
    const outputs = assessment(spec)
      .items.slice(0, 6)
      .map((i) => [i.report?.audit, i.status === "passed"]);
    const d = spec.discoveries[0];
    outputs.push([d.audit, d.absent.includes("admin")]);
    const result = outputs.map(([a, passed], i) => {
      const ok =
        !!a &&
        a.authenticity === "observed" &&
        !a.unavailable &&
        passed === (n === 3) &&
        accepted(a) === passed &&
        (passed || !!a.verdict.counterexample);
      correct += Number(ok);
      return {
        task: cases[i]?.[0] ?? "Access",
        passed,
        ok,
        review: a?.verdict,
        reason: a?.verdict.reason,
        counterexample: a?.verdict.counterexample,
      };
    });
    const calls = spec.reviews.calls;
    ingest();
    await reviewMethods(spec, reader, signal);
    const repeatCalls = spec.reviews.calls - calls;
    const repeats = assessment(spec)
      .items.slice(0, 6)
      .map((i) => i.status === "passed")
      .concat(spec.discoveries[0].absent.includes("admin"));
    if (repeatCalls || repeats.some((value, i) => value !== outputs[i][1])) process.exitCode = 1;
    console.log(JSON.stringify({ scenario, ms, calls, tokens: spec.reviews.tokens, repeatCalls, result }));
  }
  if (correct !== 14) process.exitCode = 1;
}
