// Fixed approved claims and real observations. Use --luna for metered fallback.
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { core, criteria, policy } from "../src/goals/contracts.ts";
import { assessment, recordVerification, reconcileChecks } from "../src/goals/verification.ts";
import { toolEvidence, snapshot } from "../src/goals/evidence.ts";
import { linkTools } from "../src/goals/adequacy.ts";
import { reviewMethods } from "../src/goals/methods.ts";
import { independentInspection, lunaReader } from "../src/goals/inspection.ts";
import { openInspector } from "../src/goals/inspector.ts";

const exec = promisify(execFile);
const root = mkdtempSync(join(tmpdir(), "relay-local-"));
const home = mkdtempSync(join(tmpdir(), "relay-review-"));
let faulty = false;
const server = createServer((_, response) => {
  response.setHeader("Content-Type", "application/json");
  response.end(JSON.stringify({ ready: !faulty }));
});
const routine = process.argv.includes("--routine");
const edges = routine || process.argv.includes("--edges");
const examples = {
  file: "The file only contains the lowercase spelling installation.",
  json: "The port is stored as a string instead of a number.",
  csv: "Two rows have the same ID.",
  cli: 'Command "node check.mjs" exits with code 0 but prints "Incomplete operation".',
  api: "The same GET returns HTTP 200 with ready set to false.",
};
const metered = process.argv.includes("--luna");
const reader = metered
  ? lunaReader(openInspector, home, "benchmark", () => "gpt-6-luna")
  : async () => {
      throw Error("unexpected model request");
    };
