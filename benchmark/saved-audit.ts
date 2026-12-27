import { join } from "node:path";
import { homedir } from "node:os";
import { checkpoints } from "../src/runtime/checkpoint.ts";
import { completion } from "../src/goals/completion.ts";

// Read the real recovery slot after exit. Do not copy model output, command
// results, session identifiers or project paths into the benchmark report.
export function savedAudit(
  dir: string,
  expected?: { prompt: string; clauses: string[] },
) {
  const previous = process.cwd();
  try {
    const home = process.env.CODEX_HOME ?? join(homedir(), ".codex");
    process.chdir(dir);
    const work = checkpoints(home).read();
    const goal = work?.goal;
    if (!work || !goal?.specification || !goal.autonomous?.approved)
      return { verified: false, reason: "missing approval" };
    const result = completion(goal);
    const required = result.checks.required;
    const ids = new Set<string>();
    for (const clause of expected?.clauses ?? []) {
      const match = required.find(
        ({ row, items }) =>
          row.source === "P" &&
          row.quote === clause &&
          row.match === "exact" &&
          items.some(
            (item) =>
              !item.check.challenge &&
              !item.check.workflow &&
              item.status === "passed",
          ),
      );
      if (match) ids.add(match.row.id);
    }
    const exact = expected
      ? goal.objective === expected.prompt &&
        ids.size === expected.clauses.length
      : undefined;
    return {
      verified:
        work.phase === "done" &&
        goal.status === "done" &&
        result.state === "clear" &&
        !goal.pending?.length &&
        required.length > 0 &&
        result.checks.passed > 0 &&
        exact !== false,
      phase: work.phase,
      state: result.state,
      required: required.length,
      passed: result.checks.passed,
      gaps: result.checks.gaps.length,
      pending: goal.pending?.length ?? 0,
      ...(expected ? { exact, matched: ids.size } : {}),
    };
  } catch {
    return { verified: false, reason: "could not validate checkpoint" };
  } finally {
    process.chdir(previous);
  }
}
