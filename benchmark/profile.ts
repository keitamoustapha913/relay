import type { Attempt } from "./milestones.ts";

// Use top-level spans only. An interrupted span contributes time to the point
// the attempt ended. Approval wait is excluded once, outside these spans.
export function profile(log: string, a: { start: number; elapsedMs: number }) {
  const active = new Map<string, number>();
  const spans = { planning: 0, inspection: 0, worker: 0, approval: 0 };
  for (const entry of log.matchAll(/relay-metric (\{[^\n]+?\})/g)) {
    const { stage, at } = JSON.parse(entry[1]);
    const match = /^(planning|inspection|worker)\.(start|end)$|^(approval)\.(wait|answer)$/.exec(stage);
    if (!match) continue;
    const name = (match[1] || match[3]) as keyof typeof spans;
    if (!Number.isSafeInteger(at) || at < a.start || at > a.start + a.elapsedMs)
      throw Error("Invalid metric time");
    if (match[2] === "start" || match[4] === "wait") {
      if (active.has(name)) throw Error("Overlapping span");
      active.set(name, at);
    } else {
      const begin = active.get(name);
      if (begin === undefined || begin > at) throw Error("Missing span start");
      spans[name] += at - begin;
      active.delete(name);
    }
  }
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
