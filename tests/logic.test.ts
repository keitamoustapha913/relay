import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { parseLogic, evaluate, type Expression, type Truth } from "../src/goals/logic.ts";
import {
  checks,
  checkCompletion,
  observationGuide,
  withObservations,
} from "../src/goals/observations.ts";
import type { Goal } from "../src/goals/goal.ts";
const home = mkdtempSync(join(tmpdir(), "relay-logic-"));
process.env.CODEX_HOME = home;
test.after(() => rmSync(home, { recursive: true, force: true }));
const { recordVerification, observe } = await import("./reviewed.ts");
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
  // The corrected 9 MB observation is valid but cannot test the over-10 MB duty.
  assert.match(checks(g.specification!)[0], /checks · Unknown/);
  assert.match(reviewRequest(g, "review R001")!, /No applicable case tested/);
  observe(g, [
    { ...sample, sample: "Actual large export", facts: '{"size":{"value":"11","unit":"MB"},"background":true}' },
  ]);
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
const { assessment } = await import("../src/goals/verification.ts");
const { inspectSaved } = await import("../src/goals/completion.ts");
const admin: Expression = ["implies", ["fact", "admin"], ["fact", "mfa"]];
const endpoints: Expression = ["forall", "endpoints", admin];
function measured(expr: Expression) {
  const text = "Check the required behavior in every relevant case.";
  const g: Goal = { objective: text, references: [], step: 0, status: "paused" };
  preserve(g);
  applyReview(g, [{ ...rule, text, quote: text, logic: JSON.stringify(expr) }], review);
  assert.equal(assessment(g.specification!).items[0].check.level, "F3");
  return g;
}
function checkCase(g: Goal, facts: unknown, name = "Inventory") {
  observe(g, [
    { ...sample, sample: name, facts: JSON.stringify(facts), evidence: "Inspected the recorded operations." },
  ]);
  g.status = "done";
  checkCompletion(g);
  return assessment(g.specification!).items[0].status;
}
const inventory = (...items: unknown[]) => ({ endpoints: { complete: true, items } });
test("a universal rule needs actual applicable evidence without changing mathematical truth", () => {
  const g = measured(endpoints);
  for (const data of [inventory(), inventory({ admin: false }), inventory({ mfa: true })]) {
    assert.equal(evaluate(endpoints, data).value, true);
    assert.equal(checkCase(g, data), "unknown");
    assert.notEqual(g.status, "done");
  }
  assert.equal(checkCase(g, inventory({ admin: false }, { admin: true, mfa: true })), "passed");
  assert.equal(g.status, "done");
  assert.equal(checkCase(g, inventory({ admin: true, mfa: false }, { admin: true, mfa: true })), "failed");
});
test("unknown applicability and incomplete lists cannot be masked by a successful member", () => {
  const g = measured(endpoints);
  assert.equal(checkCase(g, inventory({ admin: true, mfa: true }, { mfa: true })), "unknown");
  assert.equal(checkCase(g, { endpoints: { complete: false, items: [{ admin: true, mfa: true }] } }), "unknown");
  assert.equal(checkCase(g, { endpoints: { complete: false, items: [{ admin: true, mfa: false }] } }), "failed");
});
test("independent conditional duties each need an active case, with no facts pooled across samples", () => {
  const g = measured(["all_of", admin, ["implies", ["fact", "export"], ["fact", "logged"]]]);
  assert.equal(checkCase(g, { admin: true, mfa: true, export: false }, "login"), "unknown");
  assert.match(observationGuide(g, true), /export.*logged/);
  assert.equal(checkCase(g, { admin: false, export: true, logged: true }, "report"), "passed");
  assert.equal(checkCase(g, { admin: true, export: false }, "login"), "unknown");
});
test("an inactive alternative cannot prove an OR or exclusive choice, one real alternative suffices", () => {
  for (const op of ["any_of", "exactly_one_of"] as const) {
    const g = measured([op, admin, ["fact", "alternative"]]);
    assert.equal(checkCase(g, { admin: false, alternative: false }), "unknown");
    assert.equal(checkCase(g, { admin: true, mfa: false, alternative: true }), "passed");
  }
});
test("nested conditions, existential witnesses and verified absence stay distinct", () => {
  const g = measured(["implies", ["fact", "enabled"], endpoints]);
  assert.equal(checkCase(g, { enabled: true, ...inventory({ admin: false }) }), "unknown");
  assert.equal(checkCase(g, { enabled: true, ...inventory({ admin: true, mfa: true }) }), "passed");
  const exists = measured(["exists", "endpoints", admin]);
  assert.equal(checkCase(exists, inventory({ admin: false })), "unknown");
  assert.equal(checkCase(exists, inventory()), "failed");
  assert.equal(
    checkCase(exists, { endpoints: { complete: false, items: [{ admin: true, mfa: true }] } }),
    "passed",
  );
  assert.equal(checkCase(measured(["not", ["exists", "endpoints", ["fact", "unsafe"]]]), inventory()), "passed");
});
test("saved passes are reassessed and a denied follow-up cannot use another automatic attempt", () => {
  const g = measured(endpoints);
  checkCase(g, inventory({ admin: false }));
  g.status = "done";
  saveGoal("vacuous", g);
  const saved = loadGoal("vacuous")!;
  inspectSaved(saved);
  assert.equal(saved.status, "paused");
  assert.match(reviewRequest(saved, "review R001")!, /No applicable case.*admin/i);
  saved.note = { current: "MFA", verified: "", next: "", decisions: "", remaining: "" };
  recordVerification(saved, [
    {
      id: "VER-0001",
      version: 1,
      implementation: "implemented",
      result: "blocked",
      artifact: "Admin",
      method: "Read settings",
      observed: "Access denied",
      limitation: "No access",
    },
  ]);
  saved.status = "done";
  checkCompletion(saved);
  assert.equal(saved.status, "blocked");
  assert.equal(assessment(saved.specification!).blocked, 1);
});
test("an applicable member of one group cannot prove a different group's existential duty", () => {
  const g = measured(["forall", "teams", ["exists", "endpoints", admin]]);
  const a = inventory({ admin: true, mfa: true });
  const b = inventory({ admin: false });
  assert.equal(checkCase(g, { teams: { complete: true, items: [a, b] } }), "unknown");
  assert.equal(checkCase(g, { teams: { complete: true, items: [a, a] } }), "passed");
});
test("an empty list and an unknown trigger never supply a mandatory nested condition", () => {
  const g = measured(["all_of", ["fact", "online"], endpoints]);
  assert.equal(checkCase(g, { online: true, ...inventory() }), "unknown");
  assert.equal(checkCase(g, { online: true, ...inventory({ admin: true, mfa: true }) }), "passed");
  assert.equal(checkCase(g, { online: true, ...inventory({ mfa: true }) }), "unknown");
  assert.match(observationGuide(g), /whether admin applies/);
});

