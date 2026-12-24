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
targets are one-based FINAL requirement positions, main rule first, then any interacting rules. Give short examples and a plain-language why grounded in the source. Use focus below/equal/above at numerical limits with a concrete decimal value and the original unit spelling in each example, exception for exemptions, alternative for OR choices, combined for interacting rules (at least two targets), behavior otherwise. Check each relevant exception and linked restriction in context. A false trigger does not prohibit the action. Never turn examples or preferences into demands. Combine compatible checks where possible. If a check cannot be made, explain in limitations. These are hypothetical tests, never implementation steps.`;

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

// Check the actual quantity in an example before crediting its boundary label.
// Compare decimal strings exactly, including cutoffs beyond JS integer precision.
export function numericExample(c: Pick<Scenario, "example" | "focus">, t: Term) {
  const parts = (v: string) => v.split(".")[1]?.length ?? 0;
  for (const m of c.example.matchAll(/(?<![\p{L}\d.,+-])-?\d+(?:\.\d+)?(?!\d|[.,]\d)/gu)) {
    const rest = c.example.slice(m.index! + m[0].length).trimStart();
    if (t.unit && (!rest.startsWith(t.unit) || /[\p{L}\d]/u.test(rest[t.unit.length] ?? ""))) continue;
    const scale = Math.max(parts(m[0]), parts(t.value));
    const integer = (s: string) => BigInt(s.replace(".", "") + "0".repeat(scale - parts(s)));
    const delta = integer(m[0]) - integer(t.value);
    if (c.focus === (delta < 0n ? "below" : delta > 0n ? "above" : "equal")) return true;
  }
  return false;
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
    const example = c.example.trim().replace(/\s+/g, " ");
    const aim =
      c.original === "forbidden"
        ? "Check that this violation cannot occur"
        : "Check for an unjustified restriction without requiring optional behavior";
    checks.push({
      ids: targets.map((r) => r.id),
      challenge: { example, focus: c.focus, limits: matches },
      action: "Edge case (" + c.focus + ", " + targets[0].id + ") · " + aim + " · " + example,
    });
  }
  return checks;
}

export function auditScenarios(rows: Row[], cases: Scenario[]) {
  function fail(message: string): never {
    throw new Error("Example review · " + message + " Use /goal resume to retry.");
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
    const normalized = c.example.trim().replace(/\s+/g, " ");
    const prior = seen.get(normalized);
    if (prior && (prior.original !== c.original || prior.draft !== c.draft))
      fail("Contradictory results for the same example.");
    seen.set(normalized, c);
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
