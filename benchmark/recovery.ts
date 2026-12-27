// Live test. Only works in a new disposable folder created here. Never choose
// from an existing project's session menu or approve a second proposal.
import { spawn } from "node:child_process";
import {
  appendFileSync,
  writeFileSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import { recoveredComparison } from "../src/goals/workspace-comparison.ts";
import { snapshot } from "../src/goals/evidence.ts";
import { assessment } from "../src/goals/verification.ts";
import { checkpoints } from "../src/runtime/checkpoint.ts";
import { homedir, tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";

const cwd = mkdtempSync(join(tmpdir(), "relay-memory-"));
const reportedCrash = process.argv.includes("--reported-crash");
const stepCrash = reportedCrash || process.argv.includes("--step-crash");
const large = process.argv.includes("--large-crash");
const existing = large || process.argv.includes("--existing-crash");
const crash = existing || stepCrash || process.argv.includes("--crash");
// Validate the execution environment in the same project as the child.
// Reading from the repository should deliberately invalidate those receipts.
process.chdir(cwd);
const store = checkpoints(
  process.env.CODEX_HOME ?? join(homedir(), ".codex"),
  cwd,
);
const file = join(cwd, "marker.txt");
const other=join(cwd,"keep.txt");
if (existing) {
  writeFileSync(file,"amber lantern\n");
  writeFileSync(other,"Keep this unchanged.\n");
}
const unchanged = new Map<string,bigint>();
if (large) {
  mkdirSync("docs");
  for(let n=0;n<100;n++) {
    const path=join("docs",n+".txt");
    writeFileSync(path,"Reference "+n+"\n");
    unchanged.set(path,statSync(path,{bigint:true}).ctimeNs);
  }
}
function verifyReferences() {
  if(!large)return;
  assert.equal(readdirSync("docs").length,unchanged.size);
  for(const [path,time] of unchanged)assert.equal(statSync(path,{bigint:true}).ctimeNs,time);
}
const otherStamp=existing ? statSync(other,{bigint:true}).ctimeNs : undefined;
const request = existing
  ? "Replace amber with violet in marker.txt. Keep everything else unchanged."
  :   "Create marker.txt containing exactly one line that says violet lantern";
console.log(cwd);
function start() {
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL("../src/agent.ts", import.meta.url))],
    {
      cwd,
      detached: true,
      env: { ...process.env, ...(stepCrash ? {RELAY_CONTINUOUS:"1"} : {}), RELAY_METRICS: "1", RELAY_BACKEND: "codex" },
    },
  );
  let log = "";
  const capture = (s: string) => {
    log += s;
    appendFileSync(cwd + ".log", s);
  };
  for (const stream of [child.stdout, child.stderr])
    stream.setEncoding("utf8").on("data", capture);
  const exited = new Promise((resolve) => child.once("close", resolve));
  async function until(match: () => boolean, ms = 550000) {
    const deadline = Date.now() + ms;
    while (!match()) {
      if (
        Date.now() > deadline ||
        child.exitCode !== null ||
        child.signalCode ||
        /Could not summarize|Goal error\.|Work has not started|Could not resume session|No other saved sessions/.test(
          log,
        )
      )
        throw Error("Recovery interrupted. Inspect " + cwd + ".log");
      await delay(50);
    }
  }
  return {
    send(s: string) {
      child.stdin.write(s + "\n");
    },
    until,
    log: () => log,
    async crash() {
      assert.ok(child.pid && child.exitCode === null && !child.signalCode);
      process.kill(-child.pid, "SIGKILL");
      await exited;
      assert.equal(child.signalCode, "SIGKILL");
    },
    pause() {
      child.kill("SIGINT");
    },
    async stop() {
      if (child.exitCode !== null || child.signalCode) return;
      child.stdin.end("/exit\n");
      const timer = setTimeout(() => {
        try {
          process.kill(-child.pid!, "SIGTERM");
        } catch {}
      }, 10000);
      try {
        await exited;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
let app = start();
try {
  app.send("/goal autonomous " + request);
  await app.until(() => app.log().includes("Type approve to start"));
  app.send("approve");
  await app.until(() => existsSync(file) && app.log().includes("worker.start") &&
    (!existing || readFileSync(file,"utf8")==="violet lantern\n"));
  if (stepCrash) {
    const ready=()=>{
      const progress=store.read()?.goal?.continuous?.pendingSteps;
      return reportedCrash ? !!progress?.reported.length : !!progress;
    };
    await app.until(()=>ready() || /worker.end|Goal paused/.test(app.log()),90000);
    assert.ok(ready(),"Requested progress milestone was not observed");
    assert.ok(store.read()?.goal?.continuous?.pendingSteps,"Missing live step checkpoint");
  }
  if (!crash) {
    app.pause();
    await app.until(() => app.log().includes("Goal paused."), 30000);
  }
  const stamp = statSync(file, { bigint: true }).ctimeNs;
  const plan = app
    .log()
    .match(/Approved plan saved at (.+)/)?.[1]
    ?.trim();
  assert.ok(plan);
  const approved = readFileSync(plan, "utf8");
  assert.ok(approved.includes(request));
  if (crash) {
    assert.match(readFileSync(file, "utf8"), /^violet lantern\n?$/);
    let identity: unknown;
    for (let n = 1; n <= 2; n++) {
      await app.crash();
      const saved = store.read();
      assert.equal(saved?.phase, "running");
      assert.ok(
        saved.thread &&
          saved.goal?.autonomous?.approved &&
          saved.goal.specification,
      );
      if (stepCrash) {
        const progress=saved.goal.continuous?.pendingSteps;
        assert.ok(progress);
        if (reportedCrash && n===1) assert.ok(progress.reported.length);
        console.log("Interrupted step",progress.active,"reported",progress.reported.length);
      }
      if (existing) {
        const observed=recoveredComparison(saved.goal.specification,snapshot(cwd),saved.goal.autonomous.approved);
        assert.deepEqual(observed?.changed,["marker.txt"]);
        assert.equal(observed.before,large?103:2);
        assert.equal(observed.fileHistory?.stable,large?101:1);
        assert.deepEqual(observed.fileHistory?.changed,["marker.txt"]);
        assert.equal(observed.after,observed.before);
        if(large) {
          assert.deepEqual(observed.breakdown?.start,{files:102,directories:1});
          assert.deepEqual(observed.breakdown?.current,observed.breakdown?.start);
        }
        verifyReferences();
        assert.equal(statSync(other,{bigint:true}).ctimeNs,otherStamp);
      }
      const current = {
        thread: saved.thread,
        request: saved.goal.objective,
        approved: saved.goal.autonomous.approved,
        plan: saved.goal.autonomous.plan,
        specification: saved.goal.specification.id,
        requirements: saved.goal.specification.requirements,
        choices: saved.goal.specification.choices,
      };
      assert.equal(current.request, request);
      assert.ok(current.plan?.steps.length && current.requirements?.length);
      identity ??= current;
      assert.deepEqual(current, identity);
      assert.equal(readFileSync(plan, "utf8"), approved);
      assert.equal(statSync(file, { bigint: true }).ctimeNs, stamp);
      console.log("Verified interrupted checkpoint", n);
      app = start();
      app.send("/recover");
      await app.until(
        () =>
          /worker.start|Type approve|No unfinished work|Goal paused|unavailable for this folder/.test(
            app.log(),
          ),
        90000,
      );
      assert.match(app.log(), /worker\.start/);
      assert.doesNotMatch(app.log(), /Type approve/);
    }
    await app.until(() =>
      /Completion checks passed|Goal paused|Type approve|Use \/goal resume/.test(
        app.log().split("worker.start").at(-1)!,
      ),
    );
    assert.match(app.log(), /Completion checks passed/);
    await app.until(() => store.read()?.phase === "done", 15000);
    const final = store.read()!;
    assert.equal(final.thread, (identity as { thread: string }).thread);
    assert.equal(final.goal?.objective, request);
    assert.equal(final.goal?.autonomous?.approved, plan);
    assert.doesNotMatch(app.log(), /Type approve/);
    const checks = assessment(final.goal!.specification!);
    assert.ok(checks.passed > 0 && checks.gaps.length === 0);
    if (stepCrash) assert.equal(final.goal!.continuous?.pendingSteps,undefined);
    console.log("Verified saved checks", checks.passed);
    assert.equal(readFileSync(plan, "utf8"), approved);
    assert.equal(statSync(file, { bigint: true }).ctimeNs, stamp);
    if (existing) {
      assert.deepEqual(readdirSync(cwd).sort(),large?["docs","keep.txt","marker.txt"]:["keep.txt","marker.txt"]);
      verifyReferences();
      assert.equal(readFileSync(file,"utf8"),"violet lantern\n");
      assert.equal(readFileSync(other,"utf8"),"Keep this unchanged.\n");
      assert.equal(statSync(other,{bigint:true}).ctimeNs,otherStamp);
    } else assert.deepEqual(readdirSync(cwd), ["marker.txt"]);
    assert.match(readFileSync(file, "utf8"), /^violet lantern\n?$/);
    console.log(
      "Verified two crash recoveries without reapproval or rewriting.",
    );
  } else {
    for (let restart = 1; restart <= 2; restart++) {
      await app.stop();
      app = start();
      app.send("/resume");
      await app.until(() => app.log().includes("Resume ›"), 30000);
      assert.match(app.log(), /\n1 .*marker\.txt/);
      app.send("1");
      await app.until(
        () => app.log().includes("Use /goal resume to continue."),
        30000,
      );
      assert.ok(app.log().includes(request));
      for (let i = 1; i <= 10; i++) {
        app.send("/compact");
        await app.until(
          () => app.log().split("Conversation summarized.").length === i + 1,
          200000,
        );
        assert.equal(readFileSync(plan, "utf8"), approved);
        console.log({ restart, compactions: (restart - 1) * 10 + i });
      }
    }
    const before = app.log().length;
    app.send("/goal resume");
    await app.until(() =>
      /Completion checks passed|Goal paused|Type approve|Use \/goal resume/.test(
        app.log().slice(before),
      ),
    );
    assert.ok(app.log().slice(before).includes("Completion checks passed"));
    assert.equal(statSync(file, { bigint: true }).ctimeNs, stamp);
    assert.deepEqual(readdirSync(cwd), ["marker.txt"]);
    assert.match(readFileSync(file, "utf8"), /^violet lantern\n?$/);
    console.log("Verified resumed goal without rewriting completed work.");
  }
} finally {
  await app.stop();
}