const payment = "Payment must occur before shipment.";
const every = "Every administrative endpoint requires MFA.";
const activeRule = "If the account is active, then access must be granted.";
const trigger: Expression = ["gt", "size", "10", "MB"];
const background: Expression = ["fact", "background"];
const active: Expression = ["fact", "active"];
const granted: Expression = ["fact", "granted"];
const pairOfRules: Expression = ["all_of", ["implies", active, granted], ["implies", granted, active]];
const reversals: [string, Expression][] = [
  [payment, ["after", "payment", "shipment"]],
  [payment, ["before", "shipment", "payment"]],
  ["Before shipment, payment must occur.", ["before", "shipment", "payment"]],
  [every, ["exists", "endpoints", ["fact", "mfa"]]],
  ["At least one endpoint requires MFA.", ["forall", "endpoints", ["fact", "mfa"]]],
  ["Exports exceeding 10 MB must run in the background.", ["implies", trigger, ["not", background]]],
  ["Exports exceeding 10 MB must not run in the background.", ["implies", trigger, background]],
  [quote, ["implies", ["not", trigger], background]],
  [quote, ["implies", background, trigger]],
  [activeRule, ["implies", ["not", active], granted]],
  [activeRule, ["implies", granted, active]],
  [activeRule, pairOfRules],
  [activeRule, ["implies", ["fact", "inactive"], granted]],
  ["Unless active, access must be granted.", ["implies", active, granted]],
  [every, ["exists", "admin_endpoints", ["fact", "mfa"]]],
  ["Exports exceeding 10 MB must run in the background.", ["implies", ["lte", "size", "10", "MB"], background]],
  ["Use a password and a passkey.", ["any_of", ["fact", "password"], ["fact", "passkey"]]],
  ["Use a password or a passkey.", ["all_of", ["fact", "password"], ["fact", "passkey"]]],
];
function proposal(text: string, expr: Expression) {
  return { ...rule, text, quote: text, logic: JSON.stringify(expr) };
}
function sourceGoal(text: string) {
  const g: Goal = { objective: text, step: 0, references: [], status: "paused" };
  preserve(g);
  return g;
}
test("source reversals require reconsideration before approval, even with agreeing readings", () => {
  for (const [text, expr] of reversals) {
    const g = sourceGoal(text);
    const item = proposal(text, expr);
    const reading = { first: [item], second: [item], reason: "independent", ms: 1, unmatched: 0 };
    applyReview(
      g,
      [item],
      {
        ...review,
        decisions: [
          {
            inputs: ["A1", "B1"],
            targets: [1],
            outcome: "keep",
            source: "",
            quote: "",
            reason: "Both readings agree.",
          },
        ],
      },
      reading,
    );
    assert.equal(g.specification!.review!.readiness!.state, "retry", JSON.stringify(expr));
    assert.equal(g.specification!.requirements![0].meaning!.logic, undefined);
    assert.match(reviewRequest(g, "review")!, /Still to verify/);
    g.autonomous = { revisions: [], plan: { understanding: text, steps: ["Build"], needs: [] } };
    assert.throws(() => approve(g), /not ready/);
    recordVerification(g, [
      {
        id: "VER-0001",
        version: 1,
        method: "Inspected the result",
        artifact: "report",
        observed: "The action completed successfully",
        result: "passed",
        implementation: "implemented",
        limitation: "",
      },
    ]);
    g.status = "done";
    checkCompletion(g);
    assert.equal(g.status, "blocked");
  }
});

