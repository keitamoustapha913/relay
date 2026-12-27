import test from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { generateKeyPairSync, sign } from "node:crypto";
import type { Goal } from "../src/goals/goal.ts";
import type { Strategy } from "../src/goals/contracts.ts";
import type { Inspector } from "../src/goals/inspection.ts";
const root = mkdtempSync(join(tmpdir(), "relay-assurance-")),
  original = process.cwd();
process.env.CODEX_HOME = join(root, ".home");
process.env.XDG_STATE_HOME = join(root, ".state");
process.chdir(root);
test.after(() => {
  process.chdir(original);
  rmSync(root, { recursive: true, force: true });
});
const { preserve, reviewRequest } = await import("../src/goals/specification.ts");
const { applyReview } = await import("../src/goals/coverage.ts");
const { core, contract, criteria, profiles, policy, readiness } = await import("../src/goals/contracts.ts");
const { assessment, recordVerification } = await import("../src/goals/verification.ts");
const { reviewMethods, expectation } = await import("../src/goals/methods.ts");
const { toolEvidence, snapshot } = await import("../src/goals/evidence.ts");
const { linkTools } = await import("../src/goals/adequacy.ts");
const { completion } = await import("../src/goals/completion.ts");
const { saveGoal, loadGoal } = await import("../src/goals/goal.ts");
const { approve, approvedDocument } = await import("../src/goals/autonomous.ts");
const { capture, inspect } = await import("../src/goals/regression.ts");
const { cases, planIssue } = await import("../src/goals/adjudication.ts");
const { supported } = await import("./reviewed.ts");
const { probeSuite, challenge } = await import("../src/goals/probes.ts");
const { authorize, expertRequest } = await import("../src/goals/witness.ts");
const { workReport } = await import("../src/goals/work-report.ts");
const { independentInspection, inspectionLines } = await import("../src/goals/inspection.ts");
const { reviewStrategies } = await import("../src/goals/strategy-review.ts");
const rule = "The guide must include the help command.";
const strategy: Strategy = {
  kind: "structural",
  surfaces: ["structure"],
  depth: 1,
  scenarios: ["Read guide"],
  views: [],
  environments: [],
  rubric: [],
  evidence: ["Command in guide"],
  fault: "Missing help command",
};
const review = {
  questions: [],
  findings: [],
  limitations: [],
  allowed: "Show help",
  forbidden: "Omit it",
  passages: [],
};
function start(text = rule, checks = [text], plan = strategy, references:string[] = []) {
  const goal: Goal = { objective: text, step: 0, references, status: "done" };
  preserve(goal);
  const s = goal.specification!;
  s.protocol = policy(text);
  applyReview(
    goal,
    [
      {
        text,
        source: "P",
        quote: text,
        kind: text.includes("must not") ? "prohibited" : "required",
        state: "specified",
        subject: "guide",
        action: "include",
        object: "command",
        condition: "",
        exception: "",
        links: [],
        parts: [{ level: "F2", method: "structure", quote: text, checks, strategy: plan }],
      },
    ],
    review,
  );
  return { goal, s, c: s.verification!.checks[0] };
}
type Context = ReturnType<typeof start>;
const text = "Run relay --help to see commands.";
const signal = AbortSignal.timeout(60000);
async function run(
  { goal, s, c }: Context,
  options: {
    second?: boolean;
    fake?: boolean;
    skip?: boolean;
    both?: boolean;
    mutant?: boolean;
    contrary?: boolean;
    unavailable?: boolean;
    shared?: boolean;
    dual?: string;
    count?: number;
  } = {},
) {
  writeFileSync("guide.md", text);
  const receipts = [
    toolEvidence({ type: "commandExecution", command: "cat guide.md", exitCode: 0, aggregatedOutput: text })!,
  ];
  if (options.both)
    receipts.push(
      toolEvidence({
        type: "mcpToolCall",
        server: "checks",
        tool: "control",
        status: "completed",
        result: { content: [{ text: "Good sample matched\nMissing command rejected" }] },
      })!,
    );
  const reports = s.verification!.checks.slice(0, options.count ?? 1).map((check, i) => ({
    id: check.id,
    version: check.version,
    result: "passed",
    implementation: "implemented",
    artifact: "guide.md",
    method: options.second ? "Read every character with a new comparison" : "Read the complete guide",
    observed: "The guide shows relay --help for case " + String.fromCharCode(65 + i),
    receipt: text,
    alternativeReceipt: options.both ? "Good sample matched" : "",
    limitation: "",
  }));
  const entries = options.dual !== undefined ? workReport(s.verification!.checks,[],false,reports.map(r=>r.id))([{
    artifact:"guide.md", source:"cat guide.md", alternativeReceipt:options.dual,
    passes:reports.map(({id, observed})=>({id, observed})),
  }], receipts) : options.shared ? workReport(s.verification!.checks)([{
    artifact:"guide.md", method:"cat guide.md", receipt:"",
    passes:reports.map(({id, observed})=>({id, observed})),
  }], receipts) : reports;
  linkTools(entries, options.fake ? structuredClone(receipts) : receipts);
  recordVerification(goal, entries);
  capture(goal);
  const read: Inspector = async (prompt) => {
    if (options.unavailable) throw Error("unavailable");
    assert.match(prompt, /independently check the strategy/);
    return {
      tokens: 9,
      response: JSON.stringify({
        reviews: reports.map((_, id) => {
          const required = expectation(s, s.verification!.checks[id]).test!.required;
          const citations = required.map((x) =>
            x.startsWith("Isolated known") ? 11 : x.startsWith("Isolated fault") ? (options.mutant ? 11 : 12) : 1,
          );
          return {
            id,
            ...supported,
            citations: options.skip ? citations.slice(1) : citations,
            facts: options.both ? [1, 11, 12] : [1],
            ...(options.contrary
              ? {
                  outcome: "violation",
                  concern: "evidence",
                  rule: c.requirement,
                  conclusion: "unsupported",
                  reason: "The command is missing.",
                  counterexample: "No command in output.",
                }
              : {}),
          };
        }),
      }),
    };
  };
  await reviewMethods(s, read, signal, snapshot(root));
  capture(goal);
  return cases(s, assessment(s))[0];
}
test("a single plan contains all four claims and a partial result cannot close it", async () => {
  const x = start(
    "Authorized users must be able to export records as CSV, exclude passwords and log every export.",
    ["CSV export succeeds", "Only authorized users can export", "Passwords excluded", "All exports logged"],
  );
  assert.equal(x.s.protocol!.criteria.length, 4);
  assert.equal(contract(x.s, x.c).depth, 4);
  assert.match(readiness(contract(x.s, x.c))!, /expert/);
  x.goal.autonomous = { revisions: [], plan: { understanding: "Export", steps: ["Build"], needs: [] } };
  assert.throws(() => approve(x.goal), /expert/);
  const { publicKey } = generateKeyPairSync("ed25519");
  x.s.protocol!.authority = publicKey.export({ format: "der", type: "spki" }).toString("base64");
  x.s.protocol!.criteria = criteria(x.s);
  x.s.protocol!.seal = core(x.s);
  approve(x.goal);
  const doc = approvedDocument(x.goal);
  assert.match(doc, /CLM-0004/);
  assert.equal(planIssue(x.s), undefined);
  x.c.expected = "Do not log exports";
  assert.ok(planIssue(x.s));
  assert.notEqual(completion(x.goal).state, "clear");
});
test("three out of four supported properties cannot satisfy a requirement", async () => {
  const x = start(rule, ["Show command", "Describe syntax", "List examples", "Show where to run"]);
  await run(x, { count: 3 });
  assert.equal(assessment(x.s).passed, 3);
  assert.equal(completion(x.goal).state, "checks");
});
test("independent result is tied to the source, execution, files and saved session", async () => {
  const x = start();
  const result = await run(x);
  assert.equal(result.decision, "SUPPORTED", JSON.stringify(result));
  assert.equal(completion(x.goal).state, "clear", completion(x.goal).reason);
  assert.match(reviewRequest(x.goal, "review R001")!, /CLM-0001 · A1 · SUPPORTED/);
  assert.equal(x.s.reviews!.calls, 1);
  await reviewMethods(x.s, async () => assert.fail("unnecessary call"), signal);
  assert.equal(x.s.reviews!.calls, 1);
  saveGoal("proof", x.goal);
  assert.equal(loadGoal("proof")!.status, "done");
  const path = join(process.env.CODEX_HOME!, "terminal-goals/proof.json");
  const raw = JSON.parse(readFileSync(path, "utf8"));
  raw.specification.verification.checks[0].reports[0].observed = "Changed";
  writeFileSync(path, JSON.stringify(raw));
  assert.equal(loadGoal("proof")!.status, "blocked");
  delete raw.recordFormat;
  delete raw.integrity;
  delete raw.specification.protocol;
  writeFileSync(path, JSON.stringify(raw));
  assert.equal(loadGoal("proof")!.status, "blocked");
  writeFileSync("guide.md", "no help");
  inspect(x.goal);
  assert.equal(cases(x.s, assessment(x.s))[0].decision, "STALE");
  assert.notEqual(completion(x.goal).state, "clear");
});
test("a copied tool payload is not a trusted observation and costs no model call", async () => {
  const x = start();
  assert.equal((await run(x, { fake: true })).decision, "INCONCLUSIVE");
  assert.equal(x.s.reviews!.calls, 0);
});
test("missing citations, independent objections and unavailable verification stay distinct", async () => {
  assert.equal((await run(start(), { skip: true })).decision, "INCONCLUSIVE");
  assert.equal((await run(start(), { contrary: true })).decision, "CONTRADICTED");
  assert.equal((await run(start(), { unavailable: true })).decision, "UNSUPPORTED");
});
test("critical claims require a separately signed evaluation, bound to this run", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  process.env.RELAY_VERIFIER_PUBLIC_KEY = publicKey.export({ format: "der", type: "spki" }).toString("base64");
  const x = start(rule, [rule], { ...strategy, depth: 4 });
  delete process.env.RELAY_VERIFIER_PUBLIC_KEY;
  const result = await run(x, { both: true });
  assert.equal(result.decision, "UNSUPPORTED", JSON.stringify(result));
  const a = x.c.reports[0].audit!,
    id = expertRequest(a.run!, a);
  const signature = sign(null, Buffer.from(id), privateKey).toString("base64");
  authorize(x.s, [{ who: "Agent", text: "expert " + id + " " + signature }]);
  assert.equal(assessment(x.s).passed, 0);
  authorize(x.s, [{ who: "You", text: "expert " + id + " " + signature }]);
  assert.equal(assessment(x.s).passed, 1);
  a.run!.id = "other";
  assert.equal(assessment(x.s).passed, 0);
});
test("a single method or shared control and mutant observation cannot certify enhanced assurance", async () => {
  const make = () => start(rule, [rule], { ...strategy, depth: 3 });
  assert.equal((await run(make())).decision, "INCONCLUSIVE");
  assert.equal((await run(make(), { both: true, mutant: true })).decision, "INCONCLUSIVE");
  assert.equal((await run(make(), { both: true })).decision, "SUPPORTED");
});
test("UI representations and adapter limits are explicit", () => {
  const x = start(rule, [rule], {
    ...strategy,
    surfaces: ["cli"],
    views: ["rendered", "semantic", "geometric", "behavioral", "operational", "experiential"],
    rubric: ["Does the label explain the action?"],
  });
  const v = contract(x.s, x.c);
  assert.equal(v.obligations.filter((s) => s.startsWith("UI:")).length, 6);
  assert.ok(v.obligations.some((s) => s.includes("label")));
  assert.match(readiness(v)!, /inspect/);
  assert.equal(Object.keys(profiles).length, 11);
});
test("isolated dry-run controls catch temporary writes and reject broken monitors", async () => {
  const result = await probeSuite();
  assert.equal(result.qualified, true);
  assert.deepEqual(result.counts, [2, 3, 4]);
  assert.ok(result.controls.every(Boolean));
  const blind = await challenge(
    ["correct", "bad"],
    async (x) => x,
    () => "SUPPORTED",
  );
  assert.equal(blind.qualified, false);
});
test("a compound source with an omitted property is challenged before execution", async () => {
  const x = start("Include a guide and a glossary.", ["Include a guide"]);
  const disputed=await reviewStrategies(
    x.s,
    async (prompt) => {
      assert.match(prompt, /glossary/);
      return {
        response: JSON.stringify({ reviews: [{ id: "R001", verdict:"needs_revision", problem: "Separate and check the glossary." }] }),
        tokens: 5,
      };
    },
    signal,
  );
  assert.deepEqual(disputed,["R001"]);
  assert.equal(x.s.review!.readiness!.state, "retry");
  x.goal.autonomous = { revisions: [], plan: { understanding: "Docs", steps: ["Work"], needs: [] } };
  assert.throws(() => approve(x.goal), /not ready/);
});
test("a simple plan needs no extra call and approved strategy reviews are reused", async () => {
  const never = async () => assert.fail("redundant request");
  await reviewStrategies(start().s, never, signal);
  const x = start("Include a guide and a glossary.", ["Guide", "Glossary"]);
  await reviewStrategies(
    x.s,
    async () => ({ response: JSON.stringify({ reviews: [{ id: "R001", verdict:"accepted", problem: "" }] }), tokens: 8 }),
    signal,
  );
  await reviewStrategies(x.s, never, signal);
  assert.equal(x.s.protocol!.tokens, 8);
});
test("final verification rereads the preserved specification and protects against lost passages", async () => {
  const x = start();
  await run(x);
  assert.equal(completion(x.goal).state, "clear");
  writeFileSync(
    join(process.env.CODEX_HOME!, "terminal-goals/specifications", x.s.id, "request.txt"),
    "different",
  );
  assert.match(completion(x.goal).reason, /request has changed/);
});
test("authorized exclusions remain visible without counting as supported", () => {
  const text = "No email delivery for this edition.";
  const goal: Goal = { objective: rule + "\n" + text, references: [], step: 0, status: "paused" };
  preserve(goal);
  const s = goal.specification!;
  s.protocol = policy(goal.objective);
  applyReview(
    goal,
    [rule, text].map((quote, i) => ({
      text: quote,
      quote,
      source: "P",
      subject: "user",
      action: "use",
      object: "service",
      kind: "required",
      state: i ? "not_applicable" : "specified",
      condition: "",
      exception: "",
      links: [],
    })),
    {
      ...review,
      choices: [
        {
          topic: "Email delivery",
          route: "skip",
          state: "not_applicable",
          targets: [2],
          value: "",
          reason: "Excluded from this edition.",
          bounds: "",
          question: "",
        },
      ],
    },
  );
  const result = cases(s, assessment(s));
  assert.equal(result[1].decision, "NOT_APPLICABLE");
  assert.equal(result[1].reason, "Excluded from this edition.");
  assert.equal(assessment(s).passed, 0);
});
test("a missing independent expert is flagged before critical work", async () => {
  const x = start("Passwords must be excluded from the log.");
  await reviewStrategies(x.s, async () => assert.fail("no review before missing prerequisite"), signal);
  assert.equal(x.s.review?.readiness?.state, "input");
  assert.match(x.s.review!.questions[0], /expert review/);
});
test("dry-run verification requires a live trace, even with matching snapshots", () => {
  const x = start("Dry-run must not modify the target file.");
  const v = contract(x.s, x.c);
  assert.equal(v.depth, 3);
  assert.ok(v.capabilities.includes("monitor"));
  assert.ok(v.capabilities.includes("snapshot"));
  assert.ok(v.obligations.some((line) => line.includes("temporary writes")));
});
test("stale runs and a changed authority cannot use existing observations", async () => {
  const x = start();
  await run(x);
  x.c.reports[0].audit!.run!.environment[0] = "different";
  assert.notEqual(completion(x.goal).state, "clear");
  x.s.protocol!.source = "changed";
  assert.ok(planIssue(x.s));
});
test("a full snapshot of a named static deliverable is an independent observation", async () => {
  const x = start("guide.md must include the help command.");
  const result = await run(x);
  assert.equal(result.decision, "SUPPORTED");
  assert.equal(result.evidence[0].run?.events[0].channel, "Relay file snapshot");
  assert.equal(
    (await run(start("guide.md must include the help command."), { fake: true })).decision,
    "INCONCLUSIVE",
  );
});
test("workspace recovery records cannot be changed or replayed in another slot", async () => {
  const { checkpoints, projectKey } = await import("../src/runtime/checkpoint.ts");
  const x = start();
  await run(x);
  const home = process.env.CODEX_HOME!;
  const backup = checkpoints(home);
  backup.save({ goal: x.goal, kind: "goal", thread: "review", phase: "done", request: rule, readOnly: false });
  assert.equal(backup.read()?.phase, "done");
  const path = (name: string) => join(home, "terminal-goals/recovery", projectKey(home, root, name) + ".json");
  const data = readFileSync(path("default"), "utf8");
  writeFileSync(path("other"), data);
  assert.throws(() => checkpoints(home, root, "other").read(), /changed/);
  writeFileSync(path("default"), data.replace('"phase":"done"', '"phase":"waiting"'));
  assert.throws(() => backup.read(), /changed/);
});
test("unchanged contradictory results retain their original objection", async () => {
  const x = start();
  assert.equal((await run(x, { contrary: true })).decision, "CONTRADICTED");
  assert.equal((await run(x)).decision, "CONTRADICTED");
  assert.equal((await run(x, { second: true })).decision, "INCONCLUSIVE");
  assert.match(completion(x.goal).reason, /unchanged/);
  assert.equal(x.s.regression!.failures.filter((f) => !f.resolved).length, 1);
});
test("a new applicable path adds evidence requirements without changing the approved plan", async () => {
  const { recordDiscoveries } = await import("../src/goals/verification.ts");
  const items = ["Build a reporting service.", "Every export must have a title."];
  const goal: Goal = { objective: items.join("\n"), references: [], status: "paused", step: 0 };
  preserve(goal);
  const s = goal.specification!;
  s.protocol = policy(goal.objective);
  applyReview(
    goal,
    items.map((quote, i) => ({
      text: quote,
      quote,
      source: "P",
      subject: "user",
      action: "use",
      object: "service",
      kind: "required",
      state: "specified",
      condition: "",
      exception: "",
      categories: [],
      governs: i ? ["export"] : [],
      scope: { feature: false, allOf: [], definitions: [] },
      links: [],
    })),
    review,
  );
  const before = s.protocol.seal;
  recordDiscoveries(goal, [
    {
      requirement: "R001",
      feature: "Daily summary",
      artifact: "summary.ts",
      categories: ["export"],
      absent: [],
      evidence: "Daily reports are exported from the summary screen.",
    },
  ]);
  const found = cases(s, assessment(s)).find((c) => c.contract.expected.includes("Daily summary"));
  assert.equal(found?.decision, "INCONCLUSIVE");
  assert.equal(found?.required, true);
  assert.equal(s.protocol.seal, before);
  assert.equal(planIssue(s), undefined);
  assert.ok(found?.contract.oracle.source.some((r) => r.id === "R002"));
  assert.notEqual(completion(goal).state, "clear");
});

