import { describeExpression, type Expression, type Result } from "./logic.ts";

// The evaluator answers whether a statement is true. Here we ask whether
// that answer actually demonstrates each required behavior. Walk the same
// result tree so observations never supply missing facts for another case.
export function coverage(expr: Expression, samples: Result[]) {
  const details = new Set<string>();
  function visit(e: Expression, trees: Result[], expected = true): string[] {
    const [op, a, b] = e;
    const matches = trees.filter((t) => t.value === expected);
    if (!matches.length) {
      const needed = trees.flatMap((t) => t.missing);
      if (needed.length) return ["Still needed · " + [...new Set(needed)].slice(0, 8).join(", ")];
      return ["No applicable case tested for " + describeExpression(e)];
    }
    switch (op) {
      case "not":
        return visit(
          a,
          matches.map((t) => t.children[0]),
          !expected,
        );
      case "implies": {
        const active = matches.filter((t) => t.children[0].value === true);
        const unknown = matches.filter((t) => t.children[0].value === "unknown").length;
        const name = describeExpression(a);
        details.add(
          "When " +
            name +
            " · " +
            active.length +
            " applicable · " +
            (matches.length - active.length - unknown) +
            " outside scope · " +
            unknown +
            " uncertain",
        );
        if (unknown) return ["Check whether " + name + " applies in the uncertain cases."];
        if (!active.length) return ["No applicable case tested for " + describeExpression(e)];
        // A compound trigger itself must be established in the same case.
        const verified = active.filter((t) => !visit(a, [t.children[0]]).length);
        if (verified.length !== active.length) return ["Confirm the condition " + name + " with actual evidence."];
        return visit(
          b,
          verified.map((t) => t.children[1]),
          expected,
        );
      }
      case "forall":
      case "exists": {
        const members = matches.flatMap((t) => t.children);
        // A complete empty inventory proves absence when that is the duty.
        if (op === "exists" && !expected && !members.length) return [];
        if (!members.length) return ["No applicable case tested in " + a + " for " + describeExpression(b)];
        if ((op === "forall") === expected) return visit(b, members, expected);
        // An existential witness (or counterexample) must be one whole member.
        return matches.every((group) =>
          group.children.some((t) => t.value === expected && !visit(b, [t], expected).length),
        )
          ? []
          : ["No applicable case tested in " + a + " for " + describeExpression(b)];
      }
      case "all_of":
      case "any_of":
      case "exactly_one_of": {
        const terms = e.slice(1) as Expression[];
        if ((op === "all_of" && expected) || (op === "any_of" && !expected))
          return terms.flatMap((child, i) =>
            visit(
              child,
              matches.map((t) => t.children[i]),
              expected,
            ),
          );
        // Alternatives do not require exercising every option. For a negated
        // exclusive choice we need either zero or at least two true branches.
        if (op === "exactly_one_of" && !expected) {
          if (
            matches.every(
              (t) =>
                t.children.every((c) => c.value === false) ||
                t.children.filter((c, i) => c.value === true && !visit(terms[i], [c]).length).length >= 2,
            )
          )
            return [];
        } else {
          // Each independent case can use a different valid alternative.
          if (
            matches.every((t) =>
              terms.some(
                (child, i) => t.children[i].value === expected && !visit(child, [t.children[i]], expected).length,
              ),
            )
          )
            return [];
        }
        return ["No applicable case demonstrated a valid alternative for " + describeExpression(e)];
      }
      default:
        return [];
    }
  }
  const missing = visit(expr, samples);
  for (const sample of samples) {
    if (sample.value === "unknown" && sample.missing.length)
      missing.push("Still needed · " + sample.missing.slice(0, 8).join(", "));
  }
  return { missing: [...new Set(missing)], details: [...details] };
}
