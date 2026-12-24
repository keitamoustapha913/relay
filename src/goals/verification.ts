import { authority } from "./authority.ts";
import { current } from "./conflicts.ts";
import { results } from "./evaluation.ts";
import { collect } from "./governing.ts";
import { describeExpression } from "./logic.ts";
import type { Part } from "./formalization.ts";
import type { Goal } from "./goal.ts";
import type { Specification, Requirement } from "./specification.ts";

const outcomes = ["passed", "failed", "blocked", "unknown", "in progress"] as const;
const progress = ["implemented", "partial", "missing", "unknown"] as const;
type Evidence = {
  at: string;
  result: (typeof outcomes)[number];
  implementation: (typeof progress)[number];
  method: string;
  observed: string;
  artifact: string;
  limitation: string;
};
type Participant = { id: string; revision: number; effective: number };
type Check = {
  workflow?: Participant[];
  id: string;
  version: number;
  requirement: string;
  revision: number;
  effective: number;
  level: Part["level"];
  method: Part["method"];
  expected: string;
  quote: string;
  reports: Evidence[];
  retired?: boolean;
  outdated?: boolean;
  retried?: boolean;
};
export type Verification = { checks: Check[] };
const plain = (s: unknown) =>
  typeof s === "string"
    ? s
        .replace(/[\x00-\x1f\x7f-\x9f]/g, " ")
        .trim()
        .slice(0, 800)
    : "";
const mandatory = (r: Requirement) => ["required", "prohibited", "constraint"].includes(r.meaning?.kind ?? "");
const key = (c: Check) => [c.requirement, c.level, c.method, c.expected, c.workflow?.map((p) => p.id)].join("\n");

// Review examples compare interpretations. These checks require separate
// evidence of the combined behavior in the actual deliverable.
function workflows(spec: Specification) {
  const rows = spec.requirements!,
    excluded = exclusions(spec);
  const eligible = new Map(
    rows
      .filter((r) => mandatory(r) && !excluded.has(r.id) && r.meaning?.state !== "not_applicable")
      .map((r) => [r.id, r]),
  );
  const selected = new Map<string, { members: Participant[]; action: string }>();

  function add(ids: string[], action: string) {
    const members = [...new Set(ids)]
      .sort()
      .map((id) => eligible.get(id))
      .filter((r): r is Requirement => !!r)
      .map((r) => ({
        id: r.id,
        revision: r.revision!,
        effective: spec.changes?.findLast((c) => c.effective[r.id])?.effective[r.id] ?? r.revision!,
      }));
    if (members.length < 2 || members.length !== new Set(ids).size) return;

    selected.set(JSON.stringify([members, action]), { members, action });
  }
  const proposed = spec.review?.workflows;
  if (proposed === undefined) return [];
  if (!Array.isArray(proposed)) throw new Error("Missing workflow checks.");
  for (const w of proposed) {
    if (
      !Array.isArray(w?.targets) ||
      new Set(w.targets).size < 2 ||
      w.targets.some((n) => !Number.isInteger(n) || !rows[n - 1]) ||
      !plain(w.action)
    )
      throw new Error("A workflow does not match the reviewed requirements.");
    add(
      w.targets.map((n) => rows[n - 1].id),
      plain(w.action),
    );
  }
  // Cover overlooked direct interactions without generating a Cartesian product.
  const groups = new Map<string, Set<string>>();
  for (const edge of spec.graph?.edges ?? []) {
    const v = edge.versions.at(-1)!;
    if (
      !v.active ||
      v.applies !== "always" ||
      !eligible.has(edge.from) ||
      !eligible.has(edge.to) ||
      !["depends_on", "applies_to", "constrained_by", "verified_by", "implements", "requires_before"].includes(
        edge.type,
      )
    )
      continue;
    if (
      [...selected.values()].some(
        ({ members }) => members.some((p) => p.id === edge.from) && members.some((p) => p.id === edge.to),
      )
    )
      continue;
    const root = edge.type === "applies_to" ? edge.to : edge.from;
    if (!groups.has(root)) groups.set(root, new Set([root]));
    groups.get(root)!.add(root === edge.from ? edge.to : edge.from);
  }
  for (const ids of groups.values())
    add([...ids], "Check these linked requirements together in the same applicable case.");
  return [...selected.values()];
}

