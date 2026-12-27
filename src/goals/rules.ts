import { ReviewValidationError } from "./review-error.ts";
import { direction, labels as linkLabels } from "./relationships.ts";
import type { Meaning } from "./meaning.ts";
import type { Specification } from "./specification.ts";

export const operators = [">", ">=", "<", "<=", "=", "!=", "is", "is not"] as const;
export const roles = ["when", "unless", "outcome"] as const;
export const joins = ["all", "any", "exactly one"] as const;
type Operator = (typeof operators)[number];
export type Term = { field: string; operator: Operator; value: string; unit: string };
export type Group = { role: (typeof roles)[number]; join: (typeof joins)[number]; quote: string; terms: Term[] };
type Row = NonNullable<Specification["requirements"]>[number];

export const rulesGuide = `In groups, structure explicit triggers (when), exceptions (unless), and required or forbidden values, limits or alternatives (outcome). Use [] for simple actions without rules. Use the same rule for a preference without making it mandatory. Each group.quote must be a verbatim part of this item's quote including the comparison or alternatives. For images without text leave groups empty. A term names the field, operator, value and unit. Use numeric comparisons only for explicit decimal digits. Copy the exact digits as a string and preserve unit spelling, including % and case. For spelled-out or complex quantities keep the original words instead of guessing. For a prohibition express the forbidden case and keep its original comparison. Use "is" or "is not" and an empty unit for categories, status and roles. Use one term per alternative, e.g. CSV or JSON is join any, two terms. Join all means AND, any means inclusive OR, exactly one requires explicit exclusivity. Use all for a single term. All when groups must hold, any matching unless group exempts the rule, all outcome groups apply together. Preserve nested logic in words and flag limitations if this cannot represent it exactly. Do not infer the opposite from a one-way rule. Use consistent field names for the same property across cases. Encode mutually exclusive triggers only where established by the source.
Keep scope and authority when combining rules.`;

const comparisons: [Operator, RegExp][] = [
  [">=", /(?:\bat least|\bno (?:less|fewer) than|\bminimum(?: of)?|>=|≥)\s*$/i],
  ["<=", /(?:\bat most|\bno (?:more|greater) than|\bup to|\bmaximum(?: of)?|<=|≤)\s*$/i],
  [">", /(?:\bexceed(?:s|ing)?|\bmore than|\bgreater than|\blarger than|\bover|\babove|>)\s*$/i],
  ["<", /(?:\bless than|\bfewer than|\bsmaller than|\bunder|\bbelow|<)\s*$/i],
  ["!=", /(?:\bnot equal to|!=|≠)\s*$/i],
  ["=", /(?:\bexactly|\bequal to|=)\s*$/i],
];
const decimal = /^-?\d+(?:\.\d+)?$/;

// Only compare explicit, recognizable expressions. Avoid equating MB with Mb or converting units.
function checkQuantity(t: Term, quote: string, source: string) {
  if (!decimal.test(t.value)) return false;
  const start = source.indexOf(quote);
  const matches = [...source.matchAll(/(?<![\d.])-?\d+(?:\.\d+)?(?!\d|\.\d)/g)].filter(
    (m) => m[0] === t.value && m.index! >= start && m.index! + m[0].length <= start + quote.length,
  );
  return matches.some((m) => {
    const at = m.index!;
    const prefix = source.slice(0, at);
    const suffix = source.slice(at + m[0].length).trimStart();
    if (!t.unit && /^(?:%|(?:[kMGT]?i?[bB]|ms|seconds?|minutes?|hours?|days?|years?|characters?)\b)/i.test(suffix))
      return false;
    if (t.unit && (!suffix.startsWith(t.unit) || /[\p{L}\p{N}]/u.test(suffix[t.unit.length] ?? ""))) return false;
    const comparison = comparisons.find(([, pattern]) => pattern.test(prefix))?.[0];
    return !comparison || comparison === t.operator;
  });
}

