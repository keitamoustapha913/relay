import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync, mkdtempSync, appendFileSync, globSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { files, type FileCase } from "./files.ts";

const root = resolve(import.meta.dirname, "..");
const model = "gpt-6.3-astra",
  effort = "medium",
  permissions = "workspace-write";
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
function sourceHash() {
  const sum = createHash("sha256");
  for (const name of ["package-lock.json", ...globSync("src/**/*.ts", { cwd: root }).sort()]) {
    sum.update(name + "\0" + hash(readFileSync(join(root, name), "utf8")));
  }
  return sum.digest("hex");
}
const revision = sourceHash();
async function run(folder: string, task: FileCase, trial: number, mode: "codex" | "relay") {
  if (sourceHash() !== revision) throw Error("Relay changed during the benchmark. Keep runs separate.");
  const run = randomUUID();
  const cwd = join(folder, run);
  mkdirSync(cwd, { mode: 0o700 });
  for (const [name, value] of Object.entries(task.initial)) writeFileSync(join(cwd, name), value, { flag: "wx" });
  const log = cwd + ".log";
  const relay = mode === "relay";
  const start = Date.now();
  const child = spawn(
    relay ? process.execPath : join(root, "node_modules/.bin/codex"),
    relay
      ? [join(root, "src/agent.ts")]
      : [
          "exec",
          "--json",
          "--skip-git-repo-check",
          "-m",
          model,
          "--effort",
          effort,
          "-c",
          'approval_policy="never"',
          "-s",
          permissions,
          task.prompt,
        ],
    {
      cwd,
      detached: true,
      env: {
        ...process.env,
        RELAY_METRICS: "1",
        RELAY_BACKEND: "codex",
        RELAY_EFFICIENCY: "base",
        RELAY_CONTINUOUS: "0",
        RELAY_REVIEW_METHODS: "0",
      },
    },
  );
  let approved = false,
    tail = "",
    status = "error",
    stop = 0;
  let force: NodeJS.Timeout | undefined;
  function terminate() {
    try {
      process.kill(-child.pid!, "SIGTERM");
    } catch {}
  }
  function finish(outcome: string) {
    if (stop) return;
    stop = Date.now();
    status = outcome;
    if (relay) child.stdin.end("/exit\n");
    force = setTimeout(terminate, 5000);
  }
  const limit = setTimeout(() => {
    finish("timeout");
    terminate();
  }, 550000);
  child.stdin.on("error", () => {});
  child.stderr.on("data", (b) => appendFileSync(log, b, { mode: 0o600 }));
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (b) => {
    appendFileSync(log, b, { mode: 0o600 });
    if (stop) return;
    tail = (tail + b).slice(-16000);
    if (!relay) return;
    if (!approved && tail.includes("Type approve to start, describe a change, or press Enter to save for later")) {
      approved = true;
      child.stdin.write("approve\n");
    }
    if (tail.includes("Goal error.")) finish("error");
    else if (/Work has not started\.|Your answer or change/.test(tail)) finish("preapproval");
    else if (tail.includes("Use /goal resume [guidance]")) finish("paused");
    else if (approved && tail.includes("Completion checks passed")) finish("done");
  });
  if (relay) child.stdin.write("/goal autonomous " + task.prompt + "\n");
  else child.stdin.end();
  try {
    const code = await new Promise<number | null>((ok, fail) => {
      child.once("error", fail);
      child.once("close", ok);
    });
    if (!relay && !stop && code === 0 && tail.includes('"type":"turn.completed"')) status = "done";
  } finally {
    clearTimeout(limit);
    clearTimeout(force);
  }
  const attempt = {
    run,
    task: task.id,
    trial,
    mode,
    model,
    effort,
    permissions,
    revision,
    fixtureHash: hash(JSON.stringify(task.initial)),
    promptHash: hash(task.prompt),
    start,
    elapsedMs: (stop || Date.now()) - start,
    approvalWaitMs: 0,
    status,
    approved,
  };
  writeFileSync(cwd + ".json", JSON.stringify(attempt), { flag: "wx" });
  console.log(task.id, trial, mode, status, attempt.elapsedMs);
}

const selected = process.argv.slice(2);
if (!selected.length || selected.some((id) => !files.some((f) => f.id === id)))
  throw Error("Specify task IDs from benchmark/files.ts.");
const folder = mkdtempSync(join(tmpdir(), "relay-v1-"));
console.log(folder);
writeFileSync(
  join(folder, "manifest"),
  JSON.stringify({ revision, selected: [...new Set(selected)], trials: 3 }),
  { flag: "wx" },
);
const queue = Array.from({ length: 3 }, (_, i) =>
  files.filter((t) => selected.includes(t.id)).map((task) => ({ task, trial: i + 1 })),
).flat();
async function worker() {
  for (let next = queue.shift(); next; next = queue.shift()) {
    const { task, trial } = next;
    await Promise.all([run(folder, task, trial, "codex"), run(folder, task, trial, "relay")]);
  }
}
await worker();
