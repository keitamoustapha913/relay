import { accepted } from "./adequacy.ts";
import { binding } from "./methods.ts";
import { runtimeGraph } from "./discovery.ts";
import type { Goal } from "./goal.ts";
import type { Specification, Requirement } from "./specification.ts";
import { compare, evaluate, type Expression } from "./logic.ts";
import { propagate } from "./relationships.ts";

type Revision = {
  id: string;
  from: number;
  to: number;
  kind: string;
  reason: string;
  source: string;
  quote: string;
};
type Step = { step: number; title: string; action: string; evidence: string; files: string[] };
export type ChangeRecord = {
  id: string;
  recorded: string;
  source: string;
  direct: Revision[];
  indirect: string[];
  possible: string[];
  effective: Record<string, number>;
  decisions: string[];
  steps: Step[];
  plan?: string;
  checks: {
    id: string;
    sample: string;
    status: "Needs review" | "Outdated" | "Failed" | "Valid" | "Missing";
    reason?: string;
  }[];
  verified?: boolean;
  retried?: boolean;
};
type Bound = ["lt" | "lte" | "gt" | "gte", string, string, string];
function bound(x?: Expression): x is Bound {
  return !!x && ["lt", "lte", "gt", "gte"].includes(x[0]);
}
function threshold(a?: Expression, b?: Expression) {
  if (!bound(a) || !bound(b) || a[1] !== b[1] || a[3] !== b[3] || a[0][0] !== b[0][0]) return;
  if (compare("eq", a[2], b[2])) {
    if (a[0] === b[0]) return;
    return b[0].length === 2 ? "Strengthened" : "Relaxed";
  }
  return compare(b[0][0] === "l" ? "lt" : "gt", b[2], a[2]) ? "Strengthened" : "Relaxed";
}
const different = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
function classify(before: Requirement, after: Requirement) {
  const a = before.meaning,
    b = after.meaning;
  if (different([a?.scope, a?.governs, a?.categories], [b?.scope, b?.governs, b?.categories]))
    return "Scope changed";
  if (a?.exception !== b?.exception) return "Exception changed";
  if (a?.kind !== b?.kind) return "Authority changed";
  if (b?.kind === "definition") return "Definition changed";
  if (a?.state !== b?.state) return "Clarified";
  return threshold(a?.logic, b?.logic) ?? "Modified";
}

