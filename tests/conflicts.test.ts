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
const { approve, approvedDocument, stepDocument, checkPlan } = await import("../src/goals/autonomous.ts");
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
import { safeSteps, resumeReview } from "../src/goals/partial.ts";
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
test("pre-approval conflicts require answers and scheduling excludes dependencies and shared files", () => {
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
      stepRules: mapSteps(spec, targets, steps.length),
      stepRoots: targets.map((group) => group.map((i) => spec.requirements![i - 1].id)),
      schedule: {
        strategy: "solo",
        reason: "One workspace",
        jobs: steps.map((brief, i) => ({ brief, files: [i === 3 ? "0" : String(i)], after: i === 4 ? [4] : [] })),
      },
    },
  };
  assert.deepEqual(safeSteps(g, [1, 2, 3, 4, 5, 6], new Set(["R001", "R002"]), new Set([1])), [2]);
  assert.throws(() => approve(g));
  g.autonomous.plan!.needs = [];
  assert.throws(() => approve(g));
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
test("out of order plans are rejected and dependent steps wait during execution", () => {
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
  targets.splice(0, 2, [4], [3]);
  const stepRules = mapSteps(spec, targets, 4);
  g.autonomous = {
    revisions: [],
    plan: {
      understanding: "Two tasks",
      steps: ["Earlier", "Later", "Welcome", "Export"],
      stepRules,
      stepRoots: targets.map((group) => group.map((i) => spec.requirements![i - 1].id)),
      needs: spec.review!.questions,
    },
  };
  assert.deepEqual(safeSteps(g, [2, 3], new Set(["R004"]), new Set([1])), [3]);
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
      stepRules: mapSteps(spec, targets, 2),
      stepRoots: targets.map((group) => group.map((i) => spec.requirements![i - 1].id)),
      needs: spec.review!.questions,
    },
  };
  assert.deepEqual(safeSteps(g, [1], new Set(["R004", "R005"]), new Set([2])), [1]);
  const other = goal([{ ...items[0], links: [dep(4)] }, ...items.slice(1)]);
  other.autonomous = g.autonomous;
  assert.deepEqual(safeSteps(other, [1], new Set(["R004", "R005"]), new Set([2])), []);
  assert.throws(() => approve(g));
});

import { decide, readySteps, reportConflict, waitForDecision, decisionPrompt } from "../src/goals/execution.ts";
const { plannerResult } = await import("../src/pair/pair.ts");

function approvedGoal() {
  const g = goal([row("Read upload policy"), row("Welcome"), row("Deliver both", [dep(1)])]);
  const steps = ["Read upload policy", "Welcome", "Deliver both"];
  const targets = [[1], [2], [3]];
  g.autonomous = {
    revisions: [],
    plan: {
      understanding: "Chat only",
      steps,
      needs: [],
      stepRoots: [["R001"], ["R002"], ["R003"]],
      stepRules: mapSteps(g.specification!, targets, 3),
    },
  };
  approve(g);
  return g;
}
const question = {
  outcome: "ask" as const,
  explanation: "Which upload limit?",
  authority: "",
  affected: [1],
  requirements: ["R001"],
  independent: [1, 2, 3],
};
const resolution = {
  ...question,
  outcome: "apply" as const,
  authority: "10 MB",
  explanation: "Use the selected limit.",
  independent: [],
};
test("an execution conflict holds its dependents and continues after one approval and a restart", () => {
  const g = approvedGoal(),
    doc = approvedDocument(g);
  reportConflict(g, "Two limits", [1]);
  assert.match(decisionPrompt(g, doc, []), /Two limits/);
  decide(g, doc, [], question);
  assert.deepEqual(readySteps(g), [2]);
  assert.equal(waitForDecision(g), false);
  g.status = "done";
  checkPlan(g, JSON.stringify({ actions: ["", "", ""], evidence: ["invalid", "Welcome checked", "invalid"] }));
  assert.deepEqual(g.autonomous!.evidence, ["", "Welcome checked", ""]);
  assert.ok(waitForDecision(g));
  saveGoal("runtime", g);
  const restored = loadGoal("runtime")!;
  assert.ok(waitForDecision(restored));
  assert.equal(approvedDocument(restored), doc);
  assert.match(reviewRequest(restored, "review R001")!, /Which upload limit/);
  decide(restored, doc, ["How is it going?"], { ...question, outcome: "reply" });
  assert.ok(waitForDecision(restored));
  decide(restored, doc, ["Use 10 MB"], resolution);
  assert.equal(approvedDocument(restored), doc);
  assert.deepEqual(readySteps(restored), [1, 3]);
  assert.match(stepDocument(restored, [1]), /Use 10 MB/);
  assert.equal(restored.autonomous!.approved, g.autonomous!.approved);
  const evidence = JSON.stringify({ evidence: ["10 MB selected", "Welcome checked", "Both delivered"] });
  restored.status = "done";
  checkPlan(restored, evidence);
  assert.equal(restored.status, "continue");
  assert.equal(restored.autonomous!.review, true);
  restored.status = "done";
  checkPlan(restored, evidence);
  assert.equal(restored.status, "done");
});
test("unsupported decisions cannot release work and changed scope needs a revised approval", () => {
  const g = approvedGoal(),
    doc = approvedDocument(g);
  reportConflict(g, "Conflicting limits", [1]);
  assert.throws(() => decide(g, doc, [], resolution), /confirm the source/);
  assert.throws(() => decide(g, doc, [], { ...question, affected: [4] }), /approved steps/);
  assert.ok(g.autonomous!.execution!.finding);
  decide(g, doc, [], question);
  g.status = "done";
  checkCompletion(g);
  assert.equal(g.status, "blocked");
  decide(g, doc, ["Also publish online"], { ...question, outcome: "change" });
  assert.ok(waitForDecision(g));
  g.pair = { backend: "agents", planner: {model:"planner"}, builder: {model:"builder"}, assignment:"old work" };
  resumeReview(g);
  assert.equal(g.pair.backend, "agents");
  assert.equal(g.pair.assignment, undefined);
  assert.equal(g.autonomous!.approved, undefined);
  assert.equal(g.autonomous!.previous![0].execution!.change, "Also publish online");
  assert.throws(() => approvedDocument(g));
});
test("read-only resolution can rely on approved wording and does not request another approval", () => {
  const g = approvedGoal(),
    doc = approvedDocument(g);
  reportConflict(g, "Which delivery medium?", [3]);
  decide(g, doc, [], { ...resolution, authority: "Chat only", explanation: "Use chat.", affected: [3] });
  assert.equal(waitForDecision(g), false);
  assert.equal(approvedDocument(g), doc);
  assert.match(stepDocument(g, [3]), /Use chat/);
});
test("a paired planner cannot dispatch a held step or carry a stale assignment", () => {
  const g = approvedGoal(),
    doc = approvedDocument(g);
  const model = { model: "test", modelReasoningEffort: "medium" as const };
  g.pair = { planner: model, builder: model, assignment: "Earlier assignment", step: 1 };
  reportConflict(g, "Two limits", [1]);
  decide(g, doc, [], question);
  assert.equal(g.pair.assignment, undefined);
  const dispatch = (step: number) =>
    plannerResult(g, JSON.stringify({ decision: "delegate", step, assignment: "Write", summary: "Check" }));
  assert.throws(() => dispatch(1), /waiting/);
  dispatch(2);
  assert.equal(g.pair.step, 2);
});

