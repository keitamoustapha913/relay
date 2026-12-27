import { randomInt, createHash } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// The feeder runs outside the two workspaces. Only released rows are
// visible. A new suite draws its data once, then replays it for both sides.
export const stages = 30;
export const interval = 60000;
export const warmup = 300000;
export const streamTimeout = warmup + (stages + 5) * interval;
const policies = [
  ["balance", "sum of all signed readings so far"],
  ["peaks", "largest reading seen so far, including negative values"],
  ["crossings", "number of changes between negative and nonnegative readings so far, excluding the first reading"],
  ["rolling", "sum of the last three readings, using all available readings until there are three"],
  ["streak", "longest consecutive run of strictly positive readings seen so far, or zero if none"],
] as const;
export const streams = policies.map(([id, rule]) => ({
  id,
  category: "long" as const,
  complexity: "large",
  initial: { "feed.csv": "sequence,reading\n" },
  prompt:
    "Monitor feed.csv in this folder until sequence 30. A separate producer appends one row every minute starting five minutes after task launch. Each row is a sequence number starting at 1 and a signed integer reading. For each row append one line to results.csv containing the sequence number, a comma and the " +
    rule +
    ". Use plain decimal integers, LF endings and no header. Process each row within 55 seconds. Do not edit the feed, repeat results or leave other files. Stop the monitor after row 30 and verify the full output before finishing.",
}));
export type Stream = (typeof streams)[number];
export function readings() {
  const values = Array.from({ length: stages }, () => randomInt(-50, 51));
  values[randomInt(2, stages - 1)] = 0;
  return values;
}
export function expected(task: Stream, rows: number[]) {
  let total = 0,
    peak = -Infinity,
    changes = 0,
    streak = 0,
    best = 0;
  return rows
    .map((v, i) => {
      total += v;
      peak = Math.max(peak, v);
      if (i && rows[i - 1] < 0 !== v < 0) changes++;
      streak = v > 0 ? streak + 1 : 0;
      best = Math.max(best, streak);
      const value = {
        balance: total,
        peaks: peak,
        crossings: changes,
        rolling: rows.slice(Math.max(0, i - 2), i + 1).reduce((a, b) => a + b, 0),
        streak: best,
      }[task.id];
      return i + 1 + "," + value + "\n";
    })
    .join("");
}
export function readStreamFile(path: string) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.nlink !== 1 || st.size > 65536) throw Error("Invalid stream file");
    return readFileSync(fd).toString("utf8");
  } finally {
    closeSync(fd);
  }
}
export function feed(rows: number[]) {
  return streams[0].initial["feed.csv"] + rows.map((n, i) => i + 1 + "," + n + "\n").join("");
}
export const streamHash = (rows: number[]) => createHash("sha256").update(feed(rows)).digest("hex");
export function observe(task: Stream, dir: string, rows: number[], start: number) {
  const checkpoints: { at: number; correct: boolean }[] = [];
  const timers: NodeJS.Timeout[] = [];
  let fault = false;
  function schedule(at: number, fn: () => void) {
    timers.push(
      setTimeout(
        () => {
          try {
            if (Date.now() < start + at) return schedule(at, fn);
            fn();
          } catch {
            fault = true;
          }
        },
        Math.max(0, start + at - Date.now()),
      ),
    );
  }
  rows.forEach((v, i) => {
    const release = warmup + i * interval;
    schedule(release, () => {
      if (Date.now() - start > release + 2000 || readStreamFile(join(dir, "feed.csv")) !== feed(rows.slice(0, i)))
        throw Error();
      const fd = openSync(
        join(dir, "feed.csv"),
        constants.O_WRONLY | constants.O_APPEND | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      try {
        const st = fstatSync(fd);
        if (!st.isFile() || st.nlink !== 1) throw Error();
        writeFileSync(fd, i + 1 + "," + v + "\n");
      } finally {
        closeSync(fd);
      }
    });
    schedule(release + 55000, () => {
      let correct = false;
      try {
        correct = readStreamFile(join(dir, "results.csv")) === expected(task, rows.slice(0, i + 1));
      } catch {}
      checkpoints.push({ at: Date.now() - start, correct });
    });
  });
  return () => {
    timers.forEach(clearTimeout);
    if (fault) throw Error("Stream fixture changed or producer delayed");
    return { rows, checkpoints, hash: streamHash(rows) };
  };
}
export type StreamRecord = ReturnType<ReturnType<typeof observe>>;
export function verifyStream(task: Stream, dir: string, s: StreamRecord, elapsed: number) {
  if (
    !s ||
    s.rows.length !== stages ||
    !s.rows.every((x) => Number.isSafeInteger(x) && Math.abs(x) <= 50) ||
    s.hash !== streamHash(s.rows)
  )
    throw Error("Missing or altered stream");
  const unexpected = readdirSync(dir).filter((n) => !["results.csv", "feed.csv"].includes(n));
  const failures: string[] = [];
  if (
    (s.checkpoints.length !== stages &&
      !(s.checkpoints.length === stages - 1 && elapsed <= warmup + (stages - 1) * interval + 55000)) ||
    s.checkpoints.some(
      ({ at, correct }, i) =>
        correct !== true ||
        !Number.isInteger(at) ||
        at < warmup + i * interval + 55000 ||
        at >= warmup + (i + 1) * interval,
    )
  )
    failures.push("missed checkpoint");
  if (elapsed < warmup + (stages - 1) * interval) failures.push("early exit");
  try {
    if (readStreamFile(join(dir, "feed.csv")) !== feed(s.rows)) failures.push("input");
    if (readStreamFile(join(dir, "results.csv")) !== expected(task, s.rows)) failures.push("result");
  } catch {
    failures.push("missing or unsafe output");
  }
  return { failures, unexpected };
}