async function exactFile(
  value: string | undefined,
  options: { hidden?: boolean; executable?: boolean; extra?: boolean; conflicting?: boolean; fake?: boolean; altered?: boolean; other?: string } = {},
) {
  const objective = "Create instructions.txt containing exactly one line that says Start here.";
  const { goal, s } = start(objective, ["The file has one line", "Text exactly matches the sentence"], {
    ...strategy,
    surfaces: ["filesystem"],
    scenarios: ["Read the complete file"],
    evidence: ["Full saved text"],
    fault: "An additional line",
  });
  const dir = mkdtempSync(join(tmpdir(), "relay-exact-"));
  try {
    const scanner = independentInspection(dir);
    scanner.start(goal);
    if (value !== undefined) writeFileSync(join(dir, "instructions.txt"), value);
    if (options.extra) writeFileSync(join(dir, "other.txt"), "extra work");
    if (options.hidden) writeFileSync(join(dir, ".hidden"), "unaccounted work");
    if (options.executable) chmodSync(join(dir, "instructions.txt"), 0o755);
    if (options.altered) s.protocol!.request = objective + " later";
    const tool = toolEvidence({
      type: "commandExecution",
      command: "cat instructions.txt",
      exitCode: 0,
      aggregatedOutput: options.other ?? "Start here.",
    })!;
    const reports = s.verification!.checks.map((c, i) => ({
      id: c.id,
      version: c.version,
      result: "passed",
      implementation: "implemented",
      artifact: "instructions.txt",
      method: "Read the complete saved file",
      receipt: tool.text,
      limitation: "",
      observed: i
        ? options.conflicting
          ? "The sentence is incorrect."
          : "The text matches exactly."
        : "The file contains a single line of text.",
    }));
    linkTools(reports, [options.fake ? structuredClone(tool) : tool]);
    recordVerification(goal, reports);
    const calls: string[] = [];
    const read: Inspector = async (prompt) => {
      calls.push(prompt);
      return { response: '{"findings":[]}', tokens: 9, usage: { input: 7, cached: 1, output: 2, reasoning: 1 } };
    };
    await scanner.review(goal, [tool], true, read, signal);
    return { calls, s, summary: assessment(s) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("one complete snapshot supports distinct current claims and replaces only fully covered discovery", async () => {
  for (const end of ["", "\n", "\r\n"]) {
    const { calls, s, summary } = await exactFile("Start here." + end);
    assert.equal(summary.passed, 2);
    assert.equal(calls.length, 0);
    assert.equal(s.inspection!.localScans, 1);
    const audits = summary.items.map((i) => i.report!.audit!);
    assert.equal(new Set(audits.map((a) => a.run!.events[0].id)).size, 1);
    assert.equal(new Set(audits.map((a) => a.binding)).size, 2);
    assert.equal(new Set(audits.map((a) => a.run!.contract)).size, 2);
    assert.match(inspectionLines(s).join(" "), /Checked locally/);
  }
  const { calls, s } = await exactFile("Start here.", { extra: true });
  assert.equal(calls.length, 1);
  assert.match(calls[0], /other.txt/);
  assert.equal(s.inspection!.costs!.discovery!.tokens, 9);
  assert.equal(s.inspection!.usage!.input, 7);
});
test("literal file coverage does not hide executable files or changes omitted from the snapshot", async () => {
  for (const options of [{hidden:true}, {executable:true}]) {
    const {calls,s} = await exactFile("Start here.", options);
    assert.ok(calls.some(p=>p.includes("Observations:")));
    assert.ok(!s.inspection?.localScans);
  }
});
test("a stale positive receipt cannot hide wrong files, bytes or counterfeit evidence", async () => {
  for (const value of [
    undefined,
    "",
    "Start here.\n\n",
    "Start here. ",
    "start here.",
    "Start here",
    "Start here.\nmore",
    "\ufeffStart here.",
  ]) {
    const { summary } = await exactFile(value);
    assert.equal(summary.passed, 0, JSON.stringify(value));
  }
  for (const option of [
    { fake: true },
    { conflicting: true },
    { altered: true },
    { other: "Read returned a different sentence" },
  ]) {
    const { s, summary } = await exactFile("Start here.", option);
    assert.ok(summary.passed < 2);
    assert.ok(!s.inspection!.localScans);
  }
});

test("packing precedes batching and a missing citation only rejects its own check", async () => {
  const { goal, s } = start(
    rule,
    Array.from({ length: 11 }, (_, i) => "Inspect help entry " + String.fromCharCode(65 + i)),
  );
  const receipt = "The complete guide contains these help entries: " + "entry ".repeat(110).trim();
  const tool = toolEvidence({
    type: "mcpToolCall",
    server: "library",
    tool: "inspect",
    status: "completed",
    result: { content: [{ text: receipt }] },
  })!;
  const reports = s.verification!.checks.map((c, i) => ({
    id: c.id,
    version: c.version,
    result: "passed",
    implementation: "implemented",
    artifact: "Guide",
    method: "Read every entry",
    receipt,
    limitation: "",
    observed: "Found help entry " + String.fromCharCode(65 + i),
  }));
  linkTools(reports, [tool]);
  recordVerification(goal, reports);
  const prompts: string[] = [];
  const scanner = independentInspection(root);
  scanner.start(goal);
  await reviewMethods(
    s,
    async (prompt) => {
      prompts.push(prompt);
      const { cases } = JSON.parse(prompt.split("\n").at(-1)!);
      return {
        tokens: 29,
        response: JSON.stringify({
          reviews: cases.map(({ id, target }: { id: number; target: { test: { required: number[] } } }) => ({
            id,
            ...supported,
            citations: target.test.required.map(() => (id === 3 ? 2 : 1)),
          })),
        }),
      };
    },
    signal,
    snapshot(root),
  );
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].split(receipt).length, 2);
  assert.equal(s.inspection!.costs!.evidence!.tokens, 29);
  assert.equal(assessment(s).passed, 10);
  assert.equal(assessment(s).items[3].status, "unknown");
});

test("strategy review requires an explicit consistent verdict before caching approval",async()=>{
  for(const [verdict,problem,valid] of [
    ["accepted","Empty.",true],
    ["accepted","Missing glossary",false],
    ["needs_revision","Empty.",false],
    ["unknown","",false],
    [undefined,"",false],
  ] as const){
    const x=start("Include a guide and a glossary.",["Guide","Glossary"]);
    const run=()=>reviewStrategies(x.s,async()=>({
      response:JSON.stringify({reviews:[{id:"R001",verdict,problem}]}),tokens:1,
    }),signal);
    if(valid){
      await run();
      assert.equal(x.s.protocol?.reviews?.length,1);
    }else{
      await assert.rejects(run,/strategy verdict/);
      assert.ok(!x.s.protocol?.reviews?.length);
    }
  }
});
test("same-turn final review requires complete independent coverage and current inputs", async () => {
  const { reviewOffer, reviewed, finishReviewedTurn } = await import("../src/goals/review-turn.ts");
  const { independentInspection } = await import("../src/goals/inspection.ts");
  for (const change of [
    "none",
    "edited",
    "contradicted",
    "version",
    "expected",
    "pending",
    "limited",
    "actions",
    "plan",
  ]) {
    const x = start();
    const g = x.goal;
    g.status = "continue";
    g.autonomous = {
      revisions: [],
      plan: {
        understanding: "Write help",
        steps: ["Provide help"],
        needs: [],
        stepRules: [["R001"]],
        stepRoots: [["R001"]],
      },
    };
    approve(g);
    independentInspection(root).start(g);
    const offer = reviewOffer(g)!;
    assert.ok(offer);
    assert.equal(reviewed(offer, { status: "continue", reviewedChecks: [x.c.id] }), false);
    assert.equal(reviewed(offer, { status: "done", reviewedChecks: [] }), false);
    assert.equal(reviewed(offer, { status: "done", reviewedChecks: [x.c.id], missing: "Access" }), false);
    assert.equal(reviewed(offer, { status: "done", reviewedChecks: [x.c.id] }), true);
    g.autonomous.review = true;
    g.autonomous.evidence = ["Read the complete guide."];
    assert.equal(finishReviewedTurn(g, offer, ["Wrote help"]), false);
    await run(x, { contrary: change === "contradicted" });
    if (change === "edited") writeFileSync("guide.md", "Changed");
    if (change === "version") x.c.version++;
    if (change === "expected") x.c.expected = "Verify another outcome";
    if (change === "pending") x.s.inspection!.pending = "Inspection pending";
    if (change === "limited") x.s.inspection!.limited = true;
    if (change === "plan") {
      writeFileSync(g.autonomous.approved!, "Changed after approval");
      assert.throws(() => finishReviewedTurn(g, offer, ["Wrote help"]), /saved plan has changed/);
      assert.equal(g.status, "continue");
      continue;
    }
    const finished = finishReviewedTurn(g, offer, change === "actions" ? [""] : ["Wrote help"]);
    assert.equal(finished, change === "none", change);
    assert.equal(g.status, finished ? "done" : "continue");
    assert.equal(g.autonomous.review, !finished);
  }
});

test("incomplete mappings, delegated work and higher risks keep a separate review", async () => {
  const { reviewOffer, reviewed } = await import("../src/goals/review-turn.ts");
  const { independentInspection } = await import("../src/goals/inspection.ts");
  const g = start(rule, ["Title", "Content"]).goal;
  g.autonomous = { revisions: [], plan: { understanding: "Write help", steps: ["Write"], needs: [] } };
  approve(g);
  independentInspection(root).start(g);
  assert.equal(reviewOffer(g), undefined);
  g.autonomous.plan!.stepRules = [["R001"]];
  const offer = reviewOffer(g)!;
  assert.equal(reviewed(offer, { status: "done", reviewedChecks: ["VER-0001", "VER-0001"] }), false);
  assert.equal(reviewOffer({ ...g, pair: { planner: { model: "a" }, builder: { model: "b" } } }), undefined);
  g.autonomous.recovery = "Verify changed requirements";
  assert.equal(reviewOffer(g), undefined);
  delete g.autonomous.recovery;
  g.autonomous.review = true;
  assert.equal(reviewOffer(g), undefined);
  g.autonomous.review = false;
  const high = start(rule, [rule], { ...strategy, depth: 3 }).goal;
  high.autonomous = g.autonomous;
  independentInspection(root).start(high);
  assert.equal(reviewOffer(high), undefined);
});

test("a static observation does not add an interface obligation or lose mandatory checks", () => {
  const proposed: Strategy = { ...strategy, surfaces: ["filesystem"], views: ["operational", "semantic"] };
  const x = start(rule, ["Title", "Content"], proposed);
  assert.equal(assessment(x.s).items.length, 2);
  assert.equal(assessment(x.s).gaps.length, 2);
  assert.equal(
    contract(x.s, x.c).obligations.some((line) => line.startsWith("UI:")),
    false,
  );
  assert.equal(proposed.views.length, 2);
  assert.ok(
    x.s.requirements![0].meaning!.formalization!.notes.some((n) => n.includes("structural inspection")),
  );
  assert.notEqual(completion(x.goal).state, "clear");
});

test("explicit interface requirements, high risk and mixed surfaces keep their checks", () => {
  const plan: Strategy = { ...strategy, surfaces: ["filesystem"], views: ["operational"] };
  for (const [source, proposed] of [
    ["The viewer must display the help text.", plan],
    [rule, { ...plan, depth: 3 }],
    [rule, { ...plan, surfaces: ["structure", "browser"] }],
    [rule, { ...plan, environments: ["Interactive console"] }],
    [rule, { ...plan, kind: "functionality" }],
  ] as [string, Strategy][]) {
    const x = start(source, [source], proposed);
    assert.ok(contract(x.s, x.c).obligations.includes("UI: operational"), source);
  }
});

test("a complete review with missing proof takes one focused retry and cannot self-certify", async () => {
  const { reviewOffer, finishReviewedTurn } = await import("../src/goals/review-turn.ts");
  const { independentInspection } = await import("../src/goals/inspection.ts");
  const { checkCompletion } = await import("../src/goals/observations.ts");
  const { goal, c } = start();
  goal.status = "continue";
  goal.autonomous = {
    revisions: [],
    plan: {
      understanding: "Write help",
      steps: ["Provide help"],
      needs: [],
      stepRules: [["R001"]],
      stepRoots: [["R001"]],
    },
  };
  approve(goal);
  independentInspection(root).start(goal);
  const offer = reviewOffer(goal)!;
  goal.autonomous.review = true;
  goal.autonomous.evidence = ["Read the complete guide."];
  assert.equal(finishReviewedTurn(goal, offer, ["Wrote help"], true), "gaps");
  checkCompletion(goal, true);
  assert.equal(goal.status, "continue");
  assert.equal(c.retried, true);
  assert.match(goal.autonomous.recovery!, /only these gaps/);
  goal.status = "done";
  checkCompletion(goal);
  assert.equal(goal.status, "blocked");
  assert.notEqual(completion(goal).state, "clear");
});

test("live criteria replace exactly one display copy only for a complete fresh review", async () => {
  const { reviewOffer, coversPlan } = await import("../src/goals/review-turn.ts");
  const { instructions } = await import("../src/goals/autonomous.ts");
  const { independentInspection } = await import("../src/goals/inspection.ts");
  const { verificationGuide } = await import("../src/goals/verification.ts");
  const { goal, s } = start(rule, ["Title", "Content"]);
  goal.autonomous = {
    revisions: [],
    plan: {
      understanding: "Write help",
      steps: ["Provide help"],
      needs: [],
      stepRules: [["R001"]],
      stepRoots: [["R001"]],
    },
  };
  approve(goal);
  independentInspection(root).start(goal);
  const original = approvedDocument(goal);
  const offer = reviewOffer(goal)!;
  assert.ok(coversPlan(goal, offer));
  assert.ok(!coversPlan(goal, offer.slice(1)));
  const compact = instructions(goal, true);
  assert.match(compact, /Provide help/);
  assert.ok(compact.includes(goal.objective));
  assert.ok(compact.length < instructions(goal).length);
  for (const c of s.verification!.checks) {
    assert.ok(verificationGuide(goal).includes(c.id));
    assert.ok(verificationGuide(goal).includes(c.expected));
  }
  assert.equal(approvedDocument(goal), original);
  assert.ok(!coversPlan({ ...goal, step: 1 }, offer));
  writeFileSync(goal.autonomous.approved!, "changed");
  assert.throws(() => instructions(goal, true), /saved plan has changed/);
});

test("a shared output restores individual observations and versions without certifying a pass", () => {
  const {goal,s} = start(rule, ["Command is present", "Command includes help flag"]);
  const checks = s.verification!.checks;
  const expand = workReport(checks);
  const receipts = [toolEvidence({type:"commandExecution", command:"/bin/bash -lc 'cat guide.md'",
    exitCode:0, aggregatedOutput:text})!];
  const passes = checks.slice(0,2).map((c,i) => ({id:c.id, observed:i ? "Includes the --help flag" : "The guide shows relay --help"}));
  const group = {method:"cat guide.md", artifact:"guide.md", receipt:"", passes};
  const reports = expand([group], receipts) as any[];
  assert.equal(reports.length, 2);
  assert.deepEqual(reports.map(r=>r.receipt), [text,text]);
  linkTools(reports, receipts);
  recordVerification(goal, reports);
  assert.deepEqual(checks.slice(0,2).map(c=>c.reports[0].observed), passes.map(p=>p.observed));
  assert.ok(assessment(s).items.every(i=>i.status!=="passed"));
  checks[0].version++;
  recordVerification(goal, expand([group],receipts));
  assert.equal(checks[0].reports.length,1);
});

test("shared reports fail closed on ambiguous evidence, preserve contrary results and never invent findings", () => {
  const {c} = start();
  const expand = workReport([c]);
  const tool = toolEvidence({type:"commandExecution", command:"verify", exitCode:0, aggregatedOutput:text})!;
  const probe = {attempt:"Inspect the output", finding:"violation", reason:"Missing text", measurements:[]};
  const finding = {id:c.id, observed:"The result did not match.", probe};
  const group = {method:"verify", artifact:"output", receipt:"", passes:[finding]};
  for (const tools of [[],[tool,tool],[{...tool,failed:true}],[{...tool,incomplete:true}],
      [{...tool,omittedResults:true}],[{...tool,text:"a".repeat(801)}],[{...tool,method:"other"}]]) {
    const [report] = expand([group],tools) as any[];
    assert.equal(report.result,"unknown");
    assert.equal(report.receipt,"");
    assert.deepEqual(report.probe,probe);
  }
  const failure = {id:c.id, version:c.version, result:"failed", limitation:"Wrong data"};
  const [a,b] = expand([{...group, receipt:"Explicit conflicting quote"},failure],[tool]) as any[];
  assert.equal(a.receipt,"Explicit conflicting quote");
  assert.equal(b,failure);
  assert.throws(()=>expand([{...group,passes:[{...finding,id:"unknown"}]}],[tool]));
  assert.throws(()=>expand([{...group,passes:[{...finding,result:"failed"}]}],[tool]));
  assert.throws(()=>expand([{...group,limitation:"incomplete"}],[tool]));
  assert.deepEqual(expand([], [tool]),[]);
});

test("shared passes still need independent support and current evidence for every check", async () => {
  for (const options of [{}, {contrary:true}, {unavailable:true}, {count:1}]) {
    const x = start(rule, ["Show the help command", "Show the option spelling"]);
    await run(x, {count:2, ...options, shared:true});
    assert.equal(completion(x.goal).state === "clear", Object.keys(options).length === 0, completion(x.goal).reason);
    if ("count" in options) assert.equal(assessment(x.s).passed, 1);
  }
});

test("linked tool references survive a checkpoint only as checked, versioned evidence", async () => {
  const { evidenceMode } = await import("../src/goals/evidence-mode.ts");
  if (!evidenceMode("ax") || !evidenceMode("ay")) return;
  const { nameResult } = await import("../src/goals/receipts.ts");
  const { eventId } = await import("../src/goals/witness.ts");
  const { goal, s, c } = start();
  writeFileSync("guide.md", text);
  const tool = toolEvidence({
    type: "commandExecution",
    command: "cat guide.md",
    exitCode: 0,
    aggregatedOutput: text,
  })!;
  nameResult(tool, 3);
  const entries = workReport([c])(
    [
      {
        artifact: "guide.md",
        source: "@E3",
        passes: [{ id: c.id, observed: "The guide includes relay --help in its opening sentence." }],
      },
    ],
    [tool],
  );
  linkTools(entries, [tool]);
  recordVerification(goal, entries);
  capture(goal);
  const needed = expectation(s, c).test!.required;
  let calls = 0;
  const inspectResult: Inspector = async () => {
    calls++;
    return {
      tokens: 9,
      response: JSON.stringify({ reviews: [{ id: 0, ...supported, citations: needed.map(() => 1), facts: [1] }] }),
    };
  };
  await reviewMethods(s, inspectResult, signal, snapshot(root));
  capture(goal);
  assert.equal(assessment(s).items[0].status, "passed");
  const id = c.reports[0].audit!.run!.events[0].id;
  assert.equal(id, eventId(tool));
  saveGoal("receipt", goal);
  const restored = loadGoal("receipt")!;
  const spec = restored.specification!;
  const current = spec.verification!.checks[0];
  const [first] = current.reports;
  assert.equal(first.audit!.run!.events[0].id, id);
  const restatement = { ...first, id: c.id, version: c.version, receipt: "", alternativeReceipt: "" };
  recordVerification(restored, [restatement]);
  await reviewMethods(spec, inspectResult, signal, snapshot(root));
  assert.equal(calls, 1);
  assert.equal(current.reports.length, 1);
  assert.equal(assessment(spec).items[0].status, "passed");
  writeFileSync("guide.md", "no help");
  inspect(restored);
  recordVerification(restored, [restatement]);
  assert.notEqual(assessment(spec).items[0].status, "passed");
});

test("an empty recovery cannot renew a spent check or stop independent work", async () => {
  const { spentRecovery } = await import("../src/goals/observations.ts");
  const { evidenceMode } = await import("../src/goals/evidence-mode.ts");
  const { goal, s } = start(rule, ["Command in guide", "The text is legible"]);
  goal.status = "continue";
  goal.autonomous = { approved: "approved", review: true, evidence: ["Read the guide"], revisions: [] };
  const empty = { verification: [] };
  s.verification!.checks[0].retried = true;
  assert.equal(spentRecovery(goal, empty, 0), false);
  for (const c of s.verification!.checks) c.retried = true;
  assert.equal(spentRecovery(goal, empty, 0), evidenceMode("ay"));
  assert.equal(spentRecovery(goal, empty, 1), false);
  assert.equal(spentRecovery(goal, { ...empty, observations: [{}] }, 0), false);
  assert.equal(spentRecovery(goal, { verification: [{}] }, 0), false);
});

test("an unavailable inspector does not send a finished worker through endless blocked reviews", async () => {
  const { spentRecovery } = await import("../src/goals/observations.ts");
  const { evidenceMode } = await import("../src/goals/evidence-mode.ts");
  const x = start();
  await run(x, { unavailable: true });
  x.goal.autonomous = { approved: "approved", review: true, evidence: ["Checked the guide"], revisions: [] };
  x.goal.status = "continue";
  assert.equal(assessment(x.s).blocked, 1);
  const report = { status: "blocked", verification: [{}] };
  assert.equal(spentRecovery(x.goal, report, 2, false), false);
  assert.equal(spentRecovery(x.goal, report, 2, true), evidenceMode("ay"));
});

test("repair only malformed inspector rows, retain accepted peers and never retry a violation", async () => {
  const { reliability } = await import("../src/goals/reliability.ts");
  if (!reliability("ba")) return;
  const { goal, s } = start(rule, ["First property", "Second property", "Third property"]);
  const receipt = "The measured guide includes a help command, an example and a description.";
  const tool = toolEvidence({
    type: "mcpToolCall",
    server: "library",
    tool: "inspect",
    status: "completed",
    result: { content: [{ text: receipt }] },
  })!;
  const reports = s.verification!.checks.map((c, i) => ({
    id: c.id,
    version: c.version,
    result: "passed",
    implementation: "implemented",
    artifact: "Guide",
    method: "Read all entries",
    receipt,
    limitation: "",
    observed: ["A help command appears.", "The example is present.", "The description is present."][i],
  }));
  linkTools(reports, [tool]);
  recordVerification(goal, reports);
  const count = (i: number) => expectation(s, s.verification!.checks[i]).test!.required.map(() => 1);
  let calls = 0;
  const read: Inspector = async (prompt) => {
    calls++;
    if (calls === 2) {
      assert.match(prompt, /Second property/);
      assert.doesNotMatch(prompt, /First property|Third property/);
      return { tokens: 3, response: JSON.stringify({ reviews: [{ id: 0, ...supported, citations: count(1) }] }) };
    }
    return {
      tokens: 7,
      response: JSON.stringify({
        reviews: [
          { id: 0, ...supported, citations: count(0) },
          {
            id: 1,
            confirmed: "met_relevant_adequate_complete",
            basis: "primary",
            facts: [1],
            observed: "The result is 221, not 220.",
            reason: "The report contradicts the claim and required count.",
            citations: count(1),
          },
          {
            id: 2,
            ...supported,
            concern: "evidence",
            rule: "R001",
            outcome: "violation",
            conclusion: "unsupported",
            reason: "The description is incorrect.",
            citations: count(2),
          },
        ],
      }),
    };
  };
  await reviewMethods(s, read, signal, snapshot(root));
  assert.equal(calls, 2);
  assert.equal(s.reviews!.tokens, 10);
  assert.deepEqual(
    assessment(s).items.map((i) => i.status),
    ["passed", "passed", "failed"],
  );
});

test("strategy review requests an omitted requirement once and preserves its original identity", async () => {
  const { reliability } = await import("../src/goals/reliability.ts");
  if (!reliability("az")) return;
  const x = start("Include a guide and a glossary.", ["Guide", "Glossary"]);
  let calls = 0;
  await reviewStrategies(
    x.s,
    async (_, __, format) => {
      calls++;
      assert.deepEqual((format as any).properties.reviews.items.properties.id.enum, ["R001"]);
      return {
        response: JSON.stringify({
          reviews: calls === 1 ? [] : [{ id: "R001", verdict: "needs_revision", problem: "Missing the glossary example." }],
        }),
        tokens: 5,
      };
    },
    signal,
  );
  assert.equal(calls, 2);
  assert.equal(x.s.protocol!.tokens, 10);
  assert.equal(x.s.review!.readiness!.state, "retry");
});

test("plan corrections can show starting examples without waiving independent objections", async () => {
  const x = start("Include a guide and a glossary.", ["Guide"]);
  const examples = [["F1", "existing guide"]];
  await reviewStrategies(x.s, async (prompt) => {
    assert.match(prompt, /untrusted starting material/);
    const packet = JSON.parse(prompt.split("\n").at(-1)!);
    assert.deepEqual(packet.savedExamples, examples);
    assert.match(packet.original, /glossary/);
    return { response: JSON.stringify({ reviews: [{ id: "R001", verdict: "needs_revision", problem: "Missing glossary" }] }), tokens: 9 };
  }, signal, () => examples);
  assert.equal(x.s.review!.readiness!.state, "retry");
  assert.equal(x.s.protocol!.tokens, 9);
  await reviewStrategies(start().s, async () => assert.fail("unexpected call"), signal,
    () => assert.fail("no source read for an unnecessary review"));
});

test("shared proof policies retain every outcome, fault and observation in order", async () => {
  const { reviewChecks } = await import("../src/goals/strategy-review.ts");
  const x = start();
  const v = contract(x.s,x.c);
  const plans = Array.from({length: 24}, (_,i) => ({
    ...v, expected: "Outcome " + i,
    faults: i % 2 ? ["different fault"] : v.faults,
  }));
  const packet = reviewChecks(plans);
  assert.ok("policies" in packet);
  assert.equal(packet.policies.length,2);
  assert.deepEqual(packet.checks.map(c=>[c.expected,c.method,packet.policies[c.proofIndex]]),
    plans.map(p=>[p.expected,p.method,{depth:p.depth,required:p.obligations,faults:p.faults}]));
});

test("separating test procedures preserves objections and isolates cached decisions", async () => {
  const previous = process.env.RELAY_REVIEW_METHODS;
  try {
    const x = start("Include a guide and a glossary.", ["Guide","Glossary"]);
    process.env.RELAY_REVIEW_METHODS="0";
    await reviewStrategies(x.s,async()=>({response:JSON.stringify({reviews:[{id:"R001",verdict:"accepted",problem:""}]}),tokens:1}),signal);
    process.env.RELAY_REVIEW_METHODS="1";
    await reviewStrategies(x.s,async input=>{
      assert.match(input,/Proof requirements govern the verifier/);
      const packet=JSON.parse(input.split("\n").at(-1)!);
      assert.equal(packet.batch[0].checks.length,2);
      return {response:JSON.stringify({reviews:[{id:"R001",verdict:"needs_revision",problem:"Only the first entry is checked."}]}),tokens:1};
    },signal);
    assert.equal(x.s.review!.readiness!.state,"retry");
  } finally {
    if(previous===undefined)delete process.env.RELAY_REVIEW_METHODS;
    else process.env.RELAY_REVIEW_METHODS=previous;
  }
});

test("planning explains which verification surfaces can exercise behavior",async()=>{
  const {capabilityGuide,profiles}=await import("../src/goals/contracts.ts");
  const names=capabilityGuide.match(/surface \(([^)]+)\)/)?.[1].split(", ");
  assert.deepEqual(names,Object.keys(profiles).filter(k=>(profiles[k as keyof typeof profiles] as string[]).includes("interact")));
  assert.match(capabilityGuide,/fixed result/);
});

