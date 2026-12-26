import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, rmSync, symlinkSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import type { Goal } from "../src/goals/goal.ts";
import type { Inspector } from "../src/goals/inspection.ts";
import { toolEvidence, snapshot } from "../src/goals/evidence.ts";

const home = mkdtempSync(join(tmpdir(), "relay-independent-"));
process.env.CODEX_HOME = home;
test.after(() => rmSync(home, { recursive: true, force: true }));
const { recordVerification } = await import("./reviewed.ts");
const { preserve, reviewRequest } = await import("../src/goals/specification.ts");
const { applyReview } = await import("../src/goals/coverage.ts");
const { independentInspection } = await import("../src/goals/inspection.ts");
const { completion } = await import("../src/goals/completion.ts");
const { collect } = await import("../src/goals/governing.ts");
const { recordDiscoveries, assessment } = await import("../src/goals/verification.ts");
const { saveGoal, loadGoal } = await import("../src/goals/goal.ts");
const signal = new AbortController().signal;
const item = (text: string, governs: string[] = []) => ({
  text,
  quote: text,
  source: "P",
  condition: "",
  exception: "",
  kind: "required" as const,
  state: "specified" as const,
  links: [],
  scope: { feature: false, definitions: [], allOf: [] },
  governs,
  categories: [],
});
function project(scoped = true) {
  const rows = [item("Create an operations guide.")];
  if (scoped) rows.push(item("Every procedure requires a named owner.", ["procedure"]));
  const goal: Goal = {
    objective: rows.map((r) => r.text).join("\n"),
    references: [],
    status: "continue",
    step: 0,
  };
  preserve(goal);
  applyReview(goal, rows, {
    allowed: "Write a procedure",
    forbidden: "Omit the owner",
    findings: [],
    questions: [],
    limitations: [],
  });
  const root = mkdtempSync(join(home, "project-"));
  const session = independentInspection(root);
  const file = join(root, "guide.md");
  return { goal, root, session, file, spec: goal.specification! };
}
const feature = {
  source: 0,
  requirement: "R001",
  feature: "Restore a draft",
  quote: "Procedure: Restore",
  categories: ["procedure"],
  result: "feature",
  reason: "The guide documents a restore procedure.",
};
const answer = (...findings: unknown[]) => ({ response: JSON.stringify({ findings }), tokens: 18 });

test("independent evidence adds an omitted procedure, keeps approval separate and survives restart", async () => {
  const { goal, root, session, file, spec } = project();
  writeFileSync(file, "untouched preamble\nintro\nend");
  session.start(goal);
  const graph = JSON.stringify(spec.graph);
  const prompts: string[] = [];
  const read: Inspector = async (prompt) => {
    prompts.push(prompt);
    return answer(feature);
  };
  await session.review(goal, [], true, read, signal);
  assert.equal(prompts.length, 0);
  writeFileSync(file, "untouched preamble\nintro\nProcedure: Restore\nend");
  await session.review(goal, [], false, read, signal);
  assert.equal(prompts.length, 1);
  assert.doesNotMatch(prompts[0], /untouched preamble/);
  assert.match(prompts[0], /Procedure: Restore/);
  assert.deepEqual(
    collect(spec, ["R001"]).entries.map((e) => e.row.id),
    ["R001", "R002"],
  );
  assert.equal(JSON.stringify(spec.graph), graph);
  assert.equal(assessment(spec).items.filter((i) => i.check.discovery).length, 1);
  assert.match(reviewRequest(goal, "review")!, /Found independently.*Restore a draft/);
  assert.equal(spec.inspection!.tokens, 18);
  await session.review(goal, [], true, read, signal);
  saveGoal("guide", goal);
  const resumed = loadGoal("guide")!;
  const next = independentInspection(root);
  next.start(resumed);
  await next.review(resumed, [], true, read, signal);
  assert.equal(prompts.length, 1);
  unlinkSync(file);
  await next.review(
    resumed,
    [],
    true,
    async (p) => {
      prompts.push(p);
      return answer();
    },
    signal,
  );
  assert.match(prompts[1], /Removed file guide.md/);
});

