// Exercise the real key handler, not a pre-populated queue. util-linux script
// supplies the terminal. The test only approves its own isolated fixture.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { homedir, tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { checkpoints } from "../src/runtime/checkpoint.ts";
import { assessment } from "../src/goals/verification.ts";
const cwd = mkdtempSync(join(tmpdir(), "relay-correction-"));
process.chdir(cwd);
console.log(cwd);
const store = checkpoints(
  process.env.CODEX_HOME ?? join(homedir(), ".codex"),
  cwd,
);
const request =
  "Create marker.txt containing exactly one line that says violet lantern";
const correction =
  "Correction for marker.txt. Replace violet lantern with amber lantern. Keep exactly one line and the same file.";
const child = spawn(
  "script",
  [
    "-qefc",
    'stty cols 150 rows 38; exec "$RELAY_NODE" "$RELAY_ENTRY"',
    "/dev/null",
  ],
  {
    cwd,
    env: {
      ...process.env,
      RELAY_NODE: process.execPath,
      RELAY_ENTRY: join(import.meta.dirname, "../src/agent.ts"),
      RELAY_METRICS: "1",
      RELAY_BACKEND: "codex",
    },
  },
);
let log = "";
const exited = new Promise((resolve) => child.once("close", resolve));
for (const stream of [child.stdout, child.stderr])
  stream.setEncoding("utf8").on("data", (s) => {
    log = (log + s).slice(-200000);
  });
async function until(match: () => boolean, ms = 550000) {
  const end = Date.now() + ms;
  while (!match()) {
    if (
      Date.now() > end ||
      child.exitCode !== null ||
      child.signalCode ||
      /Goal error\.|Work has not started|Goal paused\.|Your answer or change/.test(
        log,
      )
    )
      throw Error("Interrupted: " + log.slice(-2800));
    await delay(50);
  }
}
function send(text: string) {
  log = "";
  child.stdin.write(text + "\r");
}
try {
  await until(() => log.includes("/ Commands"), 15000);
  send("/goal autonomous " + request);
  await until(() => log.includes("Type approve to start"));
  assert.equal(store.read()?.goal?.objective, request);
  send("approve");
  await until(() => !!store.read()?.goal?.autonomous?.approved);
  const initial = store.read()!;
  const path = initial.goal!.autonomous!.approved!;
  const plan = readFileSync(path, "utf8");
  assert.ok(plan.includes(request));
  const file = join(cwd, "marker.txt");
  await until(
    () =>
      existsSync(file) &&
      /^violet lantern\n?$/.test(readFileSync(file, "utf8")),
  );
  assert.equal(store.read()?.phase, "running");
  console.log("Verified first output, sending live correction");
  send(correction);
  await until(
    () =>
      !!store
        .read()
        ?.goal?.chat?.some((m) => m.who === "You" && m.text === correction),
    15000,
  );
  console.log("Correction saved during execution");
  await until(
    () =>
      log.includes("Type approve to start") ||
      ["done", "blocked", "paused", "waiting"].includes(
        store.read()?.phase ?? "",
      ),
  );
  assert.ok(!log.includes("Type approve to start"));
  const final = store.read()!;
  assert.equal(final.phase, "done");
  const goal = final.goal!;
  assert.equal(goal.objective, request);
  assert.equal(goal.autonomous?.approved, path);
  assert.equal(readFileSync(path, "utf8"), plan);
  assert.deepEqual(goal.autonomous?.revisions, [correction]);
  assert.equal(goal.pending?.length ?? 0, 0);
  assert.equal(
    goal.chat?.filter((m) => m.who === "You" && m.text === correction).length,
    1,
  );
  assert.deepEqual(readdirSync(cwd), ["marker.txt"]);
  assert.match(readFileSync(file, "utf8"), /^amber lantern\n?$/);
  assert.ok(
    goal.specification?.changes?.some((change) =>
      change.direct.some(
        (d) =>
          d.source === "V1" && d.to > d.from && correction.includes(d.quote),
      ),
    ),
  );
  assert.ok(
    goal.autonomous?.execution?.history.some(
      (h) => h.messages.includes(correction) && h.decision.outcome === "apply",
    ),
  );
  const checks = assessment(goal.specification!);
  assert.ok(checks.passed > 0 && checks.gaps.length === 0);
  console.log("Verified correction and unchanged approval", checks.passed);
} finally {
  child.stdin.end("/exit\r");
  const timer = setTimeout(() => child.kill("SIGTERM"), 5000);
  await exited;
  clearTimeout(timer);
}
const reopened = store.read()!;
assert.equal(reopened.phase, "done");
assert.deepEqual(reopened.goal?.pending ?? [], []);
assert.deepEqual(reopened.goal?.autonomous?.revisions, [correction]);
assert.ok(!reopened.goal?.chat?.some((message) => message.text === "/exit"));
console.log("Verified saved state after terminal exit");
