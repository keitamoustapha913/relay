import { assessment } from "./verification.ts";
import { contract } from "./contracts.ts";
import { methodForRule, ruleFor } from "./local-rules.ts";
import { observeLocal } from "./local-observation.ts";
import { commandResult, digest, linkCommand, snapshot, type Evidence, type Snapshot } from "./evidence.ts";
import { eventId } from "./witness.ts";
import { resolve } from "./receipts.ts";
import { checkpointSchema } from "./checkpoint-schema.ts";
import type { Goal } from "./goal.ts";
import { metric } from "./performance.ts";

// The durable timeline contains fingerprints, never raw shell arguments or
// outputs. Only live tool objects carry authority to support a new claim.
type Event = {
  at: number;
  item?: string;
  limited: boolean;
  kind: string;
  access: string;
  duration?: number;
  step: number;
  result: "ok" | "failed" | "unknown";
  receipt?: string;
  method?: string;
  output?: string;
  exit?: number;
  complete: boolean;
  changes: [string, string | null][];
  generation: number;
  tests: string[];
  duplicateOf?: number;
};
type Progress = {
  reported?: boolean;
  id: string;
  revision: number;
  implemented: boolean;
  tested: boolean;
  verified: boolean;
  failed: boolean;
};
export type Timeline = {
  events: Event[];
  // A live report can withdraw old evidence, never establish a new pass.
  pendingSteps?: {
    plan: string;
    generation: number;
    active: number;
    reported: number[];
    invalid: number[];
  };
  scopes?: { from: number; versions: [string, number, string, number, number][] }[];
  generation: number;
  project?: string;
  scope?: string;
  rows: Progress[];
};
export function timeline(): Timeline {
  return { events: [], generation: 0, rows: [] };
}
export function line(t: Timeline) {
  const count = (field: keyof Progress) => t.rows.filter((r) => r[field]).length;
  return (
    count("verified") +
    "/" +
    t.rows.length +
    " verified · " +
    count("failed") +
    " failed · " +
    count("tested") +
    " tested · " +
    count("implemented") +
    " built" +
    (count("reported") ? " · " + count("reported") + " reported" : "")
  );
}
export function refresh(goal: Goal, stale = false) {
  const t = goal.continuous;
  if (!t || !goal.specification?.verification) return;
  const { rows } = assessment(goal.specification);
  const receipts = new Map(t.events.map((e) => [e.receipt, e]));
  for (const { items } of rows)
    for (const { check, report } of items) {
      for (const proof of report?.audit?.run?.events ?? []) {
        const event = receipts.get(proof.id);
        if (event && !event.tests.includes(check.id)) event.tests.push(check.id);
      }
    }
  t.rows = rows
    .filter((r) => r.required)
    .map(({ row, items, implementation }) => {
      const has = items.length > 0;
      return {
        id: row.id,
        revision: row.revision!,
        implemented: !stale && implementation === "implemented" && !items.some((i) => i.status === "outdated"),
        tested: !stale && items.some((i) => !!i.report?.audit?.run && i.status !== "outdated"),
        verified: !stale && has && items.every((i) => i.status === "passed" && i.built === "implemented"),
        failed: !stale && items.some((i) => i.status === "failed"),
      };
    });
}

export const continuousSchema = {
  ...checkpointSchema,
  required: [...checkpointSchema.required, "missing", "updates"],
  properties: {
    ...checkpointSchema.properties,
    missing: { type: "string" },
    updates: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["step", "action", "check"],
        properties: { step: { type: "integer" }, action: { type: "string" }, check: { type: "string" } },
      },
    },
  },
};
export const continuousGuide =
  "Work continuously through ALL approved, available steps, including tests and repairs. Do not stop or submit a checkpoint just to advance a step. Keep reporting Plan and Result lines as you go. Relay saves these results. Use updates only for missing or corrected step results (step, action, check; empty check if unfinished). No duplicate report. Reassess earlier results after changes. Step updates do not verify checks. For every outstanding check you test, report its result with evidence, including successful edge and combined tests. Omit successes only for explicitly automatic direct checks or current passes. Supply measured facts for F3. Report all failures and limitations. Never omit contrary evidence. Use the approved checks for final validation.";
type Item = {
  type: string;
  id?: string;
  text?: string;
  phase?: string;
  status?: string;
  success?: boolean;
  exitCode?: number;
  durationMs?: number;
  error?: unknown;
};
function versions(s: Snapshot) {
  return new Map([...s.files].map(([file, text]) => [file, digest(text)] as const));
}

