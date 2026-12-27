import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import type { Goal } from "../src/goals/goal.ts";
import type { Inspector } from "../src/goals/inspection.ts";
import type { Verdict } from "../src/goals/adequacy.ts";
const home = mkdtempSync(join(tmpdir(), "relay-adequacy-"));
process.env.CODEX_HOME = join(home, ".codex");
test.after(() => rmSync(home, { recursive: true, force: true }));
const { preserve, reviewRequest } = await import("../src/goals/specification.ts");
const { applyReview } = await import("../src/goals/coverage.ts");
const { verificationGuide, assessment, recordDiscoveries, recordVerification, withVerification } = await import(
  "../src/goals/verification.ts"
);
const { observe, checkCompletion } = await import("../src/goals/observations.ts");
const { completion, inspectSaved } = await import("../src/goals/completion.ts");
const { capture, inspect } = await import("../src/goals/regression.ts");
const { loadGoal, saveGoal, checkpointSchema } = await import("../src/goals/goal.ts");
const { linkTools } = await import("../src/goals/adequacy.ts");
const { toolEvidence } = await import("../src/goals/evidence.ts");
const { reviewMethods: review } = await import("../src/goals/methods.ts");
const { snapshot } = await import("../src/goals/evidence.ts");
for (const file of ["restore-test.mjs", "compare.mjs", "check-privileges.mjs", "exists.mjs", "restore.mjs"])
  writeFileSync(join(home, file), "inspectAndCompare();");
function reviewMethods(...[spec, read, signal, project]: Parameters<typeof review>) {
  return review(spec, read, signal, project ?? snapshot(home));
}
const { independentInspection } = await import("../src/goals/inspection.ts");
const signal = new AbortController().signal;
const rule = (text: string) => ({
  text,
  quote: text,
  state: "specified",
  kind: "required",
  source: "P",
  condition: "",
  exception: "",
  groups: [],
  links: [],
});
function goal(...items: { text: string; [key: string]: unknown }[]) {
  const g: Goal = { objective: items.map((r) => r.text).join("\n"), references: [], status: "paused", step: 0 };
  preserve(g);
  applyReview(g, items, {
    questions: [],
    findings: [],
    limitations: [],
    allowed: "Use it",
    forbidden: "Break it",
  });
  return g;
}
const backup = () => goal(rule("The backup must restore the original records."));
const yes: Verdict = {
  outcome: "met",
  facts: [1],
  observed: "The fixture recorded the requested result.",
  concern: "none",
  rule: "",
  basis: "primary",
  assumptions: "",
  relevance: "yes",
  adequacy: "adequate",
  coverage: "complete",
  conclusion: "supported",
  reason: "The observed comparison covers the original records.",
  missing: "",
  counterexample: "",
  recommendation: "",
};
const no: Verdict = {
  outcome: "unverified",
  facts: [1],
  observed: "Only the name was checked.",
  concern: "evidence",
  rule: "R001",
  basis: "neither",
  assumptions: "",
  relevance: "no",
  adequacy: "insufficient",
  coverage: "unknown",
  conclusion: "unsupported",
  reason: "Only a name was inspected.",
  counterexample: "the file were corrupted.",
  missing: "Recovery evidence.",
  recommendation: "Restore in isolation and compare.",
};
const answer = (...reviews: Verdict[]) => ({
  response: JSON.stringify({ reviews: reviews.map((v, id) => ({ id, ...v })) }),
  tokens: 18,
  usage: { input: 12, output: 6, cached: 0, reasoning: 1 },
});
const read: Inspector = async () => answer(yes);
const tool = (text: string, command = "node restore-test.mjs", exitCode = 0) =>
  toolEvidence({ type: "commandExecution", command, aggregatedOutput: text, exitCode })!;
