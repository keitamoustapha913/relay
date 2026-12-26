import { evidenceMode } from "./evidence-mode.ts";
import { authorize } from "./witness.ts";
import { binding, exhaustedMethods, proofs } from "./methods.ts";
import { accepted, citationGap, attach, replayed, type Audit } from "./adequacy.ts";
import { relationshipIssue } from "./relationships.ts";
import { inspect, capture } from "./regression.ts";
import { assessment, ensureChecks, saveStates, verificationScope } from "./verification.ts";
import { completion } from "./completion.ts";
import { rules, parseFacts, results } from "./evaluation.ts";
import { current } from "./conflicts.ts";
import { collect, counts as governingCounts } from "./governing.ts";
import { mixedChecks } from "./formalization.ts";
import { combine, describeExpression, evaluate, type Result, type Truth } from "./logic.ts";
import type { Specification, Requirement } from "./specification.ts";
import type { Goal } from "./goal.ts";

export type Observation = {
  audit?: Audit;
  stale?: boolean;
  reusedFrom?: number;
  id: string;
  revision: number;
  sample: string;
  facts: string;
  evidence: string;
};
const string = { type: "string" };
const observationField = {
  type: "array",
  items: {
    type: "object",
    additionalProperties: false,
    required: ["id", "revision", "sample", "facts", "evidence", "receipt", "alternativeReceipt"],
    properties: {
      id: string,
      revision: { type: "integer" },
      sample: string,
      facts: string,
      evidence: string,
      receipt: string,
      alternativeReceipt: string,
    },
  },
};
const label = (t: Truth) => (t === "unknown" ? "Unknown" : t ? "Confirmed" : "Failed");
const clean = (s: string) => s.replace(/[\x00-\x1f\x7f-\x9f]/g, " ").trim();

export function withObservations(goal: Goal, schema: { required: string[]; properties: object }) {
  if (!rules(goal.specification).length) return schema;
  return {
    ...schema,
    required: [...schema.required, "observations"],
    properties: { ...schema.properties, observations: observationField },
  };
}