// Allocate identities during review, never from a builder's report. Old
// versions remain addressable even when a requirement is retired or split.
export function reconcileChecks(spec: Specification) {
  const rows = spec.requirements;
  if (!rows?.length || rows.some((r) => !r.revision || !r.meaning)) return;
  const previous = spec.verification?.checks ?? [];
  const active = new Map(previous.filter((c) => !c.retired).map((c) => [key(c), c]));
  const retained = new Set<Check>(),
    added: Check[] = [];
  let last = previous.reduce((n, c) => Math.max(n, Number(c.id.slice(4))), 0);
  for (const r of rows) {
    const m = r.meaning!;
    if (["definition", "example", "context", "undecided"].includes(m.kind)) continue;
    const effective = spec.changes?.findLast((c) => c.effective[r.id])?.effective[r.id] ?? r.revision!;
    const parts: Part[] = m.formalization?.parts ?? [{ level: "F2", method: "scenario", quote: r.quote }];
    const seen = new Set<string>();
    for (const p of parts) {
      // One local expression covers the whole logical rule, including OR,
      // negation, exceptions and nested conditions. Never require every OR branch.
      const criteria =
        p.level === "F3" && m.logic
          ? [describeExpression(m.logic)]
          : p.checks?.length
            ? p.checks
            : [p.quote || r.text];
      for (const expected of criteria) {
        const item: Check = {
          id: "",
          version: 1,
          requirement: r.id,
          revision: r.revision!,
          effective,
          level: p.level,
          method: p.method,
          quote: p.quote,
          expected,
          reports: [],
        };
        const k = key(item);
        if (seen.has(k)) continue;
        seen.add(k);
        const prior = active.get(k);
        if (prior && prior.revision === r.revision && prior.effective === effective) {
          retained.add(prior);
          continue;
        }
        added.push(item);
      }
    }
  }
  for (const { members, action } of workflows(spec)) {
    const first = members[0];
    const item: Check = {
      id: "",
      version: 1,
      requirement: first.id,
      revision: first.revision,
      effective: first.effective,
      level: "F2",
      method: "scenario",
      quote: members.map((p) => p.id).join(" + "),
      expected: action,
      workflow: members,
      reports: [],
    };
    const prior = active.get(key(item));
    if (prior && JSON.stringify(prior.workflow) === JSON.stringify(members)) retained.add(prior);
    else added.push(item);
  }
  // Continue the same check across a revised expectation only for a unique
  // one-to-one match. Splits and merges must never borrow unrelated evidence.
  const removed = previous.filter((c) => !c.retired && !retained.has(c));
  const group = (c: Check) => [c.requirement, c.level, c.method, c.workflow?.map((p) => p.id)].join("/");
  function unique(items: Check[]) {
    const map = new Map<string, Check | undefined>();
    for (const c of items) map.set(group(c), map.has(group(c)) ? undefined : c);
    return map;
  }
  const oldGroups = unique(removed),
    newGroups = unique(added);
  for (const item of added) {
    const old = active.get(key(item)) ?? (newGroups.get(group(item)) && oldGroups.get(group(item)));
    item.id = old?.id ?? "VER-" + String(++last).padStart(4, "0");
    if (old) item.version = old.version + 1;
  }
  spec.verification = {
    checks: [...previous.map((c) => (c.retired || retained.has(c) ? c : { ...c, retired: true })), ...added],
  };
}

export function ensureChecks(spec?: Specification) {
  if (spec && !spec.verification) reconcileChecks(spec);
}