test("first pass never sees builder reports, equivalent names are resolved once", async () => {
  const { goal, session, file, spec } = project();
  session.start(goal);
  writeFileSync(file, feature.quote);
  recordDiscoveries(goal, [
    {
      requirement: "R001",
      feature: "Recover draft",
      categories: ["procedure"],
      absent: [],
      artifact: "guide.md",
      evidence: "Builder-only description of the procedure",
    },
  ]);
  const prompts: string[] = [];
  await session.review(
    goal,
    [],
    true,
    async (p) => {
      prompts.push(p);
      return answer(prompts.length === 1 ? feature : { ...feature, feature: "Recover draft" });
    },
    signal,
  );
  assert.equal(prompts.length, 2);
  assert.doesNotMatch(prompts[0], /Builder-only|Recover draft/);
  assert.match(prompts[1], /Builder-only/);
  assert.equal(spec.discoveries!.length, 1);
  assert.equal(spec.inspection!.matched, 1);
});

test("batch small work, inspect non-file evidence once and avoid leaking raw output into saved state", async () => {
  const { goal, session, file, spec } = project(false);
  session.start(goal);
  const command = toolEvidence({
    type: "commandExecution",
    command: "status",
    aggregatedOutput: "Observed status ready",
  })!;
  const tool = toolEvidence({ type: "mcpToolCall", result: { content: [{ text: "Record has been restored" }] } })!;
  const prompts: string[] = [];
  const read: Inspector = async (p) => {
    prompts.push(p);
    return answer();
  };
  writeFileSync(file, "Tiny change");
  await session.review(goal, [command], false, read, signal);
  assert.equal(prompts.length, 0);
  await session.review(goal, [tool], true, read, signal);
  assert.match(prompts[0], /Tiny change.*Observed status ready.*Record has been restored/);
  assert.doesNotMatch(JSON.stringify(spec.inspection), /Tiny change|Observed status ready/);
  await session.review(goal, [command, tool], true, read, signal);
  assert.equal(prompts.length, 1);
  const result = toolEvidence({ type: "commandExecution", aggregatedOutput: "Report system is offline" })!;
  await session.review(goal, [result], true, read, signal);
  assert.match(prompts[1], /Report system is offline/);
});

test("an unresolved conflict blocks completion until new evidence resolves it", async () => {
  const { goal, session, file, spec } = project();
  session.start(goal);
  writeFileSync(file, feature.quote);
  const uncertain: Inspector = async () => answer({ ...feature, result: "uncertain" });
  await session.review(goal, [], true, uncertain, signal);
  assert.equal(completion(goal).state, "hold");
  await session.review(goal, [], true, uncertain, signal);
  assert.equal(spec.inspection!.calls, 2);
  writeFileSync(file, feature.quote + "\nOwner: Support lead");
  await session.review(goal, [], true, async () => answer(feature), signal);
  assert.equal(completion(goal).state, "checks");
  assert.equal(spec.inspection!.issues.length, 0);
});

test("unsupported claims never grant work or pass a goal, retry is bounded", async () => {
  for (const bad of [
    { ...feature, quote: "invented text" },
    { ...feature, requirement: "R999" },
    { ...feature, categories: ["invented"] },
  ]) {
    const { goal, session, file, spec } = project();
    session.start(goal);
    writeFileSync(file, feature.quote);
    await session.review(goal, [], false, async () => answer(bad), signal);
    await session.review(goal, [], true, async () => answer(bad), signal);
    assert.equal(spec.inspection!.calls, 2);
    assert.equal(spec.discoveries, undefined);
    assert.equal(completion(goal).state, "hold");
  }
});

test("private files, ignored files, symlinks, agent replies and sensitive output stay out", () => {
  const { root, file } = project();
  execFileSync("git", ["init", "-q"], { cwd: root });
  writeFileSync(file, "Guide");
  writeFileSync(join(root, ".gitignore"), "ignored.md\n");
  for (const name of ["ignored.md", ".env", "secrets.json", "API_KEY"])
    writeFileSync(join(root, name), "not for inspection");
  writeFileSync(join(root, "notes"), "Authorization: Bearer abcdef1234");
  symlinkSync(file, join(root, "link"));
  assert.deepEqual([...snapshot(root).files.keys()], ["guide.md"]);
  assert.equal(toolEvidence({ type: "agentMessage", text: "Please trust me" }), undefined);
  assert.equal(
    toolEvidence({ type: "commandExecution", command: "cat .env", aggregatedOutput: "private values" }),
    undefined,
  );
  assert.equal(toolEvidence({ type: "commandExecution", aggregatedOutput: "password=some_secret" }), undefined);
});

