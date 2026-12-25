import type { Inspection, Inspector } from "./inspection.ts";

export type Activity = "plan" | "evidence" | "discovery" | "disagreement";
export type Costs = Partial<Record<Activity, { calls: number; tokens: number; usage?: Inspection["usage"] }>>;

export function charge(s: Inspection, activity: Activity, result: Awaited<ReturnType<Inspector>>) {
  const costs: Costs = (s.costs ??= {});
  const entry = (costs[activity] ??= { calls: 0, tokens: 0 });
  entry.calls++;
  for (const row of [s, entry]) {
    row.tokens += result.tokens;
    if (result.usage) {
      const u = (row.usage ??= { input: 0, cached: 0, output: 0, reasoning: 0 });
      for (const k of ["input", "cached", "output", "reasoning"] as const) u[k] += result.usage[k];
    }
  }
}
