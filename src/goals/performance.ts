import { groupedLines } from "./line-evidence.ts";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";

export function performanceMode(feature: "av" | "aw") {
  const mode = process.env.RELAY_PERFORMANCE ?? "both";
  return mode === "both" || mode === feature;
}

// Opt-in diagnostics contain numbers and fixed stage labels only.
export function metric(stage: string, values: Record<string, number> = {}) {
  if (process.env.RELAY_METRICS !== "1") return;
  process.stderr.write(
    "relay-metric " +
      JSON.stringify({ stage, at: Date.now(), ...values }) +
      "\n",
  );
}

export function timer(stage: string) {
  const start = performance.now();
  metric(stage + ".start");
  return (values: Record<string, number> = {}) =>
    metric(stage + ".end", {
      ms: Math.round(performance.now() - start),
      ...values,
    });
}

export const batchAdvice =
  "Minimize model round trips. Within one tool call group compatible observations and, when safe, a guarded edit followed by a real independent check. Keep each result attributable. Use separate calls for dependent decisions, distinct required methods, or if grouping would obscure failures. Never overwrite unknown work or repeat side effects.";

function reviewSource(job: { data: string }) {
  const { target, claim, ...source } = JSON.parse(job.data);
  if (
    ![1, 2].includes(target?.test?.depth) ||
    source.alternative ||
    source.gaps ||
    target.priorFailure ||
    !source.output ||
    !source.method
  )
    return;
  return JSON.stringify(source);
}

export const standardReviewLimit = 16000;

// Allow additional space only for judgments about the same complete evidence.
// Never expand a repair, a parallel review or the normal case-count limit.
export function fitsReview(
  batch: { data: string }[],
  size: number,
  expand: boolean | "auto",
) {
  if (size <= standardReviewLimit) return true;
  if (!expand || size > 24000 || batch.length < 2 || batch.length > 12)
    return false;
  const key = reviewSource(batch[0]);
  return (
    !!key &&
    batch.every((job) => reviewSource(job) === key) &&
    (expand !== "auto" || groupedLines(batch) !== undefined)
  );
}

// Bring compatible cases together before the existing bounded packet builder.
// No case is eliminated. Distinct challenges keep their own results and IDs.
export function groupReviews<T extends { data: string }>(jobs: T[]) {
  const ordinary: T[] = [],
    groups = new Map<string, T[]>();
  for (const job of jobs) {
    const key = reviewSource(job);
    if (!key) {
      ordinary.push(job);
      continue;
    }
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(job);
  }
  return [...groups.values()].flat().concat(ordinary);
}

// Exact duplicate tool results are a diagnostic signal, never proof of a pass.
export function requestGain() {
  const known = new Set<string>();
  let observations = 0,
    distinct = 0,
    changes = 0;
  return {
    item(type: string, method?: string, outcome?: string) {
      if (process.env.RELAY_METRICS !== "1") return;
      if (type === "fileChange") changes++;
      if (!method || !outcome) return;
      observations++;
      const key = createHash("sha256")
        .update(JSON.stringify([method, outcome]))
        .digest("hex");
      if (!known.has(key)) {
        known.add(key);
        distinct++;
      }
    },
    take() {
      const values = { observations, distinct, changes };
      observations = distinct = changes = 0;
      return values;
    },
  };
}

// Compare using the production packet builder, including its exact size,
// evidence and case-count constraints. Only reorder within a contiguous run
// sharing the complete source. Keep original job objects and their bindings.
export function arrangeReviews<T extends { data: string }>(
  queue: T[],
  take: (queue: T[]) => { payload: string },
) {
  if (queue.length < 3 || queue.length > 48) return;
  const keys = queue.map(reviewSource);
  const candidate = queue.slice();
  for (let start = 0, end; start < queue.length; start = end) {
    end = start + 1;
    while (keys[start] && keys[end] === keys[start]) end++;
    if (end - start < 3) continue;
    const run = queue.slice(start, end).sort((a, b) => b.data.length - a.data.length);
    candidate.splice(start, run.length, ...run);
  }
  if (candidate.every((job, i) => job === queue[i])) return;
  function cost(jobs: T[]) {
    let calls = 0, chars = 0;
    while (jobs.length) {
      chars += take(jobs).payload.length;
      calls++;
    }
    return { calls, chars };
  }
  const original = cost(queue.slice());
  if (original.calls < 2) return;
  const proposed = cost(candidate.slice());
  if (proposed.calls >= original.calls || proposed.chars > original.chars) return;
  queue.splice(0, queue.length, ...candidate);
  metric("inspection.packing", { saved: original.calls - proposed.calls, chars: original.chars - proposed.chars });
}
