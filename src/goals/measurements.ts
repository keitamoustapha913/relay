import type { auditPassages } from "./passages.ts";
import type { auditScenarios } from "./counterexamples.ts";
import type { referenceAudit } from "./references.ts";
import type { Specification } from "./specification.ts";
import type { Structure } from "./structure.ts";

// Never round an incomplete measure up to 100%. A missing audit is different
// from a completed audit that found no applicable rules.
function meter(name: string, done?: number, total?: number) {
  const label = name.padEnd(28);
  if (done === undefined || total === undefined) return label + "Not measured";
  if (total === 0) return label + "Not applicable";
  const filled = Math.floor((10 * done) / total);
  const percent =
    done === total
      ? "100"
      : done === 0
        ? "0"
        : done * 100 < total
          ? "<1"
          : String(Math.min(99, Math.round((100 * done) / total)));
  return (
    label +
    "[" +
    "#".repeat(filled) +
    ".".repeat(10 - filled) +
    "] " +
    (percent + "%").padStart(4) +
    "  " +
    done +
    "/" +
    total
  );
}

export function coverageReport(
  spec: Specification,
  revisionCount: number,
  index: Record<string, Structure> | undefined,
  passages: ReturnType<typeof auditPassages> | undefined,
  scenarios: ReturnType<typeof auditScenarios>["measures"] | undefined,
  refs: ReturnType<typeof referenceAudit>["measures"],
) {
  const rows = spec.requirements ?? [];
  const review = spec.review;
  const sources = 1 + spec.files.length + revisionCount;
  const saved = sources - spec.files.filter((f) => !f.copy).length;
  const indexed = index && Object.values(index).filter((doc) => !doc.limit).length;
  const count = passages && passages.checked.length + passages.gaps.length;
  const decided = review?.decisions && new Set(review.decisions.flatMap((d) => d.targets));
  const reviewed = decided && rows.filter((r, i) => r.meaning && decided.has(i + 1)).length;
  const exact = rows.filter(
    (r) => r.match === "exact" && r.citation?.locations.length === 1 && !r.citation.more,
  ).length;
  const gaps: string[] = [];
  function gap(n: number | undefined, singular: string, plural = singular + "s") {
    if (n) gaps.push(n + " " + (n === 1 ? singular : plural));
  }
  gap(sources - saved, "attachment saved as a path only", "attachments saved as paths only");
  if (indexed !== undefined)
    gap(sources - indexed, "source without a full outline", "sources without full outlines");
  gap(passages?.gaps.length, "passage needs review", "passages need review");
  gap(rows.length - exact, "item without a unique text location", "items without a unique text location");
  gap(refs?.missing, "missing reference");
  gap(refs?.ambiguous, "ambiguous reference");
  gap(refs?.circular, "circular link");
  gap(scenarios?.unknown, "uncertain example");
  if (scenarios) {
    gap(scenarios.rules - scenarios.complete, "rule missing example checks", "rules missing example checks");
    gap(scenarios.linked - scenarios.joint, "pair without a joint example", "pairs without joint examples");
  }
  gap(review?.questions.length, "open question");
  gap(review?.limitations.length, "reported limitation");
  return [
    "Specification coverage · " +
      (review?.local ? "Limited local review" : review ? "Saved review" : "Review pending"),
    meter("Sources preserved", saved, sources),
    meter("Sources with outlines", indexed, sources),
    meter("Passages with evidence", passages?.examined, count),
    meter("Passages classified", passages?.checked.length, count),
    meter("Reviewed items", reviewed, rows.length),
    meter("Unique text locations", spec.requirements && exact, rows.length),
    meter("References located", refs?.located, refs?.total),
    meter("Linked pairs checked", scenarios?.joint, scenarios?.linked),
    meter("Rules checked both ways", scenarios?.both, scenarios?.rules),
    meter("Rules with all case types", scenarios?.complete, scenarios?.rules),
    meter(
      "Examples with clear results",
      scenarios && review?.scenarios ? review.scenarios.length - scenarios.unknown : undefined,
      review?.scenarios?.length,
    ),
    ...(gaps.length ? ["Needs attention", ...gaps.map((g) => "  - " + g)] : []),
    "Overall completeness · Unknown. These counts cover recorded evidence only.",
    "Passage totals include indexed sources only. Examples check wording, not running software.",
    "",
  ];
}