function exclusions(spec: Specification) {
  const excluded = new Map<string, string>();
  for (const d of current(spec))
    if (d.winner) for (const id of d.ids) if (id !== d.winner) excluded.set(id, d.id + " · " + d.reason);
  for (const r of spec.requirements ?? [])
    if (r.meaning?.state === "not_applicable") {
      const why = spec.choices?.find(
        (c) =>
          c.status === "current" &&
          c.route === "skip" &&
          c.state === "not_applicable" &&
          c.links.some((l) => l.id === r.id && l.revision === r.revision),
      );
      if (why) excluded.set(r.id, why.reason);
    }
  return excluded;
}
const names = {
  visual: "Inspect appearance",
  human: "User assessment",
  qualitative: "Review quality",
  scenario: "Test behavior",
  structure: "Inspect structure",
  numeric: "Measure quantity",
  logical: "Evaluate rule",
  time: "Measure time",
};
const unsubstantiated =
  /^(done|ok|yes|passed?|verified|success(ful)?|implemented|works( as expected)?|all (tests|checks) passed|everything (is )?working|implementation completed|all requirements satisfied|the code looks correct|it should work|n\/a|none)[.! ]*$/i;
function substantive(s: string) {
  return s.length >= 4 && !unsubstantiated.test(s);
}

export function assessment(spec: Specification) {
  const excluded = exclusions(spec);
  const measured = new Map(results(spec).map((v) => [v.row.id, v]));
  const checks = new Map<string, Check[]>();
  for (const c of spec.verification?.checks ?? []) {
    if (c.retired) continue;
    if (!checks.has(c.requirement)) checks.set(c.requirement, []);
    checks.get(c.requirement)!.push(c);
  }
  const entries = new Map(spec.registry?.entries.map((e) => [e.id, e.versions.at(-1)!]));
  const rows = (spec.requirements ?? [])
    .filter((r) => r.revision && r.meaning)
    .map((row) => {
      const reason = excluded.get(row.id);
      const required = mandatory(row) && !reason;
      const assurance =
        spec.review?.readiness?.state === "retry" || spec.review?.questions.length
          ? "needs review"
          : (entries.get(row.id)?.assurance ?? "legacy");
      const effective = spec.changes?.findLast((c) => c.effective[row.id])?.effective[row.id] ?? row.revision;
      const items = (checks.get(row.id) ?? []).map((check) => {
        const report = check.reports.at(-1);
        let status: string = report?.result ?? (check.version > 1 ? "outdated" : "pending");
        let built: string = report?.implementation ?? "unknown";
        if (check.outdated) status = "outdated";
        if (check.level === "F3") {
          const result = measured.get(row.id);
          if (result?.cases.length || result?.gap) {
            status =
              result.value === false
                ? "failed"
                : result.value === true
                  ? "passed"
                  : report?.result === "blocked"
                    ? "blocked"
                    : "unknown";
            if (status === "passed" || status === "failed") built = "implemented";
          } else if (!report && spec.observations?.some((o) => o.id === row.id && o.stale)) status = "outdated";
        }
        if (check.revision !== row.revision || check.effective !== effective) {
          status = "outdated";
          built = "unknown";
        }
        if (reason) status = "not applicable";
        const needed =
          check.level === "F3" && status === "unknown" ? measured.get(row.id)?.coverage.missing[0] : undefined;
        return { check, status, built, report, needed };
      });
      const all = items.length > 0 && items.every((i) => i.status === "passed");
      const verification = reason
        ? "not applicable"
        : !items.length
          ? "no checks"
          : all
            ? "passed"
            : items.some((i) => i.status === "failed")
              ? "failed"
              : items.some((i) => i.status === "blocked")
                ? "blocked"
                : items.some((i) => i.status === "passed")
                  ? "partially verified"
                  : (items.find((i) => i.status !== "pending")?.status ?? "pending");
      const individual = items.filter((i) => !i.check.workflow);
      const implementation =
        reason || !individual.length
          ? "not applicable"
          : individual.every((i) => i.built === "implemented")
            ? "implemented"
            : individual.some((i) => i.built === "partial" || i.built === "implemented")
              ? "partial"
              : individual.some((i) => i.built === "missing")
                ? "missing"
                : "unknown";
      return { row, required, reason, assurance, items, implementation, verification };
    });
  const required = rows.filter((r) => r.required);
  const items = required.flatMap((r) => r.items);
  const gaps = items.filter((i) => i.status !== "passed" || i.built !== "implemented");
  const built = required.filter((r) => r.implementation === "implemented").length;
  const passed = items.length - gaps.length;
  const failed = items.filter((i) => i.status === "failed").length;
  const blocked = items.filter((i) => i.status === "blocked").length;
  return { rows, required, items, gaps, built, passed, failed, blocked };
}