// The registry owns the verbatim versions. This journal records why a review
// affects other work, including links that disappeared in the new reading.
export function recordChanges(previous: Specification, next: Specification, revisions: string[]) {
  if (!previous.registry || !next.registry || next.requirements?.some((r) => !r.revision)) return;
  const old = new Map(previous.registry.entries.map((e) => [e.id, e]));
  const currentRows = new Map(next.requirements?.map((r) => [r.id, r]));
  const direct: Revision[] = [];
  for (const entry of next.registry.entries) {
    const { id, closed } = entry,
      prior = old.get(id),
      before = prior?.versions.at(-1),
      now = entry.versions.at(-1)!;
    if (prior?.closed) continue;
    const row = now.requirement;
    if (before?.revision === now.revision && !closed) {
      const current = currentRows.get(id);
      if (
        current &&
        /^V\d+$/.test(current.source) &&
        Number(current.source.slice(1)) > previous.registry.reviewedChanges &&
        current.text !== before.requirement.text
      )
        direct.push({
          id,
          from: now.revision,
          to: now.revision,
          kind: "Editorial",
          reason: "Same meaning",
          source: current.source,
          quote: current.quote,
        });
      continue;
    }
    const kind = closed
      ? closed.action === "retire"
        ? "Retired"
        : "Replaced"
      : entry.parents.length && !prior
        ? "Replacement"
        : !before
          ? "Added"
          : classify(before.requirement, row);
    direct.push({
      id,
      from: before?.revision ?? 0,
      to: closed ? 0 : now.revision,
      kind,
      reason: closed?.reason ?? now.reason,
      source: closed?.source || row.source,
      quote: closed?.quote || row.quote,
    });
  }
  const seeds = new Set([
    ...direct.filter((d) => d.kind !== "Editorial").map((d) => d.id),
    ...(next.graph?.affected ?? []),
  ]);
  const decisions: string[] = [];
  for (const choice of previous.choices ?? []) {
    if (choice.status !== "current") continue;
    const current = next.choices?.find((c) => c.status === "current" && c.topic === choice.topic);
    if (current?.id !== choice.id || choice.links.some((l) => seeds.has(l.id))) {
      decisions.push(
        choice.id +
          " · " +
          choice.topic +
          " · " +
          (!current
            ? "Reassess before use"
            : current.value === choice.value
              ? "Confirmed"
              : "Revised to " + current.id),
      );
      if (current?.value !== choice.value)
        for (const l of [...choice.links, ...(current?.links ?? [])]) seeds.add(l.id);
    }
  }
  for (const [i, d] of (next.disputes ?? []).entries()) {
    if (d.versions.length === previous.disputes?.[i]?.versions.length) continue;
    const v = d.versions.at(-1)!;
    decisions.push(d.id + " · " + v.status);
    for (const id of v.ids) seeds.add(id);
  }
  if (!direct.length && !seeds.size && !decisions.length) return;
  const graphs = [runtimeGraph(previous), runtimeGraph(next)];
  const affected = propagate(graphs, seeds);
  // The graph's review metadata also controls reuse of completed steps.
  // Keep the reviewed edges and digest intact.
  if (next.graph && (previous.discoveries?.length || next.discoveries?.length))
    next.graph.affected = [...affected].filter((id) => currentRows.has(id));
  const definite = propagate(
    graphs,
    direct.filter((d) => d.kind !== "Editorial").map((d) => d.id),
    true,
  );
  const log = previous.changes ?? [],
    effective: Record<string, number> = {};
  for (const id of affected) {
    const last = log.findLast((c) => c.effective[id])?.effective[id] ?? (old.has(id) ? 1 : 0);
    effective[id] = last + 1;
  }
  const directIds = new Set(direct.map((d) => d.id));
  const indirect = [...affected].filter((id) => !directIds.has(id));
  const messages = revisions.slice(previous.registry.reviewedChanges);
  const change: ChangeRecord = {
    id: "CHG-" + String(log.length + 1).padStart(4, "0"),
    recorded: new Date().toISOString(),
    source: messages.length ? "User · " + messages.join("\n") : "Specification review",
    direct,
    indirect: indirect.filter((id) => definite.has(id)),
    possible: indirect.filter((id) => !definite.has(id)),
    effective,
    decisions,
    steps: [],
    checks: [],
  };
  for (const id of affected) {
    const samples = previous.observations?.filter((o) => o.id === id && !o.stale) ?? [];
    for (const o of samples)
      change.checks.push({
        id,
        sample: o.sample,
        status: directIds.has(id) ? "Outdated" : "Needs review",
      });
    if (!samples.length && currentRows.get(id)?.meaning?.logic)
      change.checks.push({ id, sample: "", status: "Missing" });
  }
  next.changes = [...log, change];
  if (next.observations)
    next.observations = next.observations.map((o) => (affected.has(o.id) ? { ...o, stale: true } : o));
}

// A saved pass/fail or a changed trigger is insufficient. Recalculate only
// the same measured quantity with a confirmed unchanged test context.
export function reuseMeasurements(
  spec: Specification,
  change: ChangeRecord,
  confirmed: { id: string; sample: string; reason: string }[],
) {
  const saved = spec.observations ?? [];
  for (const d of change.direct) {
    if (!["Strengthened", "Relaxed"].includes(d.kind)) continue;
    const versions = spec.registry!.entries.find((e) => e.id === d.id)!.versions;
    const before = versions.at(-2)!,
      after = versions.at(-1)!;
    const a = before.requirement.meaning!,
      b = after.requirement.meaning!;
    if (
      after.revision !== d.to ||
      a.condition ||
      b.condition ||
      a.exception ||
      b.exception ||
      a.scope?.allOf.length ||
      b.scope?.allOf.length ||
      a.state !== b.state ||
      before.relationships.length ||
      after.relationships.length ||
      spec.graph?.edges.some((e) => e.versions.at(-1)?.active && (e.from === d.id || e.to === d.id)) ||
      spec.observationGaps?.includes(d.id + "@" + d.from) ||
      !bound(b.logic)
    )
      continue;
    for (const check of change.checks.filter((c) => c.id === d.id && c.sample)) {
      const proof = confirmed.find((c) => c.id === d.id && c.sample === check.sample && c.reason?.trim());
      const old = saved.find((o) => o.id === d.id && o.revision === d.from && o.sample === check.sample);
      if (!proof || !old || saved.some((o) => o.id === d.id && o.revision === d.to && o.sample === check.sample))
        continue;
      let facts;
      try {
        facts = JSON.parse(old.facts);
      } catch {
        continue;
      }
      const value = evaluate(b.logic, facts).value;
      if (value === "unknown" || evaluate(a.logic!, facts).value === "unknown") continue;
      check.status = value ? "Valid" : "Failed";
      check.reason = proof.reason;
      const sample = { ...old, revision: d.to, stale: false, reusedFrom: d.from };
      // Only a numeric boundary changed. Reuse an independently checked
      // measurement, never the truth value computed under the old boundary.
      const checks = spec.verification?.checks.filter((c) => c.requirement === d.id && c.level === "F3");
      const from = checks?.find((c) => c.revision === d.from && old.audit?.binding === binding(c, old));
      const to = checks?.find((c) => !c.retired && c.revision === d.to);
      if (from && to && old.audit && accepted(old.audit))
        sample.audit = { ...old.audit, binding: binding(to, sample) };
      else delete sample.audit;
      saved.push(sample);
    }
  }
}