export class GroupConflict extends Error {
  reason: string;
  constructor(id: string, reason: string) {
    super(id + " · " + reason + " Review the original wording and use /goal resume.");
    this.reason = reason;
  }
}

export function checkedGroups(groups: Group[], quote: string, id: string) {
  function fail(reason: string): never {
    throw new GroupConflict(id, reason);
  }
  if (!Array.isArray(groups)) fail("Missing structured rules.");
  for (const g of groups) {
    if (
      !roles.includes(g?.role) ||
      !joins.includes(g.join) ||
      typeof g.quote !== "string" ||
      !g.quote.trim() ||
      typeof quote !== "string" ||
      !quote.includes(g.quote) ||
      !Array.isArray(g.terms) ||
      !g.terms.length
    )
      fail("Rule or source excerpt is invalid.");
    for (const t of g.terms) {
      if (
        !operators.includes(t?.operator) ||
        typeof t.field !== "string" ||
        !t.field.trim() ||
        typeof t.value !== "string" ||
        !t.value.trim() ||
        typeof t.unit !== "string"
      )
        fail("Incomplete comparison.");
      if (t.operator === "is" || t.operator === "is not") {
        if (t.unit) fail("A category cannot carry a measurement unit.");
      } else if (!checkQuantity(t, g.quote, quote))
        fail("A comparison, quantity or unit does not match the quote.");
    }
    // A simple A or B cannot be strengthened into a requirement for both.
    if (g.terms.length >= 2 && g.terms.every((t) => t.operator === "is")) {
      const normalize = (text: string) =>
        text
          .toLowerCase()
          .replace(/\b(?:a|an|the)\s+/g, "")
          .replace(/\s+/g, " ");
      const options = g.terms.map((t) => normalize(t.value));
      const [a, b] = options;
      const wording = normalize(g.quote);
      const joined = (word: string) =>
        options.length > 2
          ? wording.includes(options.join(" " + word + " ")) ||
            wording.includes(options.slice(0, -1).join(", ") + ", " + word + " " + options.at(-1))
          : wording.includes(a + " " + word + " " + b) || wording.includes(b + " " + word + " " + a);
      const exclusive = /\b(?:exactly one|only one|one and only one|not both|exclusive(?:ly)?)\b/i.test(quote);
      if (g.join === "exactly one" && !exclusive && joined("or"))
        fail("The original does not explicitly require exactly one choice.");
      if (exclusive && joined("or") && g.join !== "exactly one") fail("The original requires exactly one choice.");
      if (g.join === "all" && joined("or")) fail("The original offers alternatives, but the rule requires both.");
      if (g.join !== "all" && !exclusive && joined("and"))
        fail("The original requires both, but the rule allows either.");
    }
  }
  return groups;
}

const labels: Record<Operator, string> = {
  ">": "above",
  ">=": "at least",
  "<": "below",
  "<=": "at most",
  "=": "exactly",
  "!=": "different from",
  is: "is",
  "is not": "is not",
};
const rolesText = { when: "Applies when", unless: "Except when", outcome: "Outcome" };
export function describeGroup(g: Group, kind?: Meaning["kind"]) {
  const values = g.terms.map((t) => [t.field, labels[t.operator], t.value, t.unit].filter(Boolean).join(" "));
  const label = g.role === "outcome" && kind === "prohibited" ? "Forbidden case" : rolesText[g.role];
  return (
    label +
    " · " +
    (g.join === "exactly one" ? "exactly one of " : "") +
    values.join(g.join === "all" ? " AND " : " OR ")
  );
}

// These are tests of the comparison alone. A false trigger says nothing about
// whether the user allows the same behavior outside the trigger.
function matches(operator: Operator, order: number) {
  switch (operator) {
    case ">":
      return order > 0;
    case ">=":
      return order >= 0;
    case "<":
      return order < 0;
    case "<=":
      return order <= 0;
    case "=":
      return order === 0;
    case "!=":
      return order !== 0;
    default:
      throw new Error("Expected a numeric comparison.");
  }
}

