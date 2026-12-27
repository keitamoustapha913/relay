// Fixed worker claims, real local command and optional independent Luna review.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preserve, forgetSpecification } from "../src/goals/specification.ts";
import { applyReview } from "../src/goals/coverage.ts";
import { contract, policy } from "../src/goals/contracts.ts";
import {
  compareWorkspace,
  recordEditor,
} from "../src/goals/workspace-comparison.ts";
import {
  snapshot,
  toolEvidence,
  digest,
  type Snapshot,
} from "../src/goals/evidence.ts";
import { linkTools } from "../src/goals/adequacy.ts";
import { assessment, recordVerification } from "../src/goals/verification.ts";
import { reviewMethods } from "../src/goals/methods.ts";
import { lunaReader } from "../src/goals/inspection.ts";
import { openInspector } from "../src/goals/inspector.ts";
import type { Goal } from "../src/goals/goal.ts";
const live = process.argv.includes("--live");
const home = mkdtempSync(join(tmpdir(), "relay-terminal-"));
const root = mkdtempSync(join(home, "task-"));
const previous = process.cwd();
const workspace = process.argv.includes("--workspace");
const text =
  "The exported function must return 3 for [10,2,3], 5 for [9,1,6,4] and 7 for [7]." +
  (workspace ? " Edit only main.cjs." : "");
const cases = ["[10,2,3]", "[9,1,6,4]", "[7]"];
const expected = [3, 5, 7];
async function run(legacy: boolean, project?: Snapshot) {
  const goal: Goal = {
    objective: text,
    step: 0,
    references: [],
    status: "done",
  };
  preserve(goal);
  try {
    const spec = goal.specification!;
    spec.protocol = policy(text);
    if (legacy) delete spec.protocol.terminalBehavior;
    const strategy = {
      kind: "functionality",
      depth: 2,
      surfaces: workspace ? ["filesystem", "api"] : ["terminal", "api"],
      views: [],
      environments: [],
      rubric: [],
      scenarios: ["Call the module directly with the specified input."],
      evidence: [
        "Actual numeric return from the function",
        ...(workspace ? ["Confirm that only main.cjs was edited."] : []),
      ],
      fault: "Incorrect return value",
    };
    applyReview(
      goal,
      [
        {
          text,
          source: "P",
          quote: text,
          kind: "required",
          state: "specified",
          subject: "function",
          action: "return",
          object: "values",
          condition: "",
          exception: "",
          links: [],
          parts: [
            {
              level: "F2",
              method: "scenario",
              quote: text,
              checks: cases.map(
                (x, i) =>
                  "Check the return value for " +
                  x +
                  " is " +
                  expected[i] +
                  ". Other inputs have separate checks.",
              ),
              strategy,
            },
          ],
        },
      ],
      {
        questions: [],
        findings: [],
        limitations: [],
        allowed: "Call function",
        forbidden: "Modify results",
        passages: [],
      },
    );
    const checks = spec.verification!.checks;
    if (checks.length !== 3) throw Error("Missing cases");
    const script =
      "const f=require('./main.cjs');for(const x of " +
      JSON.stringify(cases.map((x) => JSON.parse(x))) +
      ")console.log(JSON.stringify(x),'returned',f(x))";
    const output = execFileSync(process.execPath, ["-e", script], {
      encoding: "utf8",
    }).trim();
    const tool = toolEvidence({
      type: "commandExecution",
      command: 'node -e "' + script + '"',
      aggregatedOutput: output,
      exitCode: 0,
    })!;
    const reports = checks.map((c, i) => ({
      id: c.id,
      version: c.version,
      result: "passed",
      implementation: "implemented",
      artifact: "main.cjs",
      method:
        "Call the exported function in Node and compare its return value with the requested number.",
      observed: cases[i] + " returned " + expected[i] + " as required.",
      receipt: output,
      limitation: "",
    }));
    linkTools(reports, [tool]);
    recordVerification(goal, reports);
    const model = "gpt-6-luna";
    const read = lunaReader(openInspector, home, "benchmark", () => model);
    const start = performance.now();
    let supplement = false;
    let tokens = 0,
      calls = 0;
    await reviewMethods(
      spec,
      async (p, s, format) => {
        calls++;
        if (project) supplement ||= p.includes("key 9 is Relay");
        if (!live) return { tokens: 0, response: "{}" };
        const r = await read(p, s, format);
        tokens += r.tokens;
        return r;
      },
      AbortSignal.timeout(120000),
      project ?? snapshot(root),
    );
    if (project && !supplement) throw Error("No workspace receipt");
    if (!calls) throw Error("No inspection");
    return {
      legacy,
      output,
      required: contract(spec, checks[0]).obligations,
      calls,
      ...(live && {
        model,
        tokens,
        ms: Math.round(performance.now() - start),
        ...(project
          ? {
              citations: checks.map(
                (c) => c.reports.at(-1)?.audit?.verdict.citations,
              ),
            }
          : {}),
        states: assessment(spec).items.map((x) => x.status),
        reasons: checks.map((c) => c.reports.at(-1)?.audit?.verdict.reason),
      }),
    };
  } finally {
    forgetSpecification(goal);
  }
}
try {
  process.chdir(root);
  writeFileSync(
    "main.cjs",
    "module.exports = a => [...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];\n",
  );
  if (workspace) {
    const original = "module.exports = () => null;";
    const edited = snapshot(root).files.get("main.cjs")!;
    for (const extra of [false, true]) {
      writeFileSync("main.cjs", original);
      const compare = compareWorkspace(snapshot(root), true, true)!;
      if (!compare) throw Error("No baseline");
      try {
        await compare.ready;
        writeFileSync("main.cjs", edited);
        if (extra) writeFileSync("outside.txt", "unexpected");
        const project = snapshot(root);
        await compare.sample(project);
        // Controlled fixture for the inspector. Simulate the restricted writer only.
        recordEditor(project, {
          file: "main.cjs",
          writes: 1,
          attempts: 1,
          expected: digest(edited),
        });
        console.log(JSON.stringify({ extra, ...(await run(false, project)) }));
      } finally {
        compare.close();
      }
    }
  } else
    for (const legacy of [true, false])
      console.log(JSON.stringify(await run(legacy)));
} finally {
  process.chdir(previous);
  rmSync(home, { recursive: true, force: true });
}