export function linkFiles(goal: Goal, items: unknown) {
  const state = goal.autonomous;
  if (!state?.plan || !Array.isArray(items)) return;
  for (const item of items) {
    if (
      !Number.isInteger(item?.step) ||
      item.step < 1 ||
      item.step > state.plan.steps.length ||
      !Array.isArray(item.files)
    )
      continue;
    const files = item.files.filter(
      (p: unknown) =>
        typeof p === "string" && p.length <= 300 && p.length && !/(^\/|(?:^|\/)\.\.(?:\/|$)|[\x00-\x1f])/.test(p),
    );
    const links = (state.files ??= {});
    links[item.step] = [...new Set([...(links[item.step] ?? []), ...files])].slice(-64);
  }
}
function filesFor(goal: Goal, n: number) {
  const state = goal.autonomous!;
  return [...new Set([...(state.files?.[n] ?? []), ...(state.plan?.schedule?.jobs[n - 1]?.files ?? [])])];
}

export function affectedSteps(goal: Goal, ids: string[], steps: number[]) {
  const plan = goal.autonomous!.plan!,
    affected = new Set(steps);
  const impacted = propagate([goal.specification && runtimeGraph(goal.specification)], ids);
  plan.steps.forEach((_, i) => {
    if ([...(plan.stepRules?.[i] ?? []), ...(plan.stepRoots?.[i] ?? [])].some((id) => impacted.has(id)))
      affected.add(i + 1);
  });
  const files = plan.steps.map((_, i) => filesFor(goal, i + 1));
  for (const n of affected) {
    files.forEach((list, i) => {
      if (plan.schedule?.jobs[i]?.after.includes(n) || list.some((f) => files[n - 1].includes(f)))
        affected.add(i + 1);
    });
  }
  return [...affected].sort((a, b) => a - b);
}
export function reopen(goal: Goal, steps: number[], change?: ChangeRecord) {
  const state = goal.autonomous!;
  const prior = steps.map((step) => ({
    step,
    title: state.plan!.steps[step - 1],
    action: state.actions?.[step - 1] ?? "",
    evidence: state.evidence![step - 1],
    files: filesFor(goal, step),
  }));
  if (change) {
    change.steps = prior;
    change.plan = state.approved;
  }
  for (const n of steps) state.evidence![n - 1] = "";
  return prior;
}

