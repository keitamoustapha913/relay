// Live test. Only works in a new disposable folder created here. Never choose
// from an existing project's session menu or approve a second proposal.
import { spawn } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";

const cwd = mkdtempSync(join(tmpdir(), "relay-memory-"));
const file = join(cwd, "marker.txt");
const request =
  "Create marker.txt containing exactly one line that says violet lantern";
console.log(cwd);
function start() {
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL("../src/agent.ts", import.meta.url))],
    { cwd, detached: true, env: { ...process.env, RELAY_METRICS: "1", RELAY_BACKEND: "codex" } },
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
  await app.until(() => existsSync(file) && app.log().includes("worker.start"));
  app.pause();
  await app.until(() => app.log().includes("Goal paused."), 30000);
  const stamp = statSync(file, { bigint: true }).ctimeNs;
  const plan = app
    .log()
    .match(/Approved plan saved at (.+)/)?.[1]
    ?.trim();
  assert.ok(plan);
  const approved = readFileSync(plan, "utf8");
  assert.ok(approved.includes(request));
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
} finally {
  await app.stop();
}
