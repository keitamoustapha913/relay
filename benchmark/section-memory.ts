// Synthetic, paired multi-turn recall probe. No user data or workspace writes.
import { Codex } from "@openai/codex-sdk";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { workingContext } from "../src/goals/working-context.ts";
import { nativeTurnUsage } from "../src/codex/turn-usage.ts";

const live = process.argv.includes("--live");
const model = "gpt-6.3-astra";
const codes = Array.from({ length: 48 }, () => randomBytes(4).toString("hex"));
const table = (changed: boolean) =>
  "## Draft requirements\n" +
  codes
    .map(
      (code, i) =>
        "R" +
        (i + 1) +
        " · For shipment " +
        (i + 1) +
        " use routing code " +
        (changed && i === 26 ? "updated" : code) +
        ". Never send a shipment without its matching code.",
    )
    .join("\n");
const steps =
  "## How I will do it\n" +
  codes
    .slice(0, 20)
    .map(
      (_, i) =>
        "Step " +
        (i + 1) +
        ": Inspect the package, confirm its label and compare the routing code for shipment " +
        (48 - i) +
        " against the register.",
    )
    .join("\n");
async function run(reuse: boolean) {
  const root = mkdtempSync(join(tmpdir(), "relay-memory-"));
  try {
    const thread = new Codex().startThread({
      model,
      modelReasoningEffort: "medium",
      workingDirectory: root,
      sandboxMode: "read-only",
      approvalPolicy: "never",
      networkAccessEnabled: false,
      webSearchMode: "disabled",
      skipGitRepoCheck: true,
    });
    const memory = workingContext(),
      usage = nativeTurnUsage();
    let key: string | undefined;
    const turns = [];
    for (const [index, step] of [1, 9, 17, 5].entries()) {
      const changed = index >= 2;
      const blocks = [table(changed), steps];
      const shipment = 49 - step;
      const question =
        index === 0
          ? "Reply only READY."
          : "Return only the routing code for the shipment in step " +
            step +
            " and the code for shipment 27, separated by a single space.";
      const expected =
        index === 0
          ? "READY"
          : codes[shipment - 1] + " " + (changed ? "updated" : codes[26]);
      const prepared = memory.prepare(
        [
          {
            type: "text",
            text: [
              "Read-only planning exercise. Use only this conversation. Do not use tools. Apply the latest version of the register.",
              ...blocks,
              question,
            ].join("\n\n"),
          },
        ],
        key,
        1,
        true,
        "",
        "",
        reuse ? blocks : [],
      );
      const start = performance.now();
      const result = live
        ? await thread.run(prepared.packet, {
            signal: AbortSignal.timeout(90000),
          })
        : undefined;
      if (
        result &&
        (!result.usage ||
          !thread.id ||
          result.items.some(
            (item) => !["agent_message", "reasoning"].includes(item.type),
          ))
      )
        throw Error("Ineligible trial");
      key = thread.id ?? "dry-run";
      prepared.commit(key);
      turns.push({
        chars: prepared.stats.sent,
        ...(result && {
          ms: Math.round(performance.now() - start),
          ...usage(result.usage!),
          correct: result.finalResponse.trim() === expected,
        }),
      });
    }
    return { reuse, model, live, turns };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
for (const reuse of process.argv.includes("--reverse")
  ? [true, false]
  : [false, true])
  console.log(JSON.stringify(await run(reuse)));
