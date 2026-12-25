import { ReviewValidationError } from "./review-error.ts";
import { numbered, type Decision, type Drafts } from "./reconciliation.ts";
import type { Specification } from "./specification.ts";
type Row = NonNullable<Specification["requirements"]>[number];

// Only flag a direct substitution in otherwise identical wording. A different
// sentence or a paraphrase needs semantic review, not a keyword count.
const substitutions = [
  [/\b(?:must not|must|may not|may|never|avoid|should not|should|optional|required|forbidden)\b/g, "obligation"],
  [/\b(?:all|some|only)\b/g, "scope"],
  [/\b(?:or|and)\b/g, "alternatives"],
  [/\b(?:exceeding|over|at least|at most|under|less than|more than|exactly|maximum|minimum)\b/g, "limit"],
  [/\b(?:only administrators|all authenticated users|all users|administrators|guests)\b/g, "who may act"],
] as const;
const normalize = (s: string) =>
  s
    .trim()
    .replace(/[.!?]+$/, "")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .replace(/\bmust not\b/g, "never")
    .replace(/\b(?:less than|below)\b/g, "under")
    .replace(/\b(?:exceeding|more than|above)\b/g, "over");
function changed(source: string, text: string) {
  const a = normalize(source),
    b = normalize(text);
  if (!a) return;
  if (a === b) {
    // Preserve the difference between bits (b) and bytes (B).
    const size = /\d\s*[kmgt]?i?([bB])\b/i;
    if (size.exec(source)?.[1] !== size.exec(text)?.[1]) return "unit";
    return;
  }
  // "Avoid deleting" weakens "never delete" even though the verb also changes.
  for (const [strict, soft] of [
    [a, b],
    [b, a],
  ]) {
    const verb = /\bnever ([a-z]+)\b/.exec(strict)?.[1];
    if (
      verb &&
      [verb, verb.replace(/e$/, ""), verb + verb.at(-1)].some(
        (stem) => strict.replace("never " + verb, "avoid " + stem + "ing") === soft,
      )
    )
      return "obligation";
  }
  for (const [pattern, label] of substitutions) {
    const x = a.match(pattern),
      y = b.match(pattern);
    if (!x || !y || x.length !== 1 || y.length !== 1 || a.replace(pattern, "#") !== b.replace(pattern, "#"))
      continue;

    return label;
  }
  const unit = /\b(?:[kmgt]?i?b|seconds?|minutes?|hours?|days?|weeks?|months?|years?)\b/gi;
  const left = source.match(unit),
    right = text.match(unit);
  if (
    left?.length === 1 &&
    right?.length === 1 &&
    /\d/.test(a) &&
    normalize(source.replace(unit, "#")) === normalize(text.replace(unit, "#")) &&
    left[0].toLowerCase().replace(/s$/, "") !== right[0].toLowerCase().replace(/s$/, "")
  )
    return "unit";
  const number = /(?<![\w.])-?\d+(?:\.\d+)?(?![\w.]|,\d)/g;
  const x = a.match(number),
    y = b.match(number);
  if (
    x?.length === 1 &&
    y?.length === 1 &&
    a.replace(number, "#") === b.replace(number, "#") &&
    x[0].replace(/\.0+$/, "") !== y[0].replace(/\.0+$/, "")
  )
    return "number";
}

export function fidelityAudit(drafts: Drafts, decisions: Decision[], rows: Row[]) {
  const inputs = new Map(numbered(drafts).map((i) => [i.id, i]));
  const fromFirst = new Set<number>();
  const distorted = new Set<string>(),
    invented = new Set<string>();
  const details: string[] = [];
  for (const d of decisions) {
    if (d.inputs.some((id) => id.startsWith("A"))) for (const target of d.targets) fromFirst.add(target);
    for (const id of d.inputs) {
      const candidate = inputs.get(id)!;
      if (d.outcome === "invented") {
        if (
          rows.some(
            (row) =>
              ["required", "constraint", "prohibited"].includes(row.meaning!.kind) &&
              normalize(row.text) === normalize(candidate.text),
          )
        )
          throw new ReviewValidationError(id + " · An invented demand remains in the final list.");
        invented.add(id);
        details.push(
          "Invented · " +
            id +
            " · " +
            candidate.text +
            " · Removed · [" +
            d.source +
            "] " +
            (d.quote || "image") +
            " · " +
            d.reason,
        );
        continue;
      }
      if (!d.targets.length) continue;
      const targets = d.targets.map((n) => rows[n - 1]);
      const swap = targets.length === 1 ? changed(targets[0].quote, candidate.text) : undefined;
      if (
        (d.outcome === "correct" &&
          !targets.some(
            (r) =>
              normalize(r.text) === normalize(candidate.text) && normalize(r.quote) === normalize(candidate.text),
          )) ||
        swap
      ) {
        distorted.add(id);
        details.push(
          "Distorted · " +
            id +
            " → " +
            targets.map((r) => r.id).join(", ") +
            " · " +
            candidate.text +
            " · " +
            (swap ? "Changed " + swap : d.reason) +
            " · " +
            targets.map((r) => "[" + r.source + "] " + r.text).join(" / "),
        );
      }
    }
  }
  const missing = rows.filter(
    (row, i) => !fromFirst.has(i + 1) && ["required", "constraint", "prohibited"].includes(row.meaning!.kind),
  );
  for (const row of missing)
    details.push("Missing from first draft · Restored " + row.id + " · [" + row.source + "] " + row.text);
  for (const row of rows) {
    if (row.match !== "exact") continue;
    const swap = changed(row.quote, row.text);
    if (swap)
      throw new ReviewValidationError(
        row.id + " · The final wording still changes the original " + swap + ".",
      );
  }
  return [
    "Draft audit · " +
      missing.length +
      " missing from first draft · " +
      invented.size +
      " invented · " +
      distorted.size +
      " distorted",
    ...details,
  ];
}
