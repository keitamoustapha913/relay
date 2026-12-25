import { ReviewValidationError } from "./review-error.ts";
import { strategy, type Strategy } from "./contracts.ts";
import { numbered, type Drafts } from "./reconciliation.ts";
import type { Meaning, Review } from "./meaning.ts";
import type { Requirement } from "./specification.ts";
import type { Expression } from "./logic.ts";

export const levels = ["F1", "F2", "F3"] as const;
const methodsByLevel = {
  F1: ["visual", "qualitative", "human"],
  F2: ["scenario", "structure"],
  F3: ["numeric", "logical", "time"],
} as const;
export const methods = Object.values(methodsByLevel).flat();
const labels = {
  visual: "Inspect appearance",
  qualitative: "Review quality",
  human: "Confirm with the user",
  scenario: "Test behavior",
  structure: "Inspect structure",
  numeric: "Check quantities",
  logical: "Evaluate logic",
  time: "Measure timing",
};
type Level = (typeof levels)[number];
type Method = (typeof methods)[number];
export type Part = { level: Level; quote: string; method: Method; checks?: string[]; strategy?: Strategy };
export type Formalization = { parts: Part[]; notes: string[] };

export const formalizationGuide = `In each part's checks, give short distinct expected outcomes to demonstrate using its quoted wording. Separate independently testable behaviors (e.g. collapse and expand) and relevant negative cases. Do not invent acceptance criteria, force a converse, or turn suggestions into mandates. Keep checks proportional. Refer to boundaries using the original values and leave sample inputs for execution. For F3 use [] because Relay evaluates the expression locally. Preserve previous checks verbatim when unchanged. In parts classify each distinct aspect of a requirement, including preferences and optional features. For each give level, a short verbatim excerpt of this item's quote and a suggested method. Use [] for background or examples. F1 = wording requiring judgment (visual for appearance, qualitative for writing, usability or other judgment, human only if the user must decide). F2 = structured behavior, roles or restrictions with explicit subject/action/object, conditions or relationships (scenario or structure). F3 = a precise rule represented by the supplied logic (numeric, logical or time). Levels can coexist. Only supply logic when there is an F3 part. A completion flag such as dashboard_designed cannot demonstrate qualitative success. Use F2 for ordinary actions without defined logical or measurement rules. For "beautiful collapsible sidebar exactly 240 px wide", preserve beautiful as F1, collapsible as F2, width as F3. Do not lose qualitative intentions during splitting or turn them into boolean facts. Include enough wording in quote to support each part. Leave uncertain measurements in words and name the missing convention in limitations. Never invent thresholds, units, fonts or design restrictions. Put authorized implementation choices in review.choices, never in the requirements. Check each original passage for lost meaning. Use suitable methods for the domain and available tools. Methods do not change authority or imply success.`;

const qualitative =
  /\b(?:beautiful|intuitive|user-friendly|beginner-friendly|easy to (?:use|read|navigate|understand|maintain)|modern|professional|premium|elegant|polished|visually coherent|maintainable|readable|helpful|fast|responsive|welcoming)\b/gi;
const visual =
  /\b(?:beautiful|visual|layout|appearance|dashboard|interface|typography|spacing|sidebar|screen|design)\b/i;
const cues = (s: string): string[] => s.match(qualitative) ?? [];
const needsJudgment = (s: string) => cues(s.replaceAll("_", " ")).length > 0;
const binding = (m: Meaning) => ["required", "prohibited", "constraint"].includes(m.kind);
export const executable = (r: Requirement) => !!r.meaning?.logic && binding(r.meaning);

function operators(e: Expression): string[] {
  return [e[0], ...e.slice(1).flatMap((x) => (Array.isArray(x) ? operators(x as Expression) : []))];
}
function methodFor(e: Expression): Method {
  const ops = operators(e);
  if (ops.some((op) => ["before", "after", "within", "until"].includes(op))) return "time";
  if (ops.some((op) => ["gt", "gte", "lt", "lte", "eq"].includes(op))) return "numeric";
  return "logical";
}
function subjectiveFact(e: Expression): boolean {
  if (e[0] === "fact") return needsJudgment(e[1]);
  return e.slice(1).some((x) => Array.isArray(x) && subjectiveFact(x as Expression));
}

