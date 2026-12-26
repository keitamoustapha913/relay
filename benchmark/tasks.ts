import { reviewed, verifyReviewed, type Reviewed } from "./review.ts";
import { backend } from "./backend.ts";
import { files, verifyFiles, type FileCase } from "./files.ts";
import { programs, verifyProgram, type ProgramCase } from "./programs.ts";
export type Task = FileCase | ProgramCase | Reviewed;
export const tasks: Task[] = [...files, ...programs, ...backend, ...reviewed];
if (new Set(tasks.map((t) => t.id)).size !== tasks.length) throw Error("Duplicate benchmark task");
export function verifyTask(task: Task, dir: string) {
  if ("deliverable" in task) return verifyReviewed(task, dir);
  return "examples" in task ? verifyProgram(task, dir) : verifyFiles(task, dir);
}
