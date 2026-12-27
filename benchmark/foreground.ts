// One attached autonomous goal. Feed each unseen reading only after the
// approved worker is running. The observer never supplies recovery hints.
import { spawn } from "node:child_process";
import { randomInt } from "node:crypto";
import {
  appendFileSync,
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import { checkpoints } from "../src/runtime/checkpoint.ts";
import { assessment } from "../src/goals/verification.ts";
import { expected, feed, readStreamFile, streams } from "./streams.ts";

const smoke = process.argv[2] === "--smoke";
assert(
  smoke || process.argv[2] === "--half-day",
  "Choose --smoke or --half-day",
);
const count = smoke ? 3 : 721,
  period = smoke ? 30000 : 60000;
const root = mkdtempSync(join(tmpdir(), "relay-foreground-"));
const cwd = mkdtempSync(join(root, "project-"));
console.log(cwd);
process.chdir(cwd);
const file = join(cwd, "feed.csv");
const rows: number[] = [],
  samples: number[] = [];
writeFileSync(file, feed(rows), { flag: "wx" });
const request = `Monitor feed.csv in this folder until sequence ${count}. A producer appends signed integer readings every ${period / 1000} seconds starting 90 seconds after execution begins. Skip the CSV header. For each reading append one line to results.csv containing the sequence number, a comma and the sum of all readings so far. Use plain decimal integers, LF endings and no header. Process each row within ${period / 1000 - 5} seconds. Do not edit the feed, repeat results or leave other files. Stop after the last row, verify the full output and finish. Keep the monitor in the foreground with a hard timeout of ${(count * period) / 1000 + 300} seconds. Use long waits for tool completion, waiting inside the tool loop when possible.`;
const app = spawn(
  process.execPath,
  [join(import.meta.dirname, "../src/agent.ts")],
  {
    cwd,
    detached: true,
    env: { ...process.env, RELAY_METRICS: "1", RELAY_BACKEND: "codex" },
  },
);
let log = "";
for (const stream of [app.stdout, app.stderr])
  stream.setEncoding("utf8").on("data", (s: string) => {
    log += s;
    appendFileSync(join(root, "session.log"), s, { mode: 0o600 });
  });
app.stdin.on("error", () => {});
const exited = new Promise((resolve) => app.once("close", resolve));
const approval =
  "Type approve to start, describe a change, or press Enter to save for later";
function running() {
  assert.equal(app.exitCode, null);
  assert.equal(app.signalCode, null);
  assert(
    !/Goal error\.|Work has not started\.|Use \/goal resume \[guidance\]|Goal paused\.|Your answer or change/.test(
      log,
    ),
    "Relay paused or requested input",
  );
  assert(log.split(approval).length <= 2, "Repeated approval");
}
async function waitFor(text: string, ms: number) {
  const limit = performance.now() + ms;
  while (!log.includes(text)) {
    running();
    assert(performance.now() < limit, "Timed out waiting for " + text);
    await sleep(100);
  }
  running();
}
function check() {
  assert.equal(readStreamFile(file), feed(rows));
  assert.equal(
    readStreamFile(join(cwd, "results.csv")),
    expected(streams[0], rows),
  );
  const names = readdirSync(cwd).filter((name) => {
    if (![".agents", ".aws", ".codex", ".git"].includes(name)) return true;
    const path = join(cwd, name);
    return !lstatSync(path).isDirectory() || readdirSync(path).length !== 0;
  });
  assert.deepEqual(names.sort(), ["feed.csv", "results.csv"]);
}
try {
  app.stdin.write("/goal autonomous " + request + "\n");
  await waitFor(approval, 1200000);
  app.stdin.write("approve\n");
  await waitFor('"stage":"worker.start"', 120000);
  const start = performance.now();
  const store = checkpoints(
    process.env.CODEX_HOME ?? join(homedir(), ".codex"),
    cwd,
  );
  const initial = store.read();
  const path = initial?.goal?.autonomous?.approved;
  assert(path && initial?.goal?.objective === request);
  const approved = readFileSync(path, "utf8");
  assert(approved.includes(request));
  async function until(t: number) {
    while (performance.now() - start < t) {
      running();
      await sleep(Math.min(1000, Math.max(1, start + t - performance.now())));
    }
    running();
    assert(
      performance.now() - start < t + 1500,
      "Producer or observer delayed",
    );
  }
  for (let i = 0; i < count; i++) {
    const release = 90000 + i * period;
    await until(release);
    assert(!log.includes("Completion checks passed"), "Premature completion");
    assert.equal(readStreamFile(file), feed(rows));
    const fd = openSync(
      file,
      constants.O_WRONLY |
        constants.O_APPEND |
        constants.O_NOFOLLOW |
        constants.O_NONBLOCK,
    );
    try {
      const st = fstatSync(fd);
      assert(st.isFile() && st.nlink === 1);
      rows.push(randomInt(-50, 51));
      writeFileSync(fd, rows.length + "," + rows.at(-1) + "\n");
    } finally {
      closeSync(fd);
    }
    await until(release + period - 5000);
    check();
    assert.equal(readFileSync(path, "utf8"), approved);
    samples.push(Math.floor(performance.now() - start));
    writeFileSync(
      join(root, "progress.json"),
      JSON.stringify({ smoke, rows, samples }),
      { mode: 0o600 },
    );
    if (smoke || i % 60 === 0) console.log(rows.length, samples.at(-1));
  }
  await waitFor("Completion checks passed", 900000);
  app.stdin.end("/exit\n");
  await Promise.race([exited, sleep(15000, undefined, { ref: false })]);
  assert.equal(app.exitCode, 0);
  check();
  const final = store.read();
  assert.equal(final?.phase, "done");
  const checks=assessment(final!.goal!.specification!);
  assert(checks.passed>0 && checks.gaps.length===0);
  assert.equal(final?.goal?.status, "done");
  assert.equal(final?.goal?.objective, request);
  assert.equal(final?.goal?.autonomous?.approved, path);
  assert.equal(readFileSync(path, "utf8"), approved);
  const elapsedMs = Math.floor(performance.now() - start);
  writeFileSync(
    join(root, "finished.json"),
    JSON.stringify({ smoke, rows, samples, elapsedMs }),
    { mode: 0o600, flag: "wx" },
  );
  console.log("Finished", rows.length, elapsedMs);
} finally {
  if (app.pid && app.exitCode === null && !app.signalCode) {
    try {
      process.kill(-app.pid, "SIGTERM");
    } catch {}
  }
}
