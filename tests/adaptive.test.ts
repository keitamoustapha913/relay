import { createHash } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync, symlinkSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assignments, ready, safeFile, validate, type Schedule } from "../src/adaptive/schedule.ts";
import { projectCopies, projectCopy, publish } from "../src/adaptive/files.ts";
import { checked } from "../src/adaptive/run.ts";

function plan(): Schedule {
  return {
    strategy: "parallel",
    reason: "Independent tasks",
    jobs: [
      { after: [], brief: "Build A", files: ["one.ts"] },
      { after: [], brief: "Build B", files: ["two.ts"] },
      { after: [], brief: "Build C", files: ["three.ts"] },
      { after: [1, 2, 3], brief: "Check together", files: [] },
    ],
  };
}

test("Adaptive schedules two at most, waits for prerequisites and resumes without replay", () => {
  const graph = plan();
  validate(graph, 4, true);
  assert.deepEqual(ready(graph, []), [1, 2]);
  assert.deepEqual(ready(graph, ["ok", "ok"]), [3]);
  assert.deepEqual(ready(graph, ["ok", "ok", "ok"]), [4]);
  graph.jobs[0].after = [2];
  assert.throws(() => validate(graph, 4, true), /earlier/);
  assert.throws(() => validate(plan(), 3, true), /assignment/);
});

test("conflicting files serialize and unsafe or unnecessary parallelism becomes one pass", () => {
  const graph = plan();
  graph.jobs[1].files = ["ONE.ts"];
  assert.deepEqual(ready(graph, []), [1, 3]);
  graph.jobs[2].files = ["one.ts/child"];
  validate(graph, 4, true);
  assert.equal(graph.strategy, "pair");
  assert.deepEqual(ready(graph, ["ok"]), [2, 3, 4]);
  const limited = plan();
  validate(limited, 4, false);
  assert.equal(limited.strategy, "pair");
  for (const file of [
    "../out",
    "/absolute",
    ".git/config",
    "secret.key",
    "src/.env.local",
    "data/./x",
    "node_modules/pkg",
  ])
    assert.equal(safeFile(file), false);
  for (const strategy of ["pair", "solo"] as const) {
    const simple = { ...plan(), strategy };
    validate(simple, 4, true);
    assert.equal(simple.strategy, strategy);
  }
});

test("combine serial checks without widening file access or losing parallel work", () => {
  const graph = plan();
  graph.jobs.push({ after: [4], files: [], brief: "Verify edge cases" });
  assert.deepEqual(assignments(graph, []), [[1], [2]]);
  assert.deepEqual(assignments(graph, ["ok", "ok"]), [[3]]);
  assert.deepEqual(assignments(graph, ["ok", "ok", "ok"]), [[4, 5]]);
  assert.deepEqual(assignments(graph, ["ok", "ok", "ok", "ok"]), [[5]]);
  graph.jobs[4].files = ["new.ts"];
  assert.deepEqual(assignments(graph, ["ok", "ok", "ok"]), [[4]]);
  graph.jobs[4].files = [];
  graph.jobs.push({ after: [4], files: [], brief: "Check another edge" });
  assert.deepEqual(assignments(graph, ["ok", "ok", "ok"]), [[4]]);
  assert.deepEqual(assignments(graph, ["ok", "ok", "ok", "ok"]), [[5], [6]]);
  graph.strategy = "solo";
  assert.deepEqual(assignments(graph, ["ok"]), [[2, 3, 4, 5, 6]]);
});

