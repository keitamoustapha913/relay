// Recalculate the public time series independently of the producer and model.
// This checks consistency, not authenticity or the origin of the records.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { readStreamFile } from "./streams.ts";

type Mode = "foreground" | "background";
export function auditSeries(
  mode: Mode,
  progress: string,
  finished: string | undefined,
  feed: string,
  output: string,
) {
  assert(mode === "foreground" || mode === "background");
  const p = JSON.parse(progress);
  const { smoke, rows, samples } = p;
  assert.equal(typeof smoke, "boolean");
  const attached = mode === "foreground";
  const count = smoke ? 3 : attached ? 721 : 1441;
  const period = smoke ? (attached ? 30000 : 10000) : 60000;
  const deadline = period - (!attached && smoke ? 2000 : 5000);
  const first = (attached ? 90000 : 45000) + deadline;
  if (!attached) assert.equal(p.count, count);
  assert(
    Array.isArray(rows) &&
      Array.isArray(samples) &&
      rows.length > 0 &&
      rows.length <= count &&
      rows.length === samples.length,
  );
  const source = feed.split("\n"),
    results = output.split("\n");
  assert.equal(source.shift(), "sequence,reading");
  assert.equal(source.pop(), "");
  assert.equal(results.pop(), "");
  let sum = 0;
  for (let i = 0; i < rows.length; i++) {
    const reading: number = rows[i],
      due = first + i * period;
    assert(Number.isSafeInteger(reading) && reading >= -50 && reading <= 50);
    assert(
      Number.isSafeInteger(samples[i]) &&
        samples[i] >= due &&
        samples[i] < due + 1500,
      "Sample outside observation window",
    );
    sum += reading;
    assert.equal(source[i], i + 1 + "," + reading);
    assert.equal(results[i], i + 1 + "," + sum);
  }
  // An in-flight reading can already exist before the next deadline.
  assert(
    source.length >= rows.length &&
      source.length <= Math.min(count, rows.length + 1) &&
      results.length <= source.length,
  );
  if (source.length > rows.length) {
    const next = Number(source.at(-1)!.split(",")[1]);
    assert(Number.isSafeInteger(next) && next >= -50 && next <= 50);
    assert.equal(source.at(-1), source.length + "," + next);
    if (results.length === source.length)
      assert.equal(results.at(-1), source.length + "," + (sum + next));
  }
  let elapsedMs: number | undefined;
  if (finished !== undefined) {
    const { elapsedMs: duration, ...record } = JSON.parse(finished);
    assert.deepEqual(record, p);
    assert.equal(rows.length, count);
    assert.equal(source.length, count);
    assert.equal(results.length, count);
    assert(Number.isSafeInteger(duration) && duration >= samples.at(-1));
    elapsedMs = duration;
  }
  const span = samples.at(-1) - samples[0];
  return {
    mode,
    smoke,
    verified: rows.length,
    expected: count,
    spanMs: span,
    elapsedMs,
    finished: finished !== undefined,
    durationConfirmed:
      !smoke &&
      elapsedMs !== undefined &&
      elapsedMs >= (attached ? 12 : 24) * 3600000,
    seriesHash: createHash("sha256").update(progress).digest("hex"),
  };
}
export function auditFolder(root: string, mode: Mode) {
  root = realpathSync(root);
  const projects = readdirSync(root).filter((name) =>
    name.startsWith("project-"),
  );
  assert.equal(projects.length, 1);
  const project = join(root, projects[0]);
  assert(lstatSync(project).isDirectory());
  const file = join(root, "finished.json");
  const finished = existsSync(file) ? readStreamFile(file) : undefined;
  if (finished !== undefined) {
    const names = readdirSync(project).filter((name) => {
      if (![".agents", ".aws", ".codex", ".git"].includes(name)) return true;
      const path = join(project, name);
      return !lstatSync(path).isDirectory() || readdirSync(path).length !== 0;
    });
    assert.deepEqual(names.sort(), ["feed.csv", "results.csv"]);
  }
  return auditSeries(
    mode,
    readStreamFile(join(root, "progress.json")),
    finished,
    readStreamFile(join(project, "feed.csv")),
    readStreamFile(join(project, "results.csv")),
  );
}
if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const [, , mode, path] = process.argv;
  assert(
    path && (mode === "foreground" || mode === "background"),
    "Provide foreground or background and the parent folder",
  );
  console.log(JSON.stringify(auditFolder(path, mode), null, 2));
}
