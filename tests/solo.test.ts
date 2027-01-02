import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Goal } from "../src/goals/goal.ts";
import type { Capture } from "../src/goals/solo/evidence.ts";

const home = mkdtempSync(join(tmpdir(), "relay-solo-"));
process.env.CODEX_HOME = home;
test.after(() => rmSync(home, { recursive: true, force: true }));
const { approve, documentText, instructions, makePlan, checkPlan } =
  await import("../src/goals/autonomous.ts");
const { loadGoal, saveGoal, checkpoint } = await import("../src/goals/goal.ts");
const { assess, clarify, refreshEvidence } = await import("../src/goals/solo/completion.ts");
const { capture } = await import("../src/goals/solo/evidence.ts");
const { solo } = await import("../src/goals/solo/planning.ts");
const { goalStatus, acceptGoal, statusLines } = await import("../src/goals/status.ts");
const signal = new AbortController().signal;
function proposal(rule: "observe" | "pass" | "conditional" = "pass"): Goal {
  return {
    soloVersion: "6k",
    objective: "Check release",
    references: [],
    status: "paused",
    step: 0,
    autonomous: {
      revisions: [],
      plan: {
        understanding: "Check",
        steps: ["Check release"],
        needs: [],
        purposes: [rule === "observe" ? "diagnostic" : "required_success"],
        criteria: [{ rule, result: "20 tests" }],
      },
    },
  };
}
function work() {
  return {
    status: "done",
    current: "Checked release",
    verified: "20 tests passed",
    remaining: "",
    decisions: "",
    next: "Ready",
    missing: "",
    actions: ["Ran tests"],
    outcomes: ["passed"],
    evidence: ["20 passed"],
    blocker: "none",
    limitations: [] as string[],
    remaining_required: [] as number[],
    checks: [
      {
        id: 1,
        expected: "20",
        observed: "20",
        comparison: "exact",
        covered: true,
        applicability: "applies",
        basis: "",
        shared_check: "",
        absent_files: [],
        files: [] as string[],
        rechecked: true,
        outcome: "passed",
        evidence: "20 tests passed",
      },
    ],
  };
}
async function run(g: Goal, m = work(), read?: Capture) {
  if (!g.autonomous!.approved) approve(g);
  const response = JSON.stringify(m);
  const next = checkpoint(g, response);
  await assess(next, response, signal, read);
  return next;
}

test("only explicit new Solo uses criteria, legacy approvals and shared modes stay independent", async () => {
  const g = proposal();
  for (const key of ["pair", "adaptive", "delegate"]) assert.equal(solo({ ...g, [key]: {} }), false);
  const old = { ...g, soloVersion: undefined };
  assert.ok(!documentText(old).includes("Completion criteria"));
  assert.match(documentText(g), /Completion criteria/);
  const plan = await makePlan(
    {
      id: null,
      async runStreamed(input: any, options: any) {
        assert.match(input[0].text, /Read-only planning/);
        assert.ok(options.outputSchema.required.includes("criteria"));
        return {
          events: (async function* () {
            yield {
              type: "item.completed",
              item: { type: "agent_message", id: "a", text: JSON.stringify(g.autonomous!.plan) },
            } as const;
          })(),
        };
      },
    },
    g,
    "Workspace",
  );
  assert.deepEqual(plan, g.autonomous!.plan);
  approve(g);
  saveGoal("solo", g);
  const resumed = loadGoal("solo")!;
  assert.ok(solo(resumed));
  assert.match(instructions(resumed), /20 tests/);
  assert.throws(() => checkPlan(resumed, "{}"));
  resumed.autonomous!.plan!.criteria![0].rule = "observe";
  assert.throws(() => instructions(resumed), /changed/);
});

test("one execution completes with positive evidence and optional limitations", async () => {
  const m = work();
  m.remaining = "No required work remains.";
  m.limitations = ["Optional visual check omitted"];
  const g = await run(proposal(), m);
  assert.equal(g.status, "done");
  assert.equal(g.autonomous?.review, false);
  assert.match(statusLines(g).join(" "), /Optional visual/);
});

test("negative investigation completes, failed mandatory result and false equality cannot", async () => {
  const m = work();
  m.checks[0].observed = "17";
  m.verified = "3 tests failed";
  m.checks[0].outcome = "failed";
  m.checks[0].evidence = m.evidence[0] = m.verified;
  const report = await run(proposal("observe"), m);
  assert.equal(report.status, "done");
  assert.equal(goalStatus(report).verification, "Passed");
  assert.equal((await run(proposal(), m)).status, "continue");
  m.checks[0].outcome = "passed";
  const bad = await run(proposal(), m);
  assert.ok(bad.solo?.clarify);
  clarify(bad, JSON.stringify({ decision: "done", reason: "Trust me" }));
  assert.equal(bad.status, "paused");
  assert.throws(() => acceptGoal(bad));
});