test("equivalent order, quantifiers, exceptions, negative results and explicit two-way rules still work", () => {
  const valid: [string, Expression][] = [
    [payment, ["before", "payment", "shipment"]],
    [payment, ["after", "shipment", "payment"]],
    ["Before shipment, payment must occur.", ["before", "payment", "shipment"]],
    [every, ["forall", "endpoints", ["fact", "mfa"]]],
    [every, ["not", ["exists", "endpoints", ["not", ["fact", "mfa"]]]]],
    ["At least one endpoint requires MFA.", ["exists", "endpoints", ["fact", "mfa"]]],
    [activeRule, ["implies", active, granted]],
    ["When inactive, access must be granted.", ["implies", ["fact", "inactive"], granted]],
    ["Unless active, access must be granted.", ["implies", ["not", active], granted]],
    ["Access must be granted if the account is active.", ["implies", active, granted]],
    ["If the account is not active, access must not be granted.", ["implies", ["not", active], ["not", granted]]],
    ["Access is granted if and only if the account is active.", pairOfRules],
    ["Exports exceeding 10 MB must not run in the background.", ["implies", trigger, ["not", background]]],
    ["Use a password or a passkey.", ["any_of", ["fact", "password"], ["fact", "passkey"]]],
  ];
  for (const [text, expr] of valid) assert.deepEqual(parseLogic(JSON.stringify(expr), text), expr, text);
});

