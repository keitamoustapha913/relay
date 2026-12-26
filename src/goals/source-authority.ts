import type { Requirement, Specification } from "./specification.ts";
import type { Meaning } from "./meaning.ts";

export type Strength = "required" | "prohibited" | "permitted" | "optional" | "preference";
const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[*_`“”"‘’]/g, "")
    .replace(/\s+/g, " ")
    .trim();
const convention =
  /^(?:(?:in|for) this (?:document|specification|project|spec),? )?(?:treat )?should (?:means|is|as|shall mean|is to be interpreted as) (?:must|mandatory|required|binding)[.!]?$/;
const illustrative = /^(?:for example\b|(?:example|sample|illustration)\s*[:–-])/;
const binding = (kind?: Meaning["kind"]) => kind === "required" || kind === "constraint" || kind === "prohibited";

// Only the original text supplies these signals. A planner's paraphrase,
// explanation or proposed implementation is not authority.
function strength(raw: string, shouldBinds = false): Strength | "mixed" | undefined {
  const text = normalize(raw).replace(/\bmay (?=\d{1,4}\b)/g, "");
  if (illustrative.test(text) || convention.test(text) || text.endsWith("?")) return;
  // An adjective inside a noun phrase describes the object. It does
  // not grant permission to skip the action governing that object.
  const clause = text.replace(/\b(an|the|each|every|any|this|that) optional (?=[\p{L}\p{N}])/gu, "$1 ");
  const found = new Set<Strength>();
  for (const [word] of clause.matchAll(
    /\b(?:must not|shall not|must never|shall never|mustn't|must|shall|never|may not|may|should not|should|not optional|optional|not mandatory|mandatory|not required|is required|are required|is forbidden|is prohibited)\b/g,
  )) {
    switch (word) {
      case "must not":
      case "shall not":
      case "must never":
      case "shall never":
      case "mustn't":
      case "never":
      case "is forbidden":
      case "is prohibited":
        found.add("prohibited");
        break;
      case "may":
        found.add("permitted");
        break;
      case "may not":
        return; // A ban or an absence of permission needs context.
      case "should":
      case "should not":
        found.add(shouldBinds ? (word === "should" ? "required" : "prohibited") : "preference");
        break;
      case "optional":
      case "not mandatory":
      case "not required":
        found.add("optional");
        break;
      default:
        found.add("required");
    }
  }
  return found.size > 1 ? "mixed" : found.values().next().value;
}

// Recover a word such as "must" immediately outside a shortened citation.
// Store the inferred strength only. Keep the original quotation unchanged.
export function surroundingStrength(source: string, quote: string, start: number) {
  if (strength(quote) || !quote.trim()) return;

  const end = start + quote.length;
  const prefix = source
    .slice(Math.max(0, start - 160), start)
    .split(/[.!?;\n]/)
    .at(-1)!;
  const suffix = /[.!?;]\s*$/.test(quote) ? "" : source.slice(end, end + 100).split(/[.!?;\n]/)[0];
  const cue = strength(prefix + quote + suffix);
  if (cue !== "mixed") return cue;
}

export function authorityConflicts(rows: Requirement[]) {
  const definitions = new Set(
    rows
      .filter(
        (r) =>
          r.match === "exact" &&
          r.meaning?.kind === "definition" &&
          r.meaning.state !== "not_applicable" &&
          convention.test(normalize(r.quote)),
      )
      .map((r) => r.source),
  );
  const global = definitions.has("P") || [...definitions].some((s) => /^V\d+$/.test(s));
  const issues = new Map<string, string>();
  for (const row of rows) {
    const m = row.meaning;
    if (!m || row.match !== "exact" || m.kind === "undecided") continue;
    const binds = global || definitions.has(row.source);
    const expected =
      strength(row.quote, binds) ??
      (binds && row.surroundingStrength === "preference" ? "required" : row.surroundingStrength);
    if (!expected) continue;
    if (expected === "mixed") {
      issues.set(
        row.id,
        "Separate the different obligations in “" + row.quote + "” and quote the wording that governs each one.",
      );
      continue;
    }
    if (expected === m.kind || (expected === "required" && m.kind === "constraint")) continue;
    issues.set(
      row.id,
      "Recheck “" +
        row.quote +
        "”. The source says " +
        expected +
        " but the review says " +
        m.kind +
        ". Quote the applicable definition or user correction if the wording has changed.",
    );
  }
  return issues;
}

// Check the source even when the reviewed list contains no binding rows.
// A later user revision may have explicitly replaced or retired a duty.
export function missingObligation(spec: Specification, texts: Iterable<[string, string]>) {
  const rows = spec.requirements!;
  if (rows.some((r) => binding(r.meaning?.kind) && r.meaning?.state !== "not_applicable")) return;
  const replaced = new Set<string>();
  for (const e of spec.registry?.entries ?? []) {
    const current = e.versions.at(-1)!;
    if (e.closed?.action !== "retire" && !/^V\d+$/.test(current.requirement.source)) continue;
    for (const v of e.versions) {
      if (v === current && !e.closed) continue;
      replaced.add(v.requirement.source + " " + normalize(v.requirement.quote).replace(/[.!]$/, ""));
    }
  }
  for (const [source, text] of texts) {
    for (const match of text.matchAll(/[^.!?;\n]+[.!?]?/g)) {
      const part = match[0],
        partIndex = match.index!;
      const clause = normalize(part).replace(/^[-#> ]+/, "");
      const cue = strength(clause);
      if (
        !(cue === "mixed" ? /\b(?:must|shall|never|mandatory)\b/.test(clause) : binding(cue)) ||
        replaced.has(source + " " + clause.replace(/[.!]$/, ""))
      )
        continue;
      return (
        "No mandatory requirements remain. Recheck the obligation in " +
        source +
        " near character " +
        (partIndex + 1) +
        "."
      );
    }
  }
}
