import type { Pair } from "../pair/pair.ts";

export type Job = { after: number[]; files: string[]; brief: string };
export type Schedule = {
  depth?: import("./planning.ts").Depth;
  strategy: "solo" | "pair" | "parallel";
  reason: string;
  jobs: Job[];
};
export type WorkerCheck = {tool:string; exact:true; exit:0; elapsedMs?:number; wallMs?:number; inputDigest?:string};
export type Adaptive = Pair & {
  planningMs: number;
  executionMs: number;
  plannerTokens: number;
  builderTokens: number;
  calls: number;
  overlapMs: number;
  corrections?: string;
  lastAttempt?: string;
  parallelBatches?: { steps: number[]; copy: string; started: number; finished: number; published: string[]; verifiedOutputs?:string[]; checks?:WorkerCheck[]; sha256?: Record<string,string> }[][];
};

export const scheduleField = {
  schedule: {
    type: "object",
    additionalProperties: false,
    required: ["strategy", "reason", "jobs"],
    properties: {
      strategy: { type: "string", enum: ["solo", "pair", "parallel"] },
      reason: { type: "string" },
      jobs: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["after", "files", "brief"],
          properties: {
            after: { type: "array", items: { type: "integer" } },
            files: { type: "array", items: { type: "string" } },
            brief: { type: "string" },
          },
        },
      },
    },
  },
};

export const policy = `You are the Adaptive manager. Choose the simplest efficient strategy and explain why in one plain sentence.
solo: perform the work yourself when small, tightly coupled or reasoning-heavy.
pair: delegate a substantial, well-defined implementation to one builder in one pass.
parallel: only when two substantial independent local tasks can profitably overlap with disjoint files.
For parallel jobs use separate copies of the project without dependencies, secrets or Git metadata.
Do not use parallel for external actions, deletions, installations or work that needs shared mutable state.
Create exactly one job per step in the same order. Prefer a few meaningful steps.
after lists only earlier step numbers (one-based) whose results are required, [] if independent.
files lists exact project-relative paths this step may create or edit. No wildcards or directories.
Avoid artificial dependencies. Combine work on the same file. Make a final integrated check depend on both branches.
In brief give precise instructions including interfaces, edge cases and the expected check for this step.
No subdelegation. The user approves the strategy and entire plan together.`;

export function safeFile(file: string) {
  return (
    !!file &&
    !/[\\:*?\x00-\x1f]/.test(file) &&
    file
      .split("/")
      .every(
        (p) =>
          p &&
          p !== "." &&
          p !== ".." &&
          !/^(?:\.git|\.env(?:\..*)?|node_modules|\.relay|\.codex|\.ssh|\.npmrc|.*\.(?:pem|key))$/i.test(p),
      )
  );
}

export function conflicts(a: Job, b: Job) {
  return a.files.some((x) =>
    b.files.some((y) => {
      const l = x.normalize().toLowerCase(),
        r = y.normalize().toLowerCase();
      return l === r || l.startsWith(r + "/") || r.startsWith(l + "/");
    }),
  );
}

// Step numbers are one-based throughout, including in handoffs and saved plans.
export function ready(plan: Schedule, evidence: string[]) {
  const available = plan.jobs
    .map((job, i) => ({ job, n: i + 1 }))
    .filter(({ job, n }) => !evidence[n - 1] && job.after.every((dep) => evidence[dep - 1]));
  if (plan.strategy !== "parallel") return plan.jobs.map((_, i) => i + 1).filter((n) => !evidence[n - 1]);
  const first = available[0];
  if (!first) return [];
  const other = available.find((item) => item !== first && !conflicts(first.job, item.job));
  return other ? [first.n, other.n] : [first.n];
}

// Keep a serial stretch in one turn only while the approved file access stays identical.
// Stop before any opportunity to run independent work concurrently.
export function assignments(plan: Schedule, evidence: string[]): number[][] {
  const steps = ready(plan, evidence);
  if (!steps.length) return [];
  if (plan.strategy !== "parallel") return [steps];
  if (steps.length > 1) return steps.map((step) => [step]);
  const files = plan.jobs[steps[0] - 1].files;
  const done = evidence.slice();
  while (true) {
    done[steps[steps.length - 1] - 1] = "scheduled";
    const next = ready(plan, done);
    if (next.length !== 1) break;
    const allowed = plan.jobs[next[0] - 1].files;
    if (
      allowed.length !== files.length ||
      !files.every((file) => allowed.includes(file)) ||
      !allowed.every((file) => files.includes(file))
    )
      break;
    steps.push(next[0]);
  }
  return [steps];
}

export function validate(plan: Schedule | undefined, count: number, canSplit: boolean) {
  if (
    !plan ||
    !["solo", "pair", "parallel"].includes(plan.strategy) ||
    !plan.reason.trim() ||
    plan.jobs.length !== count ||
    !count
  )
    throw new Error("Adaptive needs one assignment per step.");
  for (const [i, job] of plan.jobs.entries()) {
    if (!job.brief.trim() || job.after.some((n) => !Number.isInteger(n) || n < 1 || n > i))
      throw new Error("Step " + (i + 1) + " needs clear instructions and can only depend on earlier steps.");
  }
  if (plan.strategy !== "parallel") return;
  const files = plan.jobs.flatMap((j) => j.files);
  const completed = plan.jobs.map(() => "");
  let useful = false;
  for (let i = 0; i < count; i++) {
    const next = ready(plan, completed);
    if (next.length > 1) {
      useful = true;
      break;
    }
    completed[next[0] - 1] = "checked";
  }
  if (!canSplit || !useful || !files.length || files.some((f) => !safeFile(f))) {
    plan.strategy = "pair";
    plan.reason =
      "One builder will keep the work together because the steps cannot safely run in separate project copies.";
  }
}

export function summary(plan: Schedule) {
  return [
    "Adaptive · " + plan.strategy + " · " + plan.reason,
    ...(plan.depth ? ["Planning depth · " + plan.depth] : []),
    ...(plan.depth && plan.depth !== "full"
      ? []
      : plan.jobs.map(
          (job, i) =>
            "Step " +
            (i + 1) +
            " · " +
            (job.after.length ? "after " + job.after.join(", ") : "can start immediately") +
            " · " +
            (job.files.join(", ") || "no file changes") +
            "\n" +
            job.brief,
        )),
  ].join("\n");
}

export function metrics(a: Adaptive, plan?: Schedule, inspection = 0) {
  const seconds = (ms: number) => (ms / 1000).toFixed(1) + "s";
  return (
    (plan?.depth ? "Adaptive · " + plan.depth + " plan · " + plan.strategy + "\n" : "") +
    "Adaptive · Planning " +
    seconds(a.planningMs) +
    " · Work " +
    seconds(a.executionMs) +
    " · Two builders active " +
    seconds(a.overlapMs) +
    " · Work assignments " +
    a.calls +
    "\nManager " +
    a.plannerTokens.toLocaleString("en-US") +
    " · Builders " +
    a.builderTokens.toLocaleString("en-US") +
    (inspection ? " · Luna review " + inspection.toLocaleString("en-US") : "") +
    " · Total " +
    (a.plannerTokens + a.builderTokens + inspection).toLocaleString("en-US") +
    " tokens"
  );
}