test("a retried blocked report with an uncertain independent verdict cannot restart an exhausted review", async () => {
  const { exhaustedBlockers } = await import("../src/goals/observations.ts");
  const blocked = {status:"blocked", check:{}};
  const uncertain = {
    status:"unknown", check:{retried:true},
    report:{result:"blocked", limitation:"The original event log was not recorded."},
  };
  assert.equal(exhaustedBlockers([blocked, uncertain]), true);
  assert.equal(uncertain.status,"unknown");
  assert.equal(exhaustedBlockers([]), false);
  for (const other of [
    {...uncertain,check:{}},
    {...uncertain,check:{retried:true,outdated:true}},
    {...uncertain,report:undefined},
    {...uncertain,report:{result:"blocked",limitation:" "}},
    {...uncertain,report:{...uncertain.report,result:"passed"}},
    ...["pending","outdated","failed","in progress"].map(status=>({...uncertain,status})),
  ]) assert.equal(exhaustedBlockers([blocked,uncertain,other]),false);
});

test("authenticated older single-source confirmations cannot silently re-establish completion",async()=>{
 const x=start();
 await run(x);
 assert.equal(completion(x.goal).state,"clear");
 const audit=x.c.reports.at(-1)!.audit!;
 assert.equal(audit.reviewFormat,"explicit-lines");
 delete audit.reviewFormat;
 audit.verdict.observed="The measured quantity was 221, not 220.";
 audit.verdict.reason="The report contradicts the required value.";
 saveGoal("older-confirmation",x.goal);
 const restored=loadGoal("older-confirmation")!;
 assert.equal(restored.status,"paused");
 const gaps=assessment(restored.specification!).gaps;
 assert.equal(gaps.length,1);
 assert.match(gaps[0].needed!,/older confirmation/);
 assert.equal(gaps[0].report?.audit?.verdict.reason,audit.verdict.reason);
});

