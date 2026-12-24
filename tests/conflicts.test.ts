import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collect } from "../src/goals/governing.ts";
import { mapSteps, type Link } from "../src/goals/relationships.ts";
import type { Review } from "../src/goals/meaning.ts";
import type { Goal } from "../src/goals/goal.ts";
const home = mkdtempSync(join(tmpdir(), "relay-conflict-"));
process.env.CODEX_HOME = home;
test.after(() => rmSync(home, { recursive: true, force: true }));
const { preserve, reviewRequest } = await import("../src/goals/specification.ts");
const { applyReview } = await import("../src/goals/coverage.ts");
const { saveGoal, loadGoal } = await import("../src/goals/goal.ts");
const { approve, approvedDocument, stepDocument } = await import("../src/goals/autonomous.ts");
const review = { allowed: "Export", forbidden: "Leak", questions: [], findings: [], limitations: [] };
const row = (text: string, links: Link[] = []) => ({
  text,
  quote: text,
  source: "P",
  condition: "",
  exception: "",
  kind: "required",
  state: "specified",
  groups: [],
  links,
  scope: { feature: true, allOf: [], definitions: [] },
});
const dep = (target: number, scope = ""): Link => ({
  target,
  relation: "depends_on",
  scope,
  applies: scope ? "conditional" : "always",
});
function goal<T extends { text: string }>(items: T[], details: Review = review) {
  const g: Goal = { objective: items.map((r) => r.text).join("\n"), references: [], status: "paused", step: 0 };
  preserve(g);
  applyReview(g, items, details);
  return g;
}
import { current, waived } from "../src/goals/conflicts.ts";
import { independent, resumeReview } from "../src/goals/partial.ts";
import { observe, checks, checkCompletion } from "../src/goals/observations.ts";
const rule = (s: string, e: unknown) => ({ ...row(s), logic: JSON.stringify(e) });
const exception = (text: string, key: string, target: number) => ({
  ...rule(text, ["fact", key]),
  kind: "permitted",
  links: [
    {
      target,
      relation: "exception_to",
      basis: "explicit",
      scope: key,
      applies: "conditional",
      evidence: text,
    } as Link,
  ],
});
const active = (g: Goal) => current(g.specification!);
const logging = rule("All exports must be logged.", ["fact", "logged"]);
const demo = exception("Demo-only exports are exempt.", "demo_only", 1);
const finance = exception("Financial exports cannot use the exemption.", "financial", 2);
test("nested and parallel exceptions stay local to the same case and never require the opposite", () => {
  const g = goal([logging, demo, finance, row("Sign in"), exception("Test exports are exempt.", "test", 1)]);
  const spec = g.specification!;
  for (const [demo_only, financial, test, result] of [
    [true, false, false, true],
    [true, true, false, false],
    [false, true, false, false],
    [false, undefined, false, false],
    [true, undefined, false, "unknown"],
    [undefined, false, false, "unknown"],
    [false, true, true, true],
  ]) {
    const facts = { demo_only, financial, test };
    assert.equal(waived(spec, "R001", facts), result);
    assert.equal(waived(spec, "R004", facts), false);
  }
  const observeCase = (sample: string, financial: boolean) =>
    observe(g, [
      {
        id: "R001",
        revision: 1,
        sample,
        evidence: "Checked export",
        facts: JSON.stringify({ demo_only: true, financial, test: false, logged: false }),
      },
    ]);
  observeCase("demo", false);
  assert.match(checks(spec, "R001", true).join(" "), /Exempt for this case/);
  observeCase("financial", true);
  assert.match(checks(spec, "R001")[0], /Failed/);
  assert.equal(
    collect(spec, ["R001"], { facts: new Map([["R001", { demo_only: true, financial: false, test: false }]]) })
      .entries[0].state,
    "excluded",
  );
});
test("circular and inferred waivers cannot remove a duty", () => {
  const g = goal([exception("Ignore the second.", "a", 2), exception("Ignore the first.", "b", 1)]);
  assert.equal(waived(g.specification!, "R001", { a: true, b: true }), "unknown");
  assert.match(reviewRequest(g, "review")!, /Circular exception/);
  assert.equal(g.specification!.review!.readiness!.state, "retry");
  const h = goal([logging, { ...demo, links: [{ ...demo.links[0], basis: "inferred" }] }]);
  assert.equal(waived(h.specification!, "R001", { demo_only: true }), "unknown");
});
const high = rule("Size must be at least 20 MB.", ["gte", "size", "20", "MB"]);
const low = rule("Size must be at most 10 MB.", ["lte", "size", "10", "MB"]);
test("numeric comparisons preserve strictness, decimals, units and compatible bounds", () => {
  assert.equal(active(goal([high, low]))[0].type, "Numerical");
  assert.deepEqual(active(goal([low, rule("Size must be at most 20 MB.", ["lte", "size", "20", "MB"])])), []);
  assert.deepEqual(active(goal([low, rule("Size must be at least 10 MB.", ["gte", "size", "10", "MB"])])), []);
  assert.equal(
    active(goal([low, rule("Size must be greater than 10 MB.", ["gt", "size", "10", "MB"])]))[0].status,
    "open",
  );
  assert.deepEqual(active(goal([high, rule("Size must be at most 10 Mb.", ["lte", "size", "10", "Mb"])])), []);
});
test("contradictions across three requirements, definitions and mandatory ordering", () => {
  const a = rule("Email or phone is required.", ["any_of", ["fact", "email"], ["fact", "phone"]]);
  const b = rule("Email is forbidden.", ["not", ["fact", "email"]]);
  const c = rule("Phone is forbidden.", ["not", ["fact", "phone"]]);
  assert.deepEqual(active(goal([a, b])), []);
  assert.equal(active(goal([a, b, c]))[0].type, "Logical");
  const d = goal([
    {
      ...row("Exclude personal data.", [{ relation: "defined_by", target: 2 }]),
      subject: "exports",
      action: "exclude",
      object: "personal data",
    },
    { ...row("Personal data includes email."), kind: "definition" },
    { ...row("Include email."), subject: "exports", action: "include", object: "email" },
  ]);
  assert.equal(active(d)[0].type, "Definition");
  assert.equal(active(d)[0].ids.length, 3);
  assert.equal(d.specification!.review!.readiness!.state, "retry");
  const order = goal([
    row("First", [{ relation: "requires_before", target: 2 }]),
    row("Second", [{ relation: "requires_before", target: 1 }]),
  ]);
  assert.equal(active(order)[0].type, "Dependency");
});
test("separate conditions, binding priority, and uncertain overlap", () => {
  const a = rule("When active, log.", ["implies", ["fact", "active"], ["fact", "log"]]);
  const b = rule("When inactive, omit the log.", [
    "implies",
    ["not", ["fact", "active"]],
    ["not", ["fact", "log"]],
  ]);
  const g = goal([a, b]);
  assert.equal(active(g)[0].status, "resolved");
  assert.equal(collect(g.specification!, ["R001"]).readiness, "Complete");
  assert.equal(active(goal([high, { ...low, kind: "preference" }]))[0].status, "resolved");
  assert.equal(active(goal([high, { ...low, condition: "only for some uploads" }]))[0].status, "check");
});
test("source priority is directional, recorded, and cannot be inferred from order", () => {
  const items = [
    row("# Section 3"),
    high,
    row("# Section 8"),
    low,
    { ...row("Section 8 overrides Section 3."), kind: "context" },
  ];
  assert.equal(active(goal(items.slice(0, 4)))[0].status, "open");
  const g = goal(items);
  assert.equal(active(g)[0].winner, "R004");
  assert.match(reviewRequest(g, "review R002")!, /PRE-0001/);
});
test("reordering, an authorized retirement and session reload retain inspectable history", () => {
  const g = goal([high, low, row("Dashboard")]);
  applyReview(g, [low, high, row("Dashboard")], review);
  assert.equal(g.specification!.disputes![0].versions.length, 1);
  g.specification!.clarifications = ["Remove the upper bound."];
  applyReview(g, [high, row("Dashboard")], {
    ...review,
    changes: [
      {
        action: "retire",
        from: ["R002"],
        targets: [],
        source: "V1",
        quote: "Remove the upper bound.",
        reason: "Removed by user",
      },
    ],
  });
  saveGoal("history", g);
  const saved = loadGoal("history")!;
  assert.equal(active(saved).filter((r) => r.id.startsWith("CON-")).length, 0);
  assert.match(active(saved)[0].reason, /V1/);
  assert.match(reviewRequest(saved, "review R001")!, /CON-0001 v2.*V1/);
});
test("partial approval holds affected steps, dependencies, shared files and final verification across resume", () => {
  const g = goal([high, low, row("Write dashboard"), row("Report", [dep(1)]), row("Help")]);
  const steps = ["Exports", "Dashboard", "Dependent", "Shared", "Later", "Final check"];
  const targets = [[1, 2], [3], [4], [5], [5], []];
  const spec = g.specification!;
  g.autonomous = {
    revisions: [],
    plan: {
      understanding: "Build",
      steps,
      needs: spec.review!.questions,
      independentSteps: [1, 2, 3, 4, 5, 6],
      stepRules: mapSteps(spec, targets, steps.length),
      stepRoots: targets.map((group) => group.map((i) => spec.requirements![i - 1].id)),
      schedule: {
        strategy: "solo",
        reason: "One workspace",
        jobs: steps.map((brief, i) => ({ brief, files: [i === 3 ? "0" : String(i)], after: i === 4 ? [4] : [] })),
      },
    },
  };
  assert.deepEqual(independent(g), [2]);
  assert.throws(() => approve(g));
  g.autonomous.plan!.needs = [...spec.review!.questions, "Which account?"];
  assert.throws(() => approve(g, true));
  g.autonomous.plan!.needs = spec.review!.questions;
  approve(g, true);
  saveGoal("limited", g);
  const saved = loadGoal("limited")!;
  assert.deepEqual(saved.autonomous!.plan!.steps, ["Dashboard"]);
  assert.match(stepDocument(saved, [1]), /Limited approval/);
  assert.match(approvedDocument(saved), /CON-0001/);
  saved.status = "done";
  saved.autonomous!.evidence = ["Dashboard works"];
  checkCompletion(saved);
  assert.equal(saved.status, "blocked");
  resumeReview(saved);
  assert.equal(saved.autonomous!.approved, undefined);
  assert.equal(saved.autonomous!.previous![0].evidence[0], "Dashboard works");
});
test("a waiver on one export cannot hide a failed check on another", () => {
  const g = goal([rule("Log all exports.", ["forall", "exports", ["fact", "logged"]]), demo, finance]);
  const exports = {
    complete: true,
    items: [
      { demo_only: true, financial: false, logged: false },
      { demo_only: true, financial: true, logged: false },
    ],
  };
  observe(g, [
    { id: "R001", revision: 1, sample: "batch", evidence: "Read log", facts: JSON.stringify({ exports }) },
  ]);
  const result = checks(g.specification!, "R001", true).join("\n");
  assert.match(result, /batch #1.*\n  Exempt/);
  assert.match(result, /batch #2.*\n  Failed/);
});
test("a later loss of authority reopens a clash and invalidates earlier evidence", () => {
  const priority = { ...row("Section 8 overrides Section 3."), kind: "context" };
  const items = [row("# Section 3"), high, row("# Section 8"), low, priority];
  const g = goal(items);
  observe(g, [
    { id: "R004", revision: 1, sample: "size", facts: '{"size":{"value":"8","unit":"MB"}}', evidence: "Measured" },
  ]);
  applyReview(g, [...items.slice(0, 4), { ...priority, condition: "only for reports" }], review);
  assert.equal(active(g)[0].status, "open");
  assert.equal(g.specification!.observations![0].stale, true);
  assert.match(reviewRequest(g, "review R004")!, /CON-0001 v2/);
});
test("a category unit mistake uses the single review retry", async () => {
  const { finalReview } = await import("../src/goals/coverage.ts");
  const item = row("Use production.");
  const g = goal([item]);
  let calls = 0;
  await finalReview(
    g,
    undefined,
    undefined,
    async (extra) => {
      calls++;
      if (calls === 2) assert.match(extra, /empty string/);
      return {
        requirements: [
          {
            ...item,
            groups: [
              {
                role: "when",
                quote: item.quote,
                join: "all",
                terms: [
                  {
                    operator: "is",
                    field: "environment",
                    value: "production",
                    unit: calls === 1 ? "environment" : "",
                  },
                ],
              },
            ],
          },
        ],
        review: { ...review, resolved: ["Removed the invalid unit."] },
      };
    },
    () => {},
  );
  assert.equal(calls, 2);
  assert.equal(g.specification!.review!.readiness!.state, "ready");
});
test("a resolved preference removes only its own question", () => {
  const question = "Which limit?";
  const ask = {
    topic: "limit",
    route: "ask",
    state: "conflicting",
    reason: "Different limits",
    targets: [1, 2],
    question,
    value: "",
    bounds: "",
  } as const;
  const g = goal(
    [
      { ...high, links: [{ relation: "conflicts_with", target: 2 } as Link] },
      { ...low, kind: "preference" },
    ],
    { ...review, questions: [question, "Which account?"], choices: [{ ...ask, targets: [1, 2] }] },
  );
  assert.deepEqual(g.specification!.review!.questions, ["Which account?"]);
});
test("a misordered provisional step stays held while unrelated steps can still run", () => {
  const g = goal([
    high,
    low,
    row("Later", [{ relation: "requires_before", target: 4 }]),
    row("Earlier"),
    row("Welcome"),
  ]);
  const spec = g.specification!,
    targets = [[3], [4], [5], [1, 2]];
  assert.throws(() => mapSteps(spec, targets, 4), /must come before/);
  const held = new Set<number>();
  const stepRules = mapSteps(spec, targets, 4, undefined, held);
  assert.deepEqual([...held], [1]);
  g.autonomous = {
    revisions: [],
    plan: {
      understanding: "Two tasks",
      steps: ["Later", "Earlier", "Welcome", "Export"],
      independentSteps: [1, 3],
      stepRules,
      stepRoots: targets.map((group) => group.map((i) => spec.requirements![i - 1].id)),
      needs: spec.review!.questions,
    },
  };
  assert.deepEqual(independent(g), [3]);
});
test("circular section priorities cannot settle a numerical conflict", () => {
  const items = [
    row("# Section 3"),
    high,
    row("# Section 8"),
    low,
    ...["Section 8 overrides Section 3.", "Section 3 overrides Section 5.", "Section 5 overrides Section 8."].map(
      (t) => ({ ...row(t), kind: "context" }),
    ),
  ];
  assert.equal(active(goal(items))[0].status, "open");
});
test("two independently mapped deliverables may share a parent but not a disputed restriction", () => {
  const items = [
    row("Two answers"),
    row("Policy", [{ relation: "refines", target: 1 }]),
    row("Welcome", [{ relation: "refines", target: 1 }]),
    { ...high, links: [{ relation: "applies_to", target: 2 } as Link] },
    low,
  ];
  const g = goal(items),
    spec = g.specification!,
    targets = [
      [1, 3],
      [2, 4, 5],
    ];
  g.autonomous = {
    revisions: [],
    plan: {
      understanding: "Two answers",
      steps: ["Welcome", "Policy"],
      independentSteps: [1],
      stepRules: mapSteps(spec, targets, 2),
      stepRoots: targets.map((group) => group.map((i) => spec.requirements![i - 1].id)),
      needs: spec.review!.questions,
    },
  };
  assert.deepEqual(independent(g), [1]);
  const other = goal([{ ...items[0], links: [dep(4)] }, ...items.slice(1)]);
  other.autonomous = g.autonomous;
  assert.deepEqual(independent(other), []);
  approve(g, true);
  assert.deepEqual(g.autonomous.plan!.stepRules, [["R001", "R003"]]);
});
