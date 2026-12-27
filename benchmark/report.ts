import {usageAudit} from "./usage-audit.ts";
import {savedAudit,localExecutionAudit} from "./saved-audit.ts";
import {entries,many} from "./many-fixture.ts";
import {reviewActivity} from "./review-activity.ts";
import {planningReads,scopedWorker} from "./planning-reads.ts";
import { boundaries, legacyCalls } from "./boundaries.ts";
import { targets } from "./targets.ts";
import type { StreamRecord } from "./streams.ts";
import { planningExchanges, reviewDiagnostics, evidenceActivity, reportActivity, toolActivity, activityProfile, inspectionRounds, completionCounts, profile, efficiencyReport } from "./profile.ts";
import { createHash } from "node:crypto";
import { lstatSync, globSync, readFileSync, readdirSync, openSync, readSync, closeSync } from "node:fs";
import { homedir } from "node:os";
import { resolve, join } from "node:path";
import { comparisonTasks as tasks, verifyTask } from "./tasks.ts";
import { milestones, type Attempt } from "./milestones.ts";

type RecordInfo = Omit<Attempt, "fresh" | "cached" | "output" | "requests" | "quality"> & {
  stream?: StreamRecord;
  revision?: string;
  options?: Record<string, string>;
  start: number;
  approved: boolean;
};
export function usage(
  info: Pick<RecordInfo, "mode" | "run" | "model" | "effort" | "permissions">,
  sessions: string[],
) {
  let fresh = 0,
    cached = 0,
    output = 0,
    requests = 0,
    primary = false;
  const byRole: Record<string, { requests: number; fresh: number; cached: number; output: number }> = {};
  const byPosition: typeof byRole = {};
  const independentReading = {requests:0,fresh:0,cached:0,output:0};
  const seen = new Set<string>();
  for (const session of sessions) {
    let sessionRequests = 0, turnRequests = 0, scoped=false, independent=false;
    let model = "",
      role = "";
    for (const line of session.trimEnd().split("\n")) {
      const { type, payload: p } = JSON.parse(line);
      if(type==="session_meta") {
        scoped=scopedWorker(p);
        independent=p.thread_source==="relay_independent_reader";
      }
      if (type === "turn_context") {
        turnRequests = 0;
        const scope = p.sandbox_policy?.type;
        const main = p.model === info.model && p.effort === info.effort;
        const inspector = p.model === "gpt-6-luna" && p.effort === "low" && scope === "read-only";
        if (
          (scoped && (info.mode!=="relay" || scope!=="read-only" || !main)) ||
          p.approval_policy !== "never" ||
          !(
            (main && scope === info.permissions) ||
            (info.mode === "relay" && scope === "read-only" && (main || inspector))
          )
        )
          throw Error("Unexpected model, effort or permissions for " + info.run);
        model = p.model;
        role =
          info.mode === "codex" ? "cli" : inspector ? "inspector" : !scoped && scope === "read-only" ? "planner" : "worker";
      }
      if (type !== "token_usage_record") continue;
      if (!model || p.model !== model || !p.response_id || seen.has(p.response_id))
        throw Error("Missing context or duplicate usage");
      seen.add(p.response_id);
      const { input_tokens: i, cached_input_tokens: c, output_tokens: o, total_tokens: t } = p.usage;
      if (![i, c, o, t].every((x) => Number.isSafeInteger(x) && x >= 0) || c > i || t !== i + o)
        throw Error("Invalid usage");
      if (model === info.model) primary = true;
      // Native logs have a new turn_context for each caller turn. Tool
      // continuations stay in that turn and still incur a model request.
      const position = !sessionRequests ? "opening" : !turnRequests ? "nextTurn" : "withinTurn";
      sessionRequests++;
      turnRequests++;
      for (const [table, key] of [[byRole, role], [byPosition, role + "." + position]] as const) {
        const bucket = (table[key] ??= { requests: 0, fresh: 0, cached: 0, output: 0 });
        bucket.requests++;
        bucket.fresh += i - c;
        bucket.cached += c;
        bucket.output += o;
      }
      // A subset of planner tokens. Luna also uses this thread source.
      if(independent && role==="planner") {
        independentReading.requests++;
        independentReading.fresh+=i-c;
        independentReading.cached+=c;
        independentReading.output+=o;
      }
      fresh += i - c;
      cached += c;
      output += o;
      requests++;
    }
  }
  if (!primary) throw Error("Missing primary usage for " + info.run);
  return { fresh, cached, output, requests, byRole, byPosition, ...(independentReading.requests ? {independentReading} : {}) };
}