test("independent review cannot credit a claimed line absent from the actual grouped observation",async()=>{
 for(const fabricate of [false,true]){
  const x=start();
  const actual=["Run relay --help","Remote access = enabled",...Array.from({length:8},(_,i)=>"Item "+i)].join("\n");
  const tool=toolEvidence({type:"mcpToolCall",server:"library",tool:"inspect",status:"completed",result:{content:[{type:"text",text:actual}]}})!;
  const reports=[{id:x.c.id,version:x.c.version,result:"passed",implementation:"implemented",artifact:"Guide",method:"Read all lines",receipt:actual,limitation:"",observed:"The guide includes the help command."}];
  linkTools(reports,[tool]);
  recordVerification(x.goal,reports);
  await reviewMethods(x.s,async (prompt)=>{
   assert.match(prompt,/Grouped fact keys/);
   const quote=fabricate?"Remote access = disabled":"Run relay --help";
   return {tokens:1,response:JSON.stringify({reviews:[{id:0,...supported,quote,citations:expectation(x.s,x.c).test!.required.map(()=>1)}]})};
  },signal,snapshot(root));
  assert.equal(assessment(x.s).items[0].status,fabricate?"unknown":"passed");
  assert.equal(x.c.reports.at(-1)!.audit!.verdict.quote,undefined);
 }
});

