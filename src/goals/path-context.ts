import { isAbsolute, join, relative } from "node:path";
import type { Snapshot } from "./evidence.ts";
import type { Specification } from "./specification.ts";

// Local path metadata is supporting context only. Do not send new absolute
// paths or infer continuity of the inode, bytes or process from a matching name.
export function pathContext(
  spec: Specification,
  project: Snapshot | undefined,
  file: string | undefined,
  prior: string | undefined,
) {
  if (
    !file ||
    !project?.root ||
    !isAbsolute(project.root) ||
    !project.files.has(file) ||
    project.limited ||
    !prior ||
    spec.integrityIssue ||
    !spec.files?.length
  )
    return;
  const path = join(project.root, file);
  if (relative(project.root, path) !== file || file.startsWith("..") || isAbsolute(file)) return;
  const references = spec.files.filter((f) => f.original === path);
  if (references.length !== 1 || !references[0].digest || !references[0].copy) return;
  // Match a whole literal path, never a basename, prefix or another workspace.
  const quoted = prior.split(path);
  if (
    quoted.length !== 2 ||
    (quoted[0] && !/[\s"']$/.test(quoted[0])) ||
    (quoted[1] && !/^[\s"']/.test(quoted[1]))
  )
    return;
  return {
    file,
    location:
      "Relay checked that the absolute path in priorOutput equals both the original reference path and the current snapshot path. This confirms location only, not file identity or contents.",
  };
}
