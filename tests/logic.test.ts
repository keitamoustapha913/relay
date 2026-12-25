import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { parseLogic, evaluate, type Expression, type Truth } from "../src/goals/logic.ts";
import {
  observe,
  checks,
  checkCompletion,
  observationGuide,
  withObservations,
} from "../src/goals/observations.ts";
import type { Goal } from "../src/goals/goal.ts";
const home = mkdtempSync(join(tmpdir(), "relay-logic-"));
process.env.CODEX_HOME = home;
test.after(() => rmSync(home, { recursive: true, force: true }));
const { preserve, reviewRequest } = await import("../src/goals/specification.ts");
const { applyReview } = await import("../src/goals/coverage.ts");
const { approve, approvedDocument } = await import("../src/goals/autonomous.ts");
const { saveGoal, loadGoal, handoff, checkpointSchema } = await import("../src/goals/goal.ts");

const u = "unknown";
const a: Expression = ["fact", "a"],
  b: Expression = ["fact", "b"];
test("three-valued truth tables include all nine input pairs and negation", () => {
  const values: Truth[] = [true, false, u];
  const table = (expr: Expression) => values.flatMap((a) => values.map((b) => evaluate(expr, { a, b }).value));
  assert.deepEqual(table(["all_of", a, b]), [true, false, u, false, false, false, u, false, u]);
  assert.deepEqual(table(["any_of", a, b]), [true, true, true, true, false, u, true, u, u]);
  assert.deepEqual(table(["exactly_one_of", a, b]), [false, true, u, true, false, u, u, u, u]);
  assert.deepEqual(table(["implies", a, b]), [true, false, u, true, true, true, true, u, u]);
  assert.deepEqual(
    values.map((a) => evaluate(["not", ["fact", "a"]], { a }).value),
    [false, true, u],
  );
  assert.equal(evaluate(["exactly_one_of", a, b, ["fact", "c"]], { a: true, b: true }).value, false);
});
test("nested login checks explain missing and unnecessary observations separately", () => {
  const expr = parseLogic(
    JSON.stringify([
      "all_of",
      ["fact", "active"],
      ["not", ["fact", "suspended"]],
      ["any_of", ["fact", "password"], ["fact", "passkey"]],
    ]),
    "Active account and password or passkey, never suspended.",
  );
  const result = evaluate(expr, { active: true, password: true });
  assert.equal(result.value, u);
  assert.deepEqual(result.unnecessary, ["passkey"]);
  assert.deepEqual(result.missing, ["suspended"]);
  assert.equal(evaluate(expr, { active: true, password: true, suspended: false }).value, true);
  assert.equal(evaluate(expr, { active: false, password: true }).value, false);
  assert.equal(evaluate(a, { a: "false" }).value, u);
  assert.equal(evaluate(a, Object.create({ a: true })).value, u);
});
test("numeric comparisons preserve precision, exact spelling of units and one-way conditions", () => {
  for (const [op, expected] of [
    ["gt", [false, false, true]],
    ["gte", [false, true, true]],
    ["lt", [true, false, false]],
    ["lte", [true, true, false]],
    ["eq", [false, true, false]],
  ] as const) {
    const expr: Expression = [op, "size", "10", "MB"];
    assert.deepEqual(
      ["9.9999999999999999999", "10.0", "10.000000000000000001"].map(
        (value) => evaluate(expr, { size: { value, unit: "MB" } }).value,
      ),
      expected,
    );
    for (const size of [
      10,
      { value: "10", unit: "Mb" },
      { value: "10", unit: "MiB" },
      { value: "10e0", unit: "MB" },
      { value: "10" },
    ])
      assert.equal(evaluate(expr, { size }).value, u);
  }
  const expr = parseLogic(
    '["implies",["gt","size","10","MB"],["fact","background"]]',
    "Exports exceeding 10 MB require background processing.",
  );
  for (const background of [true, false, undefined])
    assert.equal(evaluate(expr, { size: { value: "10", unit: "MB" }, background }).value, true);
  assert.equal(evaluate(expr, { size: { value: "11", unit: "MB" }, background: false }).value, false);
});
test("partial and complete lists, empty collections and nested member scope", () => {
  const result = (op: "forall" | "exists", items: unknown[], complete: boolean) =>
    evaluate([op, "users", a], { users: { items, complete } }).value;
  assert.equal(result("forall", [{ a: true }], false), u);
  assert.equal(result("exists", [{ a: false }], false), u);
  assert.equal(result("forall", [{ a: false }], false), false);
  assert.equal(result("exists", [{ a: true }], false), true);
  assert.equal(result("forall", [], true), true);
  assert.equal(result("exists", [], true), false);
  assert.equal(result("forall", [], false), u);
  assert.equal(result("forall", [{ a: true }, {}], true), u);
  const expr: Expression = ["forall", "users", ["exists", "methods", a]];
  assert.equal(
    evaluate(expr, { a: true, users: { complete: true, items: [{ methods: { complete: true, items: [{}] } }] } })
      .value,
    u,
  );
});
test("time is ordered strictly, deadlines are inclusive and until needs continuous coverage", () => {
  const deadline = parseLogic('["within","start","end","15","minutes"]', "Expires within 15 minutes.");
  for (const [end, expected] of [
    [900001, true],
    [900002, false],
    [0, false],
    [undefined, u],
    ["900000", u],
  ] as const)
    assert.equal(evaluate(deadline, { start: 1, end }).value, expected);
  assert.equal(evaluate(["before", "payment", "delivery"], { payment: 1, delivery: 1 }).value, false);
  assert.equal(evaluate(["after", "delivery", "payment"], { payment: 1, delivery: 2 }).value, true);
  const until: Expression = ["until", "locked", "verified"];
  assert.equal(evaluate(until, { locked: true, verified: 10 }).value, u);
  assert.equal(evaluate(until, { locked: { heldThrough: 9 }, verified: 10 }).value, u);
  assert.equal(evaluate(until, { locked: { failedAt: 9 }, verified: 10 }).value, false);
  assert.equal(evaluate(until, { locked: { heldThrough: 10, failedAt: 10 }, verified: 10 }).value, true);
  assert.equal(evaluate(until, { locked: { heldThrough: 10 } }).value, u);
});
test("malformed rules and changed boundaries or alternative meanings are never evaluated", () => {
  for (const expr of [
    ["all_of"],
    ["not", a, b],
    ["implies", a],
    ["exists", "list"],
    ["script", "x"],
    ["within", "a", "b", "10", "fortnights"],
    ["gte", "size", "10", "MB"],
    ["gt", "size", "10", "MiB"],
    ["fact", ""],
  ])
    assert.throws(() => parseLogic(JSON.stringify(expr), "Files exceeding 10 MB"));
  assert.throws(() =>
    parseLogic(
      '["all_of",["fact","password"],["fact","passkey"],["fact","hardware_key"]]',
      "Use a password or a passkey or a hardware key.",
    ),
  );
  assert.throws(() => parseLogic('["not",'.repeat(20) + '["fact","x"]' + "]".repeat(20), "Rule"));
});
const quote = "Exports exceeding 10 MB require background processing.";
function goal(): Goal {
  const g: Goal = { objective: quote, references: [], step: 0, status: "paused" };
  preserve(g);
  return g;
}
const rule = {
  text: quote,
  quote,
  kind: "required",
  state: "specified",
  source: "P",
  condition: "",
  exception: "",
  groups: [],
  links: [],
  logic: '["implies",["gt","size","10","MB"],["fact","background"]]',
};
const review = {
  allowed: "Small files can run immediately.",
  forbidden: "Large files must run in the background.",
  questions: [],
  findings: [],
  limitations: [],
};
const sample = {
  id: "R001",
  revision: 1,
  sample: "Large",
  facts: JSON.stringify({ size: { value: "11", unit: "MB" }, background: false }),
  evidence: "Measured immediate processing.",
};
test("local results survive restart, stay separate from the frozen plan and prevent a false finish", () => {
  const g = goal();
  g.autonomous = { revisions: [], plan: { understanding: "Export", steps: ["Check"], needs: [] } };
  applyReview(g, [rule], review);
  assert.match(reviewRequest(g, "review R001")!, /No observations yet/);
  assert.equal(withObservations(g, checkpointSchema).required.includes("observations"), true);
  approve(g);
  const frozen = approvedDocument(g);
  observe(g, [sample]);
  g.status = "done";
  checkCompletion(g);
  assert.equal(g.status, "blocked");
  saveGoal("saved", g);
  const restored = loadGoal("saved")!;
  assert.equal(approvedDocument(restored), frozen);
  assert.match(reviewRequest(restored, "review R001")!, /Failed.*If the first/);
  assert.match(observationGuide(restored, true), /Large.*Failed/);
  observe(restored, [
    {
      ...sample,
      facts: JSON.stringify({ size: { value: "11", unit: "MB" }, background: true }),
      evidence: "Retested queued processing.",
    },
  ]);
  assert.match(checks(restored.specification!)[0], /checks · Confirmed/);
  assert.equal(approvedDocument(restored), frozen);
});
test("different samples never supply each other's missing data and revisions invalidate old observations", () => {
  const g = goal();
  applyReview(g, [rule], review);
  assert.match(JSON.stringify(handoff(g)), /If size > 10 MB, then background/);
  observe(g, [
    { ...sample, facts: '{"size":{"value":"11","unit":"MB"}}' },
    { ...sample, sample: "Elsewhere", facts: '{"background":true}' },
  ]);
  assert.match(reviewRequest(g, "review R001")!, /Still needed · background/);
  assert.match(checks(g.specification!)[0], /checks · Unknown/);
  const revised = quote.replace("10", "20");
  g.specification!.clarifications = [revised];
  applyReview(
    g,
    [{ ...rule, source: "V1", quote: revised, text: revised, logic: rule.logic.replace("10", "20") }],
    {
      ...review,
      changes: [
        {
          action: "revise",
          from: ["R001"],
          targets: [1],
          source: "",
          quote: "",
          reason: "Changed the threshold.",
        },
      ],
    },
  );
  observe(g, [sample]);
  assert.match(reviewRequest(g, "review R001")!, /Revision 2[\s\S]*No observations yet/);
  assert.doesNotMatch(observationGuide(g), /Elsewhere/);
});
test("unsupported, optional and historical rules preserve the original without claiming a result", () => {
  const g = goal();
  applyReview(g, [{ ...rule, logic: "invalid" }], review);
  assert.match(reviewRequest(g, "review")!, /Kept the original wording/);
  assert.equal(withObservations(g, checkpointSchema), checkpointSchema);
  applyReview(g, [{ ...rule, kind: "optional" }], review);
  assert.equal(checks(g.specification!).length, 0);
  assert.equal(observationGuide(g), "");
});