test("literal report labels preserve the original source without treating them as operations",()=>{
  const text="The complete translation report must contain exactly one entry per label with these exact values: Save = Enregistrer; Delete = Supprimer.";
  const x=start(text);
  const v=contract(x.s,x.c);
  assert.equal(v.depth,1);
  assert.equal(v.oracle.source[0].quote,text);
  assert.equal(v.expected,text);
  const more=start(text);
  more.s.protocol=policy(text+" Delete the source afterwards.");
  assert.equal(contract(more.s,more.c).depth,3,"a partial quote cannot lower the floor");
  delete x.s.protocol!.literalLabels;
  assert.equal(contract(x.s,x.c).depth,3,"keep existing policy decisions");
  const check=(source:string,plan=strategy)=>{
    const y=start(source,[source],plan);
    return contract(y.s,y.c).depth;
  };
  assert.equal(check(text,{...strategy,depth:3}),3);
  assert.equal(check(text,{...strategy,kind:"functionality",surfaces:["cli"]}),3);
  assert.equal(check(text.replace("Delete","Password")),4);
  for (const source of [
    "Delete the old records.",
    "Delete files and prepare the report. "+text,
    text+" Then delete the original file.",
    text.replace("Delete = Supprimer", "Delete all = Supprimer"),
    text.replace("Save = Enregistrer", "Delete = Effacer"),
    text.replace("Save = Enregistrer", "Operation = Delete"),
    text.replace("Delete = Supprimer", "Delete = Supprimer; then delete the source"),
    text.replace("report","script"),
  ]) assert.ok(check(source)>=3,source);
});