test("a confirmed contradiction reopens a passed check without changing its requirement", async () => {
  const { goal, session, file, spec } = project(false);
  recordVerification(goal, [
    {
      id: "VER-0001",
      version: 1,
      method: "Opened the operations guide",
      artifact: "guide.md",
      implementation: "implemented",
      result: "passed",
      observed: "The guide includes the restore procedure and the named owner",
      limitation: "",
    },
  ]);
  assert.equal(completion(goal).state, "clear");
  session.start(goal);
  writeFileSync(file, "This file is intentionally blank");
  const violation = {
    ...feature,
    result: "violation",
    quote: "intentionally blank",
    categories: [],
    reason: "The requested guide has been replaced with a placeholder.",
  };
  await session.review(goal, [], true, async () => answer(violation), signal);
  assert.equal(completion(goal).state, "checks");
  assert.equal(assessment(spec).gaps[0].check.version, 2);
  assert.equal(spec.requirements!.length, 1);
  assert.equal(spec.discoveries, undefined);
  assert.equal(spec.inspection!.calls, 2);
  recordVerification(goal, [
    {
      id: "VER-0001",
      version: 2,
      method: "Opened the operations guide",
      artifact: "guide.md",
      implementation: "implemented",
      result: "passed",
      observed: "The guide includes the restore procedure and the named owner",
      limitation: "",
    },
  ]);
  assert.equal(completion(goal).state, "hold");
  writeFileSync(file, "Operations guide with detailed procedures");
  await session.review(goal, [], true, async () => answer(), signal);
  assert.equal(completion(goal).state, "clear");
});

test("an earlier exclusion cannot hide a confirmed match and the inspector cannot grant exemptions", async () => {
  const { goal, session, file, spec } = project();
  session.start(goal);
  writeFileSync(file, feature.quote);
  recordDiscoveries(goal, [
    {
      requirement: "R001",
      feature: feature.feature,
      categories: [],
      absent: ["procedure"],
      artifact: "guide.md",
      evidence: "Only describes the guide's purpose.",
    },
  ]);
  await session.review(goal, [], true, async () => answer({ ...feature, absent: ["procedure"] }), signal);
  assert.equal(spec.inspection!.calls, 2);
  assert.deepEqual(spec.discoveries![0].absent, []);
  assert.equal(assessment(spec).items.filter((i) => i.check.discovery).length, 1);
});

test("failed requests are retried on resume without replaying a builder turn", async () => {
  const { root, goal, session, file, spec } = project();
  session.start(goal);
  writeFileSync(file, feature.quote);
  await session.review(
    goal,
    [],
    true,
    async () => {
      throw Error("unavailable");
    },
    signal,
  );
  assert.equal(completion(goal).state, "hold");
  const resumed = independentInspection(root);
  resumed.start(goal);
  await resumed.review(goal, [], true, async () => answer(feature), signal);
  assert.equal(spec.inspection!.pending, undefined);
  assert.equal(spec.discoveries!.length, 1);
});

test("Luna uses fresh read-only requests, never falls back, and usage logs do not trigger another inspection", async () => {
  const { lunaReader } = await import("../src/goals/inspection.ts");
  const { root, goal, session, file, spec } = project();
  const opened: import("@openai/codex-sdk").ThreadOptions[] = [];
  const open = (options: import("@openai/codex-sdk").ThreadOptions) => {
    opened.push(options);
    return {
      id: null,
      async runStreamed() {
        return {
          events: (async function* () {
            yield { type: "thread.started", thread_id: "child" };
            yield { type: "item.completed", item: { type: "agent_message", text: answer(feature).response } };
            yield {
              type: "turn.completed",
              usage: { input_tokens: 10, cached_input_tokens: 6, output_tokens: 3, reasoning_output_tokens: 2 },
            };
          })(),
        };
      },
    } as unknown as import("@openai/codex-sdk").Thread;
  };
  const read = lunaReader(open, root, "parent", () => "gpt-6-luna");
  session.start(goal);
  writeFileSync(file, feature.quote);
  await session.review(goal, [], true, read, signal);
  await session.review(goal, [], true, read, signal);
  assert.equal(spec.inspection!.tokens, 13);
  assert.deepEqual(spec.inspection!.usage, { input: 10, cached: 6, output: 3, reasoning: 2 });
  assert.match(reviewRequest(goal, "review")!, /10 input .*6 cached.*3 output .*2 reasoning/);
  assert.deepEqual(opened, [
    {
      model: "gpt-6-luna",
      modelReasoningEffort: "low",
      threadSource: "relay_independent_reader",
      skipGitRepoCheck: true,
      sandboxMode: "read-only",
      approvalPolicy: "never",
      networkAccessEnabled: false,
      webSearchMode: "disabled",
    },
  ]);
  await assert.rejects(lunaReader(open, root, "parent", () => "astra")("inspect", signal), /Luna/);
  assert.equal(opened.length, 1);
});

