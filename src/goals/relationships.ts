import { ReviewValidationError } from "./review-error.ts";
import type { Requirement, Specification } from "./specification.ts";
import type { Schedule } from "../adaptive/schedule.ts";

export const relations = [
  "constrained_by",
  "defined_by",
  "applies_to",
  "depends_on",
  "requires_before",
  "derived_from",
  "exception_to",
  "refines",
  "conflicts_with",
  "equivalent_to",
  "supersedes",
  "verified_by",
  "implements",
] as const;
export const applicability = ["always", "conditional", "excluded", "unknown"] as const;
export const bases = ["explicit", "inferred"] as const;
export type Relation = (typeof relations)[number];
type Scope = (typeof applicability)[number];
type Basis = (typeof bases)[number];
export type Link = {
  relation: Relation | "limits" | "defines" | "requires" | "excepts" | "conflicts" | "relates";
  target: number;
  scope?: string;
  applies?: Scope;
  basis?: Basis;
  evidence?: string;
};
export const labels: Record<Link["relation"], string> = {
  requires: "needs",
  limits: "limits",
  defines: "defines",
  excepts: "is an exception to",
  conflicts: "conflicts with",
  relates: "relates to",
  constrained_by: "restricted by",
  defined_by: "defined by",
  applies_to: "applies to",
  depends_on: "needs",
  requires_before: "must wait for",
  derived_from: "comes from",
  exception_to: "is an exception to",
  refines: "adds detail to",
  conflicts_with: "conflicts with",
  equivalent_to: "same meaning as",
  supersedes: "replaces",
  verified_by: "checked by",
  implements: "implements",
};
export const relationshipGuide = `Connect rules across sections in links. Use final one-based positions. A constrained_by B means B restricts A. A defined_by B uses B's definition. A applies_to B governs B. A depends_on B needs B for correct behavior, not development order. A requires_before B means B must finish FIRST, only for real ordering constraints. A exception_to B exempts only B within scope. A refines B adds detail to B. Use derived_from for origins, equivalent_to for reviewed equivalence, verified_by and implements only for actual stated criteria or tasks. Never infer approval or successful checks. Use conflicts_with only for actual clashes in overlapping scope. Resolve using source authority, keep unresolved conflicts in questions. Use supersedes only for explicit authorized replacement of historical context. Use the existing revision mechanism for changed or retired requirements.
Give each link basis explicit or inferred, evidence a short exact excerpt of either endpoint, applies always, conditional (state the condition in scope), excluded or unknown (explain why in scope). Never guess an exemption. For category rules, put category names in governs and the same names in categories on every matching feature, including new ones. Use [] unless needed. Preserve conditions on the rule. Use explicit links for special cases. In planning follow the applicable rules through definitions, exceptions and checks until complete. Keep choices and preferences nonbinding.`;