test("builders see private copies and may only return their own outputs", (t) => {
  const root = mkdtempSync(join(tmpdir(), "adaptive-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, "one"), "original");
  writeFileSync(join(root, ".env"), "ignored");
  const [a, b] = projectCopies(2, root);
  t.after(() => {
    a.close();
    b.close();
  });
  assert.equal(existsSync(join(a.cwd, ".env")), false);
  const inputHash=createHash("sha256").update("original").digest("hex");
  assert.ok(a.matchesInput("one",inputHash));
  assert.ok(!a.matchesInput("two",inputHash));
  assert.ok(!a.matchesInput("one","wrong"));
  writeFileSync(join(a.cwd, "one"), "A");
  writeFileSync(join(b.cwd, "two"), "B");
  assert.equal(readFileSync(join(b.cwd, "one"), "utf8"), "original");
  assert.throws(() => b.changes(["one"]), /Unapproved/);
  const changes = [a.changes(["one"]), b.changes(["two"])];
  assert.throws(() => publish([changes[0], changes[0]]), /Conflicting/);
  publish(changes);
  assert.equal(readFileSync(join(root, "two"), "utf8"), "B");
  assert.equal(readFileSync(join(root, "one"), "utf8"), "A");
  writeFileSync(join(root, "one"), "user edit");
  assert.throws(() => publish(changes), /changed/);
  assert.equal(readFileSync(join(root, "one"), "utf8"), "user edit");
  symlinkSync(join(root, "one"), join(b.cwd, "link"));
  assert.throws(() => b.changes(["two", "link"]), /link/);
});

test("a missing or duplicate result cannot complete the plan", () => {
  const row = { step: 1, action: "fixed", evidence: "boundary test passed" };
  const report = (...results: unknown[]) => JSON.stringify({ results, blocker: "" });
  assert.deepEqual(checked(report(row), [1]), [row]);
  assert.throws(() => checked(report(row, row), [1, 2]), /Missing/);
  assert.throws(() => checked(report({ ...row, evidence: "pending" }), [1]), /Missing/);
  assert.throws(() => checked(JSON.stringify({ blocker: "Missing account" }), [1]), /Missing account/);
});

test("blocked results are bounded retry context and never count as completed work", () => {
  let note = "";
  const reply = JSON.stringify({
    blocker: "Missing tool",
    results: [{ step: 1, action: "Created file", evidence: "Parsing passed " + "x".repeat(3000) }],
  });
  assert.throws(
    () =>
      checked(reply, [1], (text) => {
        note = text;
      }),
    /Missing tool/,
  );
  assert.match(note, /Parsing passed/);
  assert.equal(note.length, 2400);
});

test("preflight and publish stop when project paths are unsafe", async (t) => {
  const { canCopy } = await import("../src/adaptive/files.ts");
  const root = mkdtempSync(join(tmpdir(), "adaptive-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.equal(canCopy(root), true);
  const a = projectCopy(root);
  t.after(() => a.close());
  writeFileSync(join(a.cwd, "new"), "requested");
  const result = a.changes(["new"]);
  symlinkSync(join(root, "missing"), join(root, "new"));
  assert.equal(canCopy(root), false);
  assert.throws(() => publish([result]), /Unsafe destination/);
  assert.equal(existsSync(join(root, "missing")), false);
});

test("parallel handoff saves both results and resumes at integration", async (t) => {
  const { execute } = await import("../src/adaptive/run.ts");
  const { documentText } = await import("../src/goals/autonomous.ts");
  const home = mkdtempSync(join(tmpdir(), "adaptive-"));
  const cwd = process.cwd();
  t.after(() => {
    process.chdir(cwd);
    rmSync(home, { recursive: true, force: true });
  });
  mkdirSync(join(home, "project"));
  process.chdir(join(home, "project"));
  const cli = join(home, "fixture.mjs");
  writeFileSync(
    cli,
    `
    import {createInterface} from "node:readline";
    import {existsSync,writeFileSync} from "node:fs";
    import {join} from "node:path";
    const send = msg => console.log(JSON.stringify(msg));
    let dir;
    for await (const line of createInterface({input:process.stdin})) {
      const {id,params}=JSON.parse(line);
      if(id===1) send({id,result:{}});
      if(id===2) {
        dir=params.cwd;
        send({id,result:{thread:{id:"child-"+process.pid}}});
      }
      if(id===3) {
        const assigned=params.input[0].text.match(/Work ONLY on steps ([0-9, ]+)/)[1].split(",").map(Number);
        const step=assigned[0];
        if(step===3 && !params.input[0].text.includes('Step 2 already checked: Relay published ["two.ts"] for steps 2. check passed')) process.exit(1);
        if(step===3 && (!existsSync(join(dir,"one.ts")) || !existsSync(join(dir,"two.ts")))) process.exit(1);
        if(step!==3) writeFileSync(join(dir,step===1?"one.ts":"two.ts"),String(step));
        const event=(method,values)=>send({method,params:{threadId:params.threadId,...values}});
        send({id,result:{turn:{id:"turn"}}});
        event("thread/tokenUsage/updated",{tokenUsage:{total:{totalTokens:100}}});
        const text=JSON.stringify({results:assigned.map(step=>({step,action:"created",evidence:"check passed"})),blocker:""});
        event("item/completed",{item:{type:"agentMessage",text}});
        event("turn/completed",{turn:{status:"completed"}});
      }
    }
  `,
  );
  const model = { model: "demo", modelReasoningEffort: "medium" } as const;
  const graph = plan();
  graph.jobs.splice(2, 1);
  graph.jobs[2].after = [1, 2];
  graph.jobs.push({ after: [3], files: [], brief: "Double-check the result" });
  const goal: import("../src/goals/goal.ts").Goal = {
    objective: "Combine",
    references: [],
    status: "paused",
    step: 0,
    adaptive: {
      planner: model,
      builder: model,
      planningMs: 0,
      executionMs: 0,
      plannerTokens: 50,
      builderTokens: 0,
      overlapMs: 0,
      calls: 0,
    },
    autonomous: {
      approved: join(home, "approved.md"),
      revisions: [],
      evidence: ["", "", "", ""],
      plan: {
        steps: ["First", "Second", "Check", "Final review"],
        schedule: graph,
        understanding: "Build",
        needs: [],
      },
    },
  };
  writeFileSync(goal.autonomous!.approved!, documentText(goal));
  const stop = new AbortController();
  const context = {
    cli,
    home,
    thread: "parent",
    options: { sandboxMode: "workspace-write" as const },
    signal: stop.signal,
    previousTokens: 50,
    messages: { chat: [], draft: "", notice: "", pending: [] },
    save() {
      if (goal.step === 2) stop.abort();
    },
  };
  // Interrupt both workers twice, including after a serialized session handoff.
  const interrupted = structuredClone(goal);
  for (const backend of ["agents", "codex"]) {
    const controller = new AbortController();
    const seen: string[] = [];
    await execute(structuredClone(interrupted), {
      ...context,
      signal: controller.signal,
      async turn(...args) {
        const file = seen.length ? "two.ts" : "one.ts";
        const path = join(args[11]!, file);
        seen.push(existsSync(path) ? readFileSync(path, "utf8") : "");
        writeFileSync(path, backend + file);
        if (seen.length === 2) controller.abort();
        throw new Error("paused");
      },
    });
    assert.deepEqual(seen, backend === "agents" ? ["", ""] : ["agentsone.ts", "agentstwo.ts"]);
    assert.ok(!existsSync("one.ts") && !existsSync("two.ts"));
  }
  await execute(goal, context);
  for (const i of [0, 1]) assert.equal(existsSync(goal.autonomous!.approved + ".worker-" + i), false);
  assert.equal(goal.step, 2);
  assert.equal(goal.adaptive!.calls, 2);
  assert.equal(goal.adaptive!.builderTokens, 200);
  const resumed = structuredClone(goal);
  await execute(resumed, { ...context, signal: new AbortController().signal, save() {} });
  assert.equal(resumed.status, "done");
  const [batch] = resumed.adaptive!.parallelBatches!;
  assert.notEqual(batch[0].copy, batch[1].copy);
  assert.deepEqual(batch.map(b => b.published), [["one.ts"], ["two.ts"]]);
  assert.ok(batch.every(b => b.started <= b.finished));
  assert.equal(resumed.adaptive!.calls, 3);
  assert.equal(resumed.adaptive!.builderTokens, 300);
  assert.equal(resumed.step, 4);
  // A correction may arrive after all builders finish, during final inspection.
  const pending: string[] = [];
  const order: string[] = [];
  await execute(resumed, {
    ...context, signal: new AbortController().signal,
    messages: {...context.messages,pending},
    async inspectChanges(_, final) {
      assert.equal(final, true);
      if (!order.length) pending.push("Late clarification");
      order.push("inspect");
    },
    async beforeWork() {
      assert.equal(pending.shift(), "Late clarification");
      order.push("review");
      return true;
    },
    save() { order.push(resumed.status); },
  });
  assert.deepEqual(order, ["inspect", "review", "inspect", "done"]);
  assert.equal(resumed.adaptive!.calls, 3);
});

test("paused edits stay private and require the same project, assignment and allowed files", t => {
  const root = mkdtempSync(join(tmpdir(), "paused-project-"));
  const path = root + ".draft";
  t.after(() => {
    rmSync(path, { force: true });
    rmSync(root, { recursive: true, force: true });
  });
  const first = projectCopy(root);
  t.after(first.close);
  writeFileSync(join(first.cwd, "one.ts"), "unfinished");
  mkdirSync(join(first.cwd, ".codex"));
  first.draft(path, "step 1", ["one.ts"]).save();
  writeFileSync(join(first.cwd, ".codex", "unexpected"), "data");
  assert.throws(() => first.changes(["one.ts"]), /Unexpected output/);
  assert.equal(existsSync(join(root, "one.ts")), false);
  const resumed = projectCopy(root);
  t.after(resumed.close);
  assert.equal(resumed.draft(path, "step 2", ["one.ts"]).restore(), false);
  assert.throws(() => resumed.draft(path, "step 1", ["two.ts"]).restore(), /Unapproved/);
  const draft = resumed.draft(path, "step 1", ["one.ts"]);
  assert.ok(draft.restore());
  assert.equal(readFileSync(join(resumed.cwd, "one.ts"), "utf8"), "unfinished");
  writeFileSync(join(root, "one.ts"), "newer");
  const changed = projectCopy(root);
  t.after(changed.close);
  assert.equal(changed.draft(path, "step 1", ["one.ts"]).restore(), false);
  assert.equal(readFileSync(join(changed.cwd, "one.ts"), "utf8"), "newer");
  draft.clear();
  assert.equal(existsSync(path), false);
});

test("coverage of an unchanged verification script requires exact execution on current published bytes",async()=>{
  const {verifiedArtifacts}=await import("../src/goals/artifact-review.ts");
  const check={tool:"node check-x.js",inputDigest:"input",exact:true,exit:0};
  const worker={checks:[check],published:["x.js"],sha256:{"x.js":"out"}};
  const scan={limited:true,files:[["check-x.js","input"],["x.js","out"]],touched:[],issues:[]};
  const objective="Verify with node check-x.js.";
  const goal={objective,adaptive:{parallelBatches:[[worker]]},specification:{brief:true,inspection:scan,
    files:[{original:join(process.cwd(),"check-x.js"),copy:"F1.js",digest:"input"}],
    requirements:[{match:"exact",source:"P",quote:objective,id:"R001"}]}};
  const covered=()=>verifiedArtifacts(goal as unknown as Parameters<typeof verifiedArtifacts>[0],
    {items:[{}],gaps:[]} as unknown as Parameters<typeof verifiedArtifacts>[1]).has("F1");
  assert.ok(covered());
  check.exit=1;
  assert.ok(!covered());
  check.exit=0;
  scan.files[1][1]="changed";
  assert.ok(!covered());
  scan.files[1][1]="out";
  scan.files[0][1]="changed";
  assert.ok(!covered());
});

test("integration reads survive tool compaction and receipts stay bound to the combined project",async t=>{
  const {reviewFiles,rememberIntegration,currentBatches}=await import("../src/adaptive/verification.ts");
  const {digest}=await import("../src/goals/evidence.ts");
  const root=mkdtempSync(join(tmpdir(),"relay-review-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  writeFileSync(join(root,"result.js"),"exports.answer=42");
  writeFileSync(join(root,"check.js"),"check()");
  const inputs:[string,string][]=[["check.js",digest("check()")]];
  const batches:Parameters<typeof reviewFiles>[1]=[[{steps:[1],copy:"builder",started:1,finished:2,published:["result.js"],
    sha256:{"result.js":digest("exports.answer=42")},checks:[]}]];
  const copy=projectCopy(root);
  t.after(copy.close);
  const check={tool:"node check.js",exact:true as const,exit:0 as const,wallMs:700};
  assert.deepEqual(reviewFiles(copy.cwd,batches,inputs).map(r=>r.text).sort(),["check()","exports.answer=42"]);
  rememberIntegration(batches,copy,inputs,[],[2],3);
  assert.equal(batches.length,1);
  rememberIntegration(batches,copy,inputs,[check],[2],3);
  const restored=currentBatches(JSON.parse(JSON.stringify(batches)),copy);
  assert.deepEqual(restored[0][0].checks,[]);
  assert.deepEqual(restored[1][0].verifiedOutputs,["result.js"]);
  assert.deepEqual(restored[1][0].checks,[{...check,inputDigest:inputs[0][1]}]);
  writeFileSync(join(copy.cwd,"result.js"),"edited");
  assert.deepEqual(reviewFiles(copy.cwd,batches,inputs).map(r=>r.file),["check.js"]);
  rememberIntegration(batches,copy,inputs,[check],[2],4);
  assert.equal(batches.length,2);
  for(const name of ["check.js","result.js"]){
    const original=readFileSync(join(root,name));
    writeFileSync(join(root,name),"changed");
    const next=projectCopy(root);
    t.after(next.close);
    assert.equal(currentBatches(restored,next).length,1);
    writeFileSync(join(root,name),original);
  }
});
