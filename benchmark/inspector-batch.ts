// Fixed simulated tool observation, real Relay assessment and optional live Luna.
// Run without --live to inspect the request sizes without any model usage.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preserve, forgetSpecification } from "../src/goals/specification.ts";
import { applyReview } from "../src/goals/coverage.ts";
import { policy } from "../src/goals/contracts.ts";
import { snapshot, toolEvidence } from "../src/goals/evidence.ts";
import { linkTools } from "../src/goals/adequacy.ts";
import { assessment, recordVerification } from "../src/goals/verification.ts";
import { reviewMethods } from "../src/goals/methods.ts";
import { lunaReader } from "../src/goals/inspection.ts";
import { openInspector } from "../src/goals/inspector.ts";
import type { Goal } from "../src/goals/goal.ts";

const live = process.argv.includes("--live");
const model = "gpt-6-luna";
const root = mkdtempSync(join(tmpdir(), "relay-batch-"));
const original = process.cwd();
const codes = Array.from(
  { length: 12 },
  (_, i) => "Zone " + String.fromCharCode(65 + i),
);
const wrong = new Set([1, 6, 11]);
const expected = codes.map(
  (code, i) => code + " = " + (213 + i * 7) + " units",
);
const text =
  "The final inventory report must list these exact zone counts: " +
  expected.join("; ") +
  ".";
const output = codes
  .map(
    (code, i) =>
      code +
      " = " +
      (213 + i * 7 + (wrong.has(i) ? 1 : 0)) +
      " units; audited quantity",
  )
  .join("\n");
async function run(expand: boolean) {
  process.env.RELAY_SHARED_BATCH = expand ? "1" : "0";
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
    const strategy = {
      kind: "structural",
      surfaces: ["structure"],
      depth: 1,
      scenarios: ["Read the final report"],
      evidence: [
        "Compare the specified zone and units with the actual inventory report",
      ],
      fault: "A zone count is missing or incorrect",
      views: [],
      environments: [],
      rubric: [],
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
          subject: "report",
          action: "list",
          object: "zone counts",
          condition: "",
          exception: "",
          links: [],
          parts: [
            {
              level: "F2",
              method: "structure",
              quote: text,
              checks: expected.map(
                (value) =>
                  "Check this individual inventory entry against the final report: " +
                  value +
                  ". Verify the zone label, exact count and unit together. Other zones have separate checks.",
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
        allowed: "Read the report",
        forbidden: "Change it",
        passages: [],
      },
    );
    const checks = spec.verification!.checks;
    if (checks.length !== codes.length) throw Error("Unexpected check count");
    const tool = toolEvidence({
      type: "mcpToolCall",
      server: "inventory",
      tool: "read_final_report",
      status: "completed",
      result: { content: [{ type: "text", text: output }] },
    })!;
    const reports = checks.map((c, i) => ({
      id: c.id,
      version: c.version,
      result: "passed",
      implementation: "implemented",
      artifact: "inventory report",
      method:
        "Read the final report and compare the entry for " +
        codes[i] +
        " with the approved inventory. The report is organized by zone. Check the exact zone name, numerical value and unit together. Match the complete label rather than a nearby row, and compare the number as printed, without rounding or converting units. Look for duplicate labels with different values, omissions, or a value copied from a neighboring zone. Do not infer the result from other entries or the totals. Inspect all lines for conflicting records.",
      observed:
        "The final report shows " +
        expected[i] +
        ". I matched the label to the corresponding inventory entry, checked that the amount is expressed in units, and compared the reported quantity with the requested count for this zone. The entry is present and the reported count agrees with the requirement.",
      receipt: output,
      limitation: "",
    }));
    linkTools(reports, [tool]);
    recordVerification(goal, reports);
    const read = lunaReader(openInspector, root, "benchmark", () => model);
    const sizes: number[] = [];
    let tokens = 0;
    const start = performance.now();
    await reviewMethods(
      spec,
      async (prompt, signal, schema) => {
        sizes.push(prompt.length);
        if (!live) return { tokens: 0, response: "{}" };
        const result = await read(prompt, signal, schema);
        tokens += result.tokens;
        return result;
      },
      AbortSignal.timeout(300000),
      snapshot(root),
    );
    const states = assessment(spec).items.map((i) => i.status);
    if (!sizes.length || states.length !== expected.length)
      throw Error("Incomplete inspection");
    return {
      expand,
      sizes,
      ...(live && {
        model,
        tokens,
        ms: Math.round(performance.now() - start),
        states,
        correctAccepted: states.filter(
          (s, i) => !wrong.has(i) && s === "passed",
        ).length,
        wrongAccepted: states.filter((s, i) => wrong.has(i) && s === "passed")
          .length,
        explicitFailures: states.filter(
          (s, i) => wrong.has(i) && s === "failed",
        ).length,
      }),
    };
  } finally {
    forgetSpecification(goal);
  }
}
try {
  process.chdir(root);
  for (const expand of [false, true])
    console.log(JSON.stringify(await run(expand)));
} finally {
  process.chdir(original);
  rmSync(root, { recursive: true, force: true });
}