// A technical suggestion belongs in the decision register. Flag common explicit
// measurements added to a paraphrase, without inferring units from bare numbers.
function unsupportedMeasure(row: Requirement, parts: Part[]) {
  const m = row.meaning!;
  const proposed = [
    row.text,
    m.action,
    m.subject,
    m.object,
    m.condition,
    m.exception,
    ...m.links.map((l) => l.scope),
    ...parts.flatMap((p) => p.checks ?? []),
  ].join(" ");
  const units =
    /(?<![\w.])-?\d+(?:\.\d+)?\s*(?:%|(?:px|pixels?|ms|milliseconds?|seconds?|minutes?|hours?|days?|[kMGT]?i?[bB]|characters?|words?|requests?|tasks?|rows?|items?)\b)/gi;
  const normalize = (s: string) =>
    s
      .replace(/\s+/g, "")
      .replace(/pixels?$/i, "px")
      .replace(/milliseconds?$/i, "ms");
  const source = (row.quote.match(units) ?? []).map(normalize);
  return proposed.match(units)?.find((x) => !source.includes(normalize(x)));
}

export function classify(row: Requirement, requested: Part[] | undefined, review: Review) {
  const m = row.meaning!;
  if (["context", "example"].includes(m.kind)) {
    delete m.logic;
    return;
  }
  const notes: string[] = [],
    parts: Part[] = [];
  const excerpt = row.quote || row.text;
  const structured = !!(
    m.action?.trim() ||
    (m.subject?.trim() && m.object?.trim()) ||
    m.condition.trim() ||
    m.exception.trim() ||
    m.links.length ||
    m.groups?.length
  );
  const add = (part: Part) => {
    if (!parts.some((p) => p.level === part.level && p.quote === part.quote && p.method === part.method))
      parts.push(part);
  };
  if (requested !== undefined && !Array.isArray(requested))
    throw new ReviewValidationError("Invalid requirement parts.");
  if (m.logic && (row.match !== "exact" || subjectiveFact(m.logic))) {
    delete m.logic;
    notes.push("The proposed rule needs judgment or lacks an exact text source.");
  }
  for (const p of requested ?? []) {
    if (!levels.includes(p?.level) || typeof p.quote !== "string" || !methods.includes(p.method))
      throw new ReviewValidationError("Invalid formalization level or review method.");
    if (!p.quote.trim() || !excerpt.includes(p.quote)) {
      notes.push("An excerpt did not match the original wording.");
      continue;
    }
    if (p.level === "F3" && (!m.logic || (needsJudgment(p.quote) && m.logic[0] === "fact"))) {
      notes.push("No validated expression for “" + p.quote + "”. Review it in words.");
      continue;
    }
    if (p.level === "F2" && !structured) {
      notes.push("No structured behavior was recorded for “" + p.quote + "”.");
      continue;
    }
    const allowed: readonly Method[] = methodsByLevel[p.level];
    const fallback = p.level === "F1" ? "qualitative" : p.level === "F2" ? "scenario" : methodFor(m.logic!);
    const checks = p.checks ?? [];
    if (!Array.isArray(checks) || checks.some((c) => typeof c !== "string" || !c.trim() || c.length > 500))
      throw new ReviewValidationError("Invalid verification criteria.");
    const method = allowed.includes(p.method) ? p.method : fallback;
    const existing = parts.find((x) => x.level === p.level && x.quote === p.quote && x.method === method);
    const part: Part = existing ?? { level: p.level, quote: p.quote, method };
    if (p.strategy) {
      if (existing?.strategy && JSON.stringify(existing.strategy) !== JSON.stringify(p.strategy))
        throw Error("Use distinct source excerpts or combine scenarios for the same property.");
      part.strategy = strategy(p.strategy);
    }
    if (p.level !== "F3" && checks.length)
      part.checks = [...new Set([...(part.checks ?? []), ...checks.map((c) => c.trim())])];
    if (!existing) add(part);
  }
  // A suggested expression for an ordinary task is not sufficient to make it F3.
  if (requested && !parts.some((p) => p.level === "F3")) delete m.logic;
  const quality = cues(excerpt);
  const missing = quality.filter(
    (word) => !parts.some((p) => p.level === "F1" && p.quote.toLowerCase().includes(word.toLowerCase())),
  );
  if (missing.length) {
    const method = visual.test(excerpt) ? "visual" : "qualitative";
    const existing = parts.find((p) => p.level === "F1" && p.method === method);
    if (existing) existing.quote = excerpt;
    else add({ level: "F1", quote: excerpt, method });
    if (requested) notes.push("Kept the original quality expectation · " + [...new Set(missing)].join(", "));
  }
  if (m.logic && !parts.some((p) => p.level === "F3"))
    add({ level: "F3", quote: excerpt, method: methodFor(m.logic) });
  if (!parts.length && structured)
    add({ level: "F2", quote: excerpt, method: m.action ? "scenario" : "structure" });
  if (!parts.length) add({ level: "F1", quote: excerpt, method: visual.test(excerpt) ? "visual" : "qualitative" });
  const invented = row.match === "exact" && unsupportedMeasure(row, parts);
  if (invented) {
    const issue =
      "Check the added measurement “" + invented + "” against “" + row.quote + "”. Keep design choices separate.";
    notes.push(issue);
    (review.recheck ??= []).push(issue);
  }
  parts.sort((a, b) => a.level.localeCompare(b.level));
  m.formalization = { parts, notes };
  for (const note of notes) review.limitations.push(note);
}

