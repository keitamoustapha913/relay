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
  reportRun?: string;
  updated?: string;
};

export function projectKey(home: string, cwd = process.cwd(), name = "default") {
  return createHash("sha256")
    .update(JSON.stringify([resolve(home), realpathSync(cwd), ...(name === "default" ? [] : [name])]))
    .digest("hex")
    .slice(0, 32);
}

function runId(work:Work){
  return work.reportRun??work.goal?.reportRun;
}

export function checkpoints(home: string, cwd = process.cwd(), name = "default") {
  const dir = join(home, "terminal-goals", "recovery");
  const root = realpathSync(cwd);
  const slot = projectKey(home, root, name);
  const file = join(dir, slot + ".json");
  function list(): Work[] {
    let raw: string;
    try {
      raw = readFileSync(file, "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw e;
    }
    const { data:{suspended=[],...latest}, legacy } = decodeRecord<Work & {suspended?:Work[]}>("recovery:" + slot, raw);
    return [latest,...suspended].map(data=>{
      if (data.goal) {
        restoreGoal(data.goal, legacy, root);
        if (data.phase === "done" && data.goal.status !== "done")
          data.phase = data.goal.status === "blocked" ? "blocked" : "paused";
      }
      return data;
    });
  }
  function write([latest,...suspended]:Work[]) {
    if(!latest)return rmSync(file,{force:true});
    mkdirSync(dir,{recursive:true,mode:0o700});
    const tmp = file+"."+randomUUID();
    writeFileSync(tmp,encodeRecord("recovery:"+slot,{...latest,suspended:suspended.length?suspended:undefined}),{mode:0o600,flush:true});
    renameSync(tmp,file);
  }
  function save(work:Work){
    if(work.goal?.specification?.integrityIssue) throw Error(damaged);
    const id=runId(work);
    const others=list().filter(old=>{
      if(old.phase==="done")return false;
      const previous=runId(old);
      if(previous)return previous!==id;
      // Original prompt checkpoints had no run ID.
      return old.kind!==work.kind || old.thread!==work.thread || old.request!==work.request;
    });
    if(work.phase!=="done" || !others.length)others.unshift({...work,updated:new Date().toISOString()});
    write(others);
  }
  function read(thread?:string|null){
    return list().find(w=>thread===undefined||w.thread===thread);
  }
  function moveThread(from:string,to:string){
    const all=list();
    if(all.some(w=>w.thread===from))write(all.map(w=>w.thread===from?{...w,thread:to}:w));
  }
  function clear(id?:string){
    write(id?list().filter(w=>runId(w)!==id):[]);
  }
  return {read,save,clear,moveThread};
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
  const note = goal?.reconciled ?? goal?.note;
  return [
    state + " · " + work.kind,
    work.request.slice(0, 180),
    goal && "Saved steps · " + goal.step,
    note?.current,
    note?.next && work.phase !== "done" && "Next · " + note.next,
    work.updated && "Last save · " + work.updated,
  ]
    .filter(Boolean)
    .join("\n");
}