try {
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const url = "http://127.0.0.1:" + server.address().port + "/status";
  const fixtures = [
    [
      "file",
      'File notes.txt must contain "Installation".',
      "notes.txt",
      edges ? "Installation\n" : "Installation\nRun the tool.\n",
      edges ? "installation\n" : "Overview\nRun the tool.\n",
    ],
    [
      "json",
      edges
        ? "JSON config.json field app.port must equal 8080 and preserve all other fields."
        : "JSON config.json field app.port must equal 8080.",
      "config.json",
      '{"app":{"port":8080}}',
      '{"app":{"port":"8080"}}',
    ],
    [
      "csv",
      "CSV people.csv column id must be unique.",
      "people.csv",
      'id,name\n1,"Jo, Jr"\n2,Ann\n',
      'id,name\n1,"Jo, Jr"\n1,Ann\n',
    ],
    [
      "cli",
      'Command "node check.mjs" must print "Completed successfully" and exit with code 0.',
      "check.mjs",
      'console.log("Completed successfully")',
      'console.log("Incomplete operation")',
      "node check.mjs",
    ],
    [
      "api",
      "GET " + url + " must return HTTP 200 and JSON field ready equal to true.",
      url,
      "",
      "",
      "curl -q -sS -i --max-time 5 " + url,
    ],
  ];
  for (const [task, quote, file, good, bad, command] of fixtures) {
    for (faulty of [false, true]) {
      const start = performance.now();
      const surface = command ? task : "filesystem";
      const strategy = {
        kind: command ? "functionality" : "structural",
        surfaces: [surface],
        depth: command ? 2 : 1,
        scenarios: [quote],
        evidence: [command ? "Complete command result" : "Complete file contents"],
        views: [],
        rubric: [],
        environments: [],
        fault: "The result differs from the quoted requirement",
      };
      const part = { quote, level: "F2", method: command ? "scenario" : "structure", checks: [quote], strategy };
      const s = {
        id: "benchmark",
        files: [],
        protocol: policy(quote),
        requirements: [
          {
            id: "R001",
            source: "P",
            text: quote,
            quote,
            revision: 1,
            match: "exact",
            meaning: {
              kind: "required",
              state: "specified",
              condition: "",
              exception: "",
              governs: [],
              scope: { feature: false, allOf: [], definitions: [] },
              links: [],
              formalization: { parts: [part] },
            },
          },
        ],
        graph: { edges: [], affected: [] },
        review: {
          scenarios: edges
            ? [
                {
                  targets: [1],
                  focus: "behavior",
                  example: examples[task],
                  original: "forbidden",
                  draft: "forbidden",
                  final: "forbidden",
                  why: "The specified result is absent.",
                },
              ]
            : [],
          questions: [],
          limitations: [],
          recheck: [],
        },
      };
      reconcileChecks(s);
      s.protocol.criteria = criteria(s);
      s.protocol.seal = core(s);
      const goal = { objective: quote, specification: s };
      const inspection = independentInspection(root);
      if (edges) {
        if (task !== "api") rmSync(join(root, file), { force: true });
        if (task === "json") writeFileSync(join(root, file), '{"app":{"port":3000}}');
        inspection.start(goal);
      }
      if (task !== "api") writeFileSync(join(root, file), faulty ? bad : good);
      const method = command ?? "cat " + file;
      const [executable, ...args] = method.split(" ");
      const { stdout } = await exec(executable, args, { cwd: root, timeout: 6000 });
      const event = toolEvidence(
        {
          type: "commandExecution",
          command: method,
          aggregatedOutput: stdout,
          cwd: root,
          exitCode: 0,
          status: "completed",
        },
        "workspace-write",
      );
      const report = {
        id: "VER-0001",
        version: 1,
        result: "passed",
        implementation: "implemented",
        artifact: file,
        method,
        receipt: event.text,
        observed: "Captured the complete result for VER-0001.",
        limitation: "",
      };
      const reports = [report];
      if (edges)
        reports.push({
          ...report,
          id: "VER-0002",
          observed: "Captured the complete result for VER-0002.",
          probe: {
            attempt: "Checked the complete result for VER-0002.",
            reason: "The full result satisfies the original rule for VER-0002.",
            finding: "rule held",
            measurements: [],
          },
        });
      linkTools(reports, [event]);
      recordVerification(goal, reports);
      const tools = [event];
      if (routine && task !== "api") {
        for (const command of ["wc -l " + file, "wc -lc " + file, "stat -c %s " + file, "wc -l " + file]) {
          const [name, ...args] = command.split(" ");
          const { stdout } = await exec(name, args, { cwd: root, timeout: 6000 });
          tools.push(
            toolEvidence(
              {
                type: "commandExecution",
                command,
                aggregatedOutput: stdout,
                cwd: root,
                exitCode: 0,
                status: "completed",
              },
              "workspace-write",
            ),
          );
        }
      }
      if (edges) await inspection.review(goal, tools, true, reader, AbortSignal.timeout(180000));
      else await reviewMethods(s, reader, AbortSignal.timeout(100000), snapshot(root));
      const ms = Math.round(performance.now() - start);
      const items = assessment(s).items;
      if (items.length !== reports.length) throw Error("Missing check");
      const { status, needed } = items.at(-1);
      const costs = edges ? s.inspection : s.reviews;
      const violation = s.inspection?.issues.some((i) => i.violation === "R001");
      const decision =
        violation || items.some((i) => i.status === "failed")
          ? "rejected"
          : !s.inspection?.pending && !s.inspection?.issues.length && items.every((i) => i.status === "passed")
            ? "accepted"
            : "inconclusive";
      const ok = decision === (faulty ? "rejected" : "accepted");
      console.log(
        JSON.stringify({
          task,
          faulty,
          decision,
          status,
          ok,
          ms,
          tokens: costs.tokens,
          calls: costs.calls,
          ...(edges
            ? {
                ...(routine ? { diagnostics: tools.length - 1, reconciled: costs.reconciled ?? 0 } : {}),
                primary: items[0].status,
                discovery: costs.costs?.discovery?.tokens ?? 0,
                localScans: costs.localScans ?? 0,
                pending: costs.pending,
              }
            : {}),
          ...(!ok ? { needed } : {}),
        }),
      );
      if (!ok || costs.pending || (!metered && costs.calls)) process.exitCode = 1;
    }
  }
} finally {
  server.close();
  rmSync(home, { recursive: true, force: true });
  rmSync(root, { recursive: true, force: true });
}
