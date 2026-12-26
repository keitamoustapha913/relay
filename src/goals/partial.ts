import { clearWorkerDrafts } from "../adaptive/files.ts";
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

// A missing mapping never proves independence.
export function safeSteps(goal: Goal, candidates: number[], waiting: Set<string>, affected: Set<number>) {
  const spec = goal.specification,
    plan = goal.autonomous?.plan;
  if (!spec?.graph || !plan?.stepRoots || !plan.stepRules) return [];
  const jobs = plan.schedule?.jobs;
  const safe = new Set<number>();
  const rules = plan.stepRules.map((ids) => new Set(ids));
  plan.stepRoots.forEach((roots, i) => {
    const candidate = candidates.includes(i + 1);
    const reuse = spec.discoveries?.length && goal.autonomous?.evidence?.[i];
    if (!roots.length || affected.has(i + 1) || (!candidate && !reuse) || roots.some((id) => waiting.has(id)))
      return;
    const view = collect(branch(spec, plan, roots), roots);
    if (spec.discoveries?.length) for (const e of view.entries) if (e.state !== "excluded") rules[i].add(e.row.id);
    if (
      view.conflicts.length ||
      view.issues.length ||
      view.entries.some((e) => waiting.has(e.row.id) || e.state === "unknown")
    )
      return;
    if (candidate) safe.add(i + 1);
  });
  // Verified prerequisites remain available unless the conflict affects them.
  goal.autonomous?.evidence?.forEach((value, i) => {
    if (value && !affected.has(i + 1) && ![...rules[i]].some((id) => waiting.has(id))) safe.add(i + 1);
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
            rules[n - 1].has(e.from) &&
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
export function resumeReview(goal: Goal) {
  const draft = goal.autonomous!;
  if (!draft.plan || !draft.approved) return;
  const previous = draft.partial ?? { original: draft.plan, numbers: draft.plan.steps.map((_, i) => i + 1) };
  draft.previous = [
    ...(draft.previous ?? []),
    {
      ...previous,
      execution: draft.execution,
      files: draft.files,
      amendment: draft.amendment,
      approved: draft.approved!,
      evidence: draft.evidence ?? [],
      actions: draft.actions ?? [],
    },
  ];
  delete draft.partial;
  delete draft.execution;
  delete draft.amendment;
  delete draft.files;
  delete draft.plannedAccess;
  if (goal.adaptive) {
    clearWorkerDrafts(draft.approved);
    delete goal.adaptive.parallelBatches;
  }
  delete draft.approved;
  delete draft.plan;
  delete draft.actions;
  delete draft.evidence;
  delete draft.review;
  delete draft.recovery;
  goal.step = 0;
  if (goal.pair) {
    const { planner, builder, optimized, backend } = goal.pair;
    goal.pair = { planner, builder, optimized, backend };
  }
}
