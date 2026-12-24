import { current, waived } from "./conflicts.ts";
import { collect, counts as governingCounts } from "./governing.ts";
import { executable, mixedChecks } from "./formalization.ts";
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
const rules = (spec?: Specification) => {
  if (!spec) return [];
  const displaced = new Set(current(spec).flatMap((d) => (d.winner ? d.ids.filter((id) => id !== d.winner) : [])));
  return spec.requirements?.filter((r) => r.revision && executable(r) && !displaced.has(r.id)) ?? [];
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

export function observationGuide(goal: Goal, planner = false) {
  const spec = goal.specification;
  if (!spec || !rules(spec).length) return "";
  const prior = results(spec).flatMap(({ row, cases }) =>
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
      : `For rules in the goal, return observations from actual checks only, [] if none. Each has id (R number), revision, sample (short stable case name, reuse to update), evidence (what you checked), facts (JSON object encoded as a string). One independent case per sample. Include facts for all nested exception triggers in the affected rule sample. No secrets, guesses, expected values or hypothetical examples. Use exact field names. Omit unknown fields. Fact: boolean. Quantity: {"value":"10","unit":"MB"}. Collection: {"complete":true,"items":[{"authenticated":true}]} (complete only for all members). Events: integer milliseconds on one timeline. Until: {"heldThrough":1000,"failedAt":null} means continuous truth from time zero up to 1000 ms, optionally supply first failure time. Never claim an unknown check passed.`,
    !planner
      ? "Exact checks (requirement, revision, expression): " +
        JSON.stringify(rules(spec).map((r) => [r.id, r.revision, r.meaning!.logic]))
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

function parseFacts(raw: string) {
  if (typeof raw !== "string" || raw.length > 16384) return;
  try {
    const obj = JSON.parse(raw);
    if (obj && typeof obj === "object" && !Array.isArray(obj)) return obj;
  } catch {}
}
// Do not combine independent examples, or attach a stale result to a new revision.
export function observe(goal: Goal, observations: unknown) {
  const spec = goal.specification;
  if (!spec || !Array.isArray(observations) || !observations.length) return;
  const active = rules(spec);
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

function results(spec: Specification) {
  return rules(spec).map((row) => {
    const cases = (spec.observations ?? [])
      .filter((o) => !o.stale && o.id === row.id && o.revision === row.revision)
      .flatMap((o) => {
        const expression = row.meaning!.logic!;
        const facts = parseFacts(o.facts);
        const evaluateCase = (expr: typeof expression, data: unknown, sample: string) => {
          const tree = evaluate(expr, data);
          const trigger: Truth =
            row.meaning?.scope && expr[0] === "implies" ? (tree.children[0]?.value ?? "unknown") : true;
          const exemption = waived(spec, row.id, data);
          const applies = combine("all_of", [trigger, exemption === "unknown" ? exemption : !exemption]);
          return { ...o, sample, tree, applies, exemption };
        };
        if (
          expression[0] === "forall" &&
          current(spec).some((e) => e.type === "Exception" && e.ids[1] === row.id)
        ) {
          const list = facts?.[expression[1]];
          const items: unknown[] = Array.isArray(list?.items) ? list.items : [];
          const members = items
            .slice(0, 512)
            .map((data, i) => evaluateCase(expression[2], data, o.sample + " #" + (i + 1)));
          if (list?.complete !== true || items.length > 512 || !members.length) {
            const missing = evaluateCase(expression, {}, o.sample + " · membership unverified");
            members.push({ ...missing, applies: "unknown", exemption: "unknown" });
          }
          return members;
        }
        return [evaluateCase(expression, facts, o.sample)];
      });
    // A true implication alone cannot prove that a relevant case was checked.
    const values: Truth[] = cases.flatMap((c) =>
      c.applies === false ? [] : [c.applies === "unknown" ? ("unknown" as const) : c.tree.value],
    );
    const gap = spec.observationGaps?.includes(row.id + "@" + row.revision);
    const value: Truth = values.length ? combine("all_of", gap ? [...values, "unknown"] : values) : "unknown";
    return { row, cases, value, gap };
  });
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
  const all = results(goal.specification);
  const failed = all.filter((r) => r.value === false);
  const pending = all.filter((r) => r.value === "unknown");
  if (goal.note && pending.length && !failed.length) {
    const summary =
      "Local checks remain unknown for " + pending.map((r) => r.row.id).join(", ") + ". See /goal review.";
    goal.note.remaining = summary.slice(0, 800);
  }
  // A prior measurement cannot certify a revised executable rule. Do not
  // force an observation for a case already established as out of scope.
  const missing = pending.filter(
    (r) =>
      goal.specification!.changes?.some((c) => !c.verified && c.effective[r.row.id]) &&
      (r.gap || !r.cases.length || r.cases.some((c) => c.applies !== false)),
  );
  if (!failed.length && goal.autonomous?.evidence?.some((v) => !v)) {
    goal.status = "continue";
    return;
  }
  if (!failed.length && !missing.length) {
    if (
      goal.autonomous?.partial ||
      current(goal.specification).some((d) => d.status === "open" || d.status === "check")
    ) {
      goal.status = "blocked";
      if (goal.note) {
        goal.note.remaining =
          goal.specification.review?.questions.join(" ").slice(0, 800) || "A decision is still needed.";
        goal.note.next = "Use /goal review and /goal resume followed by your answer.";
      }
    } else {
      for (const change of goal.specification.changes ?? []) {
        if (!change.verified) change.verified = true;
      }
    }
    return;
  }
  const reason = !failed.length
    ? "New checks needed for " + missing.map((r) => r.row.id).join(", ") + ". See /goal review."
    : "Reported checks failed for " + failed.map((r) => r.row.id).join(", ") + ". See /goal review.";
  // One targeted recovery per revision, even across a restart. Further
  // attempts without new information would just repeat the same check.
  const unresolved = [...missing, ...failed];
  const retry = goal.autonomous?.approved
    ? (goal.specification.changes?.filter(
        (c) => !c.verified && !c.retried && unresolved.some((r) => c.effective[r.row.id]),
      ) ?? [])
    : [];
  for (const c of retry) c.retried = true;
  goal.status = retry.length ? "continue" : "blocked";
  if (retry.length && goal.autonomous) {
    goal.autonomous.review = true;
    goal.autonomous.recovery =
      reason + " Check only these gaps and record measured observations. Preserve valid results.";
  }
  if (goal.note) {
    goal.note.remaining = reason;
    goal.note.next = failed.length
      ? "Correct the failed cases and check them again."
      : "Check the revised rules and record what you observed.";
  }
  if (goal.pair) {
    goal.pair.ready = false;
    goal.pair.assignment = undefined;
    goal.pair.report = reason;
  }
  if (goal.adaptive && goal.autonomous?.evidence?.length) {
    goal.autonomous.evidence[goal.autonomous.evidence.length - 1] = "";
    goal.adaptive.lastAttempt =
      reason + " Check the existing work and correct failures. Do not repeat external actions.";
  }
}