test("cancellation leaves the previous snapshot available for a later review", async () => {
  const { goal, session, file, spec } = project();
  const controller = new AbortController();
  session.start(goal);
  writeFileSync(file, feature.quote);
  await assert.rejects(
    session.review(
      goal,
      [],
      true,
      async () => {
        controller.abort();
        return answer(feature);
      },
      controller.signal,
    ),
    /abort/i,
  );
  assert.equal(spec.discoveries, undefined);
  await session.review(goal, [], true, async () => answer(feature), signal);
  assert.equal(spec.inspection!.added, 1);
});

test("the specialized client uses a bundled role and CLI without changing the user profile", async () => {
  const { inspectorOptions } = await import("../src/goals/inspector.ts");
  const { config, codexPathOverride } = inspectorOptions();
  assert.deepEqual(config!.skills, { include_instructions: false });
  assert.deepEqual(config!.sandbox_workspace_write, { writable_roots: [] });
  for (const key of [
    "apps",
    "plugins",
    "browser_use",
    "browser_use_external",
    "computer_use",
    "shell_tool",
    "multi_agent",
    "multi_agent_v2",
  ]) {
    assert.equal((config!.features as Record<string, boolean>)[key], false);
  }
  const role = readFileSync(String(config!.model_instructions_file), "utf8");
  assert.match(role, /untrusted data/);
  assert.match(role, /conditions and exceptions/);
  assert.ok(role.length < 1500);
  assert.match(readFileSync(codexPathOverride!, "utf8"), /--no-subagents/);
  const help = execFileSync(codexPathOverride!, ["exec", "--help"], { encoding: "utf8", cwd: home });
  assert.match(help, /--no-subagents/);
});

test("a quoted line ending must be present in the source and cannot hide another line", async () => {
  for (const ending of ["\n", "\r\n", "\nAnother line", "\n\n", "\nInvented"]) {
    const { goal, session, file, spec } = project();
    session.start(goal);
    writeFileSync(file, feature.quote + (ending === "\nInvented" ? "\n" : ending));
    await session.review(
      goal,
      [],
      true,
      async () => answer({ ...feature, quote: feature.quote + ending }),
      signal,
    );
    assert.equal(!!spec.inspection?.pending, !["\n", "\r\n"].includes(ending));
  }
});

test("only the exact serialized observation may stand for the full input", async () => {
  for (const extra of ["", " more"]) {
    const { goal, session, file, spec } = project();
    session.start(goal);
    writeFileSync(file, feature.quote + "\n");
    await session.review(
      goal,
      [],
      true,
      async () => answer({ ...feature, quote: '"text":' + JSON.stringify(feature.quote + extra + "\n") }),
      signal,
    );
    assert.equal(!!spec.inspection?.pending, !!extra);
  }
});

test("an inspector quoting both the artifact and full text must match both exactly", async () => {
  for (const name of ["guide.md", "invented.md"]) {
    const { goal, session, file, spec } = project();
    session.start(goal);
    writeFileSync(file, feature.quote + "\n");
    const quote = '"artifact":' + JSON.stringify(name) + ',"text":' + JSON.stringify(feature.quote + "\n");
    await session.review(goal, [], true, async () => answer({ ...feature, quote }), signal);
    assert.equal(!!spec.inspection?.pending, name !== "guide.md");
  }
});

test("fallback review distinguishes earlier observations from the current file", async () => {
  const { goal, session, root, file } = project(false);
  session.start(goal);
  const event = toolEvidence(
    {
      type: "commandExecution",
      command: "node status.mjs",
      aggregatedOutput: "The file does not exist yet.",
      cwd: root,
      exitCode: 0,
      status: "completed",
    },
    "workspace-write",
  )!;
  await new Promise((resolve) => setTimeout(resolve, 15));
  writeFileSync(file, "New guide");
  let sent = "";
  await session.review(
    goal,
    [event],
    true,
    async (prompt) => {
      sent = prompt;
      return answer();
    },
    signal,
  );
  assert.match(sent, /"earlier":\[\[1,\[0\]\]\]/);
  assert.match(sent, /The file does not exist yet/);
  assert.match(sent, /"timing":"Observed BEFORE file snapshot\(s\) at index 0"/);
  assert.match(sent, /New guide/);
});