test("clarification can reconcile a valid record but cannot invent evidence", async () => {
  const m = work();
  m.status = "continue";
  const g = await run(proposal(), m);
  assert.ok(g.solo?.clarify);
  clarify(g, JSON.stringify({ decision: "done", reason: "Already checked" }));
  assert.equal(g.status, "done");
  m.outcomes = ["pending"];
  m.checks[0].outcome = "pending";
  m.remaining_required = [1];
  const pending = await run(proposal(), m);
  assert.equal(pending.status, "continue");
  assert.ok(!pending.solo?.clarify);
});
test("conditional exemption requires evidence of absence", async () => {
  const m = work(),
    c = m.checks[0];
  c.outcome = "not_applicable";
  c.applicability = "absent";
  assert.notEqual((await run(proposal("conditional"), m)).status, "done");
  c.basis = "No optional package in manifest";
  assert.equal((await run(proposal("conditional"), m)).status, "done");
  assert.notEqual((await run(proposal(), m)).status, "done");
  c.applicability = "unknown";
  assert.notEqual((await run(proposal("conditional"), m)).status, "done");
});
test("invalid IDs, missing checks and unlinked duplicate evidence fail closed", async () => {
  const m = work();
  await assert.rejects(run(proposal(), { ...m, checks: [] }));
  await assert.rejects(run(proposal(), { ...m, remaining_required: [2] }));
  const g = proposal();
  g.autonomous!.plan!.criteria!.push({ rule: "pass", result: "20 records" });
  m.checks.push({ ...m.checks[0] });
  await assert.rejects(run(g, m));
  m.checks[1].id = 2;
  m.checks[1].shared_check = "trial";
  assert.notEqual((await run(g, m)).status, "done");
  m.checks[0].shared_check = "trial";
  assert.equal((await run(g, m)).status, "done");
});

test("confirmation required before accepting a verification-only blocker", async () => {
  const m = work();
  m.status = "blocked";
  m.missing = "Browser denied";
  m.blocker = "restricted";
  m.remaining_required = [1];
  m.outcomes = ["blocked"];
  Object.assign(m.checks[0], {
    outcome: "blocked",
    covered: false,
    observed: "",
    evidence: "Browser denied",
  });
  const first = await run(proposal(), m);
  assert.equal(first.status, "continue");
  const second = await run(first, m);
  assert.equal(second.status, "blocked");
  assert.equal(acceptGoal(second).status, "accepted");
  assert.throws(() => acceptGoal({ ...second, pending: ["Correction"] }));
  for (const kind of ["work", "failed"]) {
    if (kind === "work") m.blocker = "work";
    else {
      m.blocker = "verification";
      m.checks[0].outcome = "failed";
    }
    const blocked = await run(await run(proposal(), m), m);
    assert.equal(blocked.status, "blocked");
    assert.throws(() => acceptGoal(blocked));
  }
});
test("changes, deletion and dropped dependencies disallow stale success", async () => {
  const m = work();
  m.checks[0].files = ["nested/a"];
  const g = await run(proposal(), m, async () => ({ "nested/a": "a" }));
  saveGoal("restore", g);
  const resumed = loadGoal("restore")!;
  await refreshEvidence(resumed, signal, async () => ({ "nested/a": "b" }));
  assert.deepEqual(resumed.solo!.stale, [1]);
  m.checks[0].files = [];
  m.checks[0].rechecked = false;
  const stale = await run(resumed, m, async () => ({ "nested/a": "b" }));
  assert.notEqual(stale.status, "done");
  assert.notEqual((await run(stale, m, async () => ({ "nested/a": "b" }))).status, "done");
  m.checks[0].rechecked = true;
  assert.notEqual((await run(stale, m, async () => ({}))).status, "done");
  assert.equal((await run(stale, m, async () => ({ "nested/a": "b" }))).status, "done");
});

test("sandboxed evidence reader handles nested files and rejects escapes, links and missing files", async () => {
  const cwd = process.cwd();
  mkdirSync(join(home, "project", "nested"), { recursive: true });
  process.chdir(join(home, "project"));
  try {
    writeFileSync("nested/file", "one");
    symlinkSync("nested/file", "link");
    symlinkSync("nested", "dir");
    for (const file of ["../file", "/tmp/file", "nested/../file", ".git/config", "a\\b"])
      await assert.rejects(capture([file], signal));
    const a = await capture(["nested/file", "link", "dir/file", "missing"], signal);
    assert.deepEqual(Object.keys(a), ["nested/file", "missing"]);
    assert.equal(a.missing, "absent");
    writeFileSync("nested/file", "two");
    assert.notEqual((await capture(["nested/file"], signal))["nested/file"], a["nested/file"]);
  } finally {
    process.chdir(cwd);
  }
});