test("one read-only retry replaces a reversed proposal or keeps it blocked", async () => {
  const { finalReview } = await import("../src/goals/coverage.ts");
  for (const correct of [true, false]) {
    const g = sourceGoal(payment);
    let attempts = 0;
    await finalReview(
      g,
      undefined,
      undefined,
      async (extra) => {
        attempts++;
        if (attempts === 2) {
          assert.match(extra, /event order is reversed/);
          assert.match(extra, /payment after shipment/);
        }
        const op = correct && attempts === 2 ? "before" : "after";
        return {
          requirements: [proposal(payment, [op, "payment", "shipment"])],
          review: { ...review, resolved: ["Checked the order."] },
        };
      },
      () => {},
    );
    assert.equal(attempts, 2);
    assert.equal(g.specification!.review!.readiness!.state, correct ? "ready" : "retry");
    if (correct) {
      assert.equal(checkCase(g, { shipment: 1000, payment: 2000 }), "failed");
      assert.equal(checkCase(g, { shipment: 2000, payment: 1000 }), "passed");
    }
  }
});

test("the three reported violations fail under the corrected interpretations", () => {
  for (const [text, expr, facts] of [
    [payment, ["before", "payment", "shipment"], { payment: 2000, shipment: 1000 }],
    [every, ["forall", "endpoints", ["fact", "mfa"]], inventory({ mfa: true }, { mfa: false })],
    [quote, ["implies", trigger, background], { size: { value: "11", unit: "MB" }, background: false }],
  ] as [string, Expression, unknown][]) {
    const g = sourceGoal(text);
    applyReview(g, [proposal(text, expr)], review);
    assert.equal(checkCase(g, facts), "failed");
    assert.notEqual(g.status, "done");
  }
});

test("older reversed rules cannot keep a saved goal complete", () => {
  const g = sourceGoal(payment);
  applyReview(g, [proposal(payment, ["before", "payment", "shipment"])], review);
  g.specification!.requirements![0].meaning!.logic = ["after", "payment", "shipment"];
  observe(g, [{ ...sample, facts: '{"shipment":1000,"payment":2000}' }]);
  g.status = "done";
  saveGoal("reversed", g);
  const old = loadGoal("reversed")!;
  inspectSaved(old);
  assert.equal(old.status, "paused");
  assert.match(reviewRequest(old, "review")!, /event order is reversed/);
});

test("negative objects preserve both the ban and the scope of every member", () => {
  for (const [source, collection, label] of [
    ["Use no external packages.", "packages_used", "external"],
    ["Include no private records.", "records", "private"],
    ["Allow no unsigned requests.", "requests", "unsigned"],
  ]) {
    const fact: Expression = ["fact", label];
    for (const correct of [
      ["forall",collection,["not",fact]],
      ["not",["exists",collection,fact]],
    ]) assert.deepEqual(parseLogic(JSON.stringify(correct), source), correct);
    for (const wrong of [
      ["forall",collection,fact],
      ["exists",collection,["not",fact]],
      ["not",["forall",collection,fact]],
      ["exists",collection,fact],
    ]) assert.throws(()=>parseLogic(JSON.stringify(wrong),source));
  }
  const audit:Expression=["fact","audit"];
  for(const source of ["Run audit no later than Friday.","When no files exist, audit must run.","Use no external packages and enable audit."]){
    assert.deepEqual(parseLogic(JSON.stringify(audit),source),audit);
  }
});

test("one rejected proposal identifies self-links and independent event-order conflicts before any registry update",()=>{
  const texts=["Use the original file.","Payment must occur before shipment."];
  const goal:Goal={objective:texts.join(" "),references:[],status:"paused",step:0};
  preserve(goal);
  const spec=structuredClone(goal.specification);
  const rows=texts.map((text,i)=>({text,quote:text,source:"P",condition:"",exception:"",kind:"required",state:"specified",
    links:[{target:i?99:1,relation:"constrained_by"}],logic:i?'["after","payment","shipment"]':""}));
  assert.throws(()=>applyReview(goal,rows,{allowed:"OK",forbidden:"Wrong",questions:[],findings:[],limitations:[]}),
    /Item 1: self-link.*Item 2: target outside.*event order is reversed/);
  assert.deepEqual(goal.specification,spec);
});