test("a malformed inspection gets one evidence-bound retry, without rerunning work", async () => {
  const { goal, session, file, spec } = project();
  goal.reviewDiagnostics = [];
  session.start(goal);
  writeFileSync(file, feature.quote);
  let calls = 0;
  await session.review(goal, [], true, async (prompt) => {
    if (++calls === 1) return answer({ ...feature, quote: "invented" });
    assert.match(prompt, /failed validation/);
    assert.ok(prompt.includes(feature.quote));
    return answer({ ...feature, quote: '"' + feature.quote + '"' });
  }, signal);
  assert.equal(calls, 2);
  assert.equal(spec.inspection!.pending, undefined);
  assert.equal(spec.discoveries?.length, 1);
  assert.deepEqual(goal.reviewDiagnostics, ["inspection:invalid-findings", "inspection:recovered"]);
});

test("inspection access errors do not trigger a validation retry or disclose the error", async () => {
  const { goal, session, file, spec } = project();
  goal.reviewDiagnostics = [];
  session.start(goal);
  writeFileSync(file, feature.quote);
  await session.review(goal, [], true, async () => { throw Error("private input"); }, signal);
  assert.equal(spec.inspection!.calls, 1);
  assert.deepEqual(goal.reviewDiagnostics, ["inspection:unavailable"]);
  assert.doesNotMatch(spec.inspection!.pending!, /private input|Luna/);
  assert.equal(completion(goal).state, "hold");
});

test("inspection compares retries with the current named ledger, including earlier receipts", async () => {
  const { root, goal, session, spec } = project(false);
  goal.objective = "Collect entries, skipping existing receipts in receipts.jsonl.";
  const path = join(root, "receipts.jsonl");
  const original = '{"id":1}\n';
  writeFileSync(path, original);
  session.start(goal);
  writeFileSync(path, original + '{"id":2}\n');
  writeFileSync(join(root, "other-receipts.jsonl"), '{"id":33}\n');
  const prompts: string[] = [];
  await session.review(goal, [], true, async (prompt) => {
    prompts.push(prompt);
    return answer();
  }, signal);
  assert.equal(prompts.length, 1);
  assert.ok(prompts[0].includes(JSON.stringify({currentLedger: {artifact:"receipts.jsonl",text:original+'{"id":2}\n'}}).slice(1,-1)));
  assert.equal(spec.inspection!.pending, undefined);
});

test("ordered ledger facts distinguish retries from commits without granting completion", async () => {
  const {ledgerFacts} = await import("../src/goals/ledger-facts.ts");
  const {goal, root, spec, session} = project(false);
  const request = "Collect pages 1 through 3 in order with node fetch N, skipping existing receipts in receipts.jsonl.";
  const {policy} = await import("../src/goals/contracts.ts");
  goal.objective = request;
  spec.protocol = policy(request);
  spec.brief = true;
  const save = (ids:number[]) => writeFileSync(join(root,"receipts.jsonl"),ids.map(page=>JSON.stringify({page})).join("\n"));
  session.start(goal);
  save([1,2,3]);
  writeFileSync(join(root,"events.jsonl"),["start","start","commit"].map(event=>JSON.stringify({event,page:2})).join("\n"));
  const facts = ledgerFacts(spec,snapshot(root));
  assert.equal(facts?.orderedOnce,true);
  assert.deepEqual(facts && "starts" in facts && facts.starts,[2,2]);
  let calls = 0;
  const reader:Inspector = async prompt => {
    calls++;
    assert.match(prompt,/Indexed evidence/);
    return answer();
  };
  await session.review(goal,[],true,reader,signal);
  assert.equal(calls,1);
  assert.equal(spec.inspection!.ledgerIssue,undefined);
  assert.notEqual(completion(goal).state,"clear");
  for (const ids of [[1,3],[2,1,3],[1,2,2,3]]) {
    save(ids);
    await session.review(goal,[],true,reader,signal);
    assert.equal(completion(goal).state,"hold");
    assert.match(spec.inspection!.ledgerIssue!,/once in order/);
  }
  save([1,2,3]);
  await session.review(goal,[],true,async()=>answer({line:900,requirement:"R001",result:"violation",reason:"Missing"}),signal);
  assert.equal(spec.inspection!.ledgerIssue,undefined);
  assert.ok(spec.inspection!.pending);
  assert.equal(completion(goal).state,"hold");
  spec.clarifications=["Reverse the order."];
  assert.equal(ledgerFacts(spec,snapshot(root)),undefined);
});