export function planningFixture(dir: string, initial: Record<string,string>) {
  const files = readdirSync(dir);
  return files.length === Object.keys(initial).length && files.every(name =>
    Object.hasOwn(initial,name) && lstatSync(join(dir,name)).isFile() &&
    readFileSync(join(dir,name)).equals(Buffer.from(initial[name])));
}

function report(dir: string) {
  const attempts: RecordInfo[] = readdirSync(dir)
    .filter((n) => n.endsWith(".json"))
    .map((n) => {
      const info = JSON.parse(readFileSync(join(dir, n), "utf8"));
      if (!/^[a-f0-9-]{36}$/.test(info.run) || info.run + ".json" !== n) throw Error("Invalid attempt");
      return info;
    });
  const manifest = readdirSync(dir).includes("manifest")
    ? JSON.parse(readFileSync(join(dir, "manifest"), "utf8"))
    : undefined;
  const probe = manifest?.planningOnly === true;
  if (
    manifest &&
    (manifest.trials !== (probe ? 1 : 3) ||
      attempts.length !== manifest.selected.length * (probe ? 1 : 6) ||
      (probe && (!attempts.length || new Set(attempts.map(a=>a.task)).size !== attempts.length ||
        attempts.some(a=>a.mode !== "relay" || a.approved || a.trial !== 1))) ||
      attempts.some(
        (a) =>
          a.revision !== manifest.revision ||
          JSON.stringify(a.options) !== JSON.stringify(manifest.options) ||
          a.trial > 3 ||
          !manifest.selected.includes(a.task),
      ))
  )
    throw Error("Incomplete or mixed benchmark");
  const sessions = new Map(attempts.map((a) => [join(dir, a.run), [] as string[]]));
  const dates = new Set<string>();
  for (const a of attempts)
    for (const ms of [a.start, a.start + a.elapsedMs]) {
      const d = new Date(ms);
      for (const offset of [-1, 0, 1])
        dates.add(new Date(d.getTime() + offset * 86400000).toISOString().slice(0, 10).replaceAll("-", "/"));
    }
  const prefix = Buffer.alloc(4096);
  for (const date of dates)
    for (const file of globSync(
      join(process.env.CODEX_HOME || join(homedir(), ".codex"), "sessions", date, "*.jsonl"),
    )) {
      const fd = openSync(file, "r");
      try {
        if (!prefix.subarray(0, readSync(fd, prefix)).includes(dir + "/")) continue;
      } finally {
        closeSync(fd);
      }
      const data = readFileSync(file, "utf8");
      const cwd = JSON.parse(data.split("\n", 1)[0]).payload.cwd;
      sessions.get(cwd)?.push(data);
    }
  const hash = (s: string) => createHash("sha256").update(s).digest("hex");
  const streamHashes = new Map<string, string>();
  if (probe) {
    const probes = attempts.map(a=>{
      const task = tasks.find(t=>t.id===a.task);
      if (!task || hash(task.prompt)!==a.promptHash || hash(JSON.stringify(task.initial))!==a.fixtureHash)
        throw Error("Planning task changed");
      const cwd=join(dir,a.run);
      const measured=usage(a,sessions.get(cwd)!);
      const log=readFileSync(cwd+".log","utf8");
      if(!measured.byRole.planner || measured.byRole.worker ||
        (String(a.status)==="plan-ready")!==log.includes("Type approve to start, describe a change, or press Enter to save for later"))
        throw Error("Invalid planning probe");
      return {task:a.task,status:a.status,usageAudit:usageAudit(sessions.get(cwd)!,a.status),elapsedMs:a.elapsedMs,fixtureUnchanged:planningFixture(cwd,task.initial),
        exchanges:planningExchanges(log,a), reviewDiagnostics:reviewDiagnostics(log),
        tools:toolActivity(sessions.get(cwd)!), planningReads:planningReads(sessions.get(cwd)!),
        total:measured.fresh+measured.cached+measured.output,...measured};
    });
    console.log(JSON.stringify({planningOnly:true,revision:manifest.revision,options:manifest.options,probes},null,2));
    return;
  }
  const records = attempts.map((a) => {
    const task = tasks.find((t) => t.id === a.task);
    if (!task || hash(task.prompt) !== a.promptHash || hash(JSON.stringify(task.initial)) !== a.fixtureHash)
      throw Error("Task changed");
    if (a.mode === "relay" && a.status === "done" && !a.approved) throw Error("Missing approval");
    const cwd = join(dir, a.run);
    const { failures, unexpected } = verifyTask(task, cwd, a.stream, a.elapsedMs);
    const extra = "examples" in task ? boundaries(task,cwd) : undefined;
    const legacy = "examples" in task ? legacyCalls(task,cwd) : undefined;
    if (a.stream) {
      if (streamHashes.has(a.task) && streamHashes.get(a.task) !== a.stream.hash)
        throw Error("Stream inputs differ");
      streamHashes.set(a.task, a.stream.hash);
    }
    const log = readFileSync(cwd + ".log", "utf8");
    const timing = a.mode === "relay" ? profile(log, a) : undefined;
    const completion = a.mode === "relay" && a.status === "done" ? completionCounts(log) : undefined;
    if (a.mode === "relay" && a.status === "done" && !completion)
      throw Error("Completion lacks final recorded check totals for " + a.run);
    const measured = usage(a, sessions.get(cwd)!);
    const localWorker = a.mode==="relay" && a.status==="done" && !measured.byRole.worker &&
      a.options?.RELAY_EXACT_EXECUTION==="1" && a.permissions==="workspace-write" && completion &&
      log.includes('relay-metric {"stage":"worker.localExact"') &&
      localExecutionAudit(cwd,task.prompt,a.start,a.start+a.elapsedMs,completion.checks);
    if (a.mode === "relay" && (!measured.byRole.planner || (a.status === "done" && !measured.byRole.worker && !localWorker)))
      throw Error("Missing required session log");
    return {
      ...a,
      ...(localWorker ? {localWorker:true} : {}),
      category: task.category,
      supplemental: task === many || undefined,
      complexity: task.complexity,
      completion,
      saved: a.mode==="relay" ? savedAudit(cwd,{prompt:task.prompt,clauses:task===many?entries.map(e=>e.clause):undefined}) : undefined,
      timing,
      exchanges: timing ? planningExchanges(log,a) : undefined,
      reviewDiagnostics: timing ? reviewDiagnostics(log) : undefined,
      inspections: timing ? inspectionRounds(log, a) : undefined,
      activity: timing ? activityProfile(log) : undefined,
      evidence: timing ? evidenceActivity(log) : undefined,
      tools: toolActivity(sessions.get(cwd)!),
      reports: timing ? reportActivity(sessions.get(cwd)!) : undefined,
      methodReviews: timing ? reviewActivity(sessions.get(cwd)!) : undefined,
      planningReads: timing ? planningReads(sessions.get(cwd)!) : undefined,
      approvalWaitMs: timing?.approval ?? 0,
      ...measured,
      usageAudit: usageAudit(sessions.get(cwd)!,a.status),
      quality: !failures.length && !unexpected.length && !extra?.failures.length && !legacy?.failures.length,
      legacy,
      boundaries:extra,
      failures,
      unexpected,
    };
  });
  console.log(
    JSON.stringify(
      {
        revision: manifest?.revision ?? "untracked pilot",
        options: manifest?.options,
        summary: milestones(records),
        targets: targets(records),
        byTask: Object.fromEntries(
          [...new Set(records.map((r) => r.task))].map((id) => {
            const subset = records.filter((r) => r.task === id);
            const ratios = milestones(subset);
            const limit = new Map([
              ["simple", 1.25],
              ["small", 1.35],
              ["medium", 1.5],
              ["large", 1.75],
              ["complex", 2],
            ]).get(subset[0].complexity);
            return [
              id,
              { ...ratios, limit, withinCostLimit: !ratios.partialUsage && !!limit && ratios.tokens <= limit && ratios.time <= limit },
            ];
          }),
        ),
        efficiency: efficiencyReport(records),
        records,
      },
      null,
      2,
    ),
  );
}
if (import.meta.main) report(resolve(process.argv[2]));
