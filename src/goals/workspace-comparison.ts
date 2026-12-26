import { inventory } from "./local-coverage.ts";
import { digest, safeText, type Snapshot } from "./evidence.ts";

// Never establish the baseline from a worker claim or from a resumed goal.
// This context supports inspection only. It cannot certify intermediate actions.
type Summary = {
  basis: string;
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
export function compareWorkspace(start: Snapshot) {
  const before = entries(start);
  const root = start.root;
  if (!before || !root) return;
  return (now: Snapshot) => {
    summaries.delete(now);
    if (now.root !== root) return;
    const after = entries(now);
    if (!after) return;
    const changed = [...new Set([...before.keys(), ...after.keys()])]
      .filter((path) => before.get(path) !== after.get(path))
      .sort();
    if (JSON.stringify(changed).length > 1024) return;
    summaries.set(now, {
      basis:
        "Relay compared all workspace paths, file contents and modes at execution start and now, excluding Git metadata. Net differences only. Cannot prove absence of temporary edits.",
      changed,
      before: before.size,
      after: after.size,
    });
  };
}
