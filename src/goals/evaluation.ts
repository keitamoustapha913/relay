import { coverage } from "./applicability.ts";
import { current, waived } from "./conflicts.ts";
import { executable } from "./formalization.ts";
import { combine, evaluate, type Truth } from "./logic.ts";
import type { Specification } from "./specification.ts";
export const rules = (spec?: Specification) => {
  if (!spec) return [];
  const displaced = new Set(current(spec).flatMap((d) => (d.winner ? d.ids.filter((id) => id !== d.winner) : [])));
  return (
    spec.requirements?.filter(
      (r) => r.revision && r.meaning?.state !== "not_applicable" && executable(r) && !displaced.has(r.id),
    ) ?? []
  );
};
export function parseFacts(raw: string) {
  if (typeof raw !== "string" || raw.length > 16384) return;
  try {
    const obj = JSON.parse(raw);
    if (obj && typeof obj === "object" && !Array.isArray(obj)) return obj;
  } catch {}
}
export function results(spec: Specification) {
  return rules(spec).map((row) => {
    const cases = (spec.observations ?? [])
      .filter((o) => !o.stale && o.id === row.id && o.revision === row.revision)
      .flatMap((o) => {
        const expression = row.meaning!.logic!;
        const facts = parseFacts(o.facts);
        const evaluateCase = (expr: typeof expression, data: unknown, sample: string) => {
          const tree = evaluate(expr, data);
          const trigger: Truth = expr[0] === "implies" ? (tree.children[0]?.value ?? "unknown") : true;
          const exemption = waived(spec, row.id, data);
          const applies = combine("all_of", [trigger, exemption === "unknown" ? exemption : !exemption]);
          return { ...o, sample, tree, applies, exemption, expr };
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
    const applicable: Truth = values.length ? combine("all_of", gap ? [...values, "unknown"] : values) : "unknown";
    const eligible = cases.filter((c) => c.exemption === false);
    const logical = eligible.length
      ? combine(
          "all_of",
          eligible.map((c) => c.tree.value),
        )
      : "unknown";
    // Universal rules with per-member exceptions were expanded above. Use
    // the actual member expression and ignore only established waivers.
    const evidence = coverage(
      eligible[0]?.expr ?? row.meaning!.logic!,
      eligible.map((c) => c.tree),
    );
    if (cases.some((c) => c.applies === "unknown" && c.exemption === "unknown"))
      evidence.missing.unshift("Confirm which cases qualify for the exception and whether the list is complete.");
    if (gap) evidence.missing.unshift("Replace the incomplete observation with a valid measurement.");
    const value: Truth = applicable === true && evidence.missing.length ? "unknown" : applicable;
    return { row, cases, value, gap, logical, coverage: evidence };
  });
}
