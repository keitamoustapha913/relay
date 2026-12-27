import {readFileSync, readdirSync, lstatSync} from "node:fs";
import {compileRule,methodForRule} from "../src/goals/local-rules.ts";
import {approvedDocument} from "../src/goals/autonomous.ts";
import {fingerprint} from "../src/goals/contracts.ts";
import {digest} from "../src/goals/evidence.ts";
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

// A local execution has no builder session. Require independent readback
// of the exact approved deliverable and the saved observation of each check.
export function localExecutionAudit(dir:string, prompt:string, start:number, end:number, checks:number) {
  const previous = process.cwd();
  try {
    process.chdir(dir);
    const work=checkpoints(process.env.CODEX_HOME ?? join(homedir(),".codex")).read();
    const goal=work?.goal;
    const rule=compileRule(prompt);
    if (!goal?.specification || goal.objective!==prompt || rule?.kind!=="file" ||
        rule.test.op!=="exact" || rule.path.includes("/") || !goal.autonomous?.approved ||
        work?.phase!=="done" || goal.status!=="done" || !checks) return false;
    approvedDocument(goal);
    if (readdirSync(".").length!==1 || !lstatSync(rule.path).isFile() ||
        !readFileSync(rule.path).equals(Buffer.from(rule.test.value))) return false;
    const result=completion(goal);
    const method=methodForRule(rule);
    const output=JSON.stringify({result:digest(rule.test.value),exit:0,rule:digest(JSON.stringify(rule)),met:true});
    return result.state==="clear" && result.checks.items.length===checks &&
      result.checks.items.every(({report,status})=>status==="passed" &&
        report?.artifact===rule.path && report.method===method &&
        report.audit?.run?.events.length===1 && report.audit.run.events.every(e=>
          e.channel==="Relay file observation" && e.access==="read-only" && e.at>=start && e.at<=end &&
          e.method===fingerprint("Relay file check of "+method) && e.output===fingerprint(output)));
  } catch {
    return false;
  } finally { process.chdir(previous); }
}
