// Fixed worker claims with actual file contents, a real cat invocation and
// optional live Luna verification. The worker claims success even on faults.
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { preserve, forgetSpecification } from "../src/goals/specification.ts";
import { applyReview } from "../src/goals/coverage.ts";
import { policy } from "../src/goals/contracts.ts";
import { toolEvidence } from "../src/goals/evidence.ts";
import { linkTools } from "../src/goals/adequacy.ts";
import { assessment, recordVerification } from "../src/goals/verification.ts";
import { independentInspection, lunaReader } from "../src/goals/inspection.ts";
import { openInspector } from "../src/goals/inspector.ts";
import type { Inspector } from "../src/goals/inspection.ts";
import type { Goal } from "../src/goals/goal.ts";
const live = process.argv.includes("--live");
const text =
  "Create status.txt with exactly these two lines in order, each terminated by LF: Ready then Offline.";
const model = "gpt-6-luna";
export async function fileReviewTrial(
  joined: boolean,
  value: string,
  failedHistory = false,
  simulated?: Inspector,
) {
  const home = mkdtempSync(join(tmpdir(), "relay-read-"));
  const root = mkdtempSync(join(home, "task-"));
  const previous = process.cwd();
  const goal: Goal = {
    objective: text,
    step: 0,
    references: [],
    status: "done",
  };
  const scanner = independentInspection(root, joined);
  process.chdir(root);
  try {
    preserve(goal);
    const spec = goal.specification!;
    spec.protocol = policy(text);
    const checks = [
      "Check the regular file status.txt exists.",
      "Check the lines are exactly Ready then Offline in that order, with no extras.",
      "Check each line has a single LF terminator.",
    ];
    applyReview(
      goal,
      [
        {
          text,
          source: "P",
          quote: text,
          kind: "required",
          state: "specified",
          subject: "status.txt",
          action: "create",
          object: "file",
          condition: "",
          exception: "",
          links: [],
          parts: [
            {
              quote: text,
              level: "F2",
              method: "structure",
              checks,
              strategy: {
                kind: "structural",
                surfaces: ["filesystem"],
                depth: 1,
                scenarios: ["Read status.txt in full"],
                evidence: ["Full saved contents including line endings"],
                fault: "Reordered or missing rows",
                views: [],
                environments: [],
                rubric: [],
              },
            },
          ],
        },
      ],
      {
        questions: [],
        findings: [],
        limitations: [],
        allowed: "Create the file",
        forbidden: "Change line order",
        passages: [],
      },
    );
    scanner.start(goal);
    await scanner.ready();
    writeFileSync("status.txt", value);
    const output = execFileSync("cat", ["status.txt"], { encoding: "utf8" });
    const tool = toolEvidence(
      {
        type: "commandExecution",
        command: "cat status.txt",
        cwd: root,
        status: "completed",
        exitCode: 0,
        aggregatedOutput: output,
      },
      "workspace-write",
    )!;
    const reports = spec.verification!.checks.map((c, i) => ({
      id: c.id,
      version: c.version,
      result: "passed",
      implementation: "implemented",
      artifact: "status.txt",
      method: "cat status.txt",
      receipt: tool.text,
      observed: [
        "File status.txt exists.",
        "Two lines Ready then Offline.",
        "Each ends with LF.",
      ][i],
      limitation: "",
    }));
    linkTools(reports, [tool]);
    recordVerification(goal, reports);
    const read = lunaReader(openInspector, home, "benchmark", () => model);
    let tokens = 0;
    const sizes: number[] = [];
    const start = performance.now();
    await scanner.review(
      goal,
      [tool],
      true,
      async (p, s, schema) => {
        sizes.push(p.length);
        if (simulated) return simulated(p, s, schema);
        if (!live) return { tokens: 0, response: "{}" };
        const r = await read(p, s, schema);
        tokens += r.tokens;
        return r;
      },
      AbortSignal.timeout(160000),
      [
        {
          tool: "shell command",
          state: "completed",
          exit: failedHistory ? 1 : 0,
          changes: ["created status.txt"],
        },
      ],
    );
    return {
      joined,
      value,
      failedHistory,
      sizes,
      pending: !!spec.inspection?.pending,
      issues: spec.inspection?.issues.length,
      ...(live &&
        !simulated && {
          model,
          tokens,
          ms: Math.round(performance.now() - start),
          states: assessment(spec).items.map((x) => x.status),
          limited: spec.inspection?.limited,
        }),
    };
  } finally {
    scanner.close();
    forgetSpecification(goal);
    process.chdir(previous);
    rmSync(home, { recursive: true, force: true });
  }
}
if (import.meta.main) {
  for (const [i, value] of [
    "Ready\nOffline\n",
    "Offline\nReady\n",
    "Ready\nOffline",
  ].entries())
    for (const joined of i === 1 ? [true, false] : [false, true])
      console.log(JSON.stringify(await fileReviewTrial(joined, value)));
  if (!live)
    console.log(
      JSON.stringify(await fileReviewTrial(true, "Ready\nOffline\n", true)),
    );
}
