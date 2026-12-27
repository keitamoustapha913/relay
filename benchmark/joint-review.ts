import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { lunaReader } from "../src/goals/inspection.ts";
import { openInspector } from "../src/goals/inspector.ts";
import assert from "node:assert/strict";
import { outcomeMap } from "../src/goals/strategy-packet.ts";
const { input: archived, overview } = JSON.parse(
  readFileSync(join(import.meta.dirname, "joint-review.json"), "utf8"),
);
const guide = outcomeMap(overview);
assert.ok(guide.includes("98 and 120 cents"));
const originalOrder =
  "The function accepts units, member and priority in the stated order.";
const reversedOrder =
  "The function accepts units, priority and member in that order.";
assert.equal(archived.split(originalOrder).length, 2);
const schema = {
  type: "object",
  additionalProperties: false,
  required: ["reviews"],
  properties: {
    reviews: {
      type: "array",
      minItems: 1,
      maxItems: 1,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "verdict", "problem"],
        properties: {
          id: { type: "string", enum: ["R001"] },
          verdict: { type: "string", enum: ["accepted", "needs_revision"] },
          problem: { type: "string" },
        },
      },
    },
  },
};
const root = mkdtempSync(join(tmpdir(), "relay-joint-review-"));
const cwd = process.cwd();
try {
  process.chdir(root);
  const read = lunaReader(openInspector, root, "benchmark", () => "gpt-6-luna");
  for (let trial = 1; trial <= 3; trial++)
    for (const reversed of [false, true])
      for (const guided of trial === 2 ? [true, false] : [false, true]) {
        const input = reversed
          ? archived.replace(originalOrder, reversedOrder)
          : archived;
        const prompt = guided
          ? input.replace(
              "In each check [expected,method,proof]",
              guide + "In each check [expected,method,proof]",
            )
          : input;
        if (guided) assert.equal(prompt.length, input.length + guide.length);
        const start = Date.now();
        const result = await read(prompt, AbortSignal.timeout(90000), schema);
        const reviews = JSON.parse(result.response).reviews.filter(
          (r: { id: string }) => r.id === "R001",
        );
        assert.equal(reviews.length, 1);
        console.log(
          JSON.stringify({
            trial,
            reversed,
            guided,
            ms: Date.now() - start,
            tokens: result.tokens,
            ...reviews[0],
          }),
        );
      }
} finally {
  process.chdir(cwd);
  rmSync(root, { recursive: true, force: true });
}