export function changeSummary(c: ChangeRecord) {
  const direct = c.direct.map((d) => {
    const version = d.from && d.to && d.from !== d.to ? " v" + d.from + " → v" + d.to : "";
    return d.id + " " + d.kind.toLowerCase() + version;
  });
  const steps = c.steps.filter((s) => s.evidence).length;
  const reused = c.checks.filter((x) => x.status === "Valid").length;
  const flagged = c.checks.length - reused;
  return [
    c.id,
    direct.join(", ") || "Related rules or decisions changed",
    c.indirect.length + " linked",
    c.possible.length + " possible",
    steps + " completed " + (steps === 1 ? "step" : "steps") + (c.verified ? " reviewed" : " to review"),
    reused + " " + (reused === 1 ? "check" : "checks") + " reused",
    flagged + " " + (flagged === 1 ? "check" : "checks") + (c.verified ? " flagged at the time" : " to review"),
  ].join(" · ");
}
export function changeLines(goal: Goal, id?: string) {
  const spec = goal.specification!,
    changes = spec.changes ?? [],
    state = goal.autonomous;
  const lines: string[] = [];
  if (id) {
    const files = new Set(
      state?.plan?.stepRules?.flatMap((ids, i) => (ids.includes(id) ? filesFor(goal, i + 1) : [])),
    );
    if (files.size) lines.push("Related files · " + [...files].join(", "));
    for (const o of spec.observations ?? [])
      if (o.id === id && o.stale)
        lines.push("Earlier check · v" + o.revision + " · " + o.sample + " · " + o.evidence);
    for (const o of spec.earlierChecks ?? [])
      if (o.id === id) lines.push("Superseded · v" + o.revision + " · " + o.sample + " · " + o.evidence);
  }
  if (!changes.length) return lines;
  if (!id) {
    const all = changes.flatMap((c) => c.direct);
    lines.push(
      "Requirement changes · " +
        new Set(all.filter((d) => d.from && d.to && d.from !== d.to).map((d) => d.id)).size +
        " revised · " +
        all.filter((d) => !d.from).length +
        " added · " +
        all.filter((d) => !d.to).length +
        " retired",
    );
  }
  for (const c of changes) {
    if (id && !c.effective[id] && !c.direct.some((d) => d.id === id)) continue;
    lines.push(changeSummary(c), c.source, ...c.decisions);
    if (c.verified) lines.push("Final review completed against current requirements.");
    if (c.steps.length && c.plan === state?.approved && !c.verified) {
      const remaining = c.steps.filter((s) => !state?.evidence?.[s.step - 1]).length;
      lines.push(
        "Affected steps · " +
          c.steps.length +
          " · " +
          (c.steps.length - remaining) +
          " rechecked · " +
          remaining +
          " remaining",
      );
    }
    if (id) for (const d of c.direct) lines.push(d.id + " · " + d.reason + " [" + d.source + "] " + d.quote);
    if (c.checks.length) {
      const counts = new Map<string, number>();
      for (const check of c.checks) counts.set(check.status, (counts.get(check.status) ?? 0) + 1);
      lines.push("Evidence when changed · " + [...counts].map(([label, n]) => label + " " + n).join(" · "));
    }
    if (id && c.effective[id]) lines.push("Effective revision " + c.effective[id]);
    if (c.indirect.length) lines.push("Linked · " + c.indirect.join(", "));
    if (c.possible.length) lines.push("Check possible impact · " + c.possible.join(", "));
    for (const s of c.steps) {
      const current = c.plan === state?.approved;
      lines.push(
        "Step " +
          s.step +
          " · " +
          s.title +
          " · " +
          (c.verified
            ? "Verified"
            : !current
              ? "Earlier plan"
              : state?.evidence?.[s.step - 1]
                ? "Rechecked"
                : "Needs review"),
      );
      if (id) lines.push(...s.files, ...(s.evidence ? ["Earlier result · " + s.action + " · " + s.evidence] : []));
    }
    if (id)
      for (const x of c.checks.filter((x) => x.id === id))
        lines.push("At revision · " + x.status + " · " + x.sample + " " + (x.reason ?? ""));
  }
  return lines;
}
export function changeGuide(goal: Goal) {
  const changes = goal.specification?.changes;
  if (!changes?.length) return "";
  const pending = changes.filter((c) => !c.verified && c.plan === goal.autonomous?.approved);
  return [
    "Apply the latest authorized requirement versions over older step wording. Inspect affected work first. Keep compatible results, avoid repeating external actions, recheck changed expectations and dependent cases. Verify the final result against current rules. Record actual observations for each changed executable rule. If a change to the work invalidates a reused sample, measure it again using the same sample name. File links are hints only. Confirm them and look for missing dependencies.",
    ...pending.map((c) =>
      [
        changeSummary(c),
        ...c.decisions,
        ...c.steps.map(
          (s) => "Step " + s.step + " · " + s.files.join(", ") + " · prior result (historical only) " + s.evidence,
        ),
      ].join("\n"),
    ),
  ].join("\n");
}
