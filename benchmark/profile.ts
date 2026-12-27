import type { Attempt } from "./milestones.ts";

// Use top-level spans only. An interrupted span contributes time to the point
// the attempt ended. Approval wait is excluded once, outside these spans.
export function profile(log: string, a: { start: number; elapsedMs: number; approved?:boolean; status?:string }) {
  let previous=a.start, answers=0;
  const active = new Map<string, number>();
  const spans = { planning: 0, inspection: 0, worker: 0, approval: 0 };
  for (const entry of log.matchAll(/relay-metric (\{[^\n]+?\})/g)) {
    const { stage, at } = JSON.parse(entry[1]);
    const match = /^(planning|inspection|worker)\.(start|end)$|^(approval)\.(wait|answer)$/.exec(stage);
    if (!match) continue;
    const name = (match[1] || match[3]) as keyof typeof spans;
    if (!Number.isSafeInteger(at) || at < a.start || at > a.start + a.elapsedMs)
      throw Error("Invalid metric time");
    if (at<previous) throw Error("Out-of-order metric time");
    previous=at;
    if (match[2] === "start" || match[4] === "wait") {
      if (active.size) throw Error("Overlapping span");
      active.set(name, at);
    } else {
      const begin = active.get(name);
      if (begin === undefined || begin > at) throw Error("Missing span start");
      if (name==="approval") answers++;
      spans[name] += at - begin;
      active.delete(name);
    }
  }
  if (a.status==="done" && active.size) throw Error("Incomplete timing for completed run");
  if (a.status==="done" && a.approved && answers!==1) throw Error("Expected one recorded approval");
  for (const [name, begin] of active)
    if (name !== "approval") spans[name as keyof typeof spans] += a.start + a.elapsedMs - begin;
  if (!spans.planning) throw Error("No measured planning");
  if (Object.values(spans).reduce((a, b) => a + b) > a.elapsedMs) throw Error("Overlapping metrics");
  return spans;
}
export function efficiencyReport(rows: (Attempt & { timing?: ReturnType<typeof profile> })[]) {
  const relay = rows.filter((r) => r.mode === "relay");
  const cli = rows.filter((r) => r.mode === "codex");
  const total = (
    set: Attempt[],
    field: "fresh" | "cached" | "output" | "requests" | "elapsedMs" | "approvalWaitMs",
  ) => set.reduce((s, r) => s + r[field], 0);
  function stats(set: Attempt[]) {
    const fresh = total(set, "fresh"),
      cached = total(set, "cached"),
      output = total(set, "output");
    return {
      attempts: set.length,
      correct: set.filter((r) => r.quality).length,
      completedCorrectly: set.filter((r) => r.quality && r.status === "done").length,
      fresh,
      cached,
      output,
      tokens: fresh + cached + output,
      requests: total(set, "requests"),
      ms: total(set, "elapsedMs") - total(set, "approvalWaitMs"),
    };
  }
  const base = stats(cli),
    current = stats(relay);
  for (const r of relay) {
    const t=r.timing;
    if (!t || ![t.approval,t.planning,t.inspection,t.worker].every(v=>Number.isSafeInteger(v) && v>=0) ||
        !t.planning || t.approval!==r.approvalWaitMs ||
        t.approval+t.planning+t.inspection+t.worker>r.elapsedMs)
      throw Error("Inconsistent Relay timing");
  }
  if (cli.some(r=>r.approvalWaitMs!==0)) throw Error("Unexpected CLI approval exclusion");
  const share = (key: "planning" | "worker" | "inspection") =>
    (100 * relay.reduce((n, r) => n + r.timing![key], 0)) / current.ms;
  return {
    codex: base,
    relay: current,
    freshRatio: base.fresh ? current.fresh / base.fresh : null,
    planningPercent: share("planning"),
    workerPercent: share("worker"),
    inspectionPercent: share("inspection"),
  };
}

// Report what Relay claimed separately from the external outcome. A claim
// without complete counts cannot establish 100% recorded coverage.
export function completionCounts(log: string) {
  const marker = "Completion checks passed · All recorded mandatory checks passed.";
  const end = log.lastIndexOf(marker);
  if (end < 0) return;
  const row = [
    ...log
      .slice(0, end)
      .matchAll(
        /^Built (\d+)\/(\d+) \([^)]*\) · Checks passed (\d+)\/(\d+) \([^)]*\) · (\d+) failed · (\d+) blocked\r?$/gm,
      ),
  ].at(-1);
  if (!row) return;
  const [built, requirements, passed, checks, failed, blocked] = row.slice(1).map(Number);
  if (
    ![built, requirements, passed, checks, failed, blocked].every(Number.isSafeInteger) ||
    !requirements ||
    !checks ||
    built !== requirements ||
    passed !== checks ||
    failed ||
    blocked
  )
    return;
  return { requirements, checks };
}

