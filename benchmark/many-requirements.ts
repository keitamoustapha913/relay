// Independent byte comparison and saved requirement audit for one large goal.
import { spawn } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  lstatSync,
  appendFileSync,
} from "node:fs";
import { join } from "node:path";
import { homedir, tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { checkpoints } from "../src/runtime/checkpoint.ts";
import { assessment } from "../src/goals/verification.ts";
const cwd = mkdtempSync(join(tmpdir(), "relay-many-"));
process.chdir(cwd);
console.log(cwd);
const store = checkpoints(
  process.env.CODEX_HOME ?? join(homedir(), ".codex"),
  cwd,
);
const entries =
  "alder birch cedar dogwood elm fir ginkgo hazel ivy juniper kelp larch maple nettle oak pine quince rose sage thyme umber violet willow xylem yarrow zinc basil clover dill fern"
    .split(" ")
    .map((name, i, all) => {
      const file = name + ".txt",
        value = all[(i * 7 + 11) % all.length];
      return {
        file,
        value,
        clause:
          "File " +
          file +
          " must contain exactly " +
          JSON.stringify(value) +
          ".",
      };
    });
assert.equal(entries.length, 30);
const request = entries.map((e) => e.clause).join(" ");
const child = spawn(
  process.execPath,
  [join(import.meta.dirname, "../src/agent.ts")],
  {
    cwd,
    detached: true,
    env: { ...process.env, RELAY_METRICS: "1", RELAY_BACKEND: "codex" },
  },
);
const exited = new Promise((resolve) => child.once("close", resolve));
let log = "";
for (const stream of [child.stdout, child.stderr])
  stream.setEncoding("utf8").on("data", (s) => {
    log += s;
    appendFileSync(cwd + ".log", s);
  });
async function until(match: () => boolean) {
  const end = Date.now() + 1800000;
  while (!match()) {
    if (
      Date.now() > end ||
      child.exitCode !== null ||
      child.signalCode ||
      /Goal error\.|Work has not started|Goal paused\.|Your answer or change|Use \/goal resume/.test(
        log,
      )
    )
      throw Error("Interrupted. Inspect " + cwd + ".log");
    await delay(250);
  }
}
function identities() {
  const work = store.read()!;
  const goal = work.goal!;
  assert.equal(goal.objective, request);
  const spec = goal.specification!;
  const ids = entries.map(({ file, value }) => {
    const row = spec.requirements!.find(
      (r) =>
        r.source === "P" &&
        r.quote.includes(file) &&
        r.quote.includes(value) &&
        r.meaning &&
        ["required", "constraint"].includes(r.meaning.kind),
    );
    assert.ok(row, "Missing " + file);
    return row.id;
  });
  assert.equal(new Set(ids).size, 30);
  return ids;
}
try {
  child.stdin.write("/goal autonomous " + request + "\n");
  await until(() => log.includes("Type approve to start"));
  const initial = identities();
  console.log("Verified 30 separate requirements before approval");
  child.stdin.write("approve\n");
  await until(() => log.includes("Approved plan saved at"));
  const plan = log.match(/Approved plan saved at (.+)/)![1].trim();
  const approved = readFileSync(plan, "utf8");
  assert.ok(approved.includes(request));
  await until(() => log.includes("Completion checks passed"));
  await until(() => store.read()?.phase === "done");
  assert.equal(log.split("Type approve to start").length, 2);
  assert.deepEqual(identities(), initial);
  const goal = store.read()!.goal!;
  assert.equal(goal.autonomous!.approved, plan);
  assert.equal(readFileSync(plan, "utf8"), approved);
  assert.deepEqual(readdirSync(cwd).sort(), entries.map((e) => e.file).sort());
  for (const { file, value } of entries) {
    assert.ok(lstatSync(file).isFile());
    assert.deepEqual(readFileSync(file), Buffer.from(value));
  }
  const checks = assessment(goal.specification!);
  assert.equal(checks.gaps.length, 0);
  for (const id of initial)
    assert.ok(
      checks.items.some(
        (item) => item.check.requirement === id && item.status === "passed",
      ),
    );
  console.log(
    "Verified 30 outputs, stable IDs and saved checks",
    checks.passed,
  );
} finally {
  child.stdin.end("/exit\n");
  const timer = setTimeout(() => {
    try {
      process.kill(-child.pid!, "SIGTERM");
    } catch {}
  }, 10000);
  await exited;
  clearTimeout(timer);
}
