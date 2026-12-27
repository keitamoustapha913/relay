import { observe, readings, streamTimeout } from "./streams.ts";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync, mkdtempSync, appendFileSync, globSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { comparisonTasks as tasks, type Task } from "./tasks.ts";

const root = resolve(import.meta.dirname, "..");
const model = "gpt-6.3-astra",
  effort = "medium",
  permissions = "workspace-write";
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
function sourceHash() {
  const sum = createHash("sha256");
  for (const name of ["package-lock.json", ...globSync("src/**/*.{ts,md,py}", { cwd: root }).sort()]) {
    sum.update(name + "\0" + hash(readFileSync(join(root, name), "utf8")));
  }
  return sum.digest("hex");
}
const revision = sourceHash();
const options = {
  RELAY_PLANNER_TRANSPORT: process.env.RELAY_PLANNER_TRANSPORT === "sdk" ? "sdk" : "connected",
  RELAY_PASSAGE_READING: process.env.RELAY_PASSAGE_READING === "1" ? "1" : "0",
  RELAY_QUOTE_READING: process.env.RELAY_QUOTE_READING === "1" ? "1" : "0",
  RELAY_REVIEW_NUMBERS: process.env.RELAY_REVIEW_NUMBERS === "1" ? "1" : "0",
  RELAY_CONTINUOUS: process.env.RELAY_CONTINUOUS === "1" ? "1" : "0",
  RELAY_LINE_HINTS: process.env.RELAY_LINE_HINTS ?? "auto",
  RELAY_OVERLAP_REVIEWS: process.env.RELAY_OVERLAP_REVIEWS === "1" ? "1" : "0",
  RELAY_SECTION_REUSE: process.env.RELAY_SECTION_REUSE === "1" ? "1" : "0",
  RELAY_OUTPUT_QUOTE: process.env.RELAY_OUTPUT_QUOTE === "1" ? "1" : "0",
  RELAY_RECEIPT_INDEX: process.env.RELAY_RECEIPT_INDEX === "1" ? "1" : "0",
  RELAY_RECEIPT_CONTEXT: process.env.RELAY_RECEIPT_CONTEXT === "1" ? "1" : "0",
  RELAY_EDIT_SOURCE: process.env.RELAY_EDIT_SOURCE === "0" ? "0" : "1",
  RELAY_LIVE_METHODS: process.env.RELAY_LIVE_METHODS === "1" ? "1" : "0",
  RELAY_SCOPED_EDIT: process.env.RELAY_SCOPED_EDIT === "1" ? "1" : "0",
  RELAY_LIVE_MATCH: process.env.RELAY_LIVE_MATCH === "1" ? "1" : "0",
  RELAY_RECALL_GAPS: process.env.RELAY_RECALL_GAPS === "1" ? "1" : "0",
  RELAY_DEFINITION_CONTEXT: process.env.RELAY_DEFINITION_CONTEXT === "1" ? "1" : "0",
  RELAY_OVERLAP_READINGS: process.env.RELAY_OVERLAP_READINGS === "1" ? "1" : "0",
  RELAY_FIRST_READER: process.env.RELAY_FIRST_READER === "1" ? "1" : "0",
  RELAY_SOURCE_READER: process.env.RELAY_SOURCE_READER === "0" ? "0" : "1",
  RELAY_PLAN_SOURCES: process.env.RELAY_PLAN_SOURCES === "1" ? "1" : "0",
  RELAY_PLAN_PACKET: process.env.RELAY_PLAN_PACKET === "1" ? "1" : "0",
  RELAY_PLANNER_TOOLS: process.env.RELAY_PLANNER_TOOLS === "local" ? "local" : "standard",
  RELAY_FOCUSED_REVIEW: process.env.RELAY_FOCUSED_REVIEW === "1" ? "1" : "0",
  RELAY_PLAN_RETAIN: process.env.RELAY_PLAN_RETAIN === "1" ? "1" : "0",
  RELAY_PLAN_DELTA: process.env.RELAY_PLAN_DELTA === "1" ? "1" : "0",
  RELAY_STRATEGY_PACKET: process.env.RELAY_STRATEGY_PACKET === "1" ? "1" : "0",
  RELAY_SHARED_OBSERVATION: process.env.RELAY_SHARED_OBSERVATION === "1" ? "1" : "0",
  RELAY_SHARED_WORKFLOW: process.env.RELAY_SHARED_WORKFLOW === "1" ? "1" : "0",
  RELAY_LITERAL_CASES: process.env.RELAY_LITERAL_CASES === "1" ? "1" : "0",
  RELAY_FILE_EXAMPLES: process.env.RELAY_FILE_EXAMPLES === "1" ? "1" : "0",
  RELAY_EXACT_PROPOSAL: process.env.RELAY_EXACT_PROPOSAL === "1" ? "1" : "0",
  RELAY_LOCAL_FORMAT: process.env.RELAY_LOCAL_FORMAT === "1" ? "1" : "0",
  RELAY_READER_FORMAT: process.env.RELAY_READER_FORMAT === "local" ? "local" : "structured",
  RELAY_EXACT_EXECUTION: process.env.RELAY_EXACT_EXECUTION === "1" ? "1" : "0",
  RELAY_OBSERVATION_GROUPS: process.env.RELAY_OBSERVATION_GROUPS === "1" ? "1" : "0",
  RELAY_WORKER_SOURCES: process.env.RELAY_WORKER_SOURCES === "1" ? "1" : "0",
  RELAY_GUARDED_STEP: process.env.RELAY_GUARDED_STEP === "1" ? "1" : "0",
  RELAY_DUAL_PROOF: process.env.RELAY_DUAL_PROOF === "1" ? "1" : "0",
  RELAY_RENDERED_METHOD: process.env.RELAY_RENDERED_METHOD === "1" ? "1" : "0",
  RELAY_LIVE_CRITERIA: process.env.RELAY_LIVE_CRITERIA === "1" ? "1" : "0",
  RELAY_CHECK_LOOKUP: process.env.RELAY_CHECK_LOOKUP === "1" ? "1" : "0",
  RELAY_GUIDE_FIRST: process.env.RELAY_GUIDE_FIRST === "1" ? "1" : "0",
  RELAY_SEPARATE_RECALL: process.env.RELAY_SEPARATE_RECALL === "1" ? "1" : "0",
  RELAY_TEXT_PASSAGES: process.env.RELAY_TEXT_PASSAGES === "1" ? "1" : "0",
  RELAY_BRIEF_DETAIL: process.env.RELAY_BRIEF_DETAIL === "1" ? "1" : "0",
  RELAY_BRIEF_PLAN: process.env.RELAY_BRIEF_PLAN === "1" ? "1" : "0",
  RELAY_HISTORY_REVIEW: process.env.RELAY_HISTORY_REVIEW === "1" ? "1" : "0",
  RELAY_SHARED_PROOFS: process.env.RELAY_SHARED_PROOFS === "1" ? "1" : "0",
  RELAY_SHARED_BATCH: process.env.RELAY_SHARED_BATCH ?? "auto",
  RELAY_PROOF_TUPLES: process.env.RELAY_PROOF_TUPLES === "1" ? "1" : "0",
  RELAY_WORKER_TABLE: process.env.RELAY_WORKER_TABLE === "1" ? "1" : "0",
  RELAY_LINKED_PLAN: process.env.RELAY_LINKED_PLAN === "1" ? "1" : "0",
};
const feeds = new Map<string, number[]>();
async function run(folder: string, task: Task, trial: number, mode: "codex" | "relay") {
  if (sourceHash() !== revision) throw Error("Relay changed during the benchmark. Keep runs separate.");
  const run = randomUUID();
  const cwd = join(folder, run);
  mkdirSync(cwd, { mode: 0o700 });
  for (const [name, value] of Object.entries(task.initial)) writeFileSync(join(cwd, name), value, { flag: "wx" });
  const log = cwd + ".log";
  const relay = mode === "relay";
  const start = Date.now();
  if (task.category === "long" && !feeds.has(task.id)) feeds.set(task.id, readings());
  const endStream = !planningOnly && task.category === "long" ? observe(task, cwd, feeds.get(task.id)!, start) : undefined;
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
        ...options,
        RELAY_METRICS: "1",
        RELAY_BACKEND: "codex",
        RELAY_EFFICIENCY: "base",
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
  const limit = setTimeout(
    () => {
      finish("timeout");
      terminate();
    },
    endStream ? streamTimeout : 550000,
  );
  child.stdin.on("error", () => {});
  child.stderr.on("data", (b) => appendFileSync(log, b, { mode: 0o600 }));
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (b) => {
    appendFileSync(log, b, { mode: 0o600 });
    if (stop) return;
    tail = (tail + b).slice(-16000);
    if (!relay) return;
    if (!approved && tail.includes("Type approve to start, describe a change, or press Enter to save for later")) {
      if (planningOnly) return finish("plan-ready");
      approved = true;
      child.stdin.write("approve\n");
    }
    if (tail.includes("Goal error.")) finish("error");
    else if (/Work has not started\.|Your answer or change/.test(tail)) finish("preapproval");
    else if (tail.includes("Use /goal resume [guidance]") || tail.includes("Goal paused. Use /goal resume to continue.")) finish("paused");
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
    stream: endStream?.(),
    run,
    task: task.id,
    trial,
    mode,
    model,
    effort,
    permissions,
    revision,
    options,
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

const planningOnly = process.argv[2] === "--planning-only";
const selected = process.argv.slice(planningOnly ? 3 : 2);
if (!selected.length || selected.some((id) => !tasks.some((f) => f.id === id)))
  throw Error("Specify task IDs from benchmark/tasks.ts.");
const folder = mkdtempSync(join(tmpdir(), planningOnly ? "relay-planning-" : "relay-v1-"));
console.log(folder);
writeFileSync(
  join(folder, "manifest"),
  JSON.stringify({ revision, options, selected: [...new Set(selected)], trials: planningOnly ? 1 : 3, ...(planningOnly && { planningOnly }) }),
  { flag: "wx" },
);
const queue = Array.from({ length: planningOnly ? 1 : 3 }, (_, i) =>
  tasks.filter((t) => selected.includes(t.id)).map((task) => ({ task, trial: i + 1 })),
).flat();
async function worker() {
  for (let next = queue.shift(); next; next = queue.shift()) {
    const { task, trial } = next;
    if (planningOnly) await run(folder, task, trial, "relay");
    else await Promise.all([run(folder, task, trial, "codex"), run(folder, task, trial, "relay")]);
  }
}
await worker();
