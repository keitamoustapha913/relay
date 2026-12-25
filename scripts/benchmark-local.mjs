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
import { lunaReader } from "../src/goals/inspection.ts";
import { openInspector } from "../src/goals/inspector.ts";

const exec = promisify(execFile);
const root = mkdtempSync(join(tmpdir(), "relay-local-"));
let faulty = false;
const server = createServer((_, response) => {
  response.setHeader("Content-Type", "application/json");
  response.end(JSON.stringify({ ready: !faulty }));
});
const metered = process.argv.includes("--luna");
const reader = metered
  ? lunaReader(openInspector, root, "benchmark", () => "gpt-6-luna")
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
      "Installation\nRun the tool.\n",
      "Overview\nRun the tool.\n",
    ],
    [
      "json",
      "JSON config.json field app.port must equal 8080.",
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
        review: { questions: [], limitations: [], recheck: [] },
      };
      reconcileChecks(s);
      s.protocol.criteria = criteria(s);
      s.protocol.seal = core(s);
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
      linkTools([report], [event]);
      recordVerification({ specification: s }, [report]);
      await reviewMethods(s, reader, AbortSignal.timeout(100000), snapshot(root));
      const ms = Math.round(performance.now() - start);
      const { status, needed } = assessment(s).items[0];
      const ok = status === (faulty ? "failed" : "passed");
      console.log(
        JSON.stringify({
          task,
          faulty,
          status,
          ok,
          ms,
          tokens: s.reviews?.tokens,
          calls: s.reviews?.calls,
          ...(!ok ? { needed } : {}),
        }),
      );
      if (!ok || (!metered && s.reviews?.calls)) process.exitCode = 1;
    }
  }
} finally {
  server.close();
  rmSync(root, { recursive: true, force: true });
}