const result = "Recovered 32 of 32 records, zero differences.";
function report(observed = result, id = "VER-0001") {
  return {
    id,
    version: 1,
    method: "Restored and compared all records",
    artifact: "backup.bin",
    observed,
    receipt: observed,
    result: "passed",
    implementation: "implemented",
    limitation: "",
  };
}
function submit(g: Goal, tools = [tool(result)], raw = report()) {
  linkTools([raw], tools);
  recordVerification(g, [raw]);
}
test("a real command can succeed but answer the wrong question; the counterexample survives restart and steers recovery", async () => {
  const g = backup(),
    s = g.specification!;
  independentInspection(home).start(g);
  writeFileSync(join(home, "backup.bin"), "corrupt");
  const output = execFileSync("node", ["-e", "console.log('exists:',require('fs').existsSync('backup.bin'))"], {
    cwd: home,
    encoding: "utf8",
  }).trim();
  const weak = report(output);
  weak.method = "Checked the name of the backup";
  submit(g, [tool(output, "node -e \"fs.existsSync('backup.bin')\"")], weak);
  assert.equal(completion(g).state, "checks");
  await reviewMethods(
    s,
    async (prompt, _, schema) => {
      assert.match(prompt, /existsSync/);
      assert.match(prompt, /original records/);
      assert.match(JSON.stringify(schema), /counterexample/);
      return answer(no);
    },
    signal,
  );
  assert.equal(s.inspection!.tokens, 18);
  assert.equal(s.inspection!.usage!.reasoning, 1);
  assert.match(
    reviewRequest(g, "review R001")!,
    /Execution succeeded.*Evidence observed.*Relevant no.*Method insufficient.*Coverage unknown.*Conclusion unsupported/,
  );
  g.note = { current: "Backup", decisions: "", verified: "Found file", remaining: "", next: "" };
  g.status = "done";
  checkCompletion(g);
  assert.equal(g.status, "continue");
  saveGoal("weak", g);
  const next = loadGoal("weak")!;
  assert.match(verificationGuide(next), /corrupted.*Restore in isolation/);
  submit(next, [tool(output, "node -e \"fs.existsSync('backup.bin')\"")], weak);
  await reviewMethods(next.specification!, read, signal);
  assert.equal(next.specification!.reviews!.calls, 1);
  next.status = "done";
  checkCompletion(next);
  assert.equal(next.status, "blocked");
  submit(next);
  await reviewMethods(next.specification!, read, signal);
  assert.equal(next.specification!.reviews!.calls, 2);
  assert.equal(completion(next).state, "clear");
  saveGoal("verified", next);
  const restored = loadGoal("verified")!;
  assert.equal(completion(restored).state, "clear");
  restored.specification!.verification!.checks[0].reports.at(-1)!.observed = "Different observation";
  assert.equal(completion(restored).state, "checks");
});
test("no receipt, copied verdict, unrelated worker, truncated, printed, missing or failed output never calls Luna or certifies", async () => {
  for (const tools of [
    [],
    [tool("unrelated result")],
    [tool(result, "node test", 1)],
    [tool(result + "x".repeat(1650))],
    [tool(result, "echo fixed-answer")],
  ]) {
    const g = backup(),
      s = g.specification!;
    const invented = { ...report(), audit: { verdict: yes } };
    linkTools([report()], [tool(result)]);
    submit(g, tools, invented);
    await reviewMethods(s, read, signal);
    assert.equal(s.reviews!.calls, 0);
    assert.equal(completion(g).state, "checks");
  }
  for (const status of ["blocked", "failed", "unknown", "in progress"]) {
    const g = backup();
    submit(g, [tool(result)], { ...report(), result: status, limitation: "Access denied." });
    await reviewMethods(g.specification!, read, signal);
    assert.equal(g.specification!.reviews, undefined);
    assert.notEqual(completion(g).state, "clear");
  }
});
test("batch independent workers, preserve separate results and reject partial, unsupported or contradictory verdicts", async () => {
  const g = goal(rule("Restore all records."), rule("Preserve all files.")),
    s = g.specification!;
  const duplicate = {
    ...yes,
    outcome: "unverified" as const,
    conclusion: "unsupported" as const,
    rule: "R002",
    concern: "coverage" as const,
    coverage: "partial" as const,
    missing: "Inspect every file.",
  };
  const second = report("All 42 paths and content hashes match", "VER-0002");
  submit(g);
  submit(g, [tool(second.observed, "node compare.mjs")], second);
  let seen = "";
  await reviewMethods(
    s,
    async (p) => {
      seen = p;
      return answer(yes, duplicate);
    },
    signal,
  );
  assert.match(seen, /Preserve all files/);
  assert.match(seen, /Restore all records/);
  assert.equal(s.reviews!.calls, 1);
  assert.equal(assessment(s).passed, 1);
  assert.match(verificationGuide(g), /Inspect every file/);
  for (const verdict of [
    { ...yes, conclusion: "unsupported" as const },
    { ...yes, relevance: "uncertain" as const },
    { ...yes, counterexample: "It can omit a file." },
    { ...yes, adequacy: "partial" as const },
  ]) {
    const x = backup();
    submit(x);
    await reviewMethods(x.specification!, async () => answer(verdict), signal);
    assert.equal(completion(x).state, "checks");
  }
});
test("invalid or unavailable review fails closed, avoids repeated calls and does not lose unrelated work", async () => {
  for (const response of [
    "bad",
    JSON.stringify({ reviews: [] }),
    answer(yes, yes).response,
    JSON.stringify({ reviews: [{ id: 0, adequacy: "adequate" }] }),
    "",
  ]) {
    const g = backup();
    submit(g);
    await reviewMethods(
      g.specification!,
      async () => {
        if (!response) throw Error("offline");
        return { response, tokens: 12 };
      },
      signal,
    );
    await reviewMethods(g.specification!, read, signal);
    assert.equal(g.specification!.reviews!.calls, 1);
    const {evidenceMode}=await import("../src/goals/evidence-mode.ts");
    if (evidenceMode("ay")) {
      const audit = g.specification!.verification!.checks[0].reports[0].audit!;
      assert.match(audit.verdict.reason,response ? /could not validate/ : /unavailable/);
      assert.equal(audit.unavailable,true);
    }
    assert.equal(completion(g).state, "checks");
  }
});
test("measured facts need observed evidence; deterministic failure and uncovered conditions do not call a model", async () => {
  const row = { ...rule("Respond in at most 500 ms."), logic: '["lte","latency","500","ms"]' };
  for (const value of ["400", "600", ""]) {
    const g = goal(row),
      s = g.specification!;
    const receipt = "Measured response time " + value + " ms";
    const sample = {
      id: "R001",
      revision: 1,
      sample: "first request",
      evidence: "Measured the actual response time.",
      receipt,
      facts: value ? JSON.stringify({ latency: { value, unit: "ms" } }) : "{}",
    };
    linkTools([sample], [tool(receipt)]);
    observe(g, [sample]);
    assert.notEqual(completion(g).state, "clear");
    await reviewMethods(s, read, signal);
    assert.equal(s.reviews?.calls ?? 0, value === "400" ? 1 : 0);
    assert.equal(completion(g).state === "clear", value === "400");
  }
});
test("a weak exclusion never removes a rule, definitions travel with it, equivalent searches are rejected locally and improved methods can pass", async () => {
  const g = goal(
    rule("Build a reporting service."),
    {
      ...rule("Every administrative endpoint requires MFA."),
      governs: ["admin"],
      scope: { feature: false, allOf: [], definitions: [] },
      links: [{ relation: "defined_by", target: 3 }],
    },
    { ...rule("MFA means a password plus a second factor."), kind: "definition" },
  );
  const s = g.specification!;
  const evidence = "routes.ts | Export | admin=false";
  const row = {
    feature: "Export",
    artifact: "routes.ts",
    requirement: "R001",
    categories: [],
    absent: ["admin"],
    evidence,
  };
  const record = (cmd: string) => recordDiscoveries(g, [row], undefined, [tool(evidence, cmd)]);
  record("node -e \"endpoint.includes('/admin')\"");
  assert.deepEqual(s.discoveries![0].absent, []);
  await reviewMethods(
    s,
    async (p) => {
      assert.match(p, /second factor/);
      assert.match(p, /endpoint.includes/);
      return answer({
        ...no,
        counterexample: "an admin operation has a public-looking address.",
        recommendation: "Inspect the actual privileges.",
      });
    },
    signal,
  );
  assert.deepEqual(s.discoveries![0].absent, []);
  assert.match(verificationGuide(g), /actual privileges/);
  record("node -e \"endpoint.includes('admin/')\"");
  await reviewMethods(s, read, signal);
  assert.equal(s.reviews!.calls, 1);
  assert.equal(s.reviews!.reused, 1);
  assert.ok(assessment(s).gaps.some((i) => i.check.uncertainScope));
  record("node check-privileges.mjs");
  await reviewMethods(s, read, signal);
  assert.equal(s.reviews!.calls, 2);
  assert.deepEqual(s.discoveries![0].absent, ["admin"]);
  assert.ok(!assessment(s).gaps.some((i) => i.check.discovery));
  delete s.discoveries![0].audit;
  inspectSaved(g);
  assert.ok(assessment(s).gaps.some((i) => i.check.uncertainScope));
});
test("tracked edits invalidate a cached review, old unreviewed checkpoints reopen, and builder schema asks for the receipt", async () => {
  const g = backup(),
    s = g.specification!;
  assert.match(JSON.stringify(withVerification(g, checkpointSchema)), /receipt/);
  writeFileSync(join(home, "backup.bin"), "version one");
  submit(g);
  capture(g, [], home);
  await reviewMethods(s, read, signal);
  assert.equal(completion(g).state, "clear");
  writeFileSync(join(home, "backup.bin"), "version two");
  inspect(g, home);
  assert.equal(completion(g).state, "checks");
  submit(g);
  await reviewMethods(s, read, signal);
  assert.equal(s.reviews!.calls, 2);
  delete s.verification!.checks[0].reports[0].audit;
  delete s.verification!.checks[0].reports.at(-1)!.audit;
  g.status = "done";
  inspectSaved(g);
  assert.equal(g.status, "paused");
});
test("repeating rejected methods stops a verification loop while other independent work stays runnable", async () => {
  for (const g of [backup(), goal(rule("Restore all records."), rule("Publish the guide."))]) {
    const s = g.specification!;
    g.status = "continue";
    g.note = { current: "Backup", decisions: "", verified: "Found file", remaining: "", next: "" };
    submit(g);
    await reviewMethods(s, async () => answer(no), signal);
    checkCompletion(g);
    assert.equal(g.status, "continue");
    submit(g);
    await reviewMethods(s, read, signal);
    checkCompletion(g);
    assert.equal(g.status, "continue");
    assert.equal(!!s.verification!.checks[0].retried, s.requirements!.length === 1);
    submit(g);
    await reviewMethods(s, read, signal);
    checkCompletion(g);
    assert.equal(g.status, s.requirements!.length === 1 ? "blocked" : "continue");
    assert.equal(s.reviews!.calls, 1);
  }
});
test("shared inspector reviews a small incremental turn, then skips unchanged evidence on the next turn", async () => {
  const isolated = mkdtempSync(join(home, "session-")),
    g = backup(),
    s = g.specification!;
  writeFileSync(join(isolated, "restore-test.mjs"), "restoreAndCompare()");
  const session = independentInspection(isolated);
  session.start(g);
  submit(g);
  await session.review(g, [], false, read, signal);
  assert.equal(completion(g).state, "clear");
  await session.review(g, [], true, read, signal);
  assert.equal(s.inspection!.calls, 1);
});
test("an edited verification script reopens its result even when the reported artifact and command are unchanged", async () => {
  const root = mkdtempSync(join(home, "scripts-"));
  const g = backup(),
    s = g.specification!;
  writeFileSync(join(root, "restore-test.mjs"), "restoreAndCompare()");
  submit(g);
  capture(g, [], root);
  await reviewMethods(s, read, signal, snapshot(root));
  assert.equal(assessment(s).passed, 1);
  writeFileSync(join(root, "restore-test.mjs"), "checkFileName()");
  inspect(g, root);
  assert.equal(assessment(s).passed, 0);
  submit(g);
  capture(g, [], root);
  await reviewMethods(s, async () => answer(no), signal, snapshot(root));
  assert.equal(s.reviews!.calls, 2);
  assert.equal(assessment(s).passed, 0);
});
const model = { model: "fixture", modelReasoningEffort: "low" as const };
const { approve, workSchema, approvedDocument } = await import("../src/goals/autonomous.ts");
const { defaultGoalSchema } = await import("../src/goals/goal.ts");
const { builderSchema } = await import("../src/pair/pair.ts");
test("Default, Autonomous, Pair and Lean retain the same evidence gate, one approval and focused recovery", async () => {
  for (const mode of ["Default", "Autonomous", "Pair", "Lean"]) {
    const g = backup(),
      s = g.specification!;
    if (mode !== "Default") {
      g.autonomous = {
        revisions: [],
        plan: { understanding: g.objective, steps: ["Restore and compare"], needs: [] },
      };
      if (mode === "Pair" || mode === "Lean")
        g.pair = { planner: model, builder: model, optimized: mode === "Lean" };
      approve(g);
      g.autonomous.evidence = [result];
    }
    const before = g.autonomous ? approvedDocument(g) : "";
    const schema = withVerification(
      g,
      g.pair ? builderSchema(true) : g.autonomous ? workSchema : defaultGoalSchema,
    );
    assert.match(JSON.stringify(schema), /receipt/);
    g.note = { current: "Backup", decisions: "", verified: "Found file", remaining: "", next: "" };
    submit(g, [tool("Only checked file path", "node exists.mjs")], report("Only checked file path"));
    await reviewMethods(s, async () => answer(no), signal);
    g.status = "done";
    checkCompletion(g);
    assert.equal(g.status, "continue", mode);
    assert.match(verificationGuide(g, !!g.pair), /Restore in isolation/);
    submit(g);
    await reviewMethods(s, read, signal);
    g.status = "done";
    checkCompletion(g);
    assert.equal(g.status, "done", mode);
    if (g.autonomous) assert.equal(approvedDocument(g), before);
  }
});
test("Adaptive takes the final tool result after many reads and improves a weak method once without a new approval", async () => {
  const { execute } = await import("../src/adaptive/run.ts");
  const g = backup(),
    s = g.specification!;
  g.autonomous = {
    revisions: [],
    plan: {
      understanding: g.objective,
      steps: ["Restore and compare"],
      needs: [],
      schedule: { strategy: "solo", reason: "One step", jobs: [{ after: [], brief: "Inspect", files: [] }] },
    },
  };
  g.adaptive = {
    planner: model,
    builder: model,
    calls: 0,
    planningMs: 0,
    executionMs: 0,
    overlapMs: 0,
    plannerTokens: 0,
    builderTokens: 0,
  };
  approve(g);
  const before = approvedDocument(g);
  const cli = join(home, "adaptive-review.mjs");
  writeFileSync(
    cli,
    `
 import {createInterface} from "node:readline";
 const send=message=>console.log(JSON.stringify(message));
 for await(const line of createInterface({input:process.stdin})){
  const {id,params}=JSON.parse(line);
  if(id===1)send({id,result:{}});
  if(id===2)send({id,result:{thread:{id:"test-thread"}}});
  if(id===3){
   if(!JSON.stringify(params.outputSchema).includes("receipt"))process.exit(1);
   send({id,result:{turn:{id:"turn"}}});
   const event=(method,values)=>send({method,params:{threadId:params.threadId,...values}});
   const corrected=params.input[0].text.includes("Restore in isolation");
   const v=corrected?${JSON.stringify(report())}:${JSON.stringify({ ...report("Only checked file path"), method: "Check path" })};
   for(let i=0;i<12;i++)event("item/completed",{item:{type:"commandExecution",command:"cat page"+i,aggregatedOutput:"Another page "+i,exitCode:0}});
   event("item/completed",{item:{type:"commandExecution",command:corrected?"node restore.mjs":"node exists.mjs",aggregatedOutput:v.observed,exitCode:0}});
   const text=JSON.stringify({results:[{step:1,action:v.method,evidence:v.observed}],verification:[v],trackedFiles:[],blocker:""});
   event("item/completed",{item:{type:"agentMessage",text}});
   event("turn/completed",{turn:{status:"completed"}});
  }
 }
 `,
  );
  const calls: string[] = [];
  await execute(g, {
    cli,
    home,
    thread: "test-thread",
    options: { sandboxMode: "read-only" },
    signal: AbortSignal.timeout(6000),
    previousTokens: 0,
    messages: { chat: [], draft: "", notice: "", pending: [] },
    save() {},
    async inspectChanges() {
      await reviewMethods(
        s,
        async (p) => {
          calls.push(p);
          return answer(p.includes("node restore.mjs") ? yes : no);
        },
        signal,
      );
    },
  });
  assert.equal(g.status, "done");
  assert.equal(g.adaptive.calls, 2);
  assert.equal(calls.length, 2);
  assert.match(calls[0], /exists.mjs/);
  assert.match(calls[1], /restore.mjs/);
  assert.equal(approvedDocument(g), before);
});

