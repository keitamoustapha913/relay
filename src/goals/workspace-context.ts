import { opendirSync } from "node:fs";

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