// Nested timings are part of inspection time. A later round may be required
// after a change. Neither repetition nor a long review proves wasted work.
export function inspectionRounds(log: string, a: { start: number; elapsedMs: number }) {
  type Part = "discovery" | "evidence";
  const rounds: { ms: number; evidenceMs: number; discoveryMs: number; unfinished: boolean }[] = [];
  let start: number | undefined,
    part: Part | undefined,
    since = 0,
    last = a.start;
  const stop = (at: number) => {
    if (part) rounds.at(-1)![part === "discovery" ? "discoveryMs" : "evidenceMs"] += at - since;
    part = undefined;
  };
  for (const entry of log.matchAll(/relay-metric (\{[^\n]+?\})/g)) {
    const { stage, at } = JSON.parse(entry[1]);
    const m = /^inspection(?:\.(discovery|evidence))?\.(start|end)$/.exec(stage);
    if (!m) continue;
    if (!Number.isSafeInteger(at) || at < last || at > a.start + a.elapsedMs)
      throw Error("Invalid inspection time");
    last = at;
    const begin = m[2] === "start";
    if (!m[1] && begin) {
      if (start !== undefined) throw Error("Overlapping inspections");
      start = at;
      rounds.push({ ms: 0, evidenceMs: 0, discoveryMs: 0, unfinished: true });
      continue;
    }
    if (start === undefined) throw Error("Missing inspection start");
    if (!m[1]) {
      const row = rounds.at(-1)!;
      row.ms = at - start;
      row.unfinished = !!part;
      stop(at);
      start = undefined;
    } else if (begin) {
      if (part) throw Error("Overlapping inspection stages");
      part = m[1] as Part;
      since = at;
    } else {
      if (part !== m[1]) throw Error("Missing inspection stage start");
      stop(at);
    }
  }
  if (start !== undefined) {
    const end = a.start + a.elapsedMs;
    stop(end);
    rounds.at(-1)!.ms = end - start;
  }
  return rounds;
}