test("an imagined second subject is informational only when direct proof already passes", async () => {
  const g = goal(rule("The application's saved dashboard must open offline."));
  const output = "Dashboard 42 ready offline. All three saved cards opened.";
  const item = { ...report(output), artifact: "Dashboard 42", method: "Restart offline and open saved cards" };
  const ingest = () => submit(g, [tool(output, "open-offline 42")], item);
  ingest();
  const verdict: Verdict = {
    ...yes,
    concern: "speculation",
    rule: "R001",
    reason: "The saved dashboard opened offline.",
    counterexample: "Another dashboard might require a network.",
  };
  await reviewMethods(
    g.specification!,
    async (prompt) => {
      assert.match(prompt, /"focus":\["R001"\]/);
      assert.doesNotMatch(prompt, /Cover the full set/);
      return answer(verdict);
    },
    signal,
  );
  assert.equal(completion(g).state, "clear");
  assert.match(reviewRequest(g, "review R001")!, /Outside this check: Another dashboard/);
  assert.doesNotMatch(verificationGuide(g), /Another dashboard/);
  ingest();
  await reviewMethods(g.specification!, read, signal);
  assert.equal(g.specification!.reviews!.calls, 1);
});

test("full-set coverage and genuine ambiguity still block work with a cited reason", async () => {
  for (const [text, concern] of [
    ["Every invoice must display its tax amount.", "coverage"],
    ["The report must include the approved total.", "ambiguity"],
  ] as const) {
    const g = goal(rule(text));
    submit(g);
    await reviewMethods(
      g.specification!,
      async (prompt) => {
        if (concern === "coverage") assert.match(prompt, /Cover the full set/);
        return answer({
          ...no,
          concern,
          reason: concern === "coverage" ? "Only one invoice was checked." : "Two totals are marked approved.",
        });
      },
      signal,
    );
    assert.equal(completion(g).state, "checks");
    assert.ok(verificationGuide(g).includes("R001 (" + concern + ")"));
  }
});