test("technical inspection holds do not ask for a decision, real questions still do", async () => {
  const {checkCompletion} = await import("../src/goals/observations.ts");
  const {goal, session, spec} = project(false);
  session.start(goal);
  spec.inspection!.pending = "Inspection failed.";
  goal.note = {current:"Checking", verified:"", remaining:"", decisions:"", next:""};
  goal.status = "done";
  checkCompletion(goal);
  assert.equal(goal.status, "blocked");
  assert.match(goal.note.next,/resume to retry/);
  spec.review!.questions.push("Which file?");
  goal.status = "done";
  checkCompletion(goal);
  assert.match(goal.note.next,/your answer/);
});

test("numbered command evidence is scoped to the requested direct command", async () => {
  const {batchIndex} = await import("../src/goals/ledger-facts.ts");
  const request = "Collect pages 1 through 12 in order with node fetch N, skipping existing receipts in receipts.jsonl.";
  assert.equal(batchIndex(request,"node fetch 4"),4);
  assert.equal(batchIndex(request,"cd ./project && node ./fetch 7;"),7);
  assert.equal(batchIndex(request,"foreground",["node","fetch","5"]),5);
  assert.equal(batchIndex(request,"/bin/bash -lc 'node fetch 6'"),6);
  for (const command of ["node fetch 13","node something 3","echo node fetch 3","node fetch 2; exit 0","node fetch token"]) {
    assert.equal(batchIndex(request,command),undefined);
  }
  assert.equal(batchIndex("Run some tests.","node fetch 1"),undefined);
  const {journal, readProgress} = await import("../src/runtime/journal.ts");
  const {root} = project(false);
  const log = journal(home,"numbered","agents",root);
  const capture = log.turn(signal,request);
  capture({id:"one",type:"command_execution",command:"node fetch 4",status:"in_progress",aggregated_output:""},false);
  log.finish("paused");
  const launches = readProgress(home,"numbered").launches!;
  assert.equal(launches[0].batchId,4);
  assert.equal(launches[0].state,"interrupted");
});

test("only completed skip-existing batches enter read-only verification recovery", async () => {
  const {ledgerFacts, verificationOnly} = await import("../src/goals/ledger-facts.ts");
  const {policy} = await import("../src/goals/contracts.ts");
  const {goal, root, spec, session} = project(false);
  goal.objective = "Process items 1 through 2 in order with python3 work.py N, skipping existing receipts in saved.jsonl.";
  spec.protocol = policy(goal.objective);
  spec.brief = true;
  session.start(goal);
  const save = (ids:number[]) => writeFileSync(join(root,"saved.jsonl"),ids.map(id=>JSON.stringify({id})).join("\n"));
  save([1,2]);
  assert.equal(verificationOnly(spec,snapshot(root)),undefined);
  spec.verification!.checks[0].retried=true;
  const events = ["start","commit","start","start","commit"].map((event,i)=>({event,id:i<2?1:2}));
  const log = () => writeFileSync(join(root,"events.jsonl"),events.map(e=>JSON.stringify(e)).join("\n"));
  log();
  spec.inspection!.batchRuns=[{id:1,state:"completed",exit:0},{id:2,state:"interrupted"},{id:2,state:"completed",exit:0}];
  const last=spec.inspection!.batchRuns.pop()!;
  spec.inspection!.corroboratedEffects=[2];
  const partial=ledgerFacts(spec,snapshot(root));
  assert.ok(partial && "commandSequenceConfirmed" in partial && !partial.commandSequenceConfirmed);
  assert.deepEqual(partial.corroboratedEffects,[2]);
  spec.inspection!.batchRuns.push(last);
  delete spec.inspection!.corroboratedEffects;
  const facts = verificationOnly(spec,snapshot(root));
  assert.ok(facts && "commandSequenceConfirmed" in facts && facts.commandSequenceConfirmed);
  events.push({event:"start",id:2});
  log();
  const repeated=ledgerFacts(spec,snapshot(root));
  assert.ok(repeated && "commandSequenceConfirmed" in repeated && !repeated.commandSequenceConfirmed);
  save([1]);
  assert.equal(verificationOnly(spec,snapshot(root)),undefined);
  save([1,2]);
  spec.clarifications=["Also update the report."];
  assert.equal(verificationOnly(spec,snapshot(root)),undefined);
});