// Normalize old directions once, after positions have been checked.
export function canonical(l: Link) {
  switch (l.relation) {
    case "limits":
      return { type: "constrained_by", flip: true } as const;
    case "defines":
      return { type: "defined_by", flip: true } as const;
    case "requires":
      return { type: "depends_on", flip: false } as const;
    case "excepts":
      return { type: "exception_to", flip: false } as const;
    case "conflicts":
      return { type: "conflicts_with", flip: false } as const;
    default:
      return { type: l.relation, flip: false };
  }
}
export function governingLabel(type: Link["relation"]) {
  const reverse: Partial<Record<Link["relation"], string>> = {
    limits: "limited by",
    defines: "defined by",
    excepts: "exception in",
    exception_to: "exception",
    applies_to: "governed by",
    refines: "detail",
  };
  return reverse[type] ?? labels[type];
}
export function direction(type: Link["relation"]) {
  if (["requires", "depends_on", "constrained_by", "defined_by", "requires_before", "verified_by"].includes(type))
    return 1;
  if (["limits", "defines", "excepts", "exception_to", "applies_to", "refines"].includes(type)) return -1;
  return 0;
}
export function names(values: unknown): string[] {
  if (values === undefined) return [];
  if (!Array.isArray(values) || values.some((v) => typeof v !== "string" || !v.trim()))
    throw new ReviewValidationError("Invalid requirement categories.");
  return [...new Set(values.map((v) => v.trim().toLowerCase()))].sort();
}
export function prepare(rows: Requirement[], legacy = true) {
  const members = new Map<string, number[]>();
  // An explicit restriction in the opposite direction already covers this
  // feature. Do not add a broader category path around its condition.
  const restrictions = new Set<string>();
  rows.forEach((r, i) => {
    const m = r.meaning!;
    for (const category of m.categories ?? []) {
      if (!members.has(category)) members.set(category, []);
      members.get(category)!.push(i + 1);
    }
    m.links = m.links.map((l) => {
      if (l.relation === "constrained_by") restrictions.add(l.target + "|" + (i + 1));
      const other = rows[l.target - 1];
      if (
        (l.basis !== undefined && !bases.includes(l.basis)) ||
        (l.applies !== undefined && !applicability.includes(l.applies)) ||
        (l.applies && l.applies !== "always" && !l.scope?.trim()) ||
        (l.evidence !== undefined &&
          (typeof l.evidence !== "string" ||
            !l.evidence.trim() ||
            ![r, other].some((x) => x.quote.includes(l.evidence!))))
      )
        throw new ReviewValidationError("Invalid relationship evidence or scope for item " + (i + 1) + ".");
      const states = [m.state, other.meaning!.state];
      if (states.includes("not_applicable"))
        return { ...l, applies: "excluded", scope: l.scope || "Outside the current request" };
      if ([r, other].some((x) => x.match !== "exact") || states.includes("ambiguous"))
        return { ...l, applies: "unknown", scope: l.scope || "Uncertain source or meaning" };
      return { ...l };
    });
  });
  if (!legacy) return;
  rows.forEach((r, i) => {
    const m = r.meaning!;
    if (!m.governs?.length) return;
    const linked = new Set(
      m.links.filter((l) => l.relation === "applies_to" || l.relation === "limits").map((l) => l.target),
    );
    for (const category of m.governs)
      for (const target of members.get(category) ?? []) {
        if (target === i + 1 || linked.has(target) || restrictions.has(i + 1 + "|" + target)) continue;
        linked.add(target);
        const other = rows[target - 1];
        const states = [m.state, other.meaning!.state];
        const applies = states.includes("not_applicable")
          ? "excluded"
          : states.includes("ambiguous") || r.match !== "exact" || other.match !== "exact"
            ? "unknown"
            : m.condition || m.exception
              ? "conditional"
              : "always";
        m.links.push({
          relation: "applies_to",
          target,
          applies,
          scope:
            category + (m.condition ? " · " + m.condition : "") + (m.exception ? " · except " + m.exception : ""),
          basis: "inferred",
          evidence: r.quote,
        });
      }
  });
}

type Version = {
  revision: number;
  fromVersion: number;
  toVersion: number;
  applies: Scope;
  scope: string;
  basis: Basis;
  source: string;
  evidence: string;
  active: boolean;
};
type Edge = { id: string; from: string; to: string; type: Relation | "relates"; versions: Version[] };
export type Graph = { edges: Edge[]; affected: string[] };
const latest = (e: Edge) => e.versions.at(-1)!;
const active = (e: Edge) => latest(e).active;
const key = (from: string, type: string, to: string) => [from, type, to].join("|");
function arcs(edges: Edge[], review = false) {
  const out = new Map<string, { edge: Edge; target: string }[]>();
  function add(id: string, edge: Edge, target: string) {
    if (!out.has(id)) out.set(id, []);
    out.get(id)!.push({ edge, target });
  }
  for (const e of edges) {
    if (!active(e)) continue;
    const d = direction(e.type);
    if (
      (review && e.type === "implements") ||
      d === 1 ||
      e.type === "equivalent_to" ||
      e.type === "conflicts_with"
    )
      add(e.from, e, e.to);
    if (d === -1 || e.type === "equivalent_to" || e.type === "conflicts_with") add(e.to, e, e.from);
  }
  return out;
}
export function cycle(edges: Edge[]) {
  const order = edges.filter((e) => active(e) && e.type === "requires_before" && latest(e).applies === "always");
  const graph = arcs(order),
    counts = new Map<string, number>();
  for (const e of order) {
    if (!counts.has(e.from)) counts.set(e.from, 0);
    counts.set(e.to, (counts.get(e.to) ?? 0) + 1);
  }
  const queue = [...counts.keys()].filter((k) => !counts.get(k));
  for (const id of queue)
    for (const { target } of graph.get(id) ?? []) {
      counts.set(target, counts.get(target)! - 1);
      if (!counts.get(target)) queue.push(target);
    }
  return [...counts.keys()].filter((id) => counts.get(id));
}

