import test from "node:test";
import assert from "node:assert/strict";
import { planPacket, expandPacket } from "../src/goals/plan-packet.ts";
import { planReviewFields } from "../src/goals/meaning.ts";
const whole = "Keep all records.";
const short = {
  whole,
  feature: true,
  level: "F3",
  method: "logical",
  checks: [],
  strategy: { kind: "functionality", depth: 2 },
  logic: "predicate",
  links: [{ target: 2 }],
};
test("planning packet restores explicit whole rows and leaves mixed rows and adverse decisions intact", () => {
  const schema = {
    properties: planReviewFields([]),
    required: ["requirements", "review"],
  };
  const copy = structuredClone(schema);
  const packet = planPacket(schema);
  assert.deepEqual(schema, copy);
  assert.ok(
    packet.properties.requirements.items.anyOf[0].required.includes("whole"),
  );
  assert.deepEqual(
    packet.properties.requirements.items.anyOf[1],
    schema.properties.requirements.items,
  );
  const other = {
    quote: "other",
    source: "F1",
    parts: [{ quote: "oth" }, { quote: "er" }],
  };
  const input = {
    requirements: [short, other],
    review: {
      decisions: [
        { outcome: "correct" },
        { outcome: "reject", source: "F1", quote: "other" },
        { outcome: "invented" },
      ],
    },
  };
  const full = expandPacket(input, whole);
  assert.deepEqual(full.requirements[0], {
    source: "P",
    quote: whole,
    state: "specified",
    scope: { feature: true, allOf: [], definitions: [] },
    links: short.links,
    logic: short.logic,
    parts: [
      {
        level: "F3",
        method: "logical",
        quote: whole,
        checks: [],
        strategy: {
          ...short.strategy,
          views: [],
          environments: [],
          rubric: [],
        },
      },
    ],
  });
  assert.deepEqual(full.requirements[1], other);
  assert.deepEqual(full.review.decisions, [
    { outcome: "correct", source: "", quote: "" },
    ...input.review.decisions.slice(1),
  ]);
  assert.deepEqual(input.review.decisions[0], { outcome: "correct" });
});
test("whole rows cannot overwrite explicit fields or cite missing wording", () => {
  for (const patch of [
    { whole: "Keep one record." },
    { source: "F1" },
    { parts: [] },
    { state: "ambiguous" },
    { scope: {} },
    { strategy: { views: ["visual"] } },
  ])
    assert.throws(
      () => expandPacket({ requirements: [{ ...short, ...patch }] }, whole),
      /Invalid whole/,
    );
});
