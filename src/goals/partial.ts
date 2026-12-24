import { current } from "./conflicts.ts";
import { collect } from "./governing.ts";
import { conflicts } from "../adaptive/schedule.ts";
import type { Specification } from "./specification.ts";
import type { Goal } from "./goal.ts";
import type { Plan } from "./autonomous.ts";

// A shared parent can describe two deliverables. When the planner explicitly
// maps each to a separate step, follow only the selected refinement. Preserve
// all restrictions on the parent and every other path to a disputed rule.
function branch(spec: Specification, plan: Plan, roots: string[]) {
  const graph = spec.graph!;
  const details = graph.edges.filter(
    (e) =>
      e.type === "refines" &&
      e.versions.at(-1)?.active &&
      e.versions.at(-1)?.applies === "always" &&
      roots.includes(e.to),
  );
  const selected = new Set(details.filter((e) => roots.includes(e.from)).map((e) => e.to));
  if (!selected.size) return spec;
  const separate = new Set(
    details
      .filter(
        (e) =>
          selected.has(e.to) &&
          !roots.includes(e.from) &&
          plan.stepRoots!.some(
            (group) =>
              group.includes(e.from) &&
              !group.includes(e.to) &&
              !group.some((id) => roots.includes(id) && details.some((d) => d.from === id)),
          ),
      )
      .map((e) => e.id),
  );
  return { ...spec, graph: { ...graph, edges: graph.edges.filter((e) => !separate.has(e.id)) } };
}

// A missing mapping is never evidence of independence. Only allow questions
// specifically accounted for by open conflicts, never access or other needs.
export function independent(goal: Goal) {
  const spec = goal.specification,
    plan = goal.autonomous?.plan,
    review = spec?.review;
  if (
    !spec?.graph ||
    !review ||
    !plan?.stepRoots ||
    !plan.stepRules ||
    !plan.independentSteps?.length ||
    plan.permissionGap?.trim() ||
    !review.questions.length ||
    review.readiness?.repair.length ||
    review.recheck?.length
  )
    return [];
  const open = current(spec).filter((r) => r.status === "open");
  if (!open.length || [...review.questions, ...plan.needs].some((q) => !open.some((r) => r.question === q)))
    return [];
  const waiting = new Set(open.flatMap((r) => r.ids));
  const jobs = plan.schedule?.jobs;
  const safe = new Set<number>();
  plan.stepRoots.forEach((roots, i) => {
    if (!roots.length || !plan.independentSteps!.includes(i + 1) || roots.some((id) => waiting.has(id))) return;
    const view = collect(branch(spec, plan, roots), roots);
    if (
      view.conflicts.length ||
      view.issues.length ||
      view.entries.some((e) => waiting.has(e.row.id) || e.state === "unknown")
    )
      return;
    safe.add(i + 1);
  });
  // Propagate blocked dependencies, including shared files, until stable.
  const prerequisites = spec.graph.edges.filter(
    (e) => e.type === "requires_before" && e.versions.at(-1)?.active && e.versions.at(-1)?.applies !== "excluded",
  );
  if (jobs || prerequisites.length) {
    let size;
    do {
      size = safe.size;
      for (const n of safe) {
        const dependsOnHeld = prerequisites.some(
          (e) =>
            plan.stepRules![n - 1].includes(e.from) &&
            !plan.stepRoots!.some((group, i) => i < n && safe.has(i + 1) && group.includes(e.to)),
        );
        if (dependsOnHeld) safe.delete(n);
        if (!jobs) continue;
        const job = jobs[n - 1];
        if (
          !job ||
          job.after.some((d) => !safe.has(d)) ||
          jobs.some((other, i) => !safe.has(i + 1) && conflicts(job, other))
        )
          safe.delete(n);
      }
    } while (size !== safe.size);
  }
  return [...safe];
}
export function restrict(spec: Specification, plan: Plan, numbers: number[]): Plan {
  const select = <T>(values: T[]) => numbers.map((n) => values[n - 1]);
  const schedule = plan.schedule && {
    ...plan.schedule,
    jobs: select(plan.schedule.jobs).map((j) => ({ ...j, after: j.after.map((d) => numbers.indexOf(d) + 1) })),
  };
  return {
    understanding: plan.understanding,
    needs: plan.needs,
    steps: select(plan.steps),
    stepRules: select(plan.stepRoots!).map((roots) =>
      collect(branch(spec, plan, roots), roots).entries.map((e) => e.row.id),
    ),
    stepRoots: select(plan.stepRoots!),
    schedule,
  };
}
export function resumeReview(goal: Goal) {
  const draft = goal.autonomous!;
  if (!draft.partial) return;
  draft.previous = [
    ...(draft.previous ?? []),
    { ...draft.partial, approved: draft.approved!, evidence: draft.evidence ?? [], actions: draft.actions ?? [] },
  ];
  delete draft.partial;
  delete draft.approved;
  delete draft.plan;
  delete draft.actions;
  delete draft.evidence;
  delete draft.review;
  delete draft.recovery;
  goal.step = 0;
  if (goal.pair) {
    const { planner, builder, optimized } = goal.pair;
    goal.pair = { planner, builder, optimized };
  }
}
