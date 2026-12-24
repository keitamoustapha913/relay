import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { decodeRecord, encodeRecord, damaged } from "../goals/record.ts";
import { restoreGoal, type Goal } from "../goals/goal.ts";

export type Work = {
  kind: "goal" | "pair" | "prompt";
  phase: "running" | "waiting" | "paused" | "done" | "blocked";
  thread: string | null;
  request: string;
  readOnly: boolean;
  goal?: Goal;
  updated?: string;
};

export function projectKey(home: string, cwd = process.cwd(), name = "default") {
  return createHash("sha256")
    .update(JSON.stringify([resolve(home), realpathSync(cwd), ...(name === "default" ? [] : [name])]))
    .digest("hex")
    .slice(0, 32);
}

export function checkpoints(home: string, cwd = process.cwd(), name = "default") {
  const dir = join(home, "terminal-goals", "recovery");
  const slot = projectKey(home, cwd, name);
  const file = join(dir, slot + ".json");
  function read(): Work | undefined {
    let raw: string;
    try {
      raw = readFileSync(file, "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
      throw e;
    }
    const { data, legacy } = decodeRecord<Work>("recovery:" + slot, raw);
    if (data.goal) {
      restoreGoal(data.goal, legacy);
      if (data.phase === "done" && data.goal.status !== "done")
        data.phase = data.goal.status === "blocked" ? "blocked" : "paused";
    }
    return data;
  }
  function save(work: Work) {
    if (work.goal?.specification?.integrityIssue) throw Error(damaged);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmp = file + "." + randomUUID();
    writeFileSync(tmp, encodeRecord("recovery:" + slot, { ...work, updated: new Date().toISOString() }), {
      mode: 0o600,
      flush: true,
    });
    renameSync(tmp, file);
  }
  return { read, save, clear: () => rmSync(file, { force: true }) };
}

export function describeWork(work: Work | undefined, live = false) {
  if (!work) return "No saved task in this folder.";
  const state =
    work.phase === "running" && !live
      ? "Interrupted"
      : {
          running: "Running",
          paused: "Paused",
          done: "Finished",
          waiting: "Waiting for your input",
          blocked: "Needs attention",
        }[work.phase];
  const goal = work.goal;
  return [
    state + " · " + work.kind,
    work.request.slice(0, 180),
    goal && "Saved steps · " + goal.step,
    goal?.note?.current,
    goal?.note?.next && work.phase !== "done" && "Next · " + goal.note.next,
    work.updated && "Last save · " + work.updated,
  ]
    .filter(Boolean)
    .join("\n");
}