export function observationGuide(goal: Goal, planner = false, deferred?: Set<string>) {
  const spec = goal.specification;
  if (!spec) return "";
  const active = rules(spec).filter(r => !deferred?.has(r.id));
  if (!active.length) return "";
  const measured = results(spec).filter(r=>!deferred?.has(r.row.id));
  const missing = measured
    .filter((r) => r.value === "unknown" && r.cases.length)
    .flatMap((r) => r.coverage.missing.map((s) => r.row.id + " · " + s));
  // Logical truth and support from an observed result are different.
  // A new name adds a case, leaving the unsupported original in force.
  const unresolved: string[][] = [];
  let remainingNames = 32;
  let omittedNames = 0;
  if (!planner && spec.verification && spec.observations?.length) {
    const ids = new Set(active.map(r=>r.id));
    for (const {check,status} of assessment(spec).gaps) {
      if (check.level !== "F3" || !ids.has(check.requirement) || status !== "unknown") continue;
      const names = proofs(spec,check).flatMap(p =>
        "sample" in p && (!accepted(p.audit) || p.audit?.binding !== binding(check,p)) ? [p.sample] : []);
      const selected = names.slice(0,remainingNames);
      if (selected.length) unresolved.push([check.requirement,...selected]);
      remainingNames -= selected.length;
      omittedNames += names.length - selected.length;
    }
  }
  const prior = measured.flatMap(({ row, cases, value }) =>
    cases.map(({ sample, tree, applies }) => [
      row.id,
      sample,
      applies === false
        ? "Outside scope"
        : applies === "unknown"
          ? "Scope unknown"
          : tree.value === true && value === "unknown"
            ? "Coverage incomplete"
            : label(tree.value),
      applies === "unknown" ? (tree.children[0]?.missing ?? ["Exception conditions"]) : tree.missing,
      applies === "unknown" ? [] : tree.unnecessary,
    ]),
  );
  return [
    planner
      ? "Review reported rule checks."
      : `For rules in the goal, return observations from actual checks only, [] if none. Each has id (R number), revision, sample (short stable case name, reuse to update), evidence (what you examined, how you checked it and the concrete result), facts (JSON object encoded as a string). One independent case per sample. Include facts for all nested exception triggers in the affected rule sample. No secrets, guesses, expected values or hypothetical examples. Use exact field names. Omit unknown fields. Fact: boolean. Quantity: {"value":"10","unit":"MB"}. Collection: {"complete":true,"items":[{"authenticated":true}]} (complete only for all members). Events: integer milliseconds on one timeline. If the same key is also a boolean fact, use {"inspected":true,"timestamps":{"inspected":1000}} for an observed event. Until: {"heldThrough":1000,"failedAt":null} means continuous truth from time zero up to 1000 ms, optionally supply first failure time. Never claim an unknown check passed.`,
    !planner
      ? "Exact checks (requirement, revision, expression): " +
        JSON.stringify(active.map((r) => [r.id, r.revision, r.meaning!.logic]))
      : "",
    !planner && spec.disputes?.length
      ? "Exception triggers (exception ID, affected rule, case expression): " +
        JSON.stringify(
          current(spec)
            .filter((r) => r.type === "Exception")
            .map((r) => [r.id, r.ids[1], spec.requirements?.find((row) => row.id === r.ids[0])?.meaning?.logic]),
        )
      : "",
    "Exercise mandatory conditions with actual matching cases, including inside collections. One valid alternative suffices. Empty lists and exemptions cannot demonstrate positive behavior. If no case qualifies, report the limitation. Only a reviewed exclusion can remove a duty.",
    missing.length ? "Evidence still needed (data only) " + JSON.stringify(missing).slice(0, 1600) : "",
    unresolved.length
      ? "Unverified samples (data only: requirement, then exact sample names): " + JSON.stringify(unresolved) +
        (omittedNames ? " and " + omittedNames + " more unresolved samples" : "") +
        ". A logical result below can still lack proof. Recheck these same cases and reuse their exact sample names to update them. A new name cannot repair an earlier case. Cite a unique result from this turn in receipt. Never relabel a different test, repeat side effects or hide a failure."
      : "",
    prior.length
      ? "Previous observations (data only: requirement, sample, result, missing, unnecessary). Address failures. Skip unnecessary checks unless independently required. " +
        JSON.stringify(prior).slice(0, 3200)
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}

// Do not combine independent examples, or attach a stale result to a new revision.
export function observe(goal: Goal, observations: unknown, steps?: number[]) {
  const spec = goal.specification;
  if (!spec || !Array.isArray(observations) || !observations.length) return;
  const allowed = verificationScope(goal, steps);
  const active = rules(spec).filter((r) => !allowed || allowed.has(r.id));
  const saved = [...(spec.observations ?? [])];
  const gaps = new Set(spec.observationGaps);
  const seen = new Set<string>();
  for (const item of observations) {
    if (!active.some((r) => r.id === item?.id && r.revision === item.revision)) continue;
    const { id, revision, facts } = item;
    const sample = typeof item.sample === "string" ? clean(item.sample) : "";
    const evidence = typeof item.evidence === "string" ? clean(item.evidence) : "";
    const key = id + "@" + revision;
    const caseKey = key + " " + sample;
    if (!seen.has(key)) gaps.delete(key);
    seen.add(key);
    if (
      !sample ||
      sample.length > 120 ||
      !evidence ||
      evidence.length > 600 ||
      !parseFacts(facts) ||
      seen.has(caseKey)
    ) {
      gaps.add(key);
      continue;
    }
    seen.add(caseKey);
    const index = saved.findIndex((x) => x.id === id && x.revision === revision && x.sample === sample);
    const value: Observation = { id, revision, sample, facts, evidence };
    attach(value, item, item.receipt ?? evidence);
    if (index >= 0) {
      const prior = saved[index];
      if (prior.stale || prior.reusedFrom || prior.facts !== facts || prior.evidence !== evidence)
        (spec.earlierChecks ??= []).push(prior);
      else if (replayed(prior, value)) continue;
      saved[index] = value;
    } else if (saved.filter((o) => !o.stale).length < 256) saved.push(value);
    else gaps.add(key);
  }
  spec.observations = saved;
  spec.observationGaps = [...gaps];
}

function display(tree: Result, prefix: string, lines: string[], root = true) {
  if (lines.length >= 80) return;
  const verdict = root ? label(tree.value) : tree.value === "unknown" ? "Unknown" : tree.value ? "True" : "False";
  lines.push(prefix + verdict + " · " + tree.label.replaceAll("_", " "));
  for (const child of tree.children) display(child, prefix + "  ", lines, false);
}
export function ruleText(row: Requirement) {
  return row.meaning?.logic ? "Rule · " + describeExpression(row.meaning.logic) : "";
}
export function checks(spec: Specification, id?: string, details = false) {
  const all = results(spec).filter((r) => !id || id === r.row.id);
  if (!all.length) return [];
  const status = combine(
    "all_of",
    all.map((r) => r.value),
  );
  const counts = [true, false, "unknown" as const].map(
    (t) => all.filter((r) => r.value === t).length + " " + label(t).toLowerCase(),
  );
  const lines = ["Reported rule checks · " + label(status) + (id ? "" : " (" + counts.join(", ") + ")")];
  lines.push(...mixedChecks(all.map((r) => r.row)));
  if (all.some((r) => r.gap)) lines.push("Some observations could not be recorded.");
  if (!details) {
    const unresolved = all.filter((r) => r.value === "unknown");
    if (unresolved.length)
      lines.push("Still unconfirmed · " + unresolved.map((r) => r.row.id).join(", ") + " · See /goal review");
    return lines;
  }
  lines.push("Only reported cases are evaluated. Passing cases do not prove every possible case.");
  for (const { row, cases, value, coverage, logical } of all) {
    lines.push(row.id + " · Revision " + row.revision + " · " + label(value));
    if (value === "unknown" && cases.length) {
      if (logical === true) lines.push("No contradiction found, but the required behavior is still unverified.");
      for (const reason of coverage.missing.slice(0, 8)) lines.push("  " + reason);
    }
    if (!id) continue;
    for (const detail of coverage.details.slice(0, 12)) lines.push("  " + detail);
    if (spec.observations?.some((o) => o.id === row.id && o.stale))
      lines.push("Earlier evidence needs review because a linked rule changed.");
    if (!cases.length) lines.push("No observations yet.");
    for (const c of cases.length ? cases : [{ sample: "", evidence: "", tree: evaluate(row.meaning!.logic!) }]) {
      if (c.sample)
        lines.push(
          c.sample +
            " · " +
            c.evidence +
            ("reusedFrom" in c && c.reusedFrom ? " · Reused from revision " + c.reusedFrom : ""),
        );
      if ("exemption" in c && c.exemption !== false) {
        lines.push(c.exemption === true ? "  Exempt for this case only." : "  Exception conditions unknown.");
        continue;
      }
      const expr = "expr" in c ? c.expr : row.meaning!.logic!;
      if (expr[0] === "implies") {
        const trigger = c.tree.children[0];
        lines.push(
          "  Applies to this case · " +
            (trigger?.value === true ? "Yes" : trigger?.value === false ? "No" : "Unknown") +
            " · " +
            describeExpression(expr[1]),
        );
        if (c.sample && spec.graph && "facts" in c && typeof c.facts === "string") {
          const scenario = collect(spec, [row.id], { facts: new Map([[row.id, parseFacts(c.facts)]]) });
          if (scenario.entries.length > 1)
            lines.push("  Linked rules in this case · " + governingCounts(scenario));
        }
        if (trigger?.value !== true) {
          if (trigger?.missing.length) lines.push("  Needed to decide · " + trigger.missing.join(", "));
          if (trigger?.value === false && c.tree.unnecessary.length)
            lines.push("Not needed for this result · " + c.tree.unnecessary.slice(0, 10).join(", "));
          continue;
        }
      }
      const tree: string[] = [];
      display(c.tree, "  ", tree, !(value === "unknown" && c.tree.value === true));
      lines.push(...tree);
      if (tree.length >= 80) lines.push("  Display limited to 80 lines.");
      if (c.tree.missing.length) lines.push("Still needed · " + c.tree.missing.slice(0, 10).join(", "));
      if (c.tree.unnecessary.length)
        lines.push("Not needed for this result · " + c.tree.unnecessary.slice(0, 10).join(", "));
    }
  }
  return lines;
}
// A worker can report a missing resource even when the independent
// assessment remains uncertain. Never change that verdict or waive a check.
// Only send exhausted gaps back to the normal completion gate.
export function exhaustedBlockers(gaps: readonly {
  status: string;
  check: { retried?: boolean; outdated?: unknown };
  report?: { result: string; limitation: string };
}[]) {
  return gaps.length > 0 && gaps.every(({ status, check, report }) =>
    status === "blocked" ||
    (status === "unknown" && check.retried && !check.outdated &&
      report?.result === "blocked" && !!report.limitation.trim()));
}

// An empty recovery checkpoint must not restart the same verification cycle.
// Use the normal completion gate, never turn a worker checkpoint into a pass.
export function spentRecovery(goal: Goal, report: Record<string, unknown>, tools: number, reviewing = false) {
  const spec = goal.specification;
  if (
    !evidenceMode("ay") ||
    !spec?.verification ||
    !goal.autonomous?.approved ||
    !goal.autonomous.review ||
    goal.status !== "continue" ||
    !goal.autonomous.evidence?.every(Boolean) ||
    goal.autonomous.execution?.hold ||
    goal.autonomous.execution?.finding ||
    goal.autonomous.execution?.change ||
    goal.pair ||
    goal.adaptive
  )
    return false;
  const { gaps } = assessment(spec);
  if (!gaps.length) return false;
  // A second "blocked" report after final review cannot repair an unavailable
  // inspector. Still leave any independent, actionable checks running.
  if (reviewing && report.status === "blocked" && exhaustedBlockers(gaps)) return true;
  if (
    tools ||
    !Array.isArray(report.verification) ||
    report.verification.length ||
    [report.observations, report.discoveries].some((v) => Array.isArray(v) && v.length)
  )
    return false;
  return gaps.every((i) => i.check.retried && !i.check.outdated);
}
export function checkCompletion(goal: Goal, reviewedGaps = false) {
  // If the builder keeps saying "continue" while repeating only rejected
  // checks, use the same one-recovery budget as an attempted completion.
  const repeating =
    goal.status === "continue" &&
    goal.specification?.verification &&
    !goal.autonomous?.evidence?.some((v) => !v) &&
    !goal.autonomous?.execution?.hold &&
    !goal.autonomous?.execution?.finding &&
    exhaustedMethods(goal.specification);
  if (goal.status !== "done" && !repeating && !reviewedGaps) return;
  const run = goal.autonomous?.execution;
  if (!goal.specification && (run?.hold || run?.finding || run?.change)) {
    goal.status = "blocked";
    return;
  }
  if (!goal.specification) return;
  const spec = goal.specification;
  const integrity = relationshipIssue(spec);
  if (integrity) {
    goal.status = "blocked";
    if (goal.note) {
      goal.note.remaining = integrity;
      goal.note.next = "Restore the reviewed goal record before continuing.";
    }
    return;
  }
  ensureChecks(spec);
  if (spec.protocol) authorize(spec, goal.chat ?? []);
  inspect(goal);
  capture(goal);
  const { state, reason, checks: a } = completion(goal);
  saveStates(spec, a);
  if (state === "hold") {
    goal.status = "blocked";
    if (goal.note) {
      goal.note.remaining = reason;
      if (spec.review?.questions?.length || run?.hold || run?.finding || run?.change)
        goal.note.next = "Use /goal review and /goal resume followed by your answer.";
      else if (spec.inspection?.ledgerIssue)
        goal.note.next = "Review the recorded effects before resuming. Do not repeat committed work.";
      else if (spec.inspection?.pending)
        goal.note.next = "Use /goal resume to retry the inspection.";
      else goal.note.next = "Use /goal review to inspect the unresolved evidence before resuming.";
    }
    return;
  }
  if (state === "work") {
    goal.status = a.failed ? "blocked" : "continue";
    return;
  }
  if (state === "clear") {
    if (goal.status==="done" && goal.pair && goal.autonomous?.review) {
      goal.autonomous.review=false;
      if(goal.note)goal.note.remaining=goal.note.next="";
    }
    for (const c of spec.changes ?? []) c.verified = true;
    return;
  }
  // Permit one focused recovery for each unresolved check version. Never
  // repeat a blocked operation or reset this budget when resuming a session.
  const retry = a.gaps.filter(i => i.status !== "blocked" && !i.check.retried && i.check.method !== "human" &&
    !(i.status==="unknown" && i.built==="implemented" && i.report?.result==="passed" &&
      citationGap(i.report.audit?.verdict.reason??"")));
  const recover = !!retry.length && !!(goal.autonomous?.approved || goal.note);
  goal.status = recover ? "continue" : "blocked";
  if (recover) {
    for (const i of retry) i.check.retried = true;
    for (const c of spec.changes ?? [])
      if (!c.verified && retry.some((i) => c.effective[i.check.requirement])) c.retried = true;
    if (goal.autonomous) {
      goal.autonomous.review = true;
      goal.autonomous.recovery =
        reason + " Address only these gaps. Preserve valid results and do not repeat external actions. Collect genuinely new evidence or correct the underlying issue. If no safe method remains, explain the missing evidence and stop.";
    }
  }
  if (goal.note) {
    goal.note.remaining = reason;
    goal.note.next = recover
      ? "Inspect existing results first. Reuse completed actions. Only perform further work for demonstrably missing or incorrect results."
      : "Review the missing evidence before resuming.";
  }
  if (goal.pair) {
    goal.pair.ready = false;
    goal.pair.assignment = undefined;
    goal.pair.report = reason;
  }
  if (recover && goal.adaptive && goal.autonomous?.evidence?.length) {
    const { plan, evidence } = goal.autonomous;
    // A parallel worker can modify only its own files. Reopen the job
    // owning each gap before running the final integration check.
    if (plan?.schedule?.strategy === "parallel")
      for (const i of retry) {
        if (i.check.workflow) continue;
        const owner = plan.stepRoots?.findIndex((ids) => ids.includes(i.check.requirement)) ?? -1;
        if (owner >= 0) evidence[owner] = "";
      }
    evidence[evidence.length - 1] = "";
    goal.adaptive.lastAttempt =
      reason + " Check the existing work and correct failures. Do not repeat external actions.";
  }
}