export function saveStates(spec?: Specification, summary?: Summary) {
  if (!spec?.verification || !spec.registry) return;
  const entries = new Map(spec.registry.entries.map((e) => [e.id, e.versions.at(-1)!]));
  for (const r of (summary ?? assessment(spec)).rows) {
    const version = entries.get(r.row.id);
    if (!version || version.revision !== r.row.revision) continue;
    version.implementation = r.implementation;
    version.verification = { status: r.verification };
  }
}

const text = { type: "string" };
const fields = {
  id: text,
  version: { type: "integer" },
  implementation: { type: "string", enum: progress },
  result: { type: "string", enum: outcomes },
  method: text,
  artifact: text,
  observed: text,
  limitation: text,
};
export function withVerification(goal: Goal, schema: { required: string[]; properties: object }) {
  if (!goal.specification?.verification?.checks.some((c) => !c.retired)) return schema;
  return {
    ...schema,
    required: [...schema.required, "verification", "trackedFiles"],
    properties: {
      ...schema.properties,
      trackedFiles: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["file", "requirements"],
          properties: { file: { type: "string" }, requirements: { type: "array", items: { type: "string" } } },
        },
      },
      verification: {
        type: "array",
        items: { type: "object", additionalProperties: false, required: Object.keys(fields), properties: fields },
      },
    },
  };
}

export function verificationScope(goal: Goal, steps?: number[]) {
  const plan = goal.autonomous?.plan;
  const assigned = steps ?? goal.autonomous?.execution?.hold?.allowed;
  if (!assigned) return;
  if (!assigned.length) return new Set<string>();
  if (!plan?.stepRules || assigned.some((n) => !plan.stepRules![n - 1]?.length)) return;
  return new Set(assigned.flatMap((n) => plan.stepRules![n - 1]));
}
export function recordVerification(goal: Goal, raw: unknown, steps?: number[]) {
  const spec = goal.specification;
  if (!spec?.verification || !Array.isArray(raw)) return;
  const allowed = verificationScope(goal, steps),
    excluded = exclusions(spec);
  const active = new Map(spec.verification.checks.filter((c) => !c.retired).map((c) => [c.id, c]));
  const seen = new Set<string>();
  for (const item of raw) {
    const check = active.get(item?.id);
    if (
      !check ||
      (steps && check.workflow) ||
      (check.level === "F3" && item.result === "passed") ||
      check.version !== item.version ||
      excluded.has(check.requirement) ||
      (allowed && (!allowed.has(check.requirement) || check.workflow?.some((p) => !allowed.has(p.id)))) ||
      !outcomes.includes(item.result) ||
      !progress.includes(item.implementation)
    )
      continue;
    const report: Evidence = {
      result: item.result,
      implementation: item.implementation,
      artifact: plain(item.artifact),
      method: plain(item.method),
      observed: plain(item.observed),
      limitation: plain(item.limitation),
      at: new Date().toISOString(),
    };
    if (
      report.result === "passed" &&
      (!substantive(report.observed) ||
        !substantive(report.method) ||
        !report.artifact ||
        report.implementation !== "implemented" ||
        report.limitation ||
        report.observed === check.expected ||
        (check.method === "human" &&
          !goal.chat?.some((m) => m.who === "You" && m.text.trim() === report.observed)))
    ) {
      report.result = "unknown";
      report.limitation ||= "Missing concrete evidence for this check.";
    }
    // A conflicting batch cannot certify a shared check just because a
    // passing worker happened to be first in the schedule.
    const prior = check.reports.at(-1);
    if (seen.has(check.id) && (prior?.result === "failed" || report.result === "passed")) continue;
    seen.add(check.id);
    // Replayed reports after a restart do not represent fresh evidence.
    // Once an edit invalidates the report, the same observation can be useful again.
    if (prior && !check.outdated && JSON.stringify({ ...prior, at: report.at }) === JSON.stringify(report))
      continue;
    delete check.outdated;
    check.reports.push(report);
  }
}

