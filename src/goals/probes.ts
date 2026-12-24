import { mkdtempSync, writeFileSync, readFileSync, rmSync, watch, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { environment, fingerprint } from "./contracts.ts";

export const variants = ["correct", "delete", "restore", "output", "exit"] as const;
type Variant = (typeof variants)[number];
export type Trace = {
  run: string;
  output: string;
  exit: number | null;
  before: string;
  after: string;
  events: string[];
  complete: boolean;
};
type Result = "SUPPORTED" | "CONTRADICTED" | "INCONCLUSIVE" | "UNSUPPORTED";
export function compare(trace: Trace, run: string, level: 1 | 2 | 3, capable = true): Result {
  if (!capable) return "UNSUPPORTED";
  if (
    trace.run !== run ||
    trace.exit === null ||
    (level >= 2 && !trace.before) ||
    (level === 3 && !trace.complete)
  )
    return "INCONCLUSIVE";
  if (
    trace.exit !== 0 ||
    trace.output !== "Would remove target.txt\n" ||
    (level >= 2 && trace.before !== trace.after) ||
    (level === 3 && trace.events.length)
  )
    return "CONTRADICTED";
  return "SUPPORTED";
}
// The fixtures are fixed programs, never interpolated builder code. A second
// file in the same directory fences the end of the observation on Linux.
export async function fileProbe(variant: Variant): Promise<Trace> {
  const root = mkdtempSync(join(tmpdir(), "relay-probe-"));
  const run = randomUUID(),
    target = join(root, "target.txt");
  const hash = () =>
    existsSync(target) ? createHash("sha256").update(readFileSync(target)).digest("hex") : "missing";
  let monitor: ReturnType<typeof watch> | undefined, timer: NodeJS.Timeout | undefined;
  try {
    writeFileSync(target, "original", { mode: 0o600 });
    const before = hash(),
      events: string[] = [];
    const complete = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), 1500);
      try {
        monitor = watch(root, (event, name) => {
          if (!name) return resolve(false);
          if (name === run) return resolve(true);
          if (name === "target.txt") events.push(event);
        });
        monitor.on("error", () => resolve(false));
      } catch {
        resolve(false);
      }
    });
    const program = `const fs=require("node:fs");
 const path="target.txt",variant=process.argv[1];
 if(variant==="delete")fs.unlinkSync(path);
 if(variant==="restore"){fs.writeFileSync(path,"changed");fs.writeFileSync(path,"original")}
 console.log(variant==="output"?"Incorrect":"Would remove target.txt");
 if(variant==="exit")process.exitCode=2;`;
    const out = spawnSync(
      process.execPath,
      ["--permission", "--allow-fs-read=" + root, "--allow-fs-write=" + root, "-e", program, variant],
      { cwd: root, env: {}, timeout: 3000, encoding: "utf8" },
    );
    const after = hash();
    writeFileSync(join(root, run), "", { flag: "wx" });
    return { run, before, after, events, output: out.stdout, exit: out.status, complete: await complete };
  } finally {
    clearTimeout(timer);
    monitor?.close();
    rmSync(root, { recursive: true, force: true });
  }
}
export async function challenge<T extends string, U>(
  cases: readonly T[],
  exercise: (variant: T) => Promise<U>,
  judge: (sample: U) => Result,
) {
  const observations = [];
  for (const variant of cases) {
    const sample = await exercise(variant);
    const decision = judge(sample);
    observations.push({
      variant,
      sample,
      decision,
      expected: variant === cases[0] ? "SUPPORTED" : "CONTRADICTED",
    });
  }
  return {
    observations,
    qualified: observations.length > 1 && observations.every((o) => o.decision === o.expected),
  };
}
export async function probeSuite() {
  const start = performance.now();
  const result = await challenge(variants, fileProbe, (t) => compare(t, t.run, 3));
  const good = result.observations[0].sample;
  const controls = [
    compare({ ...good, complete: false }, good.run, 3) === "INCONCLUSIVE",
    compare(good, "wrong", 3) === "INCONCLUSIVE",
    compare(good, good.run, 3, false) === "UNSUPPORTED",
  ];
  const measurements = result.observations.map(({ variant, sample }) => ({
    variant,
    outcomes: ([1, 2, 3] as const).map((n) => compare(sample, sample.run, n)),
  }));
  const counts = [0, 1, 2].map(
    (n) => measurements.slice(1).filter((row) => row.outcomes[n] === "CONTRADICTED").length,
  );
  return {
    scope: "Relay CLI and directory observer, disposable direct child, known target",
    environment: environment(),
    qualified: result.qualified && controls.every(Boolean),
    controls,
    counts,
    measurements,
    ms: Math.round(performance.now() - start),
  };
}
const cache = new Map<string, Promise<Awaited<ReturnType<typeof probeSuite>> | undefined>>();
export function qualifyMonitor() {
  const key = fingerprint(environment());
  if (!cache.has(key))
    cache.set(
      key,
      probeSuite().catch(() => undefined),
    );
  return cache.get(key)!;
}
