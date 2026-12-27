import { ReviewValidationError } from "./review-error.ts";
import { compare } from "./logic.ts";
import { combinations, type Term } from "./rules.ts";
import type { Specification } from "./specification.ts";

export const verdicts = ["allowed", "forbidden", "unclear"] as const;
export const focuses = ["behavior", "below", "equal", "above", "exception", "alternative", "combined"] as const;
type Verdict = (typeof verdicts)[number];
export type Scenario = {
  targets: number[];
  focus: (typeof focuses)[number];
  example: string;
  original: Verdict;
  draft: Verdict;
  final: Verdict;
  why: string;
};

export const counterexampleGuide = `In review.scenarios try to break the extraction with concrete hypothetical behaviors. For each binding requirement try both directions:
1. Can an implementation satisfy the entire FIRST draft (A) but violate the source? Keep every other rule satisfied and break just the rule under test.
2. Can an implementation comply with the source but be rejected by that draft? Try a valid alternative, exception or boundary.
For each example, independently judge the SAME behavior under the original (including revisions), first draft alone, and corrected final list. "allowed" means consistent with those rules, not authorization for extra work. "forbidden" means inconsistent. Use "unclear" if genuinely uncertain. If a draft omits a prohibition and the behavior meets everything else in it, that draft allows the behavior. Preserve the actual draft verdict even after fixing the final list. Record real discrepancies in findings and correct the requirements and plan before returning. Recheck until final agrees with original. Ask only for essential unresolved decisions.
targets are one-based FINAL requirement positions, main rule first, then any interacting rules. Give short examples and a plain-language why grounded in the source. Use focus below/equal/above at numerical limits with a concrete decimal value and the original unit spelling in each example. Name the measured field next to its value. Do not use a different quantity with the same unit to establish a boundary. Use exception for exemptions, alternative for OR choices, combined for interacting rules (at least two targets), behavior otherwise. Check each relevant exception and linked restriction in context. A false trigger does not prohibit the action. Never turn examples or preferences into demands. Combine compatible checks where possible. If a check cannot be made, explain in limitations. These are hypothetical tests, never implementation steps.`;

type Row = NonNullable<Specification["requirements"]>[number];
const binding = (r: Row) =>
  r.meaning?.state !== "not_applicable" &&
  ["required", "prohibited", "constraint"].includes(r.meaning?.kind ?? "");

const boundaries = ["below", "equal", "above"] as const;
function quantities(row: Row) {
  return (row.meaning?.groups ?? [])
    .flatMap((g) => g.terms)
    .filter((t) => t.operator !== "is" && t.operator !== "is not");
}

// Examples choose a test. They can never establish what was actually tested.
function* quantitiesIn(text: string, unit: string) {
  for (const m of text.matchAll(/(?<![\p{L}\d.,+-])-?\d+(?:\.\d+)?(?!\d|[.,]\d)/gu)) {
    const rest = text.slice(m.index! + m[0].length).trimStart();
    if (unit && (!rest.startsWith(unit) || /[\p{L}\d]/u.test(rest[unit.length] ?? ""))) continue;
    yield {value:m[0], at:m.index!};
  }
}
function matchesBoundary(focus: Scenario["focus"], value: string, threshold: string) {
  const op = focus === "above" ? "gt" : focus === "below" ? "lt" : focus === "equal" ? "eq" : undefined;
  return !!op && /^-?\d+(?:\.\d+)?$/.test(threshold) && compare(op, value, threshold);
}
export function numericExample(c: Pick<Scenario, "example" | "focus">, t: Term) {
  return [...quantitiesIn(c.example, t.unit)].some(({value}) => matchesBoundary(c.focus, value, t.value));
}

// A second quantity in the same unit can accidentally qualify a scenario.
// Flag a clear mismatch before approval, without rewriting the scenario,
// guessing at ambiguous wording, or retiring any existing check on resume.
export function boundaryConflicts(rows: Row[], cases: Scenario[]) {
  const issues = new Set<string>();
  for (const c of cases) {
    const row = rows[c.targets[0] - 1];
    if (!row || !binding(row) || !boundaries.some(b => b === c.focus)) continue;
    for (const term of quantities(row)) {
      const field = term.field.trim().toLowerCase().replace(/[_\s]+/g, " ");
      if (!field) continue;
      const values = [...quantitiesIn(c.example, term.unit)];
      if (values.length < 2 || !values.some(v=>matchesBoundary(c.focus,v.value,term.value))) continue;
      const named = values.filter(({at}) => namesField(c.example, at, field));
      if (named.length !== 1 || matchesBoundary(c.focus,named[0].value,term.value)) continue;
      issues.add(row.id + " · The example labels " + term.field + " as " + named[0].value +
        " but uses a different quantity to claim " + c.focus + " " + term.value + " " + term.unit +
        ". Give a separate example for the named field. Keep the original constraint unchanged.");
    }
  }
  return [...issues];
}