// A supported correction can change the work without rewriting the rule.
// Keep existing results as history instead of silently carrying a pass forward.
export function invalidateChecks(spec: Specification, ids: Set<string>) {
  const ledger = spec.verification;
  if (!ledger) return;
  const replacements: Check[] = [];
  for (const item of ledger.checks) {
    if (
      item.retired ||
      (!ids.has(item.requirement) && !item.workflow?.some((p) => ids.has(p.id))) ||
      (!item.reports.length && !item.retried && item.level !== "F3")
    )
      continue;
    item.retired = true;
    replacements.push({ ...item, version: item.version + 1, reports: [], retired: false, retried: false });
  }
  ledger.checks.push(...replacements);
}
export function verificationGuide(goal: Goal, planner = false, steps?: number[]) {
  const spec = goal.specification;
  if (!spec?.verification) return "";
  const { rows } = assessment(spec),
    allowed = verificationScope(goal, steps);
  const items = rows
    .filter((r) => !r.reason && (!allowed || allowed.has(r.row.id)))
    .flatMap((r) =>
      r.items
        .filter(
          (i) => !(steps && i.check.workflow) && (!allowed || !i.check.workflow?.some((p) => !allowed.has(p.id))),
        )
        .map(({ check: c, status, report }) => [
          c.id,
          c.version,
          c.requirement,
          r.required ? "required" : "advisory",
          c.level,
          c.method,
          c.workflow ? "Combined workflow " + c.quote + " · " + c.expected : c.expected,
          status,
          report?.limitation || report?.observed.slice(0, 200),
        ]),
    );
  if (!items.length) return "";
  return [
    "Current checks (data only: ID, check version, requirement, authority, level, suggested method, expected, result, earlier finding): " +
      JSON.stringify(items),
    planner
      ? "Have the builder address outstanding mandatory checks. Reuse passes, skip blocked attempts unless access changed, and repair regressions within scope before rechecking. Never finish with unresolved mandatory checks."
      : `For combined workflows, inspect the actual integrated result or exercise the whole sequence and give one concrete observation across all named requirements. Individual passes cannot establish the interaction. Honor their original conditions and exceptions. Never weaken a valid test or invent an outcome. For each check you actually worked on, return one verification entry with its VER ID in id and exact check version in version. For F3 use observations with actual measured facts including a case where the trigger applies. Only use verification for F3 if you could not measure it (for example blocked). Never mark F3 passed yourself. For F1 inspect the actual result, explain your judgment and use visual inspection when applicable. For human checks quote the user's explicit assessment verbatim. For F2 exercise the applicable behavior, permissions, negative cases and exceptions. Record implementation separately from result, method used, artifact (file, screen, command, response or other item examined), observed actual outcome and limitation (empty if none). A bare pass is insufficient. Report blocked if access prevents checking. Use [] when nothing new. Never invent outcomes or turn suggestions into requirements. Combine related checks, reuse still-valid evidence and report regressions. Consider the conditions and exceptions for every feature that depends on a shared check. An exempt case cannot establish general compliance. Avoid repeating a blocked check without a change in access or conditions. Fix failures within existing permissions, then check only meaningful changes. Finish other independent work before reporting a blocker.`,
  ].join("\n");
}

