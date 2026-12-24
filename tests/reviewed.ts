// Unit fixtures for the ledger, workflow and propagation tests. Model a
// previously witnessed and independently reviewed result. Integration tests
// in adequacy.test.ts exercise raw intake and the actual review boundary.
import { binding, proofs } from "../src/goals/methods.ts";
import { recordVerification as record } from "../src/goals/verification.ts";
import { observe as measure } from "../src/goals/observations.ts";
import type { Goal } from "../src/goals/goal.ts";
import type { Verdict } from "../src/goals/adequacy.ts";

export const supported: Verdict = {
  outcome: "met",
  facts: [1],
  observed: "The fixture recorded the requested result.",
  concern: "none",
  rule: "",
  basis: "primary",
  assumptions: "",
  relevance: "yes",
  adequacy: "adequate",
  coverage: "complete",
  conclusion: "supported",
  reason: "The fixture exercises this target and detects the specified violation.",
  counterexample: "",
  missing: "",
  recommendation: "",
};
function reviewed(goal: Goal, ingest: () => void) {
  const s = goal.specification;
  const current = () => s?.verification?.checks.filter((c) => !c.retired) ?? [];
  const before = new Set(current().flatMap((c) => proofs(s!, c)));
  ingest();
  for (const c of current())
    for (const p of proofs(s!, c)) {
      if (before.has(p) || ("result" in p && p.result !== "passed")) continue;
      p.audit = {
        confidence: "supported",
        execution: "succeeded",
        authenticity: "observed",
        binding: binding(c, p),
        verdict: c.challenge ? { ...supported, edge: "confirmed" } : supported,
      };
    }
}
export function recordVerification(...args: Parameters<typeof record>) {
  reviewed(args[0], () => record(...args));
}
export function observe(...args: Parameters<typeof measure>) {
  reviewed(args[0], () => measure(...args));
}