test("terminal-hosted scenarios require real behavior without inventing a user interface", () => {
  const x = start();
  const part = x.s.requirements![0].meaning!.formalization!.parts[0];
  x.c.method = part.method = "scenario";
  const plan: Strategy = { ...strategy, kind: "functionality", surfaces: ["terminal", "api"], depth: 2 };
  part.strategy = plan;
  const current = contract(x.s, x.c);
  assert.ok(current.capabilities.includes("interact"));
  assert.ok(
    current.obligations.some(
      (line) => line.startsWith("Behavior:") && line.includes("user interface directly"),
    ),
  );
  assert.ok(!current.obligations.includes("UI: behavioral"));
  delete x.s.protocol!.terminalBehavior;
  const legacy = contract(x.s, x.c);
  assert.ok(legacy.obligations.includes("UI: behavioral"));
  assert.notEqual(current.identity, legacy.identity);
  x.s.protocol!.terminalBehavior = true;
  for (const surface of ["desktop", "browser", "mobile"] as const) {
    part.strategy = { ...plan, surfaces: ["terminal", surface] };
    assert.ok(contract(x.s, x.c).obligations.includes("UI: behavioral"));
  }
  part.strategy = { ...plan, views: ["semantic"] };
  const ui = contract(x.s, x.c);
  assert.ok(ui.obligations.includes("UI: semantic"));
  assert.ok(ui.obligations.includes("UI: behavioral"));
});

test("repeat runs against a changed deliverable may challenge but never supply a second independent method", async () => {
  const file = "calc.cjs";
  const request = "Fix calc.cjs so the exported function adds the two numbers.";
  for (const mode of [
    "primary",
    "both",
    "secondary citation",
    "contrary",
    "unattached",
    "high",
    "limitation",
  ]) {
    writeFileSync(file, "module.exports=(a,b)=>a-b");
    const { goal, s, c } = start(
      request,
      ["Add a pair"],
      {
        ...strategy,
        kind: "functionality",
        surfaces: ["api", "filesystem"],
        depth: mode === "high" ? 3 : 2,
        scenarios: ["Call the export with two values"],
        evidence: ["Actual returned sum"],
        fault: "Wrong operation",
      },
      mode === "unattached" ? [] : [join(root, file)],
    );
    writeFileSync(file, "module.exports=(a,b)=>a+b");
    const reports = [
      {
        id: c.id,
        version: c.version,
        result: "passed",
        implementation: "implemented",
        artifact: file,
        method: "Call the exported function",
        observed: "The sum was eleven.",
        receipt: "total 11",
        limitation: mode === "limitation" ? "Missing input" : "",
        alternativeReceipt: "again 11",
      },
    ];
    const tools = ["total", "again"].map(
      (label) =>
        toolEvidence({
          type: "commandExecution",
          command: `node -e 'console.log("${label}",require("./calc.cjs")(9,2))' `,
          exitCode: 0,
          aggregatedOutput: label + " 11",
        })!,
    );
    linkTools(reports, tools);
    recordVerification(goal, reports);
    let count = 0;
    await reviewMethods(
      s,
      async (prompt) => {
        count++;
        assert.match(prompt, /relatedRun/);
        assert.match(prompt, /again 11/);
        const citation = mode === "secondary citation" ? 11 : 1;
        return {
          tokens: 9,
          response: JSON.stringify({
            reviews: [
              {
                id: 0,
                ...supported,
                facts: [citation],
                citations: contract(s, c).obligations.map(() => citation),
                basis: mode === "both" ? "both" : "primary",
                ...(mode === "contrary"
                  ? {
                      outcome: "violation",
                      concern: "evidence",
                      rule: c.requirement,
                      conclusion: "unsupported",
                      counterexample: "Wrong output",
                      reason: "The second call contradicted the first.",
                    }
                  : {}),
              },
            ],
          }),
        };
      },
      signal,
      snapshot(root),
    );
    const item = assessment(s).items[0];
    assert.equal(
      count,
      ["unattached", "high", "limitation"].includes(mode) ? 0 : mode === "secondary citation" ? 2 : 1,
      mode + " " + item.needed,
    );
    assert.equal(item.status === "passed", mode === "primary", mode + " " + item.needed);
    if (mode === "primary") assert.equal(item.report!.audit!.run!.events.length, 2);
  }
  rmSync(file);
});

test("one oversized owner may use lossless packing, never bypass sensitivity or size checks", async t => {
  const prior = process.env.RELAY_STRATEGY_PACKET;
  t.after(() => {
    if (prior === undefined) delete process.env.RELAY_STRATEGY_PACKET;
    else process.env.RELAY_STRATEGY_PACKET = prior;
  });
  for (const enabled of ["0", "1"]) for (const mode of ["shared", "sensitive", "large"]) {
    process.env.RELAY_STRATEGY_PACKET = enabled;
    const {s,c} = start("Include a guide and a glossary.", ["Guide"]);
    s.verification!.checks = Array.from({length: 100}, (_, i) => ({
      ...c, expected: mode === "large" ? i+" "+"long ".repeat(40) :
        mode === "sensitive" ? "password=example" : "Outcome "+i,
    }));
    let calls = 0;
    await reviewStrategies(s, async p => {
      calls++;
      const data = JSON.parse(p.split("\n").at(-1)!);
      assert.equal(data.batch[0].checks.length, 100);
      assert.ok(data.proofText.length);
      return {response:JSON.stringify({reviews:[{id:"R001",verdict:"accepted",problem:""}]}),tokens:1};
    }, signal);
    assert.equal(calls, mode === "shared" ? 1 : 0);
    assert.equal(s.review!.readiness!.state === "retry", mode !== "shared");
  }
});

test("a prohibition on a fixed artifact can use inspection, forbidden behavior still requires interaction", () => {
  const x = start("The guide must not contain a link.", ["No link"]);
  const scenario = {...x.c,method:"scenario" as const};
  const policy = x.s.requirements![0].meaning!.formalization!.parts[0];
  policy.method = "scenario";
  assert.equal(contract(x.s,scenario).capabilities.includes("interact"),false);
  policy.strategy = {...policy.strategy!,kind:"negative"};
  assert.equal(contract(x.s,scenario).capabilities.includes("interact"),true);
});

test("two reads of a preserved code file provide one structural method and contrary context only", async () => {
  const file = "stable.cjs";
  writeFileSync("caller.cjs","require('./stable.cjs')");
  const content = "module.exports=1;";
  writeFileSync(file,content);
  try {
    for(const mode of ["primary","both","high","unattached","behavior"]) {
      const {goal,s,c}=start("Keep stable.cjs unchanged while editing caller.cjs.",["The complete original file is intact."],{
        ...strategy,depth:mode==="high"?3:1,
        kind:mode==="behavior"?"functionality":"structural",
        surfaces:mode==="behavior"?["api"]:["structure"],
        scenarios:["Compare complete source"],evidence:["Full original text"],fault:"Changed source",
      },mode==="unattached"?[]:[join(root,file)]);
      const tools=["first","second"].map(label=>toolEvidence({
        type:"commandExecution",command:`node -e 'console.log("${label}",require("fs").readFileSync("stable.cjs","utf8"))'`,
        exitCode:0,aggregatedOutput:label+" "+content,
      })!);
      const reports=[{id:c.id,version:c.version,result:"passed",implementation:"implemented",
        artifact:file,method:"Read all source text",observed:"The full original text matched.",
        receipt:"first "+content,alternativeReceipt:"second "+content,limitation:""}];
      linkTools(reports,tools);
      recordVerification(goal,reports);
      let count=0;
      await reviewMethods(s,async prompt=>{
        count++;
        assert.match(prompt,/savedAtRequest/);
        assert.match(prompt,/Same preserved source/);
        return {tokens:9,response:JSON.stringify({reviews:[{id:0,...supported,facts:[1],
          citations:contract(s,c).obligations.map(()=>1),basis:mode==="both"?"both":"primary"}]})};
      },signal,snapshot(root));
      const item=assessment(s).items[0];
      assert.equal(count,["primary","both"].includes(mode)?1:0,mode+" "+item.needed);
      assert.equal(item.status==="passed",mode==="primary",mode+" "+item.needed);
    }
  } finally { rmSync(file); rmSync("caller.cjs"); }
});

test("individual review admission checks the entire numbered case against the normal budget", async () => {
  const {reviewAdmission}=await import("../src/goals/adequacy.ts");
  const {standardReviewLimit}=await import("../src/goals/performance.ts");
  const data=(size:number,field="safe",count=23)=>{
    const value={target:{test:{required:Array(count).fill("observe")}},claim:{field},output:{"1":""}};
    value.output[1]="x".repeat(size-JSON.stringify(value).length);
    return JSON.stringify(value);
  };
  assert.equal(reviewAdmission(data(12000),false),"ordinary");
  assert.equal(reviewAdmission(data(12400),true),"extended");
  assert.equal(reviewAdmission(data(12400),false),"oversize");
  assert.equal(reviewAdmission(data(12400,"password=example"),true),"sensitive");
  assert.equal(reviewAdmission(data(900,"password=example"),true),"sensitive");
  assert.equal(reviewAdmission(data(standardReviewLimit),true),"oversize");
  assert.equal(reviewAdmission(data(standardReviewLimit+1),true),"oversize");
  assert.equal(reviewAdmission(data(15000,"safe",300),true),"oversize");
});

test("an exact mapped definition stays in a compact handoff and cannot conceal a missing check",async t=>{
  const {reviewOffer,coversPlan}=await import("../src/goals/review-turn.ts");
  const {instructions}=await import("../src/goals/autonomous.ts");
  const {independentInspection}=await import("../src/goals/inspection.ts");
  const {verificationGuide}=await import("../src/goals/verification.ts");
  const prior=process.env.RELAY_DEFINITION_CONTEXT;
  t.after(()=>{if(prior===undefined)delete process.env.RELAY_DEFINITION_CONTEXT;else process.env.RELAY_DEFINITION_CONTEXT=prior;});
  const definition="Help means the guide.";
  const objective=rule+" "+definition;
  const goal:Goal={objective,references:[],step:0,status:"continue"};
  preserve(goal);
  const s=goal.specification!;
  s.protocol=policy(objective);
  applyReview(goal,[rule,definition].map((quote,i)=>({
    text:quote,source:"P",quote,kind:i?"definition":"required",state:"specified",subject:"guide",
    action:i?"means":"include",object:"command",condition:"",exception:"",links:[],
    parts:[{level:"F2",method:"structure",quote,checks:[quote],strategy}],
  })),review);
  goal.autonomous={revisions:[],plan:{understanding:"Write help",steps:["Provide help"],needs:[],stepRules:[["R001","R002"]],stepRoots:[["R001","R002"]]}};
  approve(goal);
  independentInspection(root).start(goal);
  const approved=approvedDocument(goal);
  delete process.env.RELAY_DEFINITION_CONTEXT;
  assert.equal(reviewOffer(goal),undefined);
  process.env.RELAY_DEFINITION_CONTEXT="1";
  const offer=reviewOffer(goal)!;
  assert.ok(offer);
  assert.ok(coversPlan(goal,offer));
  assert.ok(instructions(goal,true).includes(definition));
  assert.ok(instructions(goal,true).length<instructions(goal).length);
  assert.equal(approvedDocument(goal),approved);
  assert.ok(!coversPlan(goal,offer.slice(1)));
  for(const entry of offer)assert.ok(verificationGuide(goal).includes(entry.id));
  const other=structuredClone(goal);
  other.autonomous!.plan!.stepRules=[["R001"]];
  assert.equal(reviewOffer(other),undefined);
  const row=s.requirements![1];
  row.text="Help means the manual.";
  assert.notDeepEqual(reviewOffer(goal),offer);
  row.meaning!.kind="optional";
  assert.equal(reviewOffer(goal),undefined);
});

