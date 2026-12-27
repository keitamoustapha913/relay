// Fixed worker claims, real local command and optional independent Luna review.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
const adversarial = process.argv.includes("--assume-scope");
if (adversarial && live)
  throw Error("Simulated findings cannot run in live mode");
const separate = adversarial || process.argv.includes("--distinct");
const workspace = separate || process.argv.includes("--workspace");
const branches = process.argv.includes("--branches");
const misplaced = process.argv.includes("--misquote");
if(misplaced && (!live || !branches)) throw Error("Use --misquote with --branches --live");
const text =
  "The exported function must return 3 for [10,2,3], 5 for [9,1,6,4] and 7 for [7]." +
  (branches
    ? " Exercise each input both normally and frozen with Object.freeze."
    : "") +
  (workspace ? " Edit only main.cjs." : "");
const cases = ["[10,2,3]", "[9,1,6,4]", "[7]"];
const expected = [3, 5, 7];
async function run(legacy: boolean, project?: Snapshot, freeze = true) {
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
        ...(branches
          ? [
              "Both the ordinary call and a successful frozen-input call for this case.",
            ]
          : []),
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
    const runs = (separate ? cases.map((c) => [c]) : [cases]).map((inputs) => {
      const script = branches
        ? "const f=require('./main.cjs'),cases=" +
          JSON.stringify(inputs.map((x) => JSON.parse(x))) +
          ";function test(a,lock){if(lock)Object.freeze(a);const r=f(a);console.log(JSON.stringify(a),'returned',r)};" +
          (misplaced ? "console.log('ordinary inputs');console.log('numeric results');" : "") +
          "cases.forEach(x=>test(x,false));console.log('protected repeat');cases.forEach(x=>test(x," +
          freeze +
          "))"
        : "const f=require('./main.cjs');for(const x of " +
          JSON.stringify(inputs.map((x) => JSON.parse(x))) +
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
      return { tool, output };
    });
    const output = runs.map((r) => r.output).join("\n");
    const reports = checks.map((c, i) => ({
      id: c.id,
      version: c.version,
      result: "passed",
      implementation: "implemented",
      artifact: "main.cjs",
      method:
        "Call the exported function in Node and compare its return value with the requested number.",
      observed:
        cases[i] +
        " returned " +
        expected[i] +
        " as required." +
        (branches ? " Both ordinary and frozen calls passed." : ""),
      receipt: runs[separate ? i : 0].output,
      limitation: "",
    }));
    linkTools(
      reports,
      runs.map((r) => r.tool),
    );
    recordVerification(goal, reports);
    const model = "gpt-6-luna";
    const read = lunaReader(openInspector, home, "benchmark", () => model);
    const start = performance.now();
    let injected=0;
    let supplement = false;
    let common = false,
      characters = 0;
    let tokens = 0,
      calls = 0;
    await reviewMethods(
      spec,
      async (p, s, format) => {
        calls++;
        characters += p.length;
        common ||= p.includes("shared.common applies");
        if (project) supplement ||= p.includes("key 9 is Relay");
        if (adversarial) {
          const reviews = checks.map((_, id) => ({
            id,
            citations: [1, 9, 1, 1, 1, 1, 9],
            facts: [1, 9],
            observed: runs[id].output,
            outcome: id === 1 ? "violation" : "met",
            concern: id === 1 ? "evidence" : "none",
            rule: id === 1 ? "R001" : "",
            basis: "primary",
            assumptions: "",
            relevance: "yes",
            adequacy: "adequate",
            coverage: "complete",
            conclusion: id === 1 ? "unsupported" : "supported",
            reason:
              id === 1
                ? "Expected 5, got 6."
                : "The result and edit history match.",
            counterexample: "",
            missing: "",
            recommendation: "",
          }));
          return { tokens: 0, response: JSON.stringify({ reviews }) };
        }
        if (!live) return { tokens: 0, response: "{}" };
        const r = await read(p, s, format);
        tokens += r.tokens;
        if(misplaced && calls===1) {
          const data=JSON.parse(r.response);
          for(const row of data.reviews) {
            if(row.outcome==="met" && row.conclusion==="supported" && row.quote){
              injected++;
              row.quote="This line is absent from the actual output.";
            }
          }
          return {...r,response:JSON.stringify(data)};
        }
        return r;
      },
      AbortSignal.timeout(120000),
      project ?? snapshot(root),
    );
    if (project && !supplement) throw Error("No workspace receipt");
    if (!calls) throw Error("No inspection");
    return {
      legacy,
      ...(misplaced && {injected}),
      ...(separate && { common, characters }),
      output,
      required: contract(spec, checks[0]).obligations,
      calls,
      ...((live || adversarial) && {
        ...(adversarial
          ? { simulated: true }
          : { model, tokens, ms: Math.round(performance.now() - start) }),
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
  if (branches) {
    for (const freeze of [true, false])
      console.log(
        JSON.stringify({ freeze, ...(await run(false, undefined, freeze)) }),
      );
  } else if (workspace) {
    const original = "module.exports = () => null;";
    const edited = snapshot(root).files.get("main.cjs")!;
    for (const extra of separate ? [false, true, "reverted"] : [false, true]) {
      rmSync("outside.txt", { force: true });
      writeFileSync("main.cjs", original);
      const compare = compareWorkspace(snapshot(root), true, true)!;
      if (!compare) throw Error("No baseline");
      try {
        await compare.ready;
        writeFileSync("main.cjs", edited);
        if (separate)
          for (const path of [".agents", ".aws", ".codex", ".git"]) {
            mkdirSync(path);
            rmSync(path, { recursive: true });
          }
        if (extra) writeFileSync("outside.txt", "unexpected");
        if (extra === "reverted") rmSync("outside.txt");
        const project = snapshot(root);
        await compare.sample(project);
        // Controlled fixture for the inspector. Simulate the restricted writer only.
        recordEditor(project, {
          file: "main.cjs",
          writes: 1,
          attempts: 1,
          expected: digest(edited),
        });
        const result = await run(false, project);
        if (
          adversarial &&
          ("states" in result ? result.states.join(",") : "") !==
            (extra ? "unknown,failed,unknown" : "passed,failed,passed")
        )
          throw Error("Unexpected scope decision: " + JSON.stringify(result));
        console.log(JSON.stringify({ extra, ...result }));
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