export function boundary(t: Term) {
  if (t.operator === "is" || t.operator === "is not") return;
  const outcomes = ["below", "exactly", "above"].map(
    (label, i) => label + " " + (matches(t.operator, i - 1) ? "yes" : "no"),
  );
  return "Comparison with " + t.value + (t.unit ? " " + t.unit : "") + " · " + outcomes.join(" · ");
}

type Component = { row: Row; scope: string; relation: Meaning["links"][number]["relation"] };
// Compose direct, typed links only. Relations aren't transitive, and a
// reference to an example or preference cannot turn it into a mandate.
export function combinations(rows: Row[]) {
  const byBase = new Map<Row, Component[]>();
  for (const row of rows)
    for (const link of row.meaning?.links ?? []) {
      const d = direction(link.relation);
      if (!d || link.applies === "excluded" || link.applies === "unknown") continue;
      const target = rows[link.target - 1];
      if (!target) continue;
      const [base, part] = d === 1 ? [row, target] : [target, row];
      const parts = byBase.get(base) ?? [];
      const scope = link.scope?.trim() ?? "";
      if (!parts.some((p) => p.row === part && p.scope === scope && p.relation === link.relation))
        parts.push({ row: part, scope, relation: link.relation });
      byBase.set(base, parts);
    }
  return byBase;
}
const relationLabel = {
  ...linkLabels,
  applies_to: "Governing rule",
  refines: "Detail",
  exception_to: "Exception",
  limits: "Restriction",
  requires: "Prerequisite",
  defines: "Definition",
  excepts: "Exception",
  conflicts: "Conflict",
  relates: "Related",
};
export function combinedText(rows: Row[], detail: boolean, selected?: string) {
  const lines: string[] = [];
  for (const [base, parts] of combinations(rows)) {
    if (selected && selected !== base.id && !parts.some((p) => p.row.id === selected)) continue;
    const main = base.meaning!;
    lines.push(
      "Together for " +
        base.id +
        " · " +
        base.text +
        " · " +
        main.kind +
        (main.condition ? " · when " + main.condition : "") +
        (main.exception ? " · except " + main.exception : "") +
        (detail ? " [" + base.source + "]" : ""),
    );
    for (const { row, relation, scope } of parts) {
      const m = row.meaning!;
      const label = [
        "optional",
        "permitted",
        "preference",
        "example",
        "definition",
        "context",
        "undecided",
      ].includes(m.kind)
        ? m.kind
        : relationLabel[relation];
      lines.push(
        "  " +
          row.id +
          " · " +
          label +
          (scope ? " (" + scope + ")" : "") +
          " · " +
          row.text +
          (m.condition ? " · when " + m.condition : "") +
          (m.exception ? " · except " + m.exception : "") +
          (detail ? " [" + row.source + "]" : ""),
      );
    }
  }
  return lines;
}

export function ruleReport(spec: Specification, selected = "") {
  const rows = spec.requirements ?? [];
  if (!rows.some((r) => r.meaning?.groups)) return "No structured rules saved for this goal.";
  selected = selected.trim().toUpperCase();
  if (selected && !rows.some((r) => r.id === selected)) return "Unknown requirement. Check /goal review.";
  const lines = [
    "Rules · Each comparison is checked on its own. All triggers must match. Any exception overrides them.",
  ];
  for (const r of rows) {
    if (selected && r.id !== selected) continue;
    const groups = r.meaning?.groups ?? [];
    if (!selected && !groups.length) continue;
    lines.push(r.id + " · " + r.text + " [" + r.source + "] · " + r.meaning!.kind);
    for (const g of groups) {
      lines.push("  " + describeGroup(g, r.meaning?.kind), "    “" + g.quote + "”");
      for (const t of g.terms) {
        const note = boundary(t);
        if (note) lines.push("    " + note);
      }
    }
  }
  lines.push(...combinedText(rows, true, selected));
  if (lines.length === 1) return "No separate conditions or combined rules for this goal.";
  return lines.join("\n").replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "");
}