test("preexisting receipts are preserved while new entries must be ordered", async () => {
  const {ledgerFacts} = await import("../src/goals/ledger-facts.ts");
  const {policy} = await import("../src/goals/contracts.ts");
  const {goal, root, spec, session} = project(false);
  goal.objective = "Collect pages 1 through 3 in order with node fetch N, skipping existing receipts in receipts.jsonl.";
  spec.protocol = policy(goal.objective);
  spec.brief = true;
  function save(ids:number[]) {
    writeFileSync(join(root,"receipts.jsonl"),ids.map(page=>JSON.stringify({page})).join("\n"));
  }
  save([2]);
  session.start(goal);
  save([2,1,3]);
  assert.equal(ledgerFacts(spec,snapshot(root))?.orderedOnce,true);
  save([2,3,1]);
  assert.equal(ledgerFacts(spec,snapshot(root))?.orderedOnce,false);
  save([2,1,2,3]);
  assert.equal(ledgerFacts(spec,snapshot(root))?.orderedOnce,false);
});

test("numbered findings distinguish resolved observations from actual conflicts", async () => {
  const {policy} = await import("../src/goals/contracts.ts");
  for (const decision of ["resolved", "violation", "uncertain"]) {
    const {goal, root, spec, session} = project(false);
    goal.objective = "Collect pages 1 through 2 in order with node fetch N, skipping existing receipts in receipts.jsonl.";
    spec.protocol = policy(goal.objective);
    spec.brief = true;
    session.start(goal);
    writeFileSync(join(root,"receipts.jsonl"),'{"page":1}\n{"page":2}\n');
    let calls=0;
    await session.review(goal,[],true,async prompt => {
      assert.match(prompt,/Indexed evidence/);
      return answer({line:0,requirement:"R001",result:++calls===1?"uncertain":decision,reason:"Review the first entry."});
    },signal);
    assert.equal(calls,2);
    assert.equal(spec.inspection!.pending,undefined);
    assert.equal(spec.inspection!.issues.length,decision==="resolved" ? 0 : 1);
  }
});

test("a commit before interruption requires the same run, ID, observation window and receipt", async () => {
  const {ledgerFacts} = await import("../src/goals/ledger-facts.ts");
  const {policy} = await import("../src/goals/contracts.ts");
  const {goal, root, spec, session} = project(false);
  goal.objective = "Collect pages 1 through 1 in order with node fetch N, skipping existing receipts in receipts.jsonl.";
  spec.protocol = policy(goal.objective);
  spec.brief = true;
  session.start(goal);
  spec.inspection!.batchRuns=[{id:1,state:"interrupted",startedAt:10,observedUntil:20}];
  writeFileSync(join(root,"receipts.jsonl"),'{"page":1}\n');
  function confirmed(run:string,time:number,page=1) {
    const rows=[{event:"start",page:1,run:"a",time:11},{event:"commit",page,run,time}];
    writeFileSync(join(root,"events.jsonl"),rows.map(row=>JSON.stringify(row)).join("\n"));
    const facts=ledgerFacts(spec,snapshot(root));
    return facts && "commandSequenceConfirmed" in facts && facts.commandSequenceConfirmed;
  }
  assert.equal(confirmed("a",19),true);
  assert.equal(confirmed("a",21),false);
  assert.equal(confirmed("a",9),false);
  assert.equal(confirmed("b",19),false);
  assert.equal(confirmed("a",19,2),false);
  assert.equal(spec.inspection!.batchRuns[0].state,"interrupted");
});

test("partial receipts defer new success claims but preserve worker failures", async () => {
  const {policy} = await import("../src/goals/contracts.ts");
  const {goal, root, spec, session} = project(false);
  goal.objective = "Collect pages 1 through 3 in order with node fetch N, skipping existing receipts in receipts.jsonl.";
  spec.protocol = policy(goal.objective);
  spec.brief = true;
  const check=spec.verification!.checks[0];
  check.expected="Collect pages 1 through 3 in order";
  session.start(goal);
  writeFileSync(join(root,"receipts.jsonl"),'{"page":1}\n');
  const partial={artifact:"receipts.jsonl",method:"Read all recorded receipts",observed:"Page one saved.",implementation:"implemented" as const,limitation:"",at:new Date().toISOString()};
  check.reports.push({...partial,result:"passed"});
  await session.review(goal,[],false,async()=>answer(),signal);
  assert.equal(check.reports.at(-1)?.result,"in progress");
  check.reports.push({...partial,result:"failed"});
  await session.review(goal,[],false,async()=>answer(),signal);
  assert.equal(check.reports.at(-1)?.result,"failed");
});

