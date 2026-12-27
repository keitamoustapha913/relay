import { many } from "./many-fixture.ts";
import { streams, verifyStream, type Stream, type StreamRecord } from "./streams.ts";
import { reviewed, verifyReviewed, type Reviewed } from "./review.ts";
import { backend } from "./backend.ts";
import { files, verifyFiles, type FileCase } from "./files.ts";
import { programs, verifyProgram, type ProgramCase } from "./programs.ts";
export type Task = FileCase | ProgramCase | Reviewed | Stream;
export const tasks: Task[] = [...files, ...programs, ...backend, ...reviewed, ...streams];
if (new Set(tasks.map((t) => t.id)).size !== tasks.length) throw Error("Duplicate benchmark task");
// Supplementary stress tests are excluded from the fixed 50-task suite.
export const comparisonTasks: Task[] = [...tasks, many];
export function verifyTask(task: Task, dir: string, stream?: StreamRecord, elapsed?: number) {
  if (task.category === "long") {
    if (!stream || !elapsed) throw Error("Missing stream timing");
    return verifyStream(task, dir, stream, elapsed);
  }
  if ("deliverable" in task) return verifyReviewed(task, dir);
  return "examples" in task ? verifyProgram(task, dir) : verifyFiles(task, dir);
}