export type Measurement = Pick<Term, "field" | "value" | "unit">;
// Derive the measurement role from the governing rule, never the report.
// Keep the stored challenge unchanged so saved evidence can be reassessed.
export function measurementPlan(c: Pick<Challenge, "focus" | "limits">, meaning?: Pick<NonNullable<Row["meaning"]>, "groups" | "kind">) {
  const groups = meaning?.groups ?? [];
  const triggers = groups.filter(g => g.role === "when").flatMap(g => g.terms);
  const same = (a: Term, b: Term) => a.field === b.field && a.unit === b.unit &&
    a.operator === b.operator && a.value === b.value;
  // A saturation operation has two distinct observations. Do not infer it
  // from an arbitrary maximum (e.g. latency) or from an input condition.
  const [group] = groups;
  const [limit] = c.limits;
  if (meaning && (meaning.kind === "required" || meaning.kind === "constraint") &&
      groups.length === 1 && group.role === "outcome" && group.join === "all" &&
      group.terms.length === 1 && c.limits.length === 1 && same(limit, group.terms[0]) &&
      limit.field.length <= 786 &&
      ((limit.operator === "<=" && c.focus === "above" && /^\s*(?:cap|clamp)\b/i.test(group.quote)) ||
       (limit.operator === ">=" && c.focus === "below" && /^\s*(?:set (?:a |the )?floor\b|clamp\b)/i.test(group.quote)))) {
    return [
      {...limit, field: "before limit: " + limit.field, stage: "before",
        instruction: "Measure the actual pre-limit value on the requested side. Show field = value and unit in attempt."},
      {...limit, stage: "after", measure: "Measure the actual output equal to the bound. Show the result as field = value and unit in observed. Use the same run for both measurements."},
    ];
  }
  const applies = meaning?.kind === "required" && triggers.length > 0 &&
    groups.every(g => g.role !== "unless" && g.join === "all") &&
    triggers.every(t => {
      if (t.operator === "is" || t.operator === "is not") return true;
      if (!c.limits.some(l => same(l,t))) return false;
      // Do not impose an outcome on the inactive side of a condition.
      if (c.focus === "below") return ["<","<=","!="].includes(t.operator);
      if (c.focus === "above") return [">",">=","!="].includes(t.operator);
      return c.focus === "equal" && ["<=",">=","="].includes(t.operator);
    });
  return c.limits.map(t => {
    const fixed = applies && t.operator === "=" &&
      !triggers.some(x => x.field === t.field) &&
      groups.some(g => g.role === "outcome" && g.terms.some(x => same(x,t)));
    return fixed ? {...t, measure: "actual output must equal this value in an applicable case; write field = actual value and unit in observed, omit expected numbers"} : t;
  });
}

function namesField(text: string, at: number, field: string) {
    const prefix = text.slice(0,at).trimEnd().toLowerCase().replace(/[_\s]+/g," ")
      .replace(/(?: *(?:=|:)| (?:is|was|of|set to))$/, "").trimEnd();
    return field && prefix.endsWith(field) && !/[\p{L}\p{N}]/u.test(prefix.at(-field.length - 1) ?? "");
}

// A second quantity (including an expected value) cannot rescue a conflicting
// result. For mixed observations require an unambiguous field assignment.
function supportsResult(text: string, t: Term, value: string) {
  const values = [...quantitiesIn(text, t.unit)];
  const field = t.field.trim().toLowerCase().replace(/[_\s]+/g, " ");
  const named = values.filter(({at}) => namesField(text, at, field));
  if ("stage" in t && !named.length) return false;
  const selected = named.length ? named : values;
  return selected.length > 0 && selected.every(n => {
    const clause = text.slice(0, n.at).split(/[,;\n]/).at(-1)!;
    if ("stage" in t && t.stage === "after" && /before limit:/i.test(clause)) return false;
    return !/\b(?:expected|planned|target|instead of|should be)\b/i.test(clause) &&
      compare("eq", n.value, value);
  });
}

