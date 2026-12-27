import {readFileSync, readdirSync, lstatSync} from "node:fs";
import {compileRule,methodForRule,ruleClauses} from "../src/goals/local-rules.ts";
import {checkOriginal} from "../src/goals/specification.ts";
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
  expected?: { prompt: string; clauses?: string[] },
) {
  const previous = process.cwd();
  try {
    const home = process.env.CODEX_HOME ?? join(homedir(), ".codex");
    process.chdir(dir);
    const work = checkpoints(home).read();
    const goal = work?.goal;
    if (!work || !goal?.specification || !goal.autonomous?.approved)
      return { verified: false, reason: "missing approval" };
    if (expected && goal.objective !== expected.prompt)
      return { verified:false, reason:"different original request" };
    checkOriginal(goal);
    approvedDocument(goal);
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
    const exact = expected?.clauses
      ? ids.size === expected.clauses.length
      : undefined;
    return {
      verified:
        work.phase === "done" &&
        goal.status === "done" &&
        result.state === "clear" &&
        !goal.pending?.length &&
        required.length > 0 &&
        result.checks.passed > 0 &&
        result.checks.gaps.length === 0 &&
        result.checks.passed === result.checks.items.length &&
        exact !== false,
      promptHash: digest(goal.objective),
      phase: work.phase,
      state: result.state,
      required: required.length,
      passed: result.checks.passed,
      gaps: result.checks.gaps.length,
      pending: goal.pending?.length ?? 0,
      ...(expected?.clauses ? { exact, matched: ids.size } : {}),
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
    const clauses=ruleClauses(prompt);
    if (!goal?.specification || goal.objective!==prompt ||
        !goal.autonomous?.approved || work?.phase!=="done" || goal.status!=="done" || !checks ||
        !clauses.length || clauses.length>32 || readdirSync(".").length!==clauses.length) return false;
    approvedDocument(goal);
    const result=completion(goal);
    if (result.state!=="clear" || result.checks.items.length!==checks ||
        result.checks.required.length!==clauses.length) return false;
    const paths=new Set<string>();
    const events=new Set<string>();
    for(const quote of clauses){
      const rule=compileRule(quote);
      const matching=result.checks.required.filter(r=>r.row.quote===quote && r.row.source==="P" && r.row.match==="exact");
      if (rule?.kind!=="file" || rule.test.op!=="exact" || rule.path.includes("/") ||
          paths.has(rule.path) || matching.length!==1 || !matching[0].items.length ||
          !lstatSync(rule.path).isFile() || !readFileSync(rule.path).equals(Buffer.from(rule.test.value))) return false;
      paths.add(rule.path);
      const method=methodForRule(rule);
      const output=JSON.stringify({result:digest(rule.test.value),exit:0,rule:digest(JSON.stringify(rule)),met:true});
      const current=new Set<string>();
      for(const {report,status} of matching[0].items){
        const proof=report?.audit?.run?.events;
        if(status!=="passed" || report?.artifact!==rule.path || report.method!==method ||
            proof?.length!==1) return false;
        const [e]=proof;
        if (!e.id || events.has(e.id) || e.channel!=="Relay file observation" || e.access!=="read-only" ||
            !Number.isSafeInteger(e.at) || e.at<start || e.at>end ||
            e.method!==fingerprint("Relay file check of "+method) || e.output!==fingerprint(output)) return false;
        current.add(e.id);
      }
      for(const id of current)events.add(id);
    }
    return true;
  } catch {
    return false;
  } finally { process.chdir(previous); }
}
