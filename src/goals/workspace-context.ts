import { opendirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import type { Specification } from "./specification.ts";

// A point-in-time observation only. Do not send names or infer permissions.
export function emptyWorkspace(root = process.cwd()) {
  try {
    const dir = opendirSync(root);
    try {
      return !dir.readSync();
    } finally {
      dir.closeSync();
    }
  } catch {
    return false;
  }
}

// Stored inside the authenticated goal. Bind to the actual directory, not
// merely its path. No directory names or tool output enter the checkpoint.
export function workspaceBinding(spec:Specification,root:string) {
  if (!spec.id || !spec.protocol?.source) return;
  try {
    const stat=statSync(root,{bigint:true});
    if(!stat.isDirectory() || !stat.ino) return;
    return createHash("sha256").update(JSON.stringify([spec.id,spec.protocol.source,root,
      String(stat.dev),String(stat.ino),String(stat.birthtimeNs)])).digest("hex");
  } catch {return;}
}

export function observeEmptyStart(spec:Specification,root:string) {
  const identity=workspaceBinding(spec,root);
  if(identity && emptyWorkspace(root) && workspaceBinding(spec,root)===identity) return identity;
}

export function startingInventory(spec:Specification,root?:string) {
  const recorded=spec.inspection?.emptyStart;
  if(root && recorded && recorded===workspaceBinding(spec,root))
    return "Relay independently listed the workspace before execution. It contained zero entries, including hidden entries. This establishes initial absence only. Check the current files separately. It does not prove which command ran or rule out intermediate changes.";
}
