import { workspaceBinding } from "./workspace-context.ts";
import type { Specification } from "./specification.ts";
import { exclusiveFile } from "./edit-scope.ts";
import {workspaceEvents,type EventSummary} from "./workspace-events.ts";
import { watch, type FSWatcher } from "node:fs";
import { inventory } from "./local-coverage.ts";
import { digest, safeText, type Snapshot } from "./evidence.ts";

// Never establish the baseline from a worker claim or from a resumed goal.
// This context supports inspection only. It cannot certify intermediate actions.
function counts(entries:Map<string,string>) {
  let directories=0;
  for (const name of entries.keys()) if (name.endsWith("/")) directories++;
  return {files:entries.size-directories,directories};
}

function breakdown(before:Map<string,string>,after:Map<string,string>) {
  const start=counts(before), current=counts(after);
  if (start.directories || current.directories)
    return {start,current,unit:"before and after count files plus directories, excluding the workspace root and Git metadata"};
}

type Summary = {
  fileHistory?: {basis:string; changed:string[]; stable:number};
  breakdown?: ReturnType<typeof breakdown>;
  basis: string;
  kernelEvents?: EventSummary;
  editor?: {scope:string; file:string; attempts:number; writes:number; matches:boolean; method?:string};
  activity?: { basis: string; observed: string[]; otherNames: number; metadataPattern?: string };
  changed: string[];
  before: number;
  after: number;
};
const summaries = new WeakMap<Snapshot, Summary>();
export function workspaceComparison(now: Snapshot) {
  return summaries.get(now);
}
// Keep the live watcher small. Durable recovery uses the ordinary snapshot
// and directory traversal limits, with an additional checkpoint byte budget.
function entries(snapshot: Snapshot, recovery=false, identities?:Map<string,string>) {
  if (snapshot.files.size > (recovery ? 1500 : 64) || snapshot.limited) return;
  const modes = inventory(snapshot,identities);
  if (!modes || (!recovery && modes.size > 64)) return;
  const result = new Map<string, string>();
  for (const [path, mode] of modes) {
    if (!safeText(path)) return;
    result.set(path, mode + ":" + digest(snapshot.files.get(path) ?? ""));
  }
  return result;
}
// The authenticated goal contains only names already admitted by the
// inventory, modes and content digests. A resumed comparison never inherits
// the original process's file watcher, editor authority or command receipts.
export type StartInventory = { entries: [string,string][]; binding: string; identities?: (string|null)[] };

export function startingFiles(spec:Specification, start:Snapshot, approval:string) {
  if (!start.root || !approval || spec.inspection || !start.files.size) return;
  const identity=workspaceBinding(spec,start.root);
  if (!identity) return;
  const stamps=new Map<string,string>();
  const before=entries(start,true,stamps);
  if (!before || workspaceBinding(spec,start.root)!==identity) return;
  const files=[...before];
  if (Buffer.byteLength(JSON.stringify(files)) > 256*1024) return;
  const identities=files.map(([path])=>stamps.get(path)??null);
  if(Buffer.byteLength(JSON.stringify([files,identities]))<=256*1024)
    return {entries:files,identities,binding:digest(JSON.stringify([identity,approval,files,identities]))};
  return { entries:files, binding:digest(JSON.stringify([identity,approval,files])) };
}

function differences(before:Map<string,string>,after:Map<string,string>) {
  const changed=[...new Set([...before.keys(),...after.keys()])]
    .filter(path=>before.get(path)!==after.get(path)).sort();
  if (JSON.stringify(changed).length<=1024) return changed;
}

export function recoveredComparison(spec:Specification,now:Snapshot,approval:string) {
  summaries.delete(now);
  const saved=spec.inspection?.startingFiles;
  if (!approval || !saved || !now.root || spec.integrityIssue) return;
  const identity=workspaceBinding(spec,now.root);
  const bound=saved.identities ? [identity,approval,saved.entries,saved.identities] : [identity,approval,saved.entries];
  if (!identity || digest(JSON.stringify(bound))!==saved.binding) return;
  const stamps=new Map<string,string>();
  const after=entries(now,true,stamps);
  if (!after || workspaceBinding(spec,now.root)!==identity) return;
  const before=new Map(saved.entries);
  const changed=differences(before,after);
  if (!changed) return;
  let fileHistory:Summary["fileHistory"];
  if(saved.identities) {
    const changed:string[]=[];
    let stable=0;
    for(const [i,[path]] of saved.entries.entries()) {
      if(path.endsWith("/")) continue;
      if(saved.identities[i]!==stamps.get(path))changed.push(path);
      else stable++;
    }
    if(JSON.stringify(changed).length<=1024)fileHistory={
      basis:"Original regular files compared by device, inode, change time, modification time and size. Changed includes missing files and metadata changes, even when text matches. Stable means matching observations, not a continuous trace. Temporary files created and removed between observations may be invisible.",
      changed,stable,
    };
  }
  const summary={
    fileHistory,
    basis:"Relay compared paths, contents and modes at execution start with the current workspace after recovery, excluding Git metadata. Net changes only. Cannot establish authorship, intermediate actions or absence of temporary edits.",
    changed,before:before.size,after:after.size,breakdown:breakdown(before,after),
  };
  summaries.set(now,summary);
  return summary;
}

