import { watch, type FSWatcher } from "node:fs";
import { inventory } from "./local-coverage.ts";
import { digest, safeText, type Snapshot } from "./evidence.ts";

// Never establish the baseline from a worker claim or from a resumed goal.
// This context supports inspection only. It cannot certify intermediate actions.
type Summary = {
  basis: string;
  activity?: { basis: string; observed: string[]; otherNames: number };
  changed: string[];
  before: number;
  after: number;
};
const summaries = new WeakMap<Snapshot, Summary>();
export function workspaceComparison(now: Snapshot) {
  return summaries.get(now);
}
function entries(snapshot: Snapshot) {
  if (snapshot.files.size > 64 || snapshot.limited) return;
  const modes = inventory(snapshot);
  if (!modes || modes.size > 64) return;
  const result = new Map<string, string>();
  for (const [path, mode] of modes) {
    if (!safeText(path)) return;
    result.set(path, mode + ":" + digest(snapshot.files.get(path) ?? ""));
  }
  return result;
}
export function compareWorkspace(start: Snapshot, observe = false) {
  const before = entries(start);
  const root = start.root;
  if (!before || !root) return;
  // File notifications supplement snapshots. They may coalesce or be lost.
  // Never send a name seen only in a notification (e.g. a temporary secret).
  const events = new Set<string>();
  let watcher: FSWatcher | undefined;
  function close() {
    watcher?.close();
    watcher = undefined;
    events.clear();
  }
  if (observe && ![...before.keys()].some(path => path.includes("/"))) {
    try {
      watcher = watch(root, { persistent: false }, (_, name) => {
        if (!watcher || name === ".git") return;
        if (!name || name.includes("\uFFFD") || name.includes("/") || name.length > 255) return close();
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
    const changed = [...new Set([...before.keys(), ...after.keys()])]
      .filter((path) => before.get(path) !== after.get(path))
      .sort();
    if (JSON.stringify(changed).length > 1024) return;
    const observed = [...events].filter(path => before!.has(path) || after.has(path)).sort();
    const activity = watcher && JSON.stringify(observed).length <= 1024 ? {
      basis: "Relay observed top-level filesystem notifications since the initial inventory, excluding .git. Other names are withheld. Events may be missed and do not identify the actor.",
      observed,
      otherNames: events.size - observed.length,
    } : undefined;
    summaries.set(now, {
      activity,
      basis:
        "Relay compared all workspace paths, file contents and modes at execution start and now, excluding Git metadata. Net differences only. Cannot prove absence of temporary edits.",
      changed,
      before: before.size,
      after: after.size,
    });
  };
  return Object.assign(compare, { close });
}
