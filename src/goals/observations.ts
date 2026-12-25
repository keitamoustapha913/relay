import { assessment, ensureChecks, saveStates, verificationScope } from "./verification.ts";
import { reviewBlocked } from "./readiness.ts";
import { rules, parseFacts, results } from "./evaluation.ts";
import { current } from "./conflicts.ts";
import { collect, counts as governingCounts } from "./governing.ts";
import { mixedChecks } from "./formalization.ts";
import { combine, describeExpression, evaluate, type Result, type Truth } from "./logic.ts";
import type { Specification, Requirement } from "./specification.ts";
import type { Goal } from "./goal.ts";

export type Observation = {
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
    required: ["id", "revision", "sample", "facts", "evidence"],
    properties: { id: string, revision: { type: "integer" }, sample: string, facts: string, evidence: string },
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
  const prior = results(spec).filter(r => !deferred?.has(r.row.id)).flatMap(({ row, cases }) =>
    cases.map(({ sample, tree, applies }) => [
      row.id,
      sample,
      applies === false ? "Outside scope" : applies === "unknown" ? "Scope unknown" : label(tree.value),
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
    const value = { id, revision, sample, facts, evidence };
    if (index >= 0) {
      const prior = saved[index];
      if (prior.stale || prior.reusedFrom || prior.facts !== facts || prior.evidence !== evidence)
        (spec.earlierChecks ??= []).push(prior);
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
  for (const { row, cases, value } of all) {
    lines.push(row.id + " · Revision " + row.revision + " · " + label(value));
    if (!id) continue;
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
      if (row.meaning?.scope && row.meaning.logic?.[0] === "implies") {
        const trigger = c.tree.children[0];
        lines.push(
          "  Applies to this case · " +
            (trigger?.value === true ? "Yes" : trigger?.value === false ? "No" : "Unknown") +
            " · " +
            describeExpression(row.meaning.logic[1]),
        );
        if (c.sample && spec.graph && "facts" in c && typeof c.facts === "string") {
          const scenario = collect(spec, [row.id], { facts: new Map([[row.id, parseFacts(c.facts)]]) });
          if (scenario.entries.length > 1)
            lines.push("  Linked rules in this case · " + governingCounts(scenario));
        }
        if (trigger?.value !== true) {
          if (trigger?.missing.length) lines.push("  Needed to decide · " + trigger.missing.join(", "));
          continue;
        }
      }
      const tree: string[] = [];
      display(c.tree, "  ", tree);
      lines.push(...tree);
      if (tree.length >= 80) lines.push("  Display limited to 80 lines.");
      if (c.tree.missing.length) lines.push("Still needed · " + c.tree.missing.slice(0, 10).join(", "));
      if (c.tree.unnecessary.length)
        lines.push("Not needed for this result · " + c.tree.unnecessary.slice(0, 10).join(", "));
    }
  }
  return lines;
}
export function checkCompletion(goal: Goal) {
  if (goal.status !== "done") return;
  const run = goal.autonomous?.execution;
  if (run?.hold || run?.finding || run?.change) {
    goal.status = "blocked";
    return;
  }
  if (!goal.specification) return;
  const spec = goal.specification;
  ensureChecks(spec);
  const a = assessment(spec);
  saveStates(spec, a);
  const incomplete = goal.autonomous?.evidence?.some((v) => !v);
  if (
    goal.autonomous?.partial ||
    reviewBlocked(spec.review) ||
    !spec.requirements?.length ||
    spec.requirements.some((r) => !r.revision || !r.meaning || r.meaning.kind === "undecided") ||
    a.required.some((r) => !r.items.length || r.assurance === "needs review") ||
    current(spec).some((d) => d.status === "open" || d.status === "check")
  ) {
    goal.status = "blocked";
    if (goal.note) {
      goal.note.remaining =
        spec.review?.questions.join(" ").slice(0, 800) || "The requirements still need review.";
      goal.note.next = "Use /goal review and /goal resume followed by your answer.";
    }
    return;
  }
  if (incomplete) {
    goal.status = a.failed ? "blocked" : "continue";
    return;
  }
  if (!a.gaps.length) {
    for (const c of spec.changes ?? []) c.verified = true;
    return;
  }
  const reason =
    "Required checks still open · " +
    a.gaps
      .map((i) => i.check.id + " (" + i.check.requirement + ", " + i.status + ")")
      .join(", ")
      .slice(0, 620) +
    ". See /goal review.";
  // Permit one focused recovery for each unresolved check version. Never
  // repeat a blocked operation or reset this budget when resuming a session.
  const retry = a.gaps.filter((i) => i.status !== "blocked" && !i.check.retried && i.check.method !== "human");
  const recover = !!retry.length && !!(goal.autonomous?.approved || goal.note);
  goal.status = recover ? "continue" : "blocked";
  if (recover) {
    for (const i of retry) i.check.retried = true;
    for (const c of spec.changes ?? [])
      if (!c.verified && retry.some((i) => c.effective[i.check.requirement])) c.retried = true;
    if (goal.autonomous) {
      goal.autonomous.review = true;
      goal.autonomous.recovery =
        reason + " Address only these gaps. Preserve valid results and do not repeat external actions.";
    }
  }
  if (goal.note) {
    goal.note.remaining = reason;
    goal.note.next = recover
      ? "Correct the gaps and record actual results."
      : "Review the missing evidence before resuming.";
  }
  if (goal.pair) {
    goal.pair.ready = false;
    goal.pair.assignment = undefined;
    goal.pair.report = reason;
  }
  if (goal.adaptive && goal.autonomous?.evidence?.length) {
    const { plan, evidence } = goal.autonomous;
    // A parallel worker can modify only its own files. Reopen the job
    // owning each gap before running the final integration check.
    if (plan?.schedule?.strategy === "parallel")
      for (const i of retry) {
        const owner = plan.stepRoots?.findIndex((ids) => ids.includes(i.check.requirement)) ?? -1;
        if (owner >= 0) evidence[owner] = "";
      }
    evidence[evidence.length - 1] = "";
    goal.adaptive.lastAttempt =
      reason + " Check the existing work and correct failures. Do not repeat external actions.";
  }
}
