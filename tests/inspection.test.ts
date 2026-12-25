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
    assert.equal(spec.inspection!.calls, 1);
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
