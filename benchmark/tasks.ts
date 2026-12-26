import { backend } from "./backend.ts";
import { files, verifyFiles, type FileCase } from "./files.ts";
import { programs, verifyProgram, type ProgramCase } from "./programs.ts";
export type Task = FileCase | ProgramCase;
export const tasks: Task[] = [...files, ...programs, ...backend];
if (new Set(tasks.map((t) => t.id)).size !== tasks.length) throw Error("Duplicate benchmark task");
export function verifyTask(task: Task, dir: string) {
  return "examples" in task ? verifyProgram(task, dir) : verifyFiles(task, dir);
}
