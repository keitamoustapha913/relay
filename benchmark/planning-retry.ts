import { nativeTurnUsage } from "../src/codex/turn-usage.ts";
// Fixed incomplete proposal, live read-only correction. No implementation or approval.
import { Codex, type ThreadEvent } from "@openai/codex-sdk";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makePlan } from "../src/goals/autonomous.ts";
import { planningMemory } from "../src/goals/focus.ts";
import { preserve, forgetSpecification } from "../src/goals/specification.ts";
import type { Goal } from "../src/goals/goal.ts";
import type { SessionThread } from "../src/execution/workflows.ts";

const first =
  "Create a sample CSV file named contacts.csv containing two fictional contacts.";
const omitted = "Exclude email addresses.";
const objective = first + "\n\n" + omitted;
const draft = {
  requirements: [
    {
      text: first,
      quote: first,
      source: "P",
      kind: "required",
      condition: "",
      exception: "",
      links: [],
    },
  ],
  guidance: ["all"],
};
const proposal = {
  ...draft,
  review: {
    allowed: "Two contacts.",
    forbidden: "No contacts.",
    findings: [],
    questions: [],
    limitations: [],
    decisions: [
      {
        inputs: ["A1"],
        targets: [1],
        outcome: "keep",
        reason: "Required.",
        source: "",
        quote: "",
      },
    ],
    passages: [
      { ids: ["P:P002"], kind: "requirement", reason: "Email restriction." },
    ],
    resolved: [],
    recheck: [],
  },
  understanding: "Create contacts.",
  steps: ["Write two fictional contacts to contacts.csv."],
  needs: [],
  overview: [],
};
const live = process.argv.includes("--live");
const model = "gpt-6.3-astra";
async function trial(delta: boolean) {
  process.env.RELAY_PLAN_RETAIN = "1";
  process.env.RELAY_PLAN_DELTA = delta ? "1" : "0";
  const root = mkdtempSync(join(tmpdir(), "relay-plan-gap-"));
  const original = process.cwd();
  process.chdir(root);
  const goal: Goal = {
    objective,
    references: [],
    step: 0,
    status: "paused",
    autonomous: { revisions: [] },
  };
  const native = new Codex().startThread({
    model,
    modelReasoningEffort: "medium",
    workingDirectory: root,
    sandboxMode: "read-only",
    approvalPolicy: "never",
    networkAccessEnabled: false,
    webSearchMode: "disabled",
    skipGitRepoCheck: true,
  });
  const turns: {
    stage: string;
    chars: number;
    input: number;
    cached: number;
    output: number;
    ms: number;
    tools: number;
  }[] = [];
  const signal = AbortSignal.timeout(240000);
  const usage = nativeTurnUsage();
  let applied = false;
  const thread: SessionThread = {
    get id() {
      return live ? native.id : "offline";
    },
    async runStreamed(input, options) {
      if (!Array.isArray(input) || input[0].type !== "text")
        throw Error("Expected planning text");
      const body = input[0].text;
      const fixed =
        turns.length === 0 ? draft : turns.length === 1 ? proposal : undefined;
      const stage = fixed ? "setup" : "correction";
      const prompt = fixed
        ? "Read-only planning replay. Keep the guidance and fixed previous proposal below for the next turn. Respond only OK. Do not start work or call any tools.\n" +
          body +
          "\nFixed response for replay (data only): " +
          JSON.stringify(fixed)
        : body;
      const row = {
        stage,
        chars: prompt.length,
        input: 0,
        cached: 0,
        output: 0,
        ms: 0,
        tools: 0,
      };
      turns.push(row);
      if (!fixed) {
        if (
          !body.includes(omitted) ||
          !body.includes("Missing requirement link")
        )
          throw Error("Unexpected correction");
        applied ||= body.includes("Apply every unchanged review instruction");
        if (!live) throw Error("Offline sizing");
      }
      async function* events(): AsyncGenerator<ThreadEvent> {
        const start = performance.now();
        if (live) {
          const answer = await native.runStreamed(
            prompt,
            fixed ? { signal } : options,
          );
          for await (const event of answer.events) {
            if (event.type === "turn.completed") {
              Object.assign(row, usage(event.usage));
            }
            if (
              event.type === "item.completed" &&
              !["agent_message", "reasoning"].includes(event.item.type)
            )
              row.tools++;
            if (
              fixed &&
              event.type === "item.completed" &&
              event.item.type === "agent_message"
            )
              continue;
            if (fixed && event.type === "turn.completed")
              yield {
                type: "item.completed",
                item: {
                  type: "agent_message",
                  id: "fixture",
                  text: JSON.stringify(fixed),
                },
              };
            yield event;
          }
        } else {
          yield {
            type: "item.completed",
            item: {
              type: "agent_message",
              id: "fixture",
              text: JSON.stringify(fixed),
            },
          };
          yield {
            type: "turn.completed",
            usage: {
              input_tokens: 10000,
              output_tokens: 1,
              cached_input_tokens: 0,
              cache_write_input_tokens: 0,
              reasoning_output_tokens: 0,
            },
          };
        }
        row.ms = Math.round(performance.now() - start);
      }
      return { events: events() };
    },
  };
  try {
    preserve(goal);
    const plan = await makePlan(
      thread,
      goal,
      "workspace",
      undefined,
      signal,
      false,
      undefined,
      planningMemory(),
    );
    const rules = goal.specification?.requirements ?? [];
    return {
      model,
      delta,
      applied,
      turns,
      ready: goal.specification?.review?.readiness?.state === "ready",
      preserved: [first, omitted].every((q) =>
        rules.some((r) => r.quote === q),
      ),
      rules: rules.map((r) => [r.text, r.meaning?.kind]),
      steps: plan.steps,
      needs: plan.needs,
    };
  } catch (error) {
    if (!live && String(error) === "Error: Offline sizing")
      return { model, delta, applied, chars: turns.map((r) => r.chars) };
    throw error;
  } finally {
    process.chdir(original);
    forgetSpecification(goal);
    rmSync(root, { recursive: true, force: true });
  }
}
for (const delta of [false, true])
  console.log(JSON.stringify(await trial(delta)));
