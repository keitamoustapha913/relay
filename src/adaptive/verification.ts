import { basename } from "node:path";
import { digest, snapshot } from "../goals/evidence.ts";
import type { projectCopy } from "./files.ts";
import type { Adaptive, WorkerCheck } from "./schedule.ts";

type Copy = ReturnType<typeof projectCopy>;
type Batches = NonNullable<Adaptive["parallelBatches"]>;

// Only the latest publication of each path can describe the current output.
function published(batches: Batches) {
  const files = new Map<string,string | undefined>();
  for (const worker of batches.flat())
    for (const path of worker.published) files.set(path, worker.sha256?.[path]);
  return files;
}

// Put short, complete reads in the task input so tool history can compact away.
// Re-read from the actual copy, including any restored draft, under the usual privacy filter.
export function reviewFiles(cwd: string, batches: Batches, inputs: [string,string][]) {
  const expected = published(batches);
  for (const [file, hash] of inputs) if (!expected.has(file)) expected.set(file, hash);
  if (!expected.size || expected.size > 12) return [];
  const now = snapshot(cwd, undefined, new Set(expected.keys()));
  return [...now.files].flatMap(([file,text]) =>
    digest(text) === expected.get(file) ? [{file, text, sha256: expected.get(file)}] : []);
}

// A read-only integration check belongs to the combined project, never to a builder.
// Keep the original command and bind it to both its approved input and all published outputs.
export function rememberIntegration(batches: Batches, copy: Copy, inputs: [string,string][],
  checks: WorkerCheck[], steps: number[], started: number) {
  const hashes = published(batches);
  if (!hashes.size || [...hashes].some(([file,hash]) => !hash || !copy.matchesInput(file,hash))) return;
  const approved = new Map(inputs);
  const verified = checks.flatMap(check => {
    const file = check.tool.split(" ")[1];
    const inputDigest = approved.get(file);
    return check.exact && check.exit === 0 && inputDigest && copy.matchesInput(file,inputDigest)
      ? [{...check,inputDigest}] : [];
  });
  if (!verified.length) return;
  try { copy.changes([]); } catch { return; } // Includes edits made before an interrupted turn ended.
  batches.push([{steps, copy:basename(copy.cwd), started, finished:Date.now(), published:[],
    verifiedOutputs:[...hashes.keys()], sha256:Object.fromEntries(hashes) as Record<string,string>, checks:verified}]);
}

// Drop stale integration receipts before resuming work on a different snapshot.
export function currentBatches(batches: Batches, copy: Copy): Batches {
  return batches.map(batch=>batch.filter(row=>!row.verifiedOutputs ||
    (row.verifiedOutputs.every(path=>!!row.sha256?.[path] && copy.matchesInput(path,row.sha256[path])) &&
      row.checks?.every(check=>!!check.inputDigest && copy.matchesInput(check.tool.split(" ")[1],check.inputDigest)))))
    .filter(batch=>batch.length);
}