export function measurementGap({ focus, limits }: Challenge, inputs: Measurement[] | undefined, attempt: string,
  meaning?: Parameters<typeof measurementPlan>[1], observed = "") {
  const plan = measurementPlan({focus, limits}, meaning);
  const fields = new Map(plan.map((t) => [JSON.stringify([t.field, t.unit]), t]));
  if (!fields.size) return;
  if (!Array.isArray(inputs) || inputs.length !== fields.size)
    return "Record one actual measurement per tested field with the original unit.";
  for (const t of plan) {
    const output = "measure" in t && !!t.measure;
    const hits = inputs.filter((m) => m?.field === t.field && m.unit === t.unit);
    const value = hits[0]?.value;
    if (
      hits.length !== 1 ||
      typeof value !== "string" ||
      value.length > 800 ||
      !/^-?\d+(?:\.\d+)?$/.test(value) ||
      !matchesBoundary(output ? "equal" : focus, value, t.value)
    )
      return (
        "Record the actual " +
        t.field +
        " value " +
        (output ? "output equal to" : focus) +
        " " +
        t.value +
        " " +
        t.unit +
        " using the original unit."
      );
    if ("stage" in t && t.stage === "before" && !supportsResult(attempt, t, value))
      return "Show the actual pre-limit value and unit in the attempt.";
    if (output && !supportsResult(observed, t, value))
      return "Show the actual " + t.field + " result and unit in the observation.";
  }
  // Prose can expose a conflict, never supply a missing measurement.
  const tested = plan.filter(t => !("measure" in t));
  for (const unit of new Set(tested.map((t) => t.unit))) {
    for (const {value:n} of quantitiesIn(attempt, unit)) {
      if (!inputs.some((m) => m.unit === unit && tested.some(t => t.field === m.field && t.unit === unit) && compare("eq", n, m.value)))
        return "The attempt and measurements disagree. Report only the inputs actually tested.";
    }
  }
}

function classifyExample(c: Scenario, targets: Row[]) {
  const main = targets[0];
  const numeric = quantities(main);
  const matches = numeric.filter((t) => numericExample(c, t));
  const mislabeled = numeric.length > 0 && boundaries.some((b) => b === c.focus) && !matches.length;
  const uncertain =
    mislabeled ||
    c.original === "unclear" ||
    c.draft === "unclear" ||
    targets.some((t) => t.match === "unchecked");
  return { matches, uncertain, mislabeled };
}

// Examples are data for choosing tests, never proof, user instructions or
// permission to perform the hypothetical action.
export type Challenge = { example: string; focus: Scenario["focus"]; limits: Term[] };
// Workflow membership is sorted for stable identity. The generated action
// retains the original primary rule even when its ID sorts last.
function edgePrefix(focus: Scenario["focus"], id: string) {
  return "Edge case (" + focus + ", " + id + ") · ";
}
export function primaryRule(focus: Scenario["focus"], action: string, members: {id:string}[]) {
  return members.find(m => action.startsWith(edgePrefix(focus, m.id)))?.id;
}
export function challengeCases(rows: Row[], cases: Scenario[], eligible: Map<string, Row>) {
  const checks: { ids: string[]; action: string; challenge: Challenge }[] = [];
  for (const c of cases) {
    const targets = c.targets.map((n) => rows[n - 1]);
    if (!targets.length || targets.some((r) => !r || !eligible.has(r.id)) || c.original !== c.final) continue;
    const { matches, uncertain } = classifyExample(c, targets);
    if (uncertain) continue;
    // The usual success case already has its own check.
    if (c.original === "allowed" && c.focus === "behavior" && c.draft === c.original && targets.length === 1)
      continue;
    // Exact whitespace can be the property under test. Escape control
    // characters only for the single-line instruction, never in the record.
    const example = c.example.trim();
    const displayed = /[\x00-\x1f\x7f]/u.test(example) ? "JSON string: " + JSON.stringify(example) : example;
    const aim =
      c.original === "forbidden"
        ? "Check that this violation cannot occur"
        : "Check for an unjustified restriction without requiring optional behavior";
    checks.push({
      ids: targets.map((r) => r.id),
      challenge: { example, focus: c.focus, limits: matches },
      action: edgePrefix(c.focus, targets[0].id) + aim + " · " + displayed,
    });
  }
  return checks;
}

