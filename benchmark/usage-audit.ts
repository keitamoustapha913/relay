// A usage record covers one response. It cannot establish the cost of an
// interrupted continuation. Keep recorded totals and flag uncertain coverage.
export function usageAudit(sessions: string[], status: string) {
  const issues: Record<string, number> = {};
  const roles: Record<string, number> = {};
  const latency: {source:string; durationMs:number; firstTokenMs:number}[] = [];
  let turns = 0, unmeasured = 0;
  for (const data of sessions) {
    let source = "unknown";
    let active: {id:string; context:boolean; responses:number} | undefined;
    let started = false;
    function issue(reason: string) {
      issues[reason] = (issues[reason] ?? 0) + 1;
    }
    function finish(reason?: string) {
      if (!active) return;
      if (!active.responses) unmeasured++;
      const problem = reason ?? (!active.context ? "missingContext" : !active.responses ? "missingUsage" : "");
      if (problem) {
        issue(problem);
        roles[source] = (roles[source] ?? 0) + 1;
      }
      active = undefined;
    }
    for (const line of data.trimEnd().split("\n")) {
      const {type, payload:p} = JSON.parse(line);
      if (type === "session_meta") {
        if (["terminal_builder","terminal_harness","relay_independent_reader","user"].includes(p.thread_source))
          source = p.thread_source;
      } else if (type === "event_msg" && p.type === "task_started") {
        finish("unfinished");
        started = true;
        turns++;
        active = {id:p.turn_id, context:false, responses:0};
        if (!p.turn_id) issue("missingId");
      } else if (type === "turn_context") {
        if (!active || active.id !== p.turn_id) issue("unmatchedContext");
        else active.context = true;
      } else if (type === "token_usage_record") {
        if (!active?.context) issue("unmatchedUsage");
        else active.responses++;
      } else if (type === "event_msg" && ["task_complete","turn_aborted"].includes(p.type)) {
        if (!active || active.id !== p.turn_id) issue("unmatchedEnd");
        else {
          if (p.type === "task_complete" && Number.isSafeInteger(p.duration_ms) &&
              Number.isSafeInteger(p.time_to_first_token_ms) && p.time_to_first_token_ms >= 0 &&
              p.duration_ms >= p.time_to_first_token_ms)
            latency.push({source, durationMs:p.duration_ms, firstTokenMs:p.time_to_first_token_ms});
          finish(p.type === "turn_aborted" ? "aborted" : undefined);
        }
      }
    }
    finish("unfinished");
    if (!started) issue("missingTurn");
  }
  if (status === "timeout" || status === "error") {
    // The process may have been killed before a new session was flushed.
    issues.interruptedAttempt = 1;
  }
  return { complete: turns > 0 && !Object.keys(issues).length, turns, unmeasured, issues, roles, latency };
}