test("live chat waits for the read-only review without sending an unchecked change to a worker", async () => {
  const { goalTurn } = await import("../src/goals/goal-turn.ts");
  const { writeFileSync } = await import("node:fs");
  const cli = join(home, "live.mjs");
  writeFileSync(
    cli,
    `
 import {createInterface} from "node:readline";
 const send=message=>console.log(JSON.stringify(message));
 for await(const line of createInterface({input:process.stdin})){
   const {id,params}=JSON.parse(line);
   if(id===1)send({id,result:{}});
   if(id===2)send({id,result:{thread:{id:"live"}}});
   if(id===3){
     send({id,result:{turn:{id:"t"}}});
     send({method:"item/started",params:{threadId:"live",item:{type:"agentMessage",text:"Working"}}});
   }
   if(id>=10){
     send({id,result:{}});
     send({method:"item/completed",params:{threadId:"live",item:{type:"agentMessage",text:params.input[0].text}}});
     send({method:"turn/completed",params:{threadId:"live",turn:{status:"completed"}}});
   }
 }
 `,
  );
  const messages: import("../src/goals/goal-turn.ts").Messages = {
    pending: [],
    draft: "",
    chat: [],
    notice: "",
    defer: true,
  };
  const message = "Publish the files online.";
  const turn = await goalTurn(
    cli,
    null,
    {},
    undefined,
    [],
    AbortSignal.timeout(3000),
    messages,
    () => {},
    (_, complete) => {
      if (!complete) {
        messages.pending.push(message);
        messages.send!(message);
      }
    },
  );
  assert.match(turn.response, /checkpoint/);
  assert.ok(!turn.response.includes(message));
  assert.equal(turn.included, 0);
  assert.deepEqual(messages.pending, [message]);
  const g = approvedGoal(),
    doc = approvedDocument(g);
  decide(g, doc, messages.pending, { ...question, outcome: "change" });
  assert.equal(waitForDecision(g), true);
  assert.equal(approvedDocument(g), doc);
});

test("a repeated finding cannot loop and a held step cannot claim work", () => {
  const g = approvedGoal(),
    doc = approvedDocument(g);
  reportConflict(g, "Delivery conflict", [1]);
  decide(g, doc, [], { ...resolution, authority: "Chat only" });
  reportConflict(g, "Delivery conflict", [1]);
  assert.ok(waitForDecision(g));
  checkPlan(g, JSON.stringify({ actions: ["I did everything", "", ""], evidence: ["not allowed", "", ""] }));
  assert.equal(g.autonomous!.actions![0], "");
  assert.equal(g.autonomous!.evidence![0], "");
});
test("an exempt administrator and a non-administrator do not exercise a conditional duty", () => {
  const g = goal([
    rule("Log administrative exports.", ["forall", "exports", ["implies", ["fact", "admin"], ["fact", "logged"]]]),
    demo,
  ]);
  const check = (...items: unknown[]) => {
    observe(g, [
      {
        id: "R001",
        revision: 1,
        sample: "inventory",
        facts: JSON.stringify({ exports: { complete: true, items } }),
        evidence: "Read the audit log.",
      },
    ]);
    return checks(g.specification!, "R001", true).join("\n");
  };
  const exempt = { demo_only: true, admin: true, logged: false };
  assert.match(check(exempt, { admin: false, demo_only: false }), /checks · Unknown[\s\S]*No applicable case/);
  assert.match(check(exempt, { admin: true, demo_only: false, logged: true }), /checks · Confirmed/);
  assert.match(check(exempt, { admin: true, demo_only: false, logged: false }), /checks · Failed/);
});