test("unrelated citations cannot steer recovery and speculation cannot excuse incomplete evidence", async () => {
  for (const v of [
    { ...no, rule: "R999", recommendation: "Invent a new project." },
    { ...no, concern: "speculation" as const, recommendation: "Invent a new project." },
    { ...yes, concern: "speculation" as const, rule: "R001", coverage: "partial" as const },
    { ...yes, concern: "coverage" as const, rule: "R001" },
  ]) {
    const g = backup();
    submit(g);
    await reviewMethods(g.specification!, async () => answer(v), signal);
    assert.equal(completion(g).state, "checks");
    assert.doesNotMatch(verificationGuide(g), /Invent a new project/);
  }
});

test("witnessed facts precede the claim and distinguish repair from obtaining proof", async () => {
  for (const outcome of ["met", "violation", "conflict", "unverified"] as const) {
    const g = backup(),
      s = g.specification!;
    const text = {
      met: "Recovery yielded all 32 rows",
      violation: "Restored 30 of 32 source rows",
      conflict: "Two complete reads disagree",
      unverified: "Only the archive name was read",
    }[outcome];
    submit(g, [tool(text)], { ...report(), receipt: text });
    await reviewMethods(
      s,
      async (prompt, _, schema) => {
        const data = JSON.parse(prompt.split("\n").at(-1)!)[0].case;
        assert.deepEqual(data.output, { "1": text });
        const items = JSON.parse(JSON.stringify(schema)).properties.reviews.items;
        assert.deepEqual(items.properties.facts.items.enum, [1]);
        assert.ok(Object.keys(data).indexOf("output") < Object.keys(data).indexOf("claim"));
        assert.ok(JSON.stringify(schema).indexOf('"facts"') < JSON.stringify(schema).indexOf('"outcome"'));
        return answer({
          ...(outcome === "met" ? yes : no),
          outcome,
          observed: text,
          reason: "Compared recovery with the snapshot.",
          relevance: "yes",
        });
      },
      signal,
    );
    const item = assessment(s).items[0];
    assert.equal(item.status, outcome === "met" ? "passed" : outcome === "violation" ? "failed" : "unknown");
    assert.ok(reviewRequest(g, "review R001")!.includes(text));
    if (outcome === "violation") assert.match(item.needed!, /Correct the affected work/);
    if (outcome === "unverified" || outcome === "conflict") assert.match(item.needed!, /before changing the work/);
    submit(g, [tool(text)], { ...report(), receipt: text });
    await reviewMethods(s, read, signal);
    assert.equal(s.reviews!.calls, 1);
  }
});
test("unsupported fact citations, missing facts and incompatible decisions cannot pass or trigger a repair", async () => {
  for (const response of [
    { ...yes, facts: [] },
    { ...yes, facts: [2] },
    { ...yes, facts: [11] },
    { ...yes, observed: " " },
    { ...yes, outcome: "conflict" as const },
    { ...yes, outcome: "violation" as const },
    { ...no, outcome: "violation" as const, rule: "R007" },
    { ...no, outcome: "violation" as const, facts: [0] },
  ]) {
    const g = backup();
    submit(g);
    await reviewMethods(g.specification!, async () => answer(response), signal);
    assert.equal(assessment(g.specification!).items[0].status, "unknown");
  }
});
test("a previous pass without a fact assessment reopens and can be verified once", async () => {
  const g = backup(),
    s = g.specification!;
  submit(g);
  await reviewMethods(s, read, signal);
  const audit = assessment(s).items[0].report!.audit!;
  delete audit.verdict.outcome;
  delete audit.verdict.facts;
  s.reviews!.cache = [];
  assert.equal(assessment(s).items[0].status, "unknown");
  submit(g);
  await reviewMethods(s, read, signal);
  assert.equal(assessment(s).passed, 1);
  assert.equal(s.reviews!.calls, 2);
});
test("an observed omission and missing inventory are distinct coverage findings", async () => {
  for (const outcome of ["violation", "unverified"] as const) {
    const g = goal(rule("Every approved record must be exported."));
    const text =
      outcome === "violation"
        ? "Approved A and B. Export contains A only."
        : "Export contains A. Approval list unavailable.";
    submit(g, [tool(text)], { ...report(), receipt: text });
    await reviewMethods(
      g.specification!,
      async () => answer({ ...no, outcome, concern: "coverage", observed: text, reason: text }),
      signal,
    );
    const item = assessment(g.specification!).items[0];
    assert.equal(item.status, outcome === "violation" ? "failed" : "unknown");
  }
});