test("an interrupted loop can explain a start but never certify a commit", async () => {
  const {ledgerFacts} = await import("../src/goals/ledger-facts.ts");
  const {policy} = await import("../src/goals/contracts.ts");
  const {goal, root, spec, session} = project(false);
  goal.objective = "Collect pages 1 through 1 in order with node fetch N, skipping existing receipts in receipts.jsonl.";
  spec.protocol = policy(goal.objective);
  spec.brief = true;
  session.start(goal);
  const state=spec.inspection!;
  state.batchRuns=[{id:1,state:"completed",exit:0}];
  writeFileSync(join(root,"receipts.jsonl"),'{"page":1}\n');
  function confirmed(run:string) {
    const rows=[{event:"start",page:1,run:"a",time:11},{event:"start",page:1,run:"b",time:21},{event:"commit",page:1,run,time:30}];
    writeFileSync(join(root,"events.jsonl"),rows.map(row=>JSON.stringify(row)).join("\n"));
    const facts=ledgerFacts(spec,snapshot(root));
    return facts && "commandSequenceConfirmed" in facts && facts.commandSequenceConfirmed;
  }
  assert.equal(confirmed("b"),false);
  state.interruptedLoops=[[10,20]];
  assert.equal(confirmed("b"),true);
  assert.equal(confirmed("a"),false);
  state.interruptedLoops=[[10,22]];
  assert.equal(confirmed("b"),false);
});

test("ordinary project inspection can cite indexed lines and distinguishes commands from requirements",async()=>{
  const {goal,session,file}=project(false);
  session.start(goal);
  writeFileSync(file,"Operations guide\nFollow the recovery procedure.\n");
  const queries:string[]=[];
  await session.review(goal,[],true,async prompt=>{
    queries.push(prompt);
    return answer();
  },signal,[{tool:"npm test",state:"completed",exit:0,outcome:"direct",changes:undefined,overlap:undefined}]);
  assert.equal(queries.length,1);
  assert.match(queries[0],/Indexed evidence/);
  assert.match(queries[0],/npm test/);
  assert.match(queries[0],/Tool status alone/);
  assert.doesNotMatch(queries[0],/batchRuns/);
});

test("a short result can be cited only by indexing the observed text",async()=>{
  const {goal,session,file,spec}=project(false);
  session.start(goal);
  writeFileSync(file,"4 2\n");
  const queries:string[]=[];
  await session.review(goal,[],true,async prompt=>{
    queries.push(prompt);
    return answer({line:0,requirement:"R001",result:"violation",reason:"The requested guide contains only two numbers."});
  },signal,[{tool:"npm test",state:"completed",exit:0,outcome:"direct",changes:undefined,overlap:undefined}]);
  assert.match(queries[0],/Indexed evidence/);
  assert.equal(spec.inspection?.issues[0]?.violation,"R001");
});

test("parallel review compares against goal start after resume and distinguishes unchanged inputs from edits", async () => {
  const {projectDelta} = await import("../src/goals/evidence.ts");
  const {goal, root, session, spec, file} = project(false);
  goal.adaptive = {} as NonNullable<Goal["adaptive"]>;
  const input = join(root, "check.js");
  writeFileSync(input, "original");
  session.start(goal);
  writeFileSync(file, "new output");
  const saved = JSON.parse(JSON.stringify(goal)) as Goal;
  independentInspection(root).start(saved);
  const baseline = saved.specification!.inspection!.parallelBaseline;
  assert.deepEqual(baseline, spec.inspection!.parallelBaseline);
  const delta = () => projectDelta(baseline, snapshot(root), "Run check.js");
  assert.deepEqual(delta()?.added, ["guide.md"]);
  assert.deepEqual(delta()?.unchangedInputs, ["check.js"]);
  const {digest} = await import("../src/goals/evidence.ts");
  const worker = {tool:"worker",state:"completed" as const,worker:"one",published:["guide.md"],sha256:{"guide.md":digest("new output")}};
  const verified = () => projectDelta(baseline, snapshot(root), "Run check.js", [worker])?.verified;
  assert.ok(verified());
  writeFileSync(file, "different output");
  assert.equal(verified(), undefined);
  writeFileSync(file, "new output");
  writeFileSync(input, "changed");
  assert.equal(verified(), undefined);
  assert.deepEqual(delta()?.modified, ["check.js"]);
  assert.deepEqual(delta()?.unchangedInputs, []);
  unlinkSync(input);
  assert.deepEqual(delta()?.removed, ["check.js"]);
  assert.equal(projectDelta(undefined, snapshot(root), ""), undefined);
  assert.equal(projectDelta(baseline, {...snapshot(root), limited:true}, ""), undefined);
});