test("malformed observations remain unknown, can be corrected, and never leak into a different rule", () => {
  const g = goal();
  applyReview(g, [rule], review);
  const ok = { ...sample, facts: '{"size":{"value":"9","unit":"MB"}}' };
  observe(g, [ok, { ...sample, facts: "invalid" }]);
  assert.match(checks(g.specification!)[0], /checks · Unknown/);
  observe(g, [ok]);
  assert.match(checks(g.specification!)[0], /checks · Confirmed/);
  assert.match(checks(g.specification!, "R001", true).join("\n"), /Not needed for this result · background/);
});

test("a false input to a successful prohibition is not labeled as a failed check", () => {
  const g = goal();
  applyReview(g, [{ ...rule, logic: '["not",["fact","edited"]]' }], review);
  observe(g, [{ ...sample, facts: '{"edited":false}' }]);
  const report = reviewRequest(g, "review R001")!;
  assert.match(report, /Confirmed · Not\s+False · edited/);
  assert.doesNotMatch(report, /Failed · edited/);
});

test("an observed event can be a boolean fact and participate in ordering", () => {
  const expr: Parameters<typeof evaluate>[0] = ["all_of", ["fact", "read"], ["before", "read", "restart"]];
  const check = (facts: object) => evaluate(expr, facts).value;
  assert.equal(check({ read: true, restart: 2, timestamps: { read: 1 } }), true);
  assert.equal(check({ read: true, restart: 2, timestamps: { read: 3 } }), false);
  assert.equal(check({ read: false, restart: 2, timestamps: { read: 1 } }), false);
  assert.equal(check({ read: true, restart: 2 }), evaluate(["fact", "missing"], {}).value);
});