test("repair an invalid positive fact reference once against the same witnessed output", async () => {
  const g = backup();
  submit(g, [tool(result)], { ...report(), receipt: '"' + result + '"' });
  let calls = 0;
  await reviewMethods(g.specification!, async (prompt) => {
    assert.ok(prompt.includes(result));
    if (++calls === 1) return answer({ ...yes, facts: [99] });
    assert.match(prompt, /Invalid fact references/);
    return answer(yes);
  }, signal);
  assert.equal(calls, 2);
  assert.equal(assessment(g.specification!).items[0].status, "passed");
});

test("an unsupported assessment is never retried for a favorable verdict", async () => {
  const g = backup();
  submit(g);
  let calls = 0;
  await reviewMethods(g.specification!, async () => {
    calls++;
    return answer({ ...no, facts: [99] });
  }, signal);
  assert.equal(calls, 1);
  assert.notEqual(assessment(g.specification!).items[0].status, "passed");
});

test("Relay receipt references bind only to complete successful observations in this turn", async () => {
  const receipt = "ref-12345678-9ab";
  for (const [evidence, expected] of [
    [Object.assign(tool(result), {receiptId:receipt}), "passed"],
    [{ ...tool(result), receiptId: receipt }, "unknown"],
    [{ ...tool(result), receiptId: receipt, failed: true }, "unknown"],
    [{ ...tool(result), receiptId: receipt, incomplete: true }, "unknown"],
    [tool(receipt), "unknown"],
  ] as const) {
    const g = backup();
    submit(g, [evidence], { ...report(), receipt });
    await reviewMethods(g.specification!, read, signal);
    assert.equal(assessment(g.specification!).items[0].status, expected);
  }
});