// A draft marked "kept" may have been shortened to just its measurable fragment.
// Check all final excerpts from the same source, including legitimate splits.
export function checkPreservation(rows: Requirement[], review: Review, drafts: Drafts) {
  const inputs = new Map(numbered(drafts).map((i) => [i.id, i]));
  const represented = new Set<string>();
  for (const row of rows)
    for (const part of row.meaning?.formalization?.parts ?? []) {
      if (part.level === "F1")
        for (const word of cues(part.quote)) represented.add(row.source + " " + word.toLowerCase());
    }
  const gaps = new Set<string>();
  for (const decision of review.decisions ?? []) {
    if (decision.outcome !== "keep") continue;
    for (const id of decision.inputs) {
      const item = inputs.get(id)!;
      if (!decision.targets.some((n) => rows[n - 1].meaning?.formalization)) continue;
      const source = item.source.split("@")[0];
      for (const word of cues(item.quote)) {
        if (
          item.text.toLowerCase().includes(word.toLowerCase()) &&
          !represented.has(source + " " + word.toLowerCase())
        )
          gaps.add("Check whether “" + word + "” from " + source + " was lost when shortening the requirement.");
      }
    }
  }
  if (gaps.size) (review.recheck ??= []).push(...gaps);
}

const distinct = (f: Formalization) => new Set(f.parts.map((p) => p.level));
export function summary(rows: Requirement[]) {
  const applicable = rows.filter((r) => !["context", "example"].includes(r.meaning?.kind ?? ""));
  if (!applicable.some((r) => r.meaning?.formalization)) return [];
  const forms = applicable.map((r) => r.meaning?.formalization);
  const sets = forms.map((f) => (f ? distinct(f) : new Set<Level>()));
  const counts = levels.map((l) => sets.filter((s) => s.has(l)).length);
  return [
    "Formalization · " + applicable.length + " items · Levels can overlap",
    "F1 Judgment " + counts[0] + " · F2 Structured behavior " + counts[1] + " · F3 Local rules " + counts[2],
    "Mixed " +
      sets.filter((s) => s.size > 1).length +
      " · Unclassified " +
      sets.filter((s) => !s.size).length +
      " · With notes " +
      forms.filter((f) => f?.notes.length).length,
  ];
}
export function partLines(m: Meaning, details: boolean) {
  const f = m.formalization;
  if (!f) return [];
  return f.parts.map(
    (p) =>
      "  " +
      p.level +
      " · " +
      labels[p.method] +
      (details || f.parts.length > 1 || p.level === "F1" ? " · “" + p.quote + "”" : ""),
  );
}
export function mixedChecks(rows: Requirement[]) {
  const mixed = rows.filter((r) => executable(r) && r.meaning?.formalization?.parts.some((p) => p.level !== "F3"));
  return mixed.length
    ? [
        "Local checks cover only F3. Review the other parts separately for " +
          mixed.map((r) => r.id).join(", ") +
          ".",
      ]
    : [];
}