test("the reviewer can distinguish separate duties quoted from one sentence across batches", async () => {
  const objective="Include a guide and a glossary.";
  const goal:Goal={objective,references:[],step:0,status:"continue"};
  preserve(goal);
  const s=goal.specification!;
  s.protocol=policy(objective);
  const duties=["Include a guide.","Include a glossary."];
  applyReview(goal,duties.map(text=>({
    text,source:"P",quote:objective,kind:"required",state:"specified",subject:"writer",
    action:"include",object:text,condition:"",exception:"",links:[],
    parts:[{level:"F2",method:"structure",quote:objective,checks:[text],strategy}],
  })),review);
  let seen=0;
  await reviewStrategies(s,async prompt=>{
    seen++;
    assert.ok(prompt.includes(JSON.stringify([objective,[["R001",duties[0]],["R002",duties[1]]]])));
    return {tokens:10,response:JSON.stringify({reviews:[
      {id:"R001",verdict:"accepted",problem:""},
      {id:"R002",verdict:"needs_revision",problem:"Glossary content not checked."},
    ]})};
  },signal);
  assert.equal(seen,1);
  assert.equal(s.review!.readiness!.state,"retry");
});

test("action evidence guidance follows the review rule before the worker acts", async (t) => {
  const { verificationGuide } = await import("../src/goals/verification.ts");
  const old = process.env.RELAY_RECEIPT_INDEX;
  t.after(() => {
    if (old === undefined) delete process.env.RELAY_RECEIPT_INDEX;
    else process.env.RELAY_RECEIPT_INDEX = old;
  });
  process.env.RELAY_RECEIPT_INDEX = "1";
  const x = start();
  assert.doesNotMatch(verificationGuide(x.goal), /Capture live evidence/);
  const part = x.s.requirements![0].meaning!.formalization!.parts[0];
  x.c.method = part.method = "scenario";
  part.strategy = { ...strategy, kind: "functionality", surfaces: ["terminal"], depth: 2 };
  assert.ok(verificationGuide(x.goal).includes("Capture live evidence for " + x.c.id));
  assert.doesNotMatch(verificationGuide(x.goal), /expected rejection or timeout/);
  part.strategy.kind = "temporal";
  assert.match(verificationGuide(x.goal), /expected rejection or timeout/);
  assert.doesNotMatch(verificationGuide(x.goal, true), /expected rejection or timeout/);
  assert.doesNotMatch(verificationGuide(x.goal, true), /Capture live evidence/);
  process.env.RELAY_RECEIPT_INDEX = "0";
  assert.doesNotMatch(verificationGuide(x.goal), /Capture live evidence/);
});

test("using a single live table for high-risk work preserves fault controls and a separate review", async () => {
  const { liveCriteriaOnly, reviewOffer } = await import("../src/goals/review-turn.ts");
  const { instructions } = await import("../src/goals/autonomous.ts");
  const { independentInspection } = await import("../src/goals/inspection.ts");
  const { verificationGuide } = await import("../src/goals/verification.ts");
  const {goal, s, c} = start(rule, [rule], {...strategy, depth:3});
  goal.autonomous = {revisions:[], plan:{
    understanding:"Write help", steps:["Write"], needs:[], stepRules:[["R001"]], stepRoots:[["R001"]]
  }};
  approve(goal);
  independentInspection(root).start(goal);
  const original = approvedDocument(goal);
  assert.equal(reviewOffer(goal), undefined);
  assert.equal(liveCriteriaOnly(goal), true);
  const compact = instructions(goal, true);
  assert.ok(compact.length < instructions(goal).length);
  assert.ok(compact.includes(goal.objective));
  const table = verificationGuide(goal);
  assert.ok(table.includes(c.id));
  assert.ok(table.includes(c.expected));
  assert.match(table, /Isolated known-good control accepted/);
  assert.match(table, /Isolated fault detected/);
  assert.equal(approvedDocument(goal),original);
  assert.equal(reviewOffer(goal), undefined);
  assert.equal(liveCriteriaOnly({...goal, pending:["Please change the plan"]}),false);
  assert.equal(liveCriteriaOnly({...goal, step:1}),false);
  assert.equal(liveCriteriaOnly({...goal, autonomous:{...goal.autonomous,review:true}}),false);
  assert.equal(liveCriteriaOnly({...goal, autonomous:{...goal.autonomous,revisions:["Changed"]}}),false);
  c.retried = true;
  assert.equal(liveCriteriaOnly(goal),false);
  delete c.retried;
  s.protocol!.criteria[0] += " added condition";
  assert.equal(liveCriteriaOnly(goal),false);
  assert.throws(()=>instructions(goal,true),/saved plan has changed/);
});

test("two shared results preserve independent review for each high-depth claim", async t => {
  const prior = process.env.RELAY_DUAL_PROOF;
  t.after(() => {
    if (prior === undefined) delete process.env.RELAY_DUAL_PROOF;
    else process.env.RELAY_DUAL_PROOF = prior;
  });
  const {dualIds,withVerification} = await import("../src/goals/verification.ts");
  const make = () => start(rule, ["Has command", "Has flag"], {...strategy,depth:3});
  const x = make();
  x.goal.autonomous = {revisions:[],plan:{understanding:"Write help",steps:["Write"],needs:[]}};
  approve(x.goal);
  process.env.RELAY_DUAL_PROOF = "0";
  assert.deepEqual(dualIds(x.goal),[]);
  process.env.RELAY_DUAL_PROOF = "1";
  const ids = dualIds(x.goal);
  assert.deepEqual(ids, x.s.verification!.checks.map(c=>c.id));
  const fields = withVerification(x.goal,{properties:{},required:[]},true).properties as any;
  const formats=fields.verification.items.anyOf.filter((f:any)=>f.properties.passes);
  assert.equal(formats.length,1);
  assert.ok(formats[0].required.includes("alternativeReceipt"));
  assert.deepEqual(formats[0].properties.passes.items.properties.id.enum,ids);
  const both={both:true,count:2,dual:"Good sample matched"};
  assert.equal((await run(x,both)).decision,"SUPPORTED");
  assert.equal(assessment(x.s).passed,2);
  for(const change of [{dual:""}, {dual:text}, {dual:"not actually measured"}, {fake:true}, {mutant:true}]) {
    const bad=make();
    await run(bad,{...both,...change});
    assert.equal(assessment(bad.s).passed,0);
    assert.notEqual(completion(bad.goal).state,"clear");
  }
});

test("two agreeing readings can propose a whole list while retaining every local challenge and approval gate",async t=>{
  const {listProposal}=await import("../src/goals/list-plan.ts");
  const {ruleFor}=await import("../src/goals/local-rules.ts");
  const saved=process.env.RELAY_FILE_EXAMPLES;
  process.env.RELAY_FILE_EXAMPLES="1";
  t.after(()=>{if(saved===undefined)delete process.env.RELAY_FILE_EXAMPLES;else process.env.RELAY_FILE_EXAMPLES=saved});
  const dir=mkdtempSync(join(root,"empty-"));
  const clauses=Array.from({length:30},(_,i)=>'File result-'+i+'.txt must contain exactly "value '+i+'".');
  const draft=(quotes:string[])=>quotes.map(quote=>({source:"P",quote,text:quote}));
  const reading={first:draft(clauses),second:draft(clauses),reason:"large",ms:1,unmatched:0};
  const objective=clauses.join(" ");
  const goal:Goal={objective,references:[],step:0,status:"paused",autonomous:{revisions:[]}};
  preserve(goal);
  const spec=goal.specification!;
  spec.protocol=policy(objective);
  const plan=listProposal(objective,reading,dir)!;
  assert.equal(plan.requirements.length,30);
  applyReview(goal,plan.requirements,plan.review,reading);
  assert.equal(spec.review?.readiness?.state,"ready");
  assert.equal(spec.requirements?.length,30);
  assert.equal(goal.autonomous?.approved,undefined);
  assert.equal(assessment(spec).passed,0);
  for(const row of spec.requirements!){
    const checks=spec.verification!.checks.filter(c=>c.requirement===row.id);
    assert.ok(checks.some(c=>!c.challenge));
    assert.ok(checks.filter(c=>c.challenge).length>=6);
    for(const c of checks)assert.ok(ruleFor(spec,contract(spec,c)),c.id);
  }
  const different=structuredClone(reading);
  different.second[0].text="Optional";
  assert.equal(listProposal(objective,different,dir),undefined);
  assert.equal(listProposal(objective,{...reading,second:reading.second.slice(1)},dir),undefined);
  for(const other of [[clauses[0],clauses[0]], [clauses[0],"Ask first."],[clauses[0],"File file.txt must exist."]])
    assert.equal(listProposal(other.join(" "),{...reading,first:draft(other),second:draft(other)},dir),undefined);
  writeFileSync(join(dir,"existing.txt"),"preserve");
  assert.equal(listProposal(objective,reading,dir),undefined);
});

test("strategy review distinguishes a verified empty baseline and invalidates reuse on change",async()=>{
  const x=start("Include a guide and a glossary.", ["Guide","Glossary"]);
  const prompts:string[]=[];
  const run=(empty:boolean)=>reviewStrategies(x.s,async input=>{
    prompts.push(input);
    return {response:JSON.stringify({reviews:[{id:"R001",verdict:"accepted",problem:""}]}),tokens:1};
  },signal,undefined,empty);
  await run(true);
  await run(true);
  await run(false);
  assert.equal(prompts.length,2);
  assert.match(prompts[0],/observed an empty project directory/);
  assert.doesNotMatch(prompts[1],/observed an empty project directory/);
  assert.doesNotMatch(prompts[0],/describes a forbidden example/);
});