export function compareWorkspace(start: Snapshot, observe = false, detailed = false) {
  const before = entries(start);
  const root = start.root;
  if (!before || !root) return;
  // File notifications supplement snapshots. They may coalesce or be lost.
  // Never send a name seen only in a notification (e.g. a temporary secret).
  const events = new Set<string>();
  // Linux Codex sandbox setup can create and remove protected placeholders
  // even for /bin/true. Report only the complete pattern, never infer who
  // touched a path or subtract it from the count of unaccounted names.
  const markers = new Map([".agents", ".aws", ".codex", ".git"].map(key => [key, 0]));
  let watcher: FSWatcher | undefined;
  const monitor = detailed && observe && ![...before.keys()].some(path => path.includes("/")) ? workspaceEvents(root) : undefined;
  function close() {
    monitor?.close();
    watcher?.close();
    watcher = undefined;
    events.clear();
  }
  if (observe && ![...before.keys()].some(path => path.includes("/"))) {
    try {
      watcher = watch(root, { persistent: false }, (event, name) => {
        if (!watcher) return;
        if (!name || name.includes("\uFFFD") || name.includes("/") || name.length > 255) return close();
        const count = markers.get(name);
        if (count !== undefined) markers.set(name, event === "rename" && count >= 0 ? count + 1 : -1);
        if (name === ".git") return;
        events.add(name);
        if (events.size > 64) close();
      });
      watcher.on("error", close);
    } catch { close(); }
  }
  const compare = (now: Snapshot) => {
    summaries.delete(now);
    if (now.root !== root) return;
    const after = entries(now);
    if (!after) return;
    const changed = differences(before,after);
    if (!changed) return;
    const observed = [...events].filter(path => before!.has(path) || after.has(path)).sort();
    const pairs = markers.get(".git")!;
    const matches = process.platform === "linux" && pairs > 0 && pairs % 2 === 0 &&
      [...markers.values()].every(count => count === pairs);
    const activity = watcher && JSON.stringify(observed).length <= 1024 ? {
      basis: "Relay observed top-level filesystem notifications since the initial inventory, excluding .git. Other names are withheld. Events may be missed and do not identify the actor.",
      observed,
      otherNames: events.size - observed.length,
      metadataPattern: matches
        ? "Three withheld names had only paired rename notifications matching Codex sandbox setup and cleanup, also seen for a no-op command. This does not prove origin or exclude temporary writes."
        : undefined,
    } : undefined;
    summaries.set(now, {
      activity,
      basis:
        "Relay compared all workspace paths, file contents and modes at execution start and now, excluding Git metadata. Net differences only. Cannot prove absence of temporary edits.",
      changed,
      before: before.size,
      after: after.size,
      breakdown:breakdown(before,after),
    });
  };
  async function sample(now: Snapshot) {
    compare(now);
    const summary = summaries.get(now);
    if (!monitor || !summary) return;
    const names = [...new Set([...before!.keys(),...now.files.keys()])].sort();
    if (names.some(name=>name.includes("/")) || JSON.stringify(names).length>2048) return;
    const events=await monitor.sample(names);
    if(events) summary.kernelEvents=events;
  }
  return Object.assign(compare, { close, sample, ready:monitor?.ready });
}

export function recordEditor(now:Snapshot, editor:{file:string; attempts:number; writes:number;expected:string;confirmedInPlace?:boolean}){
  const summary=summaries.get(now);
  if(!summary)return;
  const {file,attempts,writes,expected}=editor;
  const data=now.files.get(file);
  summary.editor={
    scope:"Relay restricted the worker's native commands to read-only from execution start. Its dedicated writer accepts text only for this file, checks identity and contents, and reads back each confirmed write. Counts are attempts and confirmed writes. Compare the current snapshot and events too. No attribution of outside processes or third-party integrations.",
    ...(editor.confirmedInPlace && writes>0 && attempts===writes && {
      method:"All writer calls updated the existing single-link file in place. The writer opens only that target for writing, creates no temporary project files, and uses the same descriptor for write, truncate, sync and readback. It rechecks path identity after readback. This describes the restricted writer only, not directory events or other processes."
    }),
    file,attempts,writes,matches:data!==undefined && digest(data)===expected
  };
}

// A changed file may belong to another actor. Do not assign blame or
// suggest reverting their work. It still cannot substantiate a claim that
// the only observed edits were to the approved file.
export function scopeUnclear(record: Summary | undefined, target: {
  focus?: string[];
  rules?: {id:string;original:string}[];
}) {
  const file = record?.editor?.file;
  if (!file || !target.rules?.some(r => target.focus?.includes(r.id) &&
      exclusiveFile(r.original) === file)) return false;
  const events = record.kernelEvents;
  return !record.editor!.matches || record.changed.some(path => path !== file) ||
    !!events && (events.otherFileNames > 0 || events.fileNames.some(path => path !== file));
}