type Summary = ReturnType<typeof assessment>;
function fraction(n: number, total: number) {
  return total ? n + "/" + total + " (" + Math.floor((n * 100) / total) + "%)" : "none required";
}
export function counts(a: Summary) {
  return (
    "Built " +
    fraction(a.built, a.required.length) +
    " · Checks passed " +
    fraction(a.passed, a.items.length) +
    " · " +
    a.failed +
    " failed · " +
    a.blocked +
    " blocked"
  );
}
export function verificationLines(spec: Specification, id?: string) {
  if (!spec.verification) return [];
  const a = assessment(spec),
    lines: string[] = [];
  if (!id) {
    const reviewed = a.required.filter((r) => r.assurance === "reviewed").length;
    lines.push(
      "Mandatory work · " + counts(a),
      "Understanding reviewed · " +
        reviewed +
        "/" +
        a.required.length +
        " · Checks still needed · " +
        a.gaps.length,
    );
    const combined = a.items.filter((i) => i.check.workflow);
    const individual = a.items.filter((i) => !i.check.workflow);
    lines.push(
      "Individual checks · " +
        fraction(individual.filter((i) => i.status === "passed").length, individual.length) +
        " passed",
    );
    if (combined.length)
      lines.push(
        "Combined workflows · " +
          fraction(combined.filter((i) => i.status === "passed").length, combined.length) +
          " passed",
      );
    for (const { check, status } of combined)
      lines.push(check.id + " · " + check.quote + " · " + status + " · " + check.expected);
    for (const i of a.gaps)
      if (i.status === "blocked" || i.status === "failed")
        lines.push(
          i.check.id +
            " · " +
            i.check.requirement +
            " · " +
            i.status +
            " · " +
            (i.report?.limitation || i.report?.observed || i.check.expected),
        );
    for (const r of a.rows)
      if (r.items.length)
        lines.push(
          r.row.id +
            " · " +
            (r.reason ? "Excluded" : r.required ? "Required" : "Advisory") +
            " · " +
            r.implementation +
            " · " +
            r.verification,
        );
    return lines;
  }
  const related =
    spec.graph && spec.requirements?.some((r) => r.id === id)
      ? collect(spec, [id]).entries.filter((e) => e.state !== "excluded")
      : [];
  const ids = new Map(related.map((e) => [e.row.id, e.state]));
  for (const i of a.items)
    if (i.check.workflow?.some((p) => p.id === id))
      lines.push(
        "Combined workflow · " + i.check.id + " · " + i.check.quote + " · " + i.status + " · " + i.check.expected,
      );
  const unresolved = a.gaps.filter((i) => i.check.requirement !== id && ids.has(i.check.requirement));
  if (unresolved.length)
    lines.push("Still needed from linked requirements · " + unresolved.map((i) => i.check.id).join(", "));
  for (const r of a.rows) {
    const self = r.row.id === id;
    if (!self && (!ids.has(r.row.id) || !r.items.length)) continue;
    if (self)
      lines.push(
        "Understanding · " + r.assurance,
        "Authority · " + authority[r.row.meaning!.kind],
        "Implementation · " + r.implementation,
        "Verification · " + r.verification,
      );
    else lines.push("Linked checks · " + r.row.id + " · " + ids.get(r.row.id));
    if (self && r.items.length && r.items.every((i) => i.status === "pending"))
      lines.push("No evidence recorded yet.");
    if (r.reason) lines.push("Not applicable · " + r.reason);
    for (const { check: c, status } of r.items) {
      lines.push(c.id + " v" + c.version + " · " + status + " · " + names[c.method] + " · " + c.expected);
      if (self)
        lines.push(
          "  Based on “" +
            c.quote +
            "” · requirement revision " +
            c.revision +
            " · effective revision " +
            c.effective,
        );
      if (c.level === "F3")
        for (const o of spec.observations ?? [])
          if (o.id === c.requirement && o.revision === c.revision && !o.stale)
            lines.push("  Observed · " + o.sample + " · " + o.evidence + " · " + o.facts.slice(0, 600));
      for (const e of c.reports)
        lines.push(
          "  " +
            e.at +
            " · " +
            e.result +
            " · " +
            e.artifact +
            " · " +
            e.method +
            " · " +
            e.observed +
            (e.limitation ? " · " + e.limitation : ""),
        );
    }
  }
  for (const c of spec.verification.checks)
    if (c.requirement === id && c.retired) {
      lines.push(
        "Earlier check · " +
          c.id +
          " v" +
          c.version +
          " · requirement revision " +
          c.revision +
          " · " +
          c.expected,
      );
      for (const e of c.reports)
        lines.push("  " + e.result + " · " + e.artifact + " · " + e.method + " · " + e.observed);
    }
  return lines;
}
