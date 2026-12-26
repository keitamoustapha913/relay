import { preserve, forgetSpecification, locateItems } from "../src/goals/specification.ts";
import { seedRegistry } from "../src/goals/registry.ts";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { compileRule, template, methodForRule } from "../src/goals/local-rules.ts";
import { snapshot, toolEvidence } from "../src/goals/evidence.ts";
import { policy, core, criteria } from "../src/goals/contracts.ts";
import { linkTools } from "../src/goals/adequacy.ts";
import { reconcileChecks, recordVerification } from "../src/goals/verification.ts";
import { reviewMethods } from "../src/goals/methods.ts";
import { completion } from "../src/goals/completion.ts";
import type { Goal } from "../src/goals/goal.ts";

// Synthetic approved requirements isolate verification from model planning.
// The runner executes only these fixed fixtures, never arbitrary supplied commands.
function prepared(quote: string): Goal {
  const rule = compileRule(quote);
  if (!rule) throw Error("Unsupported test specification: " + quote);
  const { method, evidence, fault, surface } = template(rule);
  const strategy = {
    kind: method === "structure" ? "structural" : "functionality",
    depth: 2,
    surfaces: [surface],
    scenarios: [quote],
    evidence: [evidence],
    views: [],
    environments: [],
    rubric: [],
    fault,
  };
  const part = { quote, level: "F2", method, checks: [quote], strategy };
  const goal = {
    objective: quote,
    status: "continue",
    step: 0,
    references: [],
    specification: {
      id: "local",
      files: [],
      protocol: policy(quote),
      requirements: [
        {
          id: "R001",
          source: "P",
          quote,
          text: quote,
          revision: 1,
          match: "exact",
          meaning: {
            kind: quote.includes("must not") ? "prohibited" : "required",
            state: "specified",
            condition: "",
            exception: "",
            links: [],
            governs: [],
            formalization: { parts: [part] },
          },
        },
      ],
      graph: { edges: [], affected: [] },
      review: { questions: [], limitations: [], recheck: [] },
    },
  } as unknown as Goal;
  const previous = goal.specification!;
  preserve(goal);
  goal.specification = { ...previous, ...goal.specification! };
  const s = goal.specification!;
  s.requirements![0].citation = locateItems(goal, s.requirements).rows[0].citation;
  seedRegistry(s, 0);
  reconcileChecks(s);
  s.protocol!.criteria = criteria(s);
  s.protocol!.seal = core(s);
  return goal;
}
type Pair = [rule: string, valid: string, broken: string];
const files: Pair[] = [
  ['contain exactly "Done"', "Done", "Done\n"],
  ['contain "Passed"', "Passed", "passed"],
  ['not contain "Private"', "Public", "Public\nPrivate"],
  ['have heading "Title"', "# Title\n", "Title\n"],
  ["have exactly 2 lines", "One\nTwo\n", "One\nTwo\n\n"],
  ["have at least 2 lines", "One\nTwo", "One\n"],
  ["have at most 2 lines", "One\nTwo\n", "One\nTwo\nThird"],
  ["have exactly 4 bytes", "🦊", "🦊\n"],
  ["have at least 5 bytes", "Hello", "Hell"],
  ["have at most 5 bytes", "Hello", "Hello!"],
];
const data: Pair[] = [
  ["field amount must equal 1", '{"amount":1}', '{"amount":"1"}'],
  ["field active must be a boolean", '{"active":true}', '{"active":"true"}'],
  ["field item.id must be present", '{"item":{"id":7}}', '{"item":{},"id":7}'],
  ["field email must be absent", '{"name":"Sam"}', '{"name":"Sam","email":"a@example.test"}'],
  ["field size must be at most 10", '{"size":10}', '{"size":10.01}'],
  ["field size must be at least 10", '{"size":10}', '{"size":9.99}'],
  ["every field id must be unique", '[{"id":2},{"id":1}]', '[{"id":1},{"id":1}]'],
  [
    "every field active must equal true",
    '[{"active":true},{"active":true}]',
    '[{"active":true},{"active":false}]',
  ],
  ["every field id must be sorted ascending", '[{"id":2},{"id":10}]', '[{"id":10},{"id":2}]'],
  ["must have exactly 2 records", "[1,2]", "[1,2,3]"],
];
const csv: Pair[] = [
  ["column id must be unique", "id\n01\n02\n", "id\n01\n01\n"],
  ["column id must be present", "id\n01\n", "number\n01\n"],
  ["column email must be absent", "id\n01\n", "id,email\n01,a@example.test\n"],
  ['column id must contain exactly ["A","B"]', "id\nB\nA\n", "id\nA\nC\n"],
  ["column name must be sorted ascending", "name\nAnn\nZoe\n", "name\nZoe\nAnn\n"],
  ["column name must be sorted descending", "name\nZoe\nAnn\n", "name\nAnn\nZoe\n"],
  ['column id must equal "01"', "id\n01\n", "id\n1\n"],
  ['column label must equal "A,B"', 'label\n"A,B"\n', 'label\n"AB"\n'],
  ["must have exactly 2 rows", 'name\n"A\nB"\nC\n', 'name\n"A\nB"\n'],
  ["column id must equal field other", "id,other\nx,x\n", "id,other\nx,y\n"],
];
const commands: Pair[] = [
  ['print "OK" and exit with code 0', "OK", "OK "],
  ['print "OK" and exit with code 0', "OK\n", "OK\n\n"],
  ['print "Ready" and exit with code 0', "Ready", "ready"],
  ['include "Success" and exit with code 0', "Run Success", "Run failed"],
  ['exclude "Error" and exit with code 0', "Done", "Done Error"],
  ['print "One" and exit with code 0', "One", "One more"],
  ['print "東京" and exit with code 0', "東京", "京東"],
  ['print "Total 12" and exit with code 0', "Total 12", "Total 21"],
  ['print "Saved" and exit with code 0', "Saved", "Saved\nError"],
  ['print "Processed" and exit with code 0', "Processed", "Processed"],
];
async function run(kind: string, index: number, [rule, good, bad]: Pair, broken: boolean) {
  const dir = mkdtempSync(join(tmpdir(), "relay-defect-"));
  const value = broken ? bad : good;
  const server = createServer((_, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(value);
  });
  try {
    let quote = "";
    if (kind === "http") {
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const address = server.address();
      if (!address || typeof address === "string") throw Error();
      quote = "GET http://127.0.0.1:" + address.port + "/data must return HTTP 200 and JSON " + rule + ".";
    } else if (kind === "cli") {
      quote = 'Command "node job.cjs" must ' + rule + ".";
      writeFileSync(
        join(dir, "job.cjs"),
        "process.stdout.write(" + JSON.stringify(value) + ");process.exitCode=" + (index === 9 && broken ? 2 : 0),
      );
    } else {
      const file = "sample." + (kind === "file" ? "txt" : kind);
      quote = (kind === "file" ? "File" : kind.toUpperCase()) + " " + file + " " + rule + ".";
      if (kind === "file") quote = "File " + file + " must " + rule + ".";
      writeFileSync(join(dir, file), value);
    }
    const goal = prepared(quote);
    try {
      const method = methodForRule(compileRule(quote)!);
      const [exe, ...args] = method.split(" ");
      if (!["cat", "node", "curl"].includes(exe)) throw Error("Unexpected fixture method");
      const child = spawn(exe === "node" ? process.execPath : exe, args, {
        cwd: dir,
        env: { PATH: "/usr/bin:/bin", NO_PROXY: "*" },
        timeout: 6000,
      });
      let output = "";
      child.stdout.setEncoding("utf8").on("data", (chunk) => (output += chunk));
      const [code] = await once(child, "close");
      if (code === null || code !== (kind === "cli" && index === 9 && broken ? 2 : 0))
        throw Error("Fixture could not run");
      const event = toolEvidence(
        {
          type: "commandExecution",
          command: method,
          aggregatedOutput: output,
          exitCode: code,
          cwd: dir,
          status: code ? "failed" : "completed",
        },
        "workspace-write",
      );
      if (!event) throw Error("No evidence");
      const report = {
        id: "VER-0001",
        version: 1,
        result: "passed",
        implementation: "implemented",
        artifact: method.startsWith("cat ")
          ? method.slice(4)
          : kind === "http"
            ? method.split(" ").at(-1)
            : "command",
        method,
        receipt: event.text,
        observed: "Captured the complete result for VER-0001.",
        limitation: "",
      };
      linkTools([report], [event]);
      recordVerification(goal, [report]);
      await reviewMethods(
        goal.specification!,
        async () => {
          throw Error("Independent review requested");
        },
        new AbortController().signal,
        snapshot(dir),
      );
      const { state, checks, reason } = completion(goal);
      if (!checks.items.length) throw Error(quote + " " + reason);
      return { state, verdict: checks.items[0].status, calls: goal.specification!.reviews!.calls };
    } finally {
      forgetSpecification(goal);
    }
  } finally {
    if (server.listening) server.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
export async function defectTrials() {
  const results = [];
  for (const [kind, cases] of Object.entries({ file: files, json: data, csv, cli: commands, http: data })) {
    for (const [index, pair] of cases.entries()) {
      const valid = await run(kind, index, pair, false);
      const broken = await run(kind, index, pair, true);
      results.push({ kind, index, valid, broken });
    }
  }
  return results;
}
if (import.meta.main) {
  const results = await defectTrials();
  console.log(JSON.stringify(results, null, 2));
  if (
    results.length !== 50 ||
    results.some(
      (r) =>
        r.valid.state !== "clear" ||
        r.valid.verdict !== "passed" ||
        r.broken.state === "clear" ||
        r.broken.verdict !== "failed" ||
        r.broken.calls ||
        r.valid.calls,
    )
  )
    process.exitCode = 1;
}