test("an independent reviewer can cite exact historical runs and current files after switching", async()=>{
  const {policy}=await import("../src/goals/contracts.ts");
  const {briefReview}=await import("../src/goals/brief-review.ts");
  const objective="Run npm test and save counts in results.txt.";
  const g:Goal={objective,references:[],step:0,status:"continue"};
  preserve(g);
  const spec=g.specification!;
  spec.protocol=policy(objective);
  assert.ok(await briefReview(g,async()=>({complex:false,allowed:"Run the tests",forbidden:"Invent counts",
    requirements:[{text:objective,quote:objective,source:"P",previous:"",kind:"required"}]})));
  const text="passed: 2";
  writeFileSync(join(home,"results.txt"),text);
  submit(g,[tool(text,"cat results.txt")],{...report(text),artifact:"results.txt",method:"Read results.txt"});
  const history=[true,false,true].map(exact=>({tool:"npm test",state:"completed" as const,exact,exit:0,
    outcome:"direct" as const,changes:undefined,overlap:undefined}));
  let calls=0;
  await review(spec,async (prompt,_signal,schema)=>{
    const [{case:job}]=JSON.parse(prompt.split("\n").at(-1)!);
    const field=(schema as any).properties.reviews.items.properties.citations;
    const refs=calls ? field.anyOf[0] : field;
    if(calls)assert.equal(field.anyOf[1].maxItems,0);
    assert.equal(refs.minItems,job.target.test.required.length);
    assert.equal(refs.maxItems,refs.minItems);
    assert.deepEqual(refs.items.enum,calls?[1,2]:[0,1,2]);
    const evidence=JSON.parse(job.output[1]);
    assert.equal(evidence.calls.length,2);
    assert.deepEqual(JSON.parse(job.output[2]),{file:"results.txt",text});
    calls++;
    return answer({...yes,basis:"primary",facts:[1],citations:job.target.test.required.map(()=>calls===1?0:1)});
  },signal,snapshot(home),history);
  assert.equal(calls,2);
  assert.equal(assessment(spec).passed,1);
  const check=assessment(spec).items[0].check;
  check.outdated=true;
  writeFileSync(join(home,"results.txt"),"passed: 2\n");
  await review(spec,async prompt=>{
    const [{case:job}]=JSON.parse(prompt.split("\n").at(-1)!);
    assert.equal(JSON.parse(job.output[2]).text,"passed: 2\n");
    calls++;
    return answer({...yes,basis:"primary",facts:[1,2],citations:job.target.test.required.map(()=>2)});
  },signal,snapshot(home),history);
  assert.equal(calls,3);
  assert.equal(check.outdated,undefined);
  assert.equal(check.reports.length,1);
  assert.equal(assessment(spec).passed,1);
});

test("historical success cannot override a failed check or files changed during review",async t=>{
  const {policy}=await import("../src/goals/contracts.ts");
  const {briefReview}=await import("../src/goals/brief-review.ts");
  for (const failed of [false,true]) {
    const objective="Run the build and compare source.txt with report.txt.";
    const root=mkdtempSync(join(tmpdir(),"relay-compare-"));t.after(()=>rmSync(root,{recursive:true,force:true}));
    const g:Goal={objective,references:[],step:0,status:"continue"};
    preserve(g);
    const spec=g.specification!;
    spec.protocol=policy(objective);
    assert.ok(await briefReview(g,async()=>({complex:false,allowed:"Compare files",forbidden:"Skip the build",
      requirements:[{text:objective,quote:objective,source:"P",previous:"",kind:"required"}]})));
    const text="Build successful";
    for (const name of ["source.txt","report.txt"]) writeFileSync(join(root,name),text);
    submit(g,[tool(text,"cat report.txt",failed?1:0)],{...report(text),artifact:"report.txt",method:"Read report.txt"});
    let seen=false;
    await review(spec,async prompt=>{
      const [{case:job}]=JSON.parse(prompt.split("\n").at(-1)!);
      seen=true;
      writeFileSync(join(root,"source.txt"),"Changed during review");
      return answer({...yes,citations:job.target.test.required.map(()=>1)});
    },signal,snapshot(root),[{tool:"npm run build",state:"completed",exact:true,exit:0,outcome:"direct",changes:undefined,overlap:undefined}]);
    assert.equal(seen,!failed);
    assert.equal(assessment(spec).passed,0);
  }
});

