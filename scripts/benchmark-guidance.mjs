// Live, read-only planning benchmark. Optional filters: [case] [mode].
// The SDK meters these calls. Each sample has an empty, fresh workspace.
import { Codex } from "@openai/codex-sdk";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makePlan } from "../src/goals/autonomous.ts";
import { preserve, forgetSpecification } from "../src/goals/specification.ts";
import { reviewBlocked } from "../src/goals/readiness.ts";

const cases = {
  boundary: {
    objective: "Implement an export queue. Exports exceeding 10 MB must run in the background.",
    accepts: (rows) =>
      rows.some((r) => {
        const rule = r.meaning?.logic;
        const implication = rule?.[0] === "forall" ? rule[2] : rule;
        return (
          implication?.[0] === "implies" &&
          implication[1][0] === "gt" &&
          implication[1][2] === "10" &&
          implication[1][3] === "MB" &&
          implication[2][0] === "fact" &&
          /background/i.test(implication[2][1])
        );
      }),
  },
  judgment: {
    objective: "Write a beginner-friendly explanation of eclipses. A diagram is optional.",
    accepts: (rows) =>
      rows.some((r) => r.meaning.kind === "optional" && /diagram/i.test(r.quote)) &&
      rows.some((r) => r.meaning.formalization?.parts.some((p) => p.level === "F1")),
  },
};
const modes = ["original", "concise", "progressive"];
const [, , onlyCase, onlyMode] = process.argv;
if ((onlyCase && !Object.hasOwn(cases, onlyCase)) || (onlyMode && !modes.includes(onlyMode))) {
  throw Error("Use boundary or judgment, then original, concise or progressive.");
}
const model = process.env.RELAY_BENCH_MODEL || "gpt-6.3-astra";
const client = new Codex();
for (const [name, task] of Object.entries(cases)) {
  for (const mode of modes) {
    if ((onlyCase && onlyCase !== name) || (onlyMode && onlyMode !== mode)) continue;
    process.env.RELAY_GUIDANCE = mode;
    const cwd = mkdtempSync(join(tmpdir(), "relay-plan-"));
    const goal = {
      objective: task.objective,
      references: [],
      autonomous: { revisions: [] },
      step: 0,
      status: "paused",
    };
    const thread = client.startThread({
      model,
      workingDirectory: cwd,
      skipGitRepoCheck: true,
      sandboxMode: "read-only",
      approvalPolicy: "never",
      modelReasoningEffort: "medium",
      webSearchMode: "disabled",
    });
    const stats = { name, mode, model, input: 0, cached: 0, output: 0, turns: 0, pass: false };
    const measured = {
      get id() {
        return thread.id;
      },
      async runStreamed(...args) {
        const { events } = await thread.runStreamed(...args);
        return {
          events: (async function* () {
            for await (const event of events) {
              if (event.type === "turn.completed") {
                // Codex 0.180 reports the cumulative usage of this fresh thread.
                stats.input = event.usage.input_tokens;
                stats.cached = event.usage.cached_input_tokens;
                stats.output = event.usage.output_tokens;
                stats.turns++;
              }
              yield event;
            }
          })(),
        };
      },
    };
    const start = performance.now();
    try {
      preserve(goal);
      const plan = await makePlan(measured, goal, "Workspace", undefined, AbortSignal.timeout(180000));
      const spec = goal.specification;
      stats.ready = !reviewBlocked(spec.review) && !plan.needs.length;
      stats.questions = plan.needs;
      stats.meaning = task.accepts(spec.requirements);
      stats.pass = stats.ready && stats.meaning && plan.steps.length > 0;
      stats.rules = spec.requirements.map((r) => [
        r.quote,
        r.meaning.kind,
        r.meaning.logic,
        r.meaning.formalization?.parts.map((p) => p.level),
      ]);
    } catch (error) {
      stats.error = error.message.slice(0, 250);
    } finally {
      stats.ms = Math.round(performance.now() - start);
      stats.total = stats.input + stats.output;
      console.log(JSON.stringify(stats));
      forgetSpecification(goal);
      rmSync(cwd, { recursive: true, force: true });
    }
  }
  modes.push(modes.shift());
}
