import { verifiedArtifacts } from "./artifact-review.ts";
import { reliability } from "./reliability.ts";
import { eligibleRows } from "./discovery.ts";
import { digest } from "./evidence.ts";
import { violated } from "./adequacy.ts";
import { contract, criteria, core, fingerprint, readiness } from "./contracts.ts";
import { failureFor } from "./witness.ts";
import { proofs } from "./methods.ts";
import { checkOriginal, indexes, passageAudit } from "./specification.ts";
import type { Specification } from "./specification.ts";
import type { Goal } from "./goal.ts";
import type { assessment } from "./verification.ts";

type Summary = ReturnType<typeof assessment>;
type Item = Summary["rows"][number]["items"][number];
export type Decision = "SUPPORTED" | "CONTRADICTED" | "INCONCLUSIVE" | "UNSUPPORTED" | "STALE" | "NOT_APPLICABLE";
function decide(i: Item, reason?: string): Decision {
  if (reason) return "NOT_APPLICABLE";
  if (i.status === "outdated") return "STALE";
  if (i.status === "blocked") return "UNSUPPORTED";
  if (i.status === "failed") return "CONTRADICTED";
  if (i.status === "passed" && i.built === "implemented") return "SUPPORTED";
  return "INCONCLUSIVE";
}
export function cases(spec: Specification, summary: Summary, id?: string) {
  return summary.rows.flatMap((row) =>
    row.items
      .filter((i) => !id || id === row.row.id || i.check.workflow?.some((p) => p.id === id))
      .map((i) => {
        const c = i.check,
          v = contract(spec, c),
          records = proofs(spec, c);
        const evidence = records.flatMap((p) =>
          p.audit
            ? [
                {
                  run: p.audit.run,
                  observation: p.audit.verdict.observed,
                  reason: p.audit.verdict.reason,
                  citations: p.audit.verdict.citations,
                  limitations: p.audit.run?.limits,
                  objection: p.audit.verdict.counterexample,
                },
              ]
            : [],
        );
        const failure = failureFor(spec, c);
        const decision =
          (!row.required && i.status === "passed") ||
          (i.status === "failed" && !records.some((r) => r.audit?.run && violated(r.audit)))
            ? "INCONCLUSIVE"
            : decide(i, row.reason);
        return {
          contract: v,
          required: row.required,
          decision,
          evidence,
          defeaters: [
            failure?.finding,
            ...(spec.inspection?.issues
              .filter((issue) => issue.violation === c.requirement)
              .map((issue) => issue.reason) ?? []),
            i.needed,
          ].filter(Boolean),
          reason:
            row.reason ||
            i.needed ||
            evidence.at(-1)?.reason ||
            i.report?.limitation ||
            i.report?.observed ||
            "Waiting for evidence.",
        };
      }),
  );
}
export function caseLines(spec: Specification, summary: Summary, id?: string) {
  if (!spec.protocol) return [];
  const all = cases(spec, summary, id);
  if (!id) {
    const totals = new Map<Decision, number>();
    for (const c of all)
      if (c.required || c.decision === "NOT_APPLICABLE") totals.set(c.decision, (totals.get(c.decision) ?? 0) + 1);
    return [
      ...(spec.protocol.calls
        ? ["Plan review · Luna · " + spec.protocol.calls + " requests · " + spec.protocol.tokens + " tokens"]
        : []),
      "Verification decisions · " +
        [...totals].map(([d, n]) => n + " " + d.toLowerCase().replace("_", " ")).join(" · "),
      "Use /goal review R001 (or another requirement ID) to inspect why.",
    ];
  }
  return all.flatMap(({ contract: v, decision, reason, defeaters, evidence }) => [
    v.claim + " · A" + v.depth + " · " + decision + " · " + v.expected,
    "  Why · " + reason,
    "  Required observations · " + v.obligations.join(" · "),
    "  Faults to detect · " + v.faults.join(" · "),
    ...evidence.flatMap((e) =>
      e.run
        ? [
            "  Run " +
              e.run.id +
              " · " +
              e.run.environment.slice(0, 3).join(" ") +
              " · implementation " +
              e.run.implementation.slice(0, 12),
            "  Observed · " +
              (e.observation || "Incomplete") +
              " · " +
              (e.citations?.join(", ") || "No complete citations"),
            "  Limits · " + e.run.limits.join(" "),
          ]
        : [],
    ),
    ...defeaters.map((d) => "  Open concern · " + d),
  ]);
}
// Dynamic discoveries add obligations. They must never remove or weaken the
// reviewed core. IDs can advance when a failed check is reopened.
export function planIssue(spec: Specification) {
  if (!spec.protocol) return;
  const normalized = (rows: string[]) => rows.map((s) => s.replace(/^CLM-\d+ · /, "")).sort();
  if (
    spec.protocol.version !== 1 ||
    spec.protocol.seal !== core(spec) ||
    fingerprint(normalized(criteria(spec))) !== fingerprint(normalized(spec.protocol.criteria))
  )
    return "The required checks differ from the approved verification plan.";
  const required = eligibleRows(spec);
  for (const c of spec.verification?.checks ?? []) {
    if (c.retired || c.discovery || !required.has(c.requirement)) continue;
    const missing = readiness(contract(spec, c));
    if (missing) return missing;
  }
}
export function finalIssues(goal: Goal, summary: Summary) {
  const spec = goal.specification!;
  if (!spec.protocol) return [];
  const issues = new Set<string>();
  try {
    checkOriginal(goal);
    const index = indexes(goal);
    // The local one-file edit path reads only the request as instructions.
    // Its single referenced source file is the artifact under test.
    const local = spec.review?.local && goal.adaptive && spec.files.length === 1;
    const p = passageAudit(goal, spec.review?.passages ?? [], local ? { P: index.P } : index);
    if (p.gaps.length) issues.add("Unresolved original wording · " + p.gaps[0]);
    const covered = reliability("ba") && Object.values(index).some(d=>d.limit==="Line locations only")
      ? verifiedArtifacts(goal,summary) : undefined;
    for (const [id, doc] of Object.entries(index)) {
      if (!doc.limit || (doc.limit==="Line locations only" && covered?.has(id))) continue;
      issues.add(id + " · " + doc.limit);
    }
    for (const [i, file] of spec.files.entries()) {
      const id = "F" + (i + 1);
      if (!local && !index[id] && !spec.requirements?.some((r) => r.source === id && r.match !== "unchecked"))
        issues.add("Unexamined reference " + id);
    }
  } catch (e) {
    issues.add(e instanceof Error ? e.message : "The original sources could not be verified.");
  }
  const issue = planIssue(spec);
  if (issue) issues.add(issue);
  if (!spec.protocol.source || spec.protocol.source !== digest(goal.objective))
    issues.add("The contract belongs to another request.");
  if (spec.unmatched || spec.requirements?.some((r) => r.match === "unchecked"))
    issues.add("Unverified original source.");
  if (spec.regression?.limited) issues.add("The tracked file limit prevented complete verification.");
  for (const c of cases(spec, summary)) {
    if (!c.required) continue;
    if (c.decision === "SUPPORTED" && c.defeaters.length)
      issues.add(c.contract.claim + " has unresolved contrary evidence.");
    if (c.decision === "SUPPORTED" && readiness(c.contract)) issues.add(readiness(c.contract)!);
  }
  return [...issues];
}