export function connect(previous: Specification, next: Specification) {
  const rows = next.requirements!,
    review = next.review!;
  if (rows.some((r) => !r.revision)) return;
  const prior = previous.graph?.edges ?? [];
  const edges = [...prior],
    index = new Map<string, number[]>(),
    seen = new Set<number>();
  prior.forEach((e, i) => {
    const k = key(e.from, e.type, e.to);
    if (!index.has(k)) index.set(k, []);
    index.get(k)!.push(i);
  });
  const changed = new Set<string>();
  const recorded = new Map<string, Scope>();
  for (const r of rows)
    for (const l of r.meaning!.links) {
      const target = rows[l.target - 1];
      const { type, flip } = canonical(l);
      const reverse = flip || (["equivalent_to", "conflicts_with"].includes(type) && r.id > target.id);
      const [a, b] = reverse ? [target, r] : [r, target];
      const k = key(a.id, type, b.id);
      const scope = l.scope?.trim() ?? "",
        applies = l.applies ?? (scope ? "conditional" : "always");
      const unique = JSON.stringify([k, scope]);
      const existing = recorded.get(unique);
      if (existing === applies) continue;
      if (existing)
        review.recheck!.push("Verify conflicting applicability for " + a.id + " and " + b.id + " · " + scope);
      recorded.set(unique, applies);
      const evidence = l.evidence ?? r.quote;
      const source = (r.quote.includes(evidence) ? r : target).source;
      const candidates = index.get(k) ?? [];
      const pos =
        candidates.find((i) => !seen.has(i) && latest(prior[i]).scope === scope) ??
        candidates.find((i) => !seen.has(i)) ??
        edges.length;
      const old = prior[pos],
        before = old && latest(old);
      const v: Version = {
        revision: before?.revision ?? 1,
        fromVersion: a.revision!,
        toVersion: b.revision!,
        applies,
        scope,
        basis: l.basis ?? "inferred",
        source,
        evidence,
        active: true,
      };
      seen.add(pos);
      if (JSON.stringify(v) !== JSON.stringify(before)) {
        if (old) v.revision++;
        edges[pos] = {
          id: old?.id ?? "REL-" + String(pos + 1).padStart(4, "0"),
          from: a.id,
          to: b.id,
          type,
          versions: [...(old?.versions ?? []), v],
        };
        if (
          previous.graph &&
          (!before?.active || before.scope !== scope || before.applies !== applies || before.basis !== v.basis)
        )
          changed.add(direction(type) === -1 ? b.id : a.id);
      }
      if (applies === "excluded") continue;
      if (type === "exception_to" && applies !== "unknown" && l.basis === "inferred")
        review.recheck!.push("Verify the source authorizes an exception to " + b.id + " before relaxing it.");
      if (applies === "unknown") review.limitations.push("Uncertain link " + a.id + " to " + b.id + " · " + scope);
      if (
        type === "supersedes" &&
        (l.basis !== "explicit" ||
          a.match !== "exact" ||
          a.meaning?.state !== "specified" ||
          b.meaning?.kind !== "context" ||
          !l.evidence)
      )
        review.recheck!.push(
          "Verify authorization for " + a.id + " to replace " + b.id + ". Preserve unresolved obligations.",
        );
    }
  prior.forEach((e, i) => {
    if (!seen.has(i) && active(e)) {
      const v = latest(e);
      edges[i] = { ...e, versions: [...e.versions, { ...v, active: false, revision: v.revision + 1 }] };
      changed.add(direction(e.type) === -1 ? e.to : e.from);
    }
  });
  const blocked = cycle(edges);
  if (blocked.length)
    review.recheck!.push(
      "Check circular step ordering involving " +
        blocked.join(", ") +
        ". Distinguish dependencies from build order.",
    );
  const oldVersions = new Map(previous.registry?.entries.map((e) => [e.id, e.versions.at(-1)!.revision]));
  for (const r of rows) if (oldVersions.has(r.id) && oldVersions.get(r.id) !== r.revision) changed.add(r.id);
  // Include removed links as well as added links when propagating changes.
  const impact = propagate([previous.graph, { edges, affected: [] }], changed);
  const affected = rows.filter((r) => impact.has(r.id)).map((r) => r.id);
  if (affected.length && next.observations)
    next.observations = next.observations.map((o) => (impact.has(o.id) ? { ...o, stale: true } : o));
  next.graph = { edges, affected };
}