export function auditScenarios(rows: Row[], cases: Scenario[]) {
  function fail(message: string): never {
    throw new ReviewValidationError("Example review · " + message + "");
  }
  if (!Array.isArray(cases)) fail("Missing examples.");
  const seen = new Map<string, Scenario>();
  const checked = new Map<Row, Set<string>>();
  const pairs = new Set<string>();
  const tested = new Map<Term, Set<string>>();
  const key = (a: Row, b: Row) => [a.id, b.id].sort().join("/");
  const lines: string[] = [],
    gaps: string[] = [];
  let loose = 0,
    strict = 0,
    unknown = 0;
  for (const c of cases) {
    if (
      !focuses.includes(c?.focus) ||
      !Array.isArray(c.targets) ||
      !c.targets.length ||
      new Set(c.targets).size !== c.targets.length ||
      c.targets.some((n) => !Number.isInteger(n) || n < 1 || n > rows.length) ||
      (c.focus === "combined" && c.targets.length < 2) ||
      typeof c.example !== "string" ||
      !c.example.trim() ||
      typeof c.why !== "string" ||
      !c.why.trim() ||
      ![c.original, c.draft, c.final].every((v) => verdicts.includes(v))
    )
      fail("Invalid example or requirement link.");
    const targets = c.targets.map((n) => rows[n - 1]);
    const [main, ...others] = targets;
    if (c.original !== c.final) fail(main.id + " still disagrees with the source.");
    const prior = seen.get(c.example.trim());
    if (prior && (prior.original !== c.original || prior.draft !== c.draft))
      fail("Contradictory results for the same example.");
    seen.set(c.example.trim(), c);
    const { matches, uncertain, mislabeled } = classifyExample(c, targets);
    let result = "Same result";
    if (uncertain) {
      unknown++;
      result = mislabeled ? "Check the example value or unit" : "Not confirmed";
    } else {
      for (const term of matches) {
        const marks = tested.get(term) ?? new Set<string>();
        marks.add(c.focus);
        tested.set(term, marks);
      }
      if (c.original !== c.draft) {
        if (c.original === "forbidden") {
          loose++;
          result = "Draft missed a restriction";
        } else {
          strict++;
          result = "Draft was too strict";
        }
      }
      // Satisfying several rules can illustrate them together. Violating one
      // rule says nothing about whether the other rules would catch a violation.
      const covered = c.original === "allowed" ? targets : [main];
      for (const row of covered) {
        const marks = checked.get(row) ?? new Set<string>();
        marks.add(c.original);
        if (row === main) marks.add(c.focus);
        checked.set(row, marks);
      }
      for (const other of others) pairs.add(key(main, other));
    }
    lines.push(
      result + " · " + targets.map((r) => r.id).join(" + ") + " · " + c.example,
      "  Original " + c.original + " · First draft " + c.draft + " · Final " + c.final,
      "  " + c.why,
    );
  }
  const rules = rows.filter(binding);
  let complete = 0,
    both = 0;
  const linked = new Set<string>();
  for (const row of rules) {
    const m = row.meaning!;
    const expected = new Set<string>(["allowed", "forbidden"]);
    if (m.exception) expected.add("exception");
    for (const group of m.groups ?? []) {
      if (group.role === "unless") expected.add("exception");
      if (group.join !== "all") expected.add("alternative");
    }
    const missing = [...expected].filter((k) => !checked.get(row)?.has(k));
    for (const term of quantities(row)) {
      const absent = boundaries.filter((b) => !tested.get(term)?.has(b));
      if (absent.length)
        missing.push(
          absent.join(", ") + " (" + [term.field, term.value, term.unit].filter(Boolean).join(" ") + ")",
        );
    }
    if (!missing.length) complete++;
    if (checked.get(row)?.has("allowed") && checked.get(row)?.has("forbidden")) both++;
    if (missing.length) gaps.push(row.id + " · Missing checks · " + missing.join(", "));
  }
  for (const [base, parts] of combinations(rows)) {
    if (!binding(base)) continue;
    for (const { row, relation } of parts) {
      if (!binding(row) && relation !== "excepts" && relation !== "exception_to") continue;
      linked.add(key(base, row));
      if (!pairs.has(key(base, row))) gaps.push(base.id + " + " + row.id + " · No joint example");
    }
  }
  const summary =
    "Example checks · " +
    cases.length +
    " scenarios · " +
    loose +
    " too loose · " +
    strict +
    " too strict · " +
    unknown +
    " uncertain · " +
    gaps.length +
    " gaps";
  return {
    summary,
    measures: {
      rules: rules.length,
      complete,
      both,
      unknown,
      linked: linked.size,
      joint: [...linked].filter((k) => pairs.has(k)).length,
    },
    details: [summary, ...gaps, ...lines, "These examples check the wording. They do not test working software."],
  };
}