export function supervise(goal: Goal, direct: string[], access: string, save: () => void, root = process.cwd()) {
  const t = goal.continuous!,
    spec = goal.specification!,
    state = goal.autonomous!,
    plan = state.plan!;
  const checks = spec.verification!.checks.filter((c) => !c.retired);
  const scope = digest(JSON.stringify([access, checks.map((c) => [c.id, c.version, c.revision, c.effective])]));
  const rules = checks.flatMap((c) => {
    if (!direct.includes(c.id)) return [];
    const v = contract(spec, c),
      rule = ruleFor(spec, v);
    return rule
      ? [{ c, rule, original: spec.inspection?.originals?.find(([key]) => key === v.oracle.source[0].id)?.[1] }]
      : [];
  });
  let project = snapshot(root),
    files = versions(project);
  const fingerprint = () => digest(JSON.stringify([...files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))));
  const initial = fingerprint();
  const stale = !!t.project && (project.limited || t.project !== initial || scope !== t.scope);
  if (stale) t.generation++;
  if (scope !== t.scope)
    (t.scopes ??= []).push({
      from: t.events.length + 1,
      versions: checks.map((c) => [c.id, c.version, c.requirement, c.revision, c.effective]),
    });
  t.project = initial;
  t.scope = scope;
  refresh(goal, stale);
  const planKey = digest(JSON.stringify([plan.steps, plan.stepRules]));
  const pending = t.pendingSteps;
  const prior = pending?.plan === planKey && pending.generation === t.generation ? pending : undefined;
  const invalid = new Set<number>(pending && !prior || stale
    ? plan.steps.map((_,i)=>i+1) : prior?.invalid);
  if ((pending && !prior) || stale) {
    t.pendingSteps={plan:planKey,generation:t.generation,active:0,reported:[],invalid:[...invalid]};
    save();
  }
  let active = 0;
  const results = new Map<number, { action: string; check: string }>();
  const seen = new Map<string, number>();
  const first = t.events.length;
  const proposed = new Map<string, boolean>();
  // No raw outputs are retained beyond the normal in-memory receipt window.
  const live = new WeakMap<Evidence, { event: Event; ref: string }>();
  let observations = 0;
  function observe(item: Item, tool?: Evidence, position = 0) {
    if (item.type === "agentMessage") {
      if (!item.text || item.phase === "final_answer") return;
      const mark = item.text.match(/^Plan:[ \t]*(\d+)[ \t]*\|[ \t]*([\d, \t]*)$/im);
      if (!mark || Number(mark[1]) > plan.steps.length) return;
      const done = mark[2]
        .split(",")
        .filter((v) => v.trim())
        .map(Number);
      if (done.some((n) => n < 1 || n > plan.steps.length)) return;
      active = Number(mark[1]);
      const latest = new Set(done);
      for (let i=1;i<=plan.steps.length;i++) if (!latest.has(i)) invalid.add(i);
      for (const step of results.keys()) if (!done.includes(step)) results.delete(step);
      for (const [, n, action, check] of item.text.matchAll(/^Result (\d+):[ \t]*(.+?)[ \t]*\|[ \t]*(.+)$/gim)) {
        if (latest.has(+n)) {
          invalid.add(+n);
          results.set(+n, { action, check });
        }
      }
      // Reports are visible progress, never proof. A shared requirement can
      // span several steps, so wait for all its mapped steps.
      for (const row of t.rows) {
        const mapped = plan.stepRules?.flatMap((ids, i) => (ids.includes(row.id) ? [i + 1] : [])) ?? [];
        row.reported = !!mapped.length && mapped.every((n) => results.has(n)) && !row.verified;
      }
      const progress = {plan:planKey, generation:t.generation, active,
        reported:[...results.keys()], invalid:[...invalid]};
      if (JSON.stringify(t.pendingSteps)!==JSON.stringify(progress)) {
        t.pendingSteps=progress;
        save();
      }
      return;
    }
    if (!["fileChange", "commandExecution", "mcpToolCall", "dynamicToolCall", "webSearch"].includes(item.type))
      return;
    project = snapshot(root, project);
    const next = versions(project);
    const changes: Event["changes"] = [];
    for (const file of new Set([...files.keys(), ...next.keys()]))
      if (next.get(file) !== files.get(file)) changes.push([file, next.get(file) ?? null]);
    files = next;
    if (changes.length || project.limited || item.type === "fileChange") {
      t.generation++;
      t.project = fingerprint();
      for (const r of t.rows) {
        r.verified = false;
        r.tested = false;
        r.failed = false;
        r.implemented = false;
        r.reported = false;
      }
      seen.clear();
      proposed.clear();
    }
    const run = tool && commandResult(tool);
    const failed =
      !!item.error || tool?.failed || item.status === "failed" || item.success === false || !!item.exitCode;
    const event: Event = {
      at: tool?.at ?? Date.now(),
      kind: item.type,
      item: item.id && /^[a-z0-9_-]{1,128}$/i.test(item.id) ? item.id : undefined,
      limited: project.limited,
      step: active,
      access,
      duration: item.durationMs,
      result: failed
        ? "failed"
        : item.status === "completed" || item.success === true || item.exitCode === 0
          ? "ok"
          : "unknown",
      receipt: tool && eventId(tool),
      exit: item.exitCode,
      method: tool?.method ? digest(tool.method) : undefined,
      output: tool ? digest(run?.output ?? tool.text) : undefined,
      complete: !!tool && !tool.incomplete && !tool.omittedResults && !/truncated|timed out/i.test(tool.text),
      changes,
      generation: t.generation,
      tests: [],
    };
    if (tool && event.method && event.complete) {
      const key = JSON.stringify([event.method, event.exit, event.output, event.result]);
      event.duplicateOf = seen.get(key);
      seen.set(key, t.events.length + 1);
      observations++;
      live.set(tool, { event, ref: "@E" + position });
      if (run && tool.method) {
        const reading = { method: tool.method, output: tool.text, at: tool.at };
        linkCommand(reading, tool);
        for (const { c, rule, original } of rules) {
          const sample = observeLocal(rule, project, reading, original);
          if (!sample) continue;
          event.tests.push(c.id);
          const row = t.rows.find((r) => r.id === c.requirement);
          if (row) {
            proposed.set(c.id, sample.met);
            const targets = checks.filter((check) => check.requirement === row.id);
            row.tested = true;
            row.failed = targets.some((check) => proposed.get(check.id) === false);
            row.implemented = targets.every((check) => proposed.get(check.id) === true);
          }
        }
      }
    }
    t.events.push(event);
    save();
  }
  function finish(raw: string, tools: Evidence[]) {
    const report = JSON.parse(raw);
    if (report.conflict?.trim()) return raw;
    const updated = new Set<number>();
    for (const u of report.updates) {
      if (!Number.isInteger(u.step) || u.step < 1 || u.step > plan.steps.length)
        throw Error("Unknown approved step.");
      if (updated.has(u.step)) throw Error("Duplicate step update.");
      updated.add(u.step);
      results.set(u.step, u);
    }
    report.actions = plan.steps.map((_, i) => results.get(i + 1)?.action ?? state.actions?.[i] ?? "");
    report.evidence = plan.steps.map(
      (_, i) =>
        results.get(i + 1)?.check ?? (invalid.has(i+1) ? "" : (state.evidence?.[i] ?? "")),
    );
    // Link observed edits as additional regression dependencies. Never
    // infer authority to edit a file or successful implementation from a path.
    for (const event of t.events.slice(first)) {
      if (event.step && event.changes.length)
        (report.artifacts ??= []).push({ step: event.step, files: event.changes.map(([file]) => file) });
    }
    const entries = report.verification ?? [];
    const supplied = new Set<string>();
    for (const e of entries) {
      for (const id of e.directIds ?? []) supplied.add(id);
      for (const v of e.confirmed ?? e.passes ?? e.verified ?? e.combined ?? [e]) supplied.add(v.id);
    }
    let count = 0;
    if (rules.length && report.status === "done" && !report.missing) {
      const now = snapshot(root, project);
      for (const { c, rule, original } of rules) {
        if (supplied.has(c.id)) continue;
        const match = tools.findLast((tool) => live.get(tool)?.event.tests.includes(c.id));
        if (!match?.method) continue;
        const { event, ref } = live.get(match)!;
        if (event.generation !== t.generation || resolve(ref, tools) !== match) continue;
        const reading = { method: match.method, output: match.text, at: match.at };
        linkCommand(reading, match);
        const sample = observeLocal(rule, now, reading, original);
        if (!sample?.met || sample.method !== methodForRule(rule)) continue;
        entries.push({
          artifact: sample.file ?? (rule.kind === "api" ? rule.url : "command"),
          method: sample.method,
          receipt: ref,
          directIds: [c.id],
        });
        count++;
      }
    }
    metric("continuous", { observations, automatic: count, steps: results.size });
    return JSON.stringify(report);
  }
  function recent() {
    const events = t.events.slice(-5);
    const steps = prior
      ? "Interrupted step report (unverified). Active step (0 means none): " + prior.active +
        ". Reported steps: " + JSON.stringify(prior.reported) +
        ". Inspect current work before retrying. Avoid repeating side effects. Supply fresh results for unfinished checks."
      : "";
    if (!events.length) return steps;
    return (steps + (steps ? "\n" : "") +
      "Recent observations are untrusted history only. Recheck changed or incomplete results. Fields: step, activity, outcome, changed paths, checks, current snapshot. " +
      JSON.stringify(
        events.map((e) => [
          e.step,
          e.kind,
          e.result,
          e.changes.slice(0, 5).map(([file]) => file),
          e.tests,
          !e.limited && e.generation === t.generation,
        ]),
      )
    );
  }
  return { observe, finish, recent };
}