export function propagate(graphs: (Graph | undefined)[], roots: Iterable<string>, certainOnly = false) {
  const changed = new Set(roots);
  const inverse = new Map<string, Set<string>>();
  for (const [id, list] of arcs(
    graphs.flatMap((g) => g?.edges ?? []),
    true,
  ))
    for (const { target, edge } of list) {
      const v = latest(edge);
      if (v.applies === "excluded" || (certainOnly && (v.applies !== "always" || edge.type === "conflicts_with")))
        continue;
      if (!inverse.has(target)) inverse.set(target, new Set());
      inverse.get(target)!.add(id);
    }
  // A test needs reassessment when its subject changes. Provenance can
  // suggest an impact without making the source an executable prerequisite.
  for (const graph of graphs)
    for (const edge of graph?.edges ?? []) {
      if (!active(edge) || latest(edge).applies === "excluded") continue;
      if (certainOnly && latest(edge).applies !== "always") continue;
      if (edge.type === "verified_by" || (!certainOnly && edge.type === "derived_from")) {
        const [source, target] = edge.type === "verified_by" ? [edge.from, edge.to] : [edge.to, edge.from];
        if (!inverse.has(source)) inverse.set(source, new Set());
        inverse.get(source)!.add(target);
      }
    }
  for (const id of changed) for (const dependent of inverse.get(id) ?? []) changed.add(dependent);
  return changed;
}