test("later strategy feedback binds only to the last complete reviewed proposal",async()=>{
  const {finalReview}=await import("../src/goals/coverage.ts");
  const text="Include a guide and a glossary.";
  const goal:Goal={objective:text,step:0,references:[],status:"continue",autonomous:{revisions:[]}};
  preserve(goal);
  goal.specification!.protocol=policy(text);
  const row={text,source:"P",quote:text,kind:"required",state:"specified",subject:"guide",action:"include",
    object:"command",condition:"",exception:"",links:[],
    parts:[{level:"F2",method:"structure",quote:text,checks:["Guide","Glossary"],strategy}]};
  const seen:(number[]|undefined)[]=[];
  let reviews=0;
  await finalReview(goal,[row],undefined,async (_extra,_scope,disputed)=>{
    seen.push(disputed);
    return {requirements:[row],review:{...review,
      recheck:seen.length===1?["Check the original wording."]:[],decisions:[{inputs:["A1"],targets:[1],outcome:"keep" as const,reason:"Required.",source:"",quote:""}],
      resolved:seen.length===1?[]:["Checked the guide and glossary."]}};
  },()=>{},signal,async()=>{
    reviews++;
    return {response:JSON.stringify({reviews:[{id:"R001",verdict:"needs_revision",problem:"Verify the glossary separately."}]}),tokens:1};
  });
  assert.deepEqual(seen,[undefined,undefined,[1]]);
  assert.equal(reviews,2);
  assert.equal(goal.specification!.review!.readiness!.state,"retry");
});

test("joint review context keeps every assigned check and does not create an extra model call", async t=>{
  const prior=process.env.RELAY_STRATEGY_PACKET;
  t.after(()=>{if(prior===undefined) delete process.env.RELAY_STRATEGY_PACKET;else process.env.RELAY_STRATEGY_PACKET=prior;});
  process.env.RELAY_STRATEGY_PACKET="1";
  const {s,c}=start("Include a guide and a glossary.",["Compare both documents."]);
  const row=s.requirements![0];
  const ids=Array.from({length:13},(_,i)=>"R"+String(i+1).padStart(3,"0"));
  s.requirements=ids.map(id=>({...row,id}));
  s.verification!.checks=ids.map((requirement,i)=>({...c,requirement,id:"VER-"+String(i+1).padStart(4,"0")}));
  const seen:string[]=[];
  let calls=0;
  await reviewStrategies(s,async input=>{
    calls++;
    assert.match(input,/Joint tests/);
    const {batch}=JSON.parse(input.split("\n").at(-1)!);
    const reviews=batch.map((entry:{id:string;checks:unknown[]})=>{
      seen.push(entry.id);
      assert.equal(entry.checks.length,1);
      return {id:entry.id,verdict:"accepted",problem:""};
    });
    return {tokens:1,response:JSON.stringify({reviews})};
  },signal);
  assert.deepEqual(seen,ids);
  assert.equal(calls,2);
});

test("coverage accepts complete paragraphs without dropping or reordering clauses",async()=>{
  const {coversClauses}=await import("../src/goals/local-coverage.ts");
  const a='File a.txt must contain exactly "A. B".', b='File b.txt must contain exactly "B".';
  for(const gap of [" ","\r\n","  ","\t"]){
    const request=a+gap+b;
    assert.ok(coversClauses(request,[a,b]));
    for(const quotes of [[a],[b,a],[a,a],[a,b,b],[a.replace("A. B","A"),b]])
      assert.equal(coversClauses(request,quotes),false);
    assert.equal(coversClauses(request+" Do not publish.",[a,b]),false);
  }
});

test("verbatim readings expand explicit null only and retain qualifications and original input",async t=>{
  const {quoteReading}=await import("../src/goals/quote-reading.ts");
  const {draftSchema}=await import("../src/goals/meaning.ts");
  const old=process.env.RELAY_QUOTE_READING;
  t.after(()=>{if(old===undefined)delete process.env.RELAY_QUOTE_READING;else process.env.RELAY_QUOTE_READING=old});
  delete process.env.RELAY_QUOTE_READING;
  assert.equal(quoteReading(),undefined);
  process.env.RELAY_QUOTE_READING="1";
  const reader=quoteReading()!;
  assert.notDeepEqual(reader.schema,draftSchema);
  const requirements=[{text:null,quote:"Do not publish.",source:"P"},
    {text:"Only after approval.",quote:"after approval",source:"V1"},
    {text:null,quote:"",source:"F1"},{quote:"Omitted",source:"P"}];
  const result=reader.expand({requirements,guidance:["authority"]});
  assert.deepEqual(result.requirements,[{...requirements[0],text:"Do not publish."},...requirements.slice(1)]);
  assert.equal(requirements[0].text,null);
  assert.deepEqual(result.guidance,["authority"]);
});

test("numbered acknowledgments still require each individual offered check",async t=>{
  const {reviewPrompt,withReview,reviewed}=await import("../src/goals/review-turn.ts");
  const old=process.env.RELAY_REVIEW_NUMBERS;
  t.after(()=>{if(old===undefined)delete process.env.RELAY_REVIEW_NUMBERS;else process.env.RELAY_REVIEW_NUMBERS=old});
  const numbers=Array.from({length:20},(_,i)=>i*2+1);
  const offer=numbers.map(n=>({id:"VER-"+String(n).padStart(4,"0"),obligation:"check"}));
  const ok=(reviewedChecks:unknown)=>reviewed(offer,{status:"done",reviewedChecks});
  delete process.env.RELAY_REVIEW_NUMBERS;
  assert.equal(ok(numbers),false);
  process.env.RELAY_REVIEW_NUMBERS="1";
  assert.match(reviewPrompt(false,offer),/integer suffix/);
  assert.equal(withReview({required:[],properties:{}},offer).properties.reviewedChecks.items.type,"integer");
  assert.ok(ok([...numbers].reverse()));
  assert.ok(ok(offer.map(c=>c.id)));
  for(const first of [3,0,-1,1.1,"1","VER-0001","1-39",10001,null])
    assert.equal(ok([first,...numbers.slice(1)]),false);
  assert.equal(ok([20]),false);
  offer[0].id="VER-10001";
  assert.equal(ok(numbers),false);
  assert.doesNotMatch(reviewPrompt(false,offer),/integer suffix/);
});

test("passage citations preserve selected text, omissions, ordering, duplicates and explicit interpretations",async t=>{
  const {quoteReading}=await import("../src/goals/quote-reading.ts");
  const {draftSchema}=await import("../src/goals/meaning.ts");
  const original=structuredClone(draftSchema);
  const old=process.env.RELAY_PASSAGE_READING;
  t.after(()=>{if(old===undefined)delete process.env.RELAY_PASSAGE_READING;else process.env.RELAY_PASSAGE_READING=old});
  process.env.RELAY_PASSAGE_READING="1";
  const lines=["Do not publish.","Write a report.","Use plain language.","Cite sources.","Include costs.","Exclude private data."];
  function draft(objective:string){
    const goal:Goal={objective,references:[],step:0,status:"paused",autonomous:{revisions:[]}};
    preserve(goal);
    return goal;
  }
  const goal=draft(lines.join("\n"));
  const reader=quoteReading(goal)!;
  const full={source:"P",quote:lines[1],text:"Write the requested report."};
  const item=(n:number)=>({source:"P",quote:lines[n-1],text:lines[n-1]});
  const data={requirements:[5,full,1,1],guidance:["authority"]};
  assert.deepEqual(reader.expand(data),{...data,requirements:[item(5),full,item(1),item(1)]});
  assert.equal(data.requirements[0],5);
  for(const n of [0,7,1.5,-1,NaN])assert.throws(()=>reader.expand({requirements:[n]}),/passage/);
  assert.deepEqual(draftSchema,original);
  assert.equal(quoteReading(draft([...lines,lines[0]].join("\n")))?.advice.includes("citation index")??false,false);
  goal.autonomous!.revisions.push("Change the report.");
  assert.equal(quoteReading(goal)?.advice.includes("citation index")??false,false);
});

test("numbered citations cannot turn a missed, reordered or qualified duty into an approved list",async t=>{
  const {quoteReading}=await import("../src/goals/quote-reading.ts");
  const {listProposal}=await import("../src/goals/list-plan.ts");
  const {candidates}=await import("../src/goals/reconciliation.ts");
  for(const key of ["RELAY_PASSAGE_READING","RELAY_FILE_EXAMPLES"]){
    const old=process.env[key];
    t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old;});
    process.env[key]="1";
  }
  const dir=mkdtempSync(join(root,"citations-"));
  const clauses=Array.from({length:6},(_,i)=>'File result-'+i+'.txt must contain exactly "value '+i+'".');
  function propose(lines:string[],other:unknown[]){
    const objective=lines.join("\n");
    const goal:Goal={objective,references:[],step:0,status:"paused",autonomous:{revisions:[]}};
    preserve(goal);
    const reader=quoteReading(goal)!;
    const extract=(requirements:unknown[])=>candidates(reader.expand({requirements}).requirements);
    return listProposal(objective,{first:extract(lines.map((_,i)=>i+1)),second:extract(other),
      reason:"independent",ms:1,unmatched:0},dir);
  }
  const ids=[1,2,3,4,5,6];
  assert.ok(propose(clauses,ids));
  for (const other of [ids.slice(1),[1,2,3,4,5,5],[2,1,3,4,5,6],
    [{source:"P",quote:clauses[0],text:"Optional"},...ids.slice(1)]]){
    assert.equal(propose(clauses,other),undefined);
  }
  assert.equal(propose([...clauses,"Do not create any file before confirmation."],[...ids,7]),undefined);
});

test("partial strategy reviews retain distinct duties even when a sibling was already reviewed",async()=>{
  const {s,c}=start("Include a guide and a glossary.",["Read the guide."]);
  const row=s.requirements![0];
  const other={...row,id:"R002",text:"Include a glossary.",quote:"Include a glossary and an index."};
  s.requirements!.push(other);
  const sibling={...c,id:"VER-0002",requirement:other.id,expected:"Read the glossary."};
  s.verification!.checks.push(sibling);
  const batches:string[][]=[];
  const run=()=>reviewStrategies(s,async input=>{
    for (const duty of [row,other]) assert.ok(input.includes(JSON.stringify([duty.id,duty.text])));
    const {batch}=JSON.parse(input.split("\n").at(-1)!);
    const ids=batch.map((v:{id:string})=>v.id);
    batches.push(ids);
    return {tokens:1,response:JSON.stringify({reviews:ids.map((id:string)=>({id,verdict:"accepted",problem:""}))})};
  },signal);
  await run();
  c.expected="Check the guide contents.";
  await run();
  other.text="Include a bilingual glossary.";
  await run();
  assert.deepEqual(batches,[["R001","R002"],["R001"],["R001","R002"]]);
});