test("bundled Codex accepts a tool-free, ephemeral read-only clarification without a model request", async () => {
  const { connection } = await import("../src/codex/sessions.ts");
  const { fileURLToPath } = await import("node:url");
  const { clarificationSettings } = await import("../src/goals/goal-turn.ts");
  const cli = fileURLToPath(import.meta.resolve("@openai/codex/bin/codex.js"));
  assert.deepEqual(clarificationSettings.dynamicTools, []);
  assert.deepEqual(clarificationSettings.environments, []);
  assert.equal(clarificationSettings.isolatedDynamicTools, true);
  for await (const { id, result, send } of connection(cli, "goal", true, home, AbortSignal.timeout(10000))) {
    if (id === 1)
      send("thread/start", 2, {
        cwd: home,
        sandbox: "read-only",
        approvalPolicy: "never",
        ...clarificationSettings,
      });
    if (id === 2) {
      assert.equal(result.sandbox.type, "readOnly");
      assert.equal(result.sandbox.networkAccess, false);
      assert.equal(result.approvalPolicy, "never");
      assert.equal(result.thread.ephemeral, true);
      return;
    }
  }
  assert.fail("Missing sandbox confirmation");
});

test("only explicit verified absence satisfies a deletion criterion", async () => {
  const g = proposal();
  g.autonomous!.plan!.criteria![0].result = "Remove temporary export";
  const m = work();
  Object.assign(m.checks[0], {
    files: ["file"],
    expected: "absent",
    observed: "absent",
    evidence: "Removed temporary export",
  });
  assert.notEqual((await run(g, m, async () => ({ file: "absent" }))).status, "done");
  Object.assign(m.checks[0], { absent_files: ["file"] });
  assert.equal((await run(g, m, async () => ({ file: "absent" }))).status, "done");
  assert.notEqual((await run(g, m, async () => ({}))).status, "done");
  assert.notEqual((await run(g, m, async () => ({ file: "present" }))).status, "done");
});

test("relabeling a failed criterion as restricted cannot make it acceptable", async () => {
  const m = work();
  m.status = "blocked";
  m.missing = "Tests failed";
  m.blocker = "work";
  m.remaining_required = [1];
  m.outcomes = ["failed"];
  m.checks[0].outcome = "failed";
  const failed = await run(proposal(), m);
  m.blocker = "restricted";
  m.outcomes = ["blocked"];
  Object.assign(m.checks[0], { covered: false, outcome: "blocked" });
  const blocked = await run(await run(failed, m), m);
  assert.throws(() => acceptGoal(blocked));
  assert.equal(goalStatus(blocked).verification, "Failed");
  assert.equal((await run(blocked)).status, "done");
});

test("Solo execution uses current access and reviewer, clarification cannot inherit them", async () => {
  const { goalTurn } = await import("../src/goals/goal-turn.ts");
  const { soloWorkSchema } = await import("../src/goals/autonomous.ts");
  const { clarificationSchema } = await import("../src/goals/solo/execution.ts");
  const cli = join(home, "protocol.mjs");
  writeFileSync(
    cli,
    `
    import {createInterface} from "node:readline";
    const send=o=>console.log(JSON.stringify(o));let settings;
    for await(const line of createInterface({input:process.stdin})) {
      const {id,method,params}=JSON.parse(line);
      if(method==="initialize")send({id,result:{}});
      if(method==="thread/start" || method==="thread/resume") {
        settings=params;
        send({id,result:{...params,thread:{id:"t",ephemeral:params.ephemeral},
          sandbox:{type:params.sandbox==="read-only"?"readOnly":"workspaceWrite",networkAccess:false}}});
      }
      if(method==="turn/start"){
        send({id,result:{turn:{id:"a"}}});
        send({method:"item/completed",params:{threadId:"t",item:{type:"agentMessage",id:"a",text:JSON.stringify(settings)}}});
        send({method:"turn/completed",params:{threadId:"t",turn:{status:"completed"}}});
      }
    }`,
  );
  for (const [sandboxMode, reviewer] of [
    ["read-only"],
    ["workspace-write"],
    ["danger-full-access"],
    ["workspace-write", "user"],
    ["workspace-write", "auto_review"],
  ] as const) {
    for (const clarify of [false, true]) {
      const review = reviewer
        ? { role: "Goal", reviewer, ask: async () => "decline" as const, record: () => {} }
        : undefined;
      const result = await goalTurn(
        cli,
        clarify ? null : "t",
        { sandboxMode: clarify ? "read-only" : sandboxMode },
        undefined,
        [],
        signal,
        { pending: [], draft: "", chat: [], notice: "", review },
        () => {},
        () => {},
        clarify ? clarificationSchema : soloWorkSchema,
        clarify ? "clarify" : undefined,
      );
      const opts = JSON.parse(result.response);
      assert.equal(opts.sandbox, clarify ? "read-only" : sandboxMode);
      assert.equal(opts.approvalPolicy, reviewer && !clarify ? "on-request" : "never");
      assert.equal(opts.approvalsReviewer, clarify ? undefined : reviewer);
      if (clarify) {
        assert.equal(opts.ephemeral, true);
        assert.deepEqual(opts.environments, []);
        assert.deepEqual(opts.dynamicTools, []);
      }
    }
  }
});