// Walk each governing edge once, retaining its parent and guard. A shared
// definition can have two independent conditional paths. Never flatten them.
export function closure(graph: Graph, id: string) {
  return walk(arcs(graph.edges), [id]);
}
// Include unresolved branches in the review, never in the executable step list.
export function governingWalk(graph: Graph) {
  const index = arcs(graph.edges, true);
  return (roots: string[]) => walk(index, roots, true);
}
function walk(adjacency: ReturnType<typeof arcs>, roots: string[], review = false) {
  const reached = new Set(roots);
  const included: { parent: string; target: string; edge: Edge }[] = [],
    skipped: typeof included = [];
  const visited = new Set<string>();
  for (const parent of reached)
    for (const { edge, target } of adjacency.get(parent) ?? []) {
      const key = review && edge.type === "equivalent_to" ? edge.id + "@" + parent : edge.id;
      if (visited.has(key)) continue;
      visited.add(key);
      const item = { parent, target, edge };
      if (["excluded", "unknown"].includes(latest(edge).applies) || edge.type === "conflicts_with") {
        skipped.push(item);
        if (review && latest(edge).applies === "unknown" && edge.type !== "conflicts_with") reached.add(target);
        continue;
      }
      included.push(item);
      reached.add(target);
    }
  return { included, skipped, reached };
}
export function relationshipLines(spec: Specification, id?: string) {
  const graph = spec.graph;
  if (!graph) return [];
  const current = graph.edges.filter(active);
  const lines: string[] = [];
  if (!id && current.length) {
    lines.push(
      "Relationships · " +
        current.length +
        " current · " +
        current.filter((e) => latest(e).applies === "unknown").length +
        " uncertain · " +
        current.filter((e) => latest(e).applies === "excluded").length +
        " excluded",
    );
  }
  if (graph.affected.length && (!id || graph.affected.includes(id)))
    lines.push("Reassess affected work and earlier evidence · " + (id ?? graph.affected.join(", ")));
  if (!id) return lines;
  const rows = new Map(spec.requirements?.map((r) => [r.id, r]));
  const { included, skipped } = closure(graph, id);
  const relevant = new Set([...included, ...skipped].map((i) => i.edge.id));
  const history = graph.edges.filter((e) => relevant.has(e.id) || e.from === id || e.to === id);
  if (!history.length) return lines;
  lines.push(
    "Rules for " + id + " · Follow each condition along its branch. Exceptions affect only their named rule.",
  );
  for (const { parent, target, edge } of [...included, ...skipped]) {
    const v = latest(edge),
      row = rows.get(target),
      m = row?.meaning;
    const label = governingLabel(edge.type);
    lines.push(
      [
        parent + " → " + target,
        label,
        v.applies,
        v.scope,
        row?.text,
        m?.kind,
        m?.condition && "when " + m.condition,
        m?.exception && "except " + m.exception,
        edge.id,
      ]
        .filter(Boolean)
        .join(" · "),
    );
  }
  lines.push("Relationship history");
  for (const e of history)
    for (const v of e.versions)
      lines.push(
        [
          e.id + " v" + v.revision,
          e.from + " v" + v.fromVersion + " " + labels[e.type] + " " + e.to + " v" + v.toVersion,
          v.active ? v.applies : "retired",
          v.scope,
          v.basis,
          "[" + v.source + "] “" + v.evidence + "”",
        ]
          .filter(Boolean)
          .join(" · "),
      );
  return lines;
}
export function handoffLinks(spec: Specification) {
  const graph = spec.graph;
  if (!graph?.edges.some(active)) return [];
  const lines = [
    "Follow governing links through all levels. Preserve each condition along its path. Apply exceptions only to their named rule. Skip excluded links. Resolve unknowns before relying on them. Only ‘must wait for’ sets build order.",
  ];
  // Keep the full adjacency in the approved requirements. Index indirect
  // rules for entry points without expanding every path of a large graph.
  const adjacency = arcs(
    graph.edges.filter((e) => !["unknown", "excluded"].includes(latest(e).applies) && e.type !== "conflicts_with"),
  );
  const children = new Set([...adjacency.values()].flatMap((list) => list.map((x) => x.target)));
  let budget = 180;
  for (const id of adjacency.keys()) {
    if (children.has(id) || budget <= 0) continue;
    const direct = new Set(adjacency.get(id)!.map((x) => x.target));
    if (![...direct].some((x) => adjacency.has(x))) continue;
    const refs = [...walk(adjacency, [id]).reached].filter((x) => x !== id && !direct.has(x));
    if (refs.length && refs.length <= budget)
      lines.push(id + " · Also check through linked rules · " + refs.join(", "));
    budget -= 1 + refs.length;
  }
  return lines;
}

// Resolve temporary response positions to permanent IDs before approval.
// Only unconditional build-order links can add scheduling constraints.
export function mapSteps(spec: Specification, targets: number[][], count: number, schedule?: Schedule) {
  const rows = spec.requirements!,
    graph = spec.graph!;
  if (
    !Array.isArray(targets) ||
    targets.length !== count ||
    targets.some((t) => !Array.isArray(t) || t.some((n) => !Number.isInteger(n) || !rows[n - 1]))
  )
    throw new Error("The plan did not match steps to requirements. Use /goal resume to review it again.");
  const adjacency = arcs(graph.edges, true);
  const first = new Map<string, number>();
  const rules = targets.map((positions, i) => {
    const roots = positions.map((n) => rows[n - 1].id);
    for (const id of roots) if (!first.has(id)) first.set(id, i + 1);
    return [...walk(adjacency, roots).reached];
  });
  for (const e of graph.edges) {
    if (!active(e) || e.type !== "requires_before" || latest(e).applies !== "always") continue;
    const step = first.get(e.from),
      before = first.get(e.to);
    if (!step || !before || step === before) continue;
    if (before > step)
      throw new Error(e.to + " must come before " + e.from + ". Use /goal resume to review the step order.");
    const after = schedule?.jobs[step - 1]?.after;
    if (after && !after.includes(before)) after.push(before);
  }
  return rules;
}
