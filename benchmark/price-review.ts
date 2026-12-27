import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { lunaReader } from "../src/goals/inspection.ts";
import { openInspector } from "../src/goals/inspector.ts";
import assert from "node:assert/strict";
const archived = readFileSync(
  join(import.meta.dirname, "price-review.txt"),
  "utf8",
);
import { edgeReviewGuide as guide } from "../src/goals/strategy-review.ts";
const negative =
  "Edge case (equal, R002) · Check that this violation cannot occur";
const positive =
  "Edge case (equal, R002) · Check for an unjustified restriction without requiring optional behavior";
assert.equal(archived.split(negative).length, 2);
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
          id: { type: "string", enum: ["R002"] },
          verdict: { type: "string", enum: ["accepted", "needs_revision"] },
          problem: { type: "string" },
        },
      },
    },
  },
};
const root = mkdtempSync(join(tmpdir(), "relay-price-review-"));
const cwd = process.cwd();
try {
  process.chdir(root);
  const read = lunaReader(openInspector, root, "benchmark", () => "gpt-6-luna");
  for (let trial = 1; trial <= 3; trial++)
    for (const reversed of [false, true])
      for (const guided of trial === 2 ? [true, false] : [false, true]) {
        const input = reversed
          ? archived.replace(negative, positive)
          : archived;
        const prompt = guided ? input.replace("\n", "\n" + guide) : input;
        const start = Date.now();
        const result = await read(prompt, AbortSignal.timeout(90000), schema);
        const reviews = JSON.parse(result.response).reviews.filter(
          (r: { id: string }) => r.id === "R002",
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