// A usage notification closes the interval since turn start or the previous
// notification. It can include local tool work and transport. Native session
// records, not these notifications, determine the billed token totals.
export function activityProfile(log: string) {
  type Interval = { ms:number; fresh:number; cached:number; output:number; observations:number };
  const planner:Interval[] = [], worker:Interval[] = [];
  const closes:number[] = [], joint:number[] = [];
  const count = (value:unknown) => {
    if(typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
      throw Error("Invalid activity measurement");
    return value;
  };
  for (const entry of log.matchAll(/relay-metric (\{[^\n]+?\})/g)) {
    const row = JSON.parse(entry[1]);
    if(row.stage==="planner.close.end") closes.push(count(row.ms));
    if(row.stage==="inspection.joint") joint.push(count(row.tokens));
    if(row.stage!=="planner.usage" && row.stage!=="worker.usage")continue;
    const fresh=count(row.fresh),cached=count(row.cached);
    if(fresh+cached!==count(row.input))throw Error("Inconsistent input counts");
    (row.stage==="planner.usage"?planner:worker).push({
      ms:count(row.intervalMs),fresh,cached,output:count(row.output),observations:count(row.observations)
    });
  }
  if(!planner.length && !worker.length && !closes.length && !joint.length)return;
  return {planner,worker,plannerCloseMs:closes,jointResponseTokens:joint};
}

// A repeated invocation can be a legitimate regression check. Count exact
// matches for investigation only. Never include the invocation in the report.
export function toolActivity(sessions: string[]) {
  let invocations = 0, repeated = 0, withTools = 0, withoutTools = 0;
  let unmatched = 0;
  for (const session of sessions) {
    const seen = new Set<string>();
    let pending = 0;
    for (const line of session.trimEnd().split("\n")) {
      const { type, payload } = JSON.parse(line);
      if (type === "turn_context") {
        unmatched += pending;
        pending = 0;
      }
      if (type === "response_item" && /^(custom_tool_call|function_call|web_search_call|local_shell_call)$/.test(payload.type)) {
        invocations++;
        pending++;
        const args = payload.input ?? payload.arguments ?? payload.action;
        if (args === undefined || args === null) continue;
        const key = JSON.stringify([payload.type, payload.namespace, payload.name, args]);
        if (seen.has(key)) repeated++;
        seen.add(key);
      }
      if (type === "token_usage_record") {
        const output = payload.usage.output_tokens;
        if (pending) withTools += output;
        else withoutTools += output;
        pending = 0;
      }
    }
    unmatched += pending;
  }
  return { invocations, repeated, unmatched, outputTokens: { withTools, withoutTools } };
}

// Inspect structured worker outputs only. Copy no file contents, tool input,
// model-generated keys or prose into the public benchmark.
export function reportActivity(sessions: string[]) {
  const reports = [];
  for (const session of sessions) {
    for (const line of session.trimEnd().split("\n")) {
      const {type,payload:p} = JSON.parse(line);
      if (type !== "response_item" || p.role !== "assistant" || p.type !== "message" || !Array.isArray(p.content)) continue;
      const response = p.content.map((c:{text?:unknown})=>typeof c.text==="string"?c.text:"").join("");
      if (!response.trimStart().startsWith("{")) continue;
      let value;
      try { value=JSON.parse(response); } catch { continue; }
      if(typeof value.status!=="string" || !Array.isArray(value.verification))continue;
      let sharedObservations=0, sharedWorkflows=0, separateWorkflows=0;
      for(const row of value.verification){
        if(Array.isArray(row?.verified))sharedObservations+=row.verified.length;
        if(Array.isArray(row?.combined))sharedWorkflows+=row.combined.length;
        if(Array.isArray(row?.passes))separateWorkflows+=row.passes.filter((p:{workflow?:unknown}|null)=>p?.workflow).length;
        if(row?.workflow)separateWorkflows++;
      }
      reports.push({characters:response.length,verificationCharacters:JSON.stringify(value.verification).length,
        sharedObservations,sharedWorkflows,separateWorkflows});
    }
  }
  return reports;
}

// A missing link is a diagnostic, never a reason to waive verification.
// Count each affected worker report once, even if the TUI repeats a notice.
export function evidenceActivity(log:string) {
  const turns:{requests:number;recallCharacters:number;unavailableNotices:number;linkGap:boolean}[]=[];
  for(const line of log.split("\n")){
    if(line.startsWith("relay-metric ")){
      const row=JSON.parse(line.slice("relay-metric ".length));
      if(row.stage==="worker.start")turns.push({requests:0,recallCharacters:0,unavailableNotices:0,linkGap:false});
      const turn=turns.at(-1);
      if(!turn)continue;
      if(row.stage==="worker.usage")turn.requests++;
      if(row.stage==="worker.unavailable")turn.unavailableNotices++;
      if(row.stage==="worker.recall"){
        if(!Number.isSafeInteger(row.chars)||row.chars<0)throw Error("Invalid recall size");
        turn.recallCharacters+=row.chars;
      }
    }else if(turns.length && line.startsWith("Still left: Required checks still open") &&
      /Missing evidence\. Cite|Quote an exact result from a successful tool|Relay could not link/.test(line)){
      turns.at(-1)!.linkGap=true;
    }
  }
  return turns;
}

// Reading overlap is already inside wall time. Never subtract it from elapsed
// time or count a case reaching the inspector as a successful verification.
export function reviewDiagnostics(log: string) {
  const overlap: { secondMs: number; overlapMs: number }[] = [];
  const decisions = { extended: 0, oversize: 0, sensitive: 0 };
  for (const line of log.split("\n")) {
    if (!line.startsWith("relay-metric ")) continue;
    const { stage, secondMs, overlapMs } = JSON.parse(line.slice("relay-metric ".length));
    if (stage === "plan.parallel") {
      if (![secondMs, overlapMs].every(n => Number.isSafeInteger(n) && n >= 0) || overlapMs > secondMs)
        throw Error("Invalid reading overlap");
      overlap.push({ secondMs, overlapMs });
    }
    for (const key of ["extended", "oversize", "sensitive"] as const)
      if (stage === "inspection.case." + key) decisions[key]++;
  }
  if (Object.values(decisions).some(Boolean)) return { overlap, decisions };
  if (overlap.length) return { overlap };
}

// Primary planner exchanges can include several model requests. Parallel
// readings are measured separately and must never be added to wall time.
export function planningExchanges(log: string, attempt: { start: number; elapsedMs: number }) {
  const end = attempt.start + attempt.elapsedMs;
  const rounds: {
    kind: string; ms: number; promptChars?: number; responseChars?: number; interrupted?: true; reused?: number;
  }[] = [];
  let active: { kind: string; at: number } | undefined;
  let previous = attempt.start;
  for (const match of log.matchAll(/relay-metric (\{[^\n]+?\})/g)) {
    const { stage, at, ms, prompt, response, reused } = JSON.parse(match[1]);
    if (stage === "plan.correction") {
      const completed = rounds.at(-1);
      if (active || !completed || completed.reused !== undefined ||
          !Number.isSafeInteger(at) || at < previous || at > end ||
          !Number.isSafeInteger(reused) || reused < 0)
        throw Error("Invalid planning correction");
      completed.reused = reused;
      previous = at;
      continue;
    }
    const span = /^plan\.(read|combined)\.(start|end)$/.exec(stage);
    if (!span) continue;
    const kind = span[1];
    if (!Number.isSafeInteger(at) || at < previous || at > end) throw Error("Invalid planning clock");
    previous = at;
    if (span[2] === "start") {
      if (active) throw Error("Overlapping primary planning exchanges");
      active = { kind, at };
    } else {
      if (active?.kind !== kind || ![ms,prompt,response].every(n => Number.isSafeInteger(n) && n >= 0))
        throw Error("Invalid planning exchange");
      rounds.push({kind, ms, promptChars:prompt, responseChars:response});
      active = undefined;
    }
  }
  if (active) rounds.push({kind:active.kind, ms:end-active.at, interrupted:true});
  return rounds;
}