test("citation repair stays in verification and file edits do not renew a spent retry",async t=>{
  const {policy}=await import("../src/goals/contracts.ts");
  const {briefReview}=await import("../src/goals/brief-review.ts");
  const objective="Run the build and save totals in report.txt.";
  const root=mkdtempSync(join(tmpdir(),"relay-budget-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const g:Goal={objective,references:[],step:1,status:"done",note:{current:"Built",verified:"",remaining:"",decisions:"",next:""}};
  preserve(g);
  const spec=g.specification!;
  spec.protocol=policy(objective);
  assert.ok(await briefReview(g,async()=>({complex:false,allowed:"Build",forbidden:"Invent totals",
    requirements:[{text:objective,quote:objective,source:"P",previous:"",kind:"required"}]})));
  const text="Build successful";
  writeFileSync(join(root,"report.txt"),text);
  submit(g,[tool(text,"cat report.txt")],{...report(text),artifact:"report.txt",method:"Read report.txt"});
  let calls=0;
  await review(spec,async prompt=>{
    const [{case:job}]=JSON.parse(prompt.split("\n").at(-1)!);
    calls++;
    return answer({...yes,basis:"primary",facts:[1],citations:job.target.test.required.map(()=>0)});
  },signal,snapshot(root),[{tool:"npm run build",state:"completed",exact:true,exit:0,outcome:"direct",changes:undefined,overlap:undefined}]);
  assert.equal(calls,2);
  checkCompletion(g);
  assert.equal(g.status,"blocked");
  const check=assessment(spec).gaps[0].check;
  assert.equal(check.retried,undefined);
  check.retried=true;
  delete spec.regression;
  capture(g,[{file:"report.txt",requirements:[check.requirement]}],root);
  writeFileSync(join(root,"report.txt"),"Different totals");
  inspect(g,root);
  assert.equal(check.outdated,true);
  assert.equal(check.retried,true);
});

test("citation repair sends only the affected case and preserves earlier objections", async () => {
  const g = goal(rule("Restore all records."), rule("Preserve all files."));
  const second = report("All 42 paths and content hashes match", "VER-0002");
  submit(g);
  submit(g, [tool(second.observed, "node compare.mjs")], second);
  const prompts: string[] = [];
  await reviewMethods(g.specification!, async (p) => {
    prompts.push(p);
    return prompts.length === 1 ? answer(no, { ...yes, facts: [99] }) : answer(yes);
  }, signal);
  assert.equal(prompts.length, 2);
  assert.match(prompts[0], /Restore all records/);
  assert.doesNotMatch(prompts[1], /Restore all records|Recovered 32 of 32 records/);
  assert.match(prompts[1], /Preserve all files/);
  assert.match(prompts[1], /Invalid fact references for IDs 0\./);
  assert.equal(assessment(g.specification!).items[1].status, "passed");
  assert.notEqual(assessment(g.specification!).items[0].status, "passed");
});

test("an ambiguous observation stays open until the same sample gets distinct proof", async () => {
  const {observationGuide} = await import("../src/goals/observations.ts");
  const g = goal({...rule("Respond in at most 500 ms."),logic:'["lte","latency","500","ms"]'});
  const s = g.specification!;
  const sample = (name:string, receipt:string) => ({
    id:"R001",revision:1,sample:name,evidence:"Measured the actual response time.",
    receipt,facts:JSON.stringify({latency:{value:"400",unit:"ms"}}),
  });
  const a = tool("First run measured 400 ms");
  const b = tool("Second run measured 400 ms");
  const submitCase = async (name:string, receipt:string) => {
    const item=sample(name,receipt);
    linkTools([item],[a,b]);
    observe(g,[item]);
    await reviewMethods(s,read,signal);
  };
  await submitCase("first","measured 400 ms");
  assert.match(observationGuide(g),/Unverified samples.*\[\["R001","first"\]\]/);
  await submitCase("second","Second run measured 400 ms");
  assert.match(observationGuide(g),/Unverified samples.*\[\["R001","first"\]\]/);
  assert.notEqual(completion(g).state,"clear");
  await submitCase("first","First run measured 400 ms");
  assert.doesNotMatch(observationGuide(g),/Unverified samples/);
  assert.equal(completion(g).state,"clear");
});

test("independent batches finish out of order but retain their own results, limits and charges", async (t) => {
  const { policy } = await import("../src/goals/contracts.ts");
  const prior = process.env.RELAY_OVERLAP_REVIEWS;
  t.after(() => {
    if (prior === undefined) delete process.env.RELAY_OVERLAP_REVIEWS;
    else process.env.RELAY_OVERLAP_REVIEWS = prior;
  });
  const text = "The report must list each of the 40 regions.";
  const build = () => {
    const g: Goal = {
      objective: text,
      references: [],
      status: "done",
      step: 0,
    };
    preserve(g);
    const spec = g.specification!;
    spec.protocol = policy(text);
    const checks = Array.from(
      { length: 40 },
      (_, i) => "Check that the report includes region " + (i + 1) + ".",
    );
    applyReview(
      g,
      [
        {
          ...rule(text),
          subject: "report",
          action: "list",
          object: "regions",
          parts: [
            {
              level: "F2",
              method: "structure",
              quote: text,
              checks,
              strategy: {
                kind: "structural",
                surfaces: ["structure"],
                depth: 1,
                scenarios: ["Read report"],
                evidence: ["Each named region appears"],
                fault: "Missing region",
                views: [],
                environments: [],
                rubric: [],
              },
            },
          ],
        },
      ],
      {
        questions: [],
        findings: [],
        limitations: [],
        allowed: "Read it",
        forbidden: "Change it",
        passages: [],
      },
    );
    const output = "Regions: " + checks.map((_, i) => i + 1).join(", ");
    const tool = toolEvidence({
      type: "mcpToolCall",
      server: "inventory",
      tool: "read_final_report",
      status: "completed",
      result: { content: [{ type: "text", text: output }] },
    })!;
    const reports = spec.verification!.checks.map((c, i) => ({
      id: c.id,
      version: c.version,
      result: "passed",
      implementation: "implemented",
      artifact: "report",
      method: "Read the report and compare the region numbers.",
      observed: "Report contains region " + (i + 1) + ".",
      receipt: output,
      limitation: "",
    }));
    assert.equal(reports.length, 40);
    linkTools(reports, [tool]);
    recordVerification(g, reports);
    return spec;
  };
  const trial = async (overlap: boolean, fail = false, abort = false) => {
    process.env.RELAY_OVERLAP_REVIEWS = overlap ? "1" : "0";
    const spec = build();
    const controller = new AbortController();
    const calls: string[] = [];
    let active = 0,
      peak = 0;
    const read: Inspector = async (p, _signal, schema) => {
      const index = calls.push(p) - 1;
      peak = Math.max(peak, ++active);
      await new Promise((resolve) => setTimeout(resolve, index === 0 ? 25 : 1));
      active--;
      if (abort && index === 1) controller.abort();
      if (fail && index === 0) throw Error("offline");
      const size = (schema as { properties: { reviews: { minItems: number } } })
        .properties.reviews.minItems;
      return answer(
        ...Array.from({ length: size }, () => ({
          ...no,
          reason: "Batch " + index,
        })),
      );
    };
    const pending = reviewMethods(spec, read, controller.signal);
    if (abort) await assert.rejects(pending, /abort/i);
    else await pending;
    assert.equal(active, 0);
    assert.equal(peak, overlap ? 2 : 1);
    assert.equal(spec.reviews!.calls, calls.length);
    return {
      calls,
      results: spec.reviews!.cache.map((item) => item.verdict.reason),
      tokens: spec.reviews!.tokens,
    };
  };
  const serial = await trial(false);
  assert.ok(
    serial.calls.length >= 3,
    JSON.stringify([serial.calls.length, serial.results]),
  );
  assert.equal(serial.results.length, 40);
  assert.deepEqual(await trial(true), serial);
  const failure = await trial(true, true);
  assert.equal(failure.calls.length, 2);
  assert.deepEqual(
    failure.results,
    serial.results.filter((reason) => reason === "Batch 1"),
  );
  assert.equal((await trial(true, false, true)).results.length, 0);
});

test("an invented quotation cannot trigger a corrective edit on grouped output", async t => {
  const root = mkdtempSync(join(tmpdir(),"relay-quote-"));
  t.after(() => rmSync(root,{recursive:true,force:true}));
  writeFileSync(join(root,"restore-test.mjs"),"restoreAndCompare()");
  writeFileSync(join(root,"backup.bin"),"original data");
  const output = Array.from({length: 10}, (_, i) => "Stored row " + i).join("\n");
  for (const quote of ["Stored row 55", "Stored row 9", ""]) {
    const g = backup();
    submit(g, [tool(output)], {...report(), receipt: output});
    const spec = g.specification!;
    await reviewMethods(spec, async () => answer({
      ...no, quote, outcome: "violation", relevance: "yes",
      observed: "The complete listing omits expected rows.",
      reason: "The restored rows do not include every original row.",
    }), signal, snapshot(root));
    const item = assessment(spec).items[0];
    assert.equal(item.status, quote === "Stored row 55" ? "unknown" : "failed");
    if (item.status === "unknown") assert.doesNotMatch(item.needed!, /Correct the affected work/);
    assert.ok(!JSON.stringify(spec.reviews).includes("Stored row 55"));
  }
});

test("repair a misplaced positive quote once and keep unsupported cases open", async t => {
  const root = mkdtempSync(join(tmpdir(),"relay-quote-positive-"));
  t.after(() => rmSync(root,{recursive:true,force:true}));
  writeFileSync(join(root,"restore-test.mjs"),"restoreAndCompare()");
  writeFileSync(join(root,"backup.bin"),"original data");
  const output = [...Array.from({length: 10}, (_, i) => "Stored row " + i),result].join("\n");
  for (const quote of [result, "Different result", ""]) {
    const g = backup();
    submit(g,[tool(output)],{...report(),receipt:output});
    let calls=0;
    await reviewMethods(g.specification!,async prompt=>{
      calls++;
      if(calls===2)assert.match(prompt,/complete line from the cited/);
      return answer({...yes,quote:calls===1?"Different result":quote});
    },signal,snapshot(root));
    assert.equal(calls,2);
    assert.equal(assessment(g.specification!).items[0].status,quote===result?"passed":"unknown");
  }
});
