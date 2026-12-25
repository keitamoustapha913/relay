import { ReviewValidationError } from "./review-error.ts";
import { ProposalError } from "./guidance.ts";
import { createHash } from "node:crypto";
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
        throw new ProposalError("Invalid relationship evidence or scope for item " + (i + 1) + ".");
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
  review?: { at: string; state: "Supported" | "Inferred" | "Unresolved" | "Excluded" | "Retired"; reason: string };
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
export type Graph = { edges: Edge[]; affected: string[]; digest?: string };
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

function declaration(rows: Requirement[], r: Requirement, l: Link) {
  const target = rows[l.target - 1];
  const { type, flip } = canonical(l);
  const reverse = flip || (["equivalent_to", "conflicts_with"].includes(type) && r.id > target.id);
  const [a, b] = reverse ? [target, r] : [r, target];
  const k = key(a.id, type, b.id);
  const scope = l.scope?.trim() ?? "",
    applies = l.applies ?? (scope ? "conditional" : "always");
  const unique = JSON.stringify([k, scope]);
  const evidence = l.evidence ?? r.quote;
  const source = (r.quote.includes(evidence) ? r : target).source;
  return { a, b, type, k, scope, applies, unique, evidence, source };
}
function verdict(v: Version, previous?: Version) {
  const state = !v.active
    ? "Retired"
    : v.applies === "unknown"
      ? "Unresolved"
      : v.applies === "excluded"
        ? "Excluded"
        : v.basis === "explicit"
          ? "Supported"
          : "Inferred";
  const reasons: string[] = [];
  if (!v.active) reasons.push("Removed from the current review");
  else if (!previous) reasons.push("First recorded");
  else {
    if (!previous.active) reasons.push("Reactivated");
    if (previous.fromVersion !== v.fromVersion || previous.toVersion !== v.toVersion)
      reasons.push("Requirement revision changed");
    if (previous.scope !== v.scope || previous.applies !== v.applies) reasons.push("Applicability changed");
    if (previous.source !== v.source || previous.evidence !== v.evidence) reasons.push("Evidence changed");
    if (previous.basis !== v.basis) reasons.push("Basis changed");
  }
  return { state, reason: reasons.join(", ") } as const;
}
function digest(edges: Edge[]) {
  return createHash("sha256").update(JSON.stringify(edges)).digest("hex");
}
// Validate the stored graph against the independently saved requirement list.
// Never resolve an old version by its current position or silently repair a
// missing endpoint by substituting the latest version.
export function relationshipIssue(spec?: Specification): string | undefined {
  if(spec?.integrityIssue)return spec.integrityIssue;
  const rows = spec?.requirements;
  if (!spec) return;
  if (!rows || rows.some((r) => !r.revision)) {
    // Unreconciled draft positions have no permanent IDs yet.
    if (spec.graph?.digest && spec.graph.digest !== digest(spec.graph.edges))
      return "The saved relationship history has changed.";
    if (spec.graph?.edges?.length && spec.review && !spec.review.recheck?.length)
      return "This plan is not ready. A saved relationship needs its requirement revision.";
    return;
  }
  const graph = spec.graph;
  if (!graph)
    return rows.some((r) => r.meaning?.links?.length) ? "The reviewed relationships are missing." : undefined;
  if (!Array.isArray(graph.edges) || !Array.isArray(graph.affected)) return "Invalid relationship list.";
  if (graph.edges.length && !Array.isArray(spec.registry?.entries))
    return "The requirement history for these relationships is missing.";
  const current = new Map(rows.map((r) => [r.id, r]));
  const history = new Map(spec.registry?.entries.map((e) => [e.id, e]));
  if (current.size !== rows.length || history.size !== (spec.registry?.entries.length ?? 0))
    return "Duplicate requirement IDs in the relationship list.";
  const expected = new Map<string, ReturnType<typeof declaration> & { basis: Basis }>();
  for (const r of rows) {
    if (!Array.isArray(r.meaning?.links)) return "Missing relationship list for " + r.id;
    for (const link of r.meaning.links) {
      if (
        !Number.isInteger(link?.target) ||
        !rows[link.target - 1] ||
        rows[link.target - 1] === r ||
        typeof link.relation !== "string" ||
        (link.scope !== undefined && typeof link.scope !== "string") ||
        (link.evidence !== undefined && typeof link.evidence !== "string")
      )
        return "Invalid relationship on " + r.id;
      const d = declaration(rows, r, link);
      // Duplicate declarations are coalesced by connect. Contradictions
      // are sent back for source review before a plan can be approved.
      const token = JSON.stringify([d.unique, d.applies]);
      if (!expected.has(token)) expected.set(token, { ...d, basis: link.basis ?? "inferred" });
    }
  }
  const ids = new Set<string>();
  for (const edge of graph.edges) {
    if (!edge || typeof edge.id !== "string" || !/^REL-\d+$/.test(edge.id) || ids.has(edge.id))
      return "Missing or duplicate relationship ID " + edge?.id;
    ids.add(edge.id);
    const name = "Relationship " + edge.id + " · ";
    if (
      edge.from === edge.to ||
      (!relations.includes(edge.type as Relation) && edge.type !== "relates") ||
      !Array.isArray(edge.versions) ||
      !edge.versions.length
    )
      return name + "invalid endpoints, type or history.";
    for (const [i, v] of edge.versions.entries()) {
      if (
        !v ||
        v.revision !== i + 1 ||
        typeof v.active !== "boolean" ||
        !applicability.includes(v.applies) ||
        !bases.includes(v.basis) ||
        typeof v.scope !== "string" ||
        typeof v.evidence !== "string" ||
        typeof v.source !== "string"
      )
        return name + "invalid revision " + (i + 1);
      const live = v.active && i === edge.versions.length - 1;
      const ends: Requirement[] = [];
      for (const [id, n] of [
        [edge.from, v.fromVersion],
        [edge.to, v.toVersion],
      ] as const) {
        const entry = history.get(id),
          row = current.get(id);
        const version = entry?.versions?.[n - 1];
        if (
          !Number.isSafeInteger(n) ||
          n < 1 ||
          (spec.registry ? version?.revision !== n || version?.requirement?.id !== id : row?.revision !== n) ||
          (live && (row?.revision !== n || entry?.closed || (entry && entry.versions.at(-1)?.revision !== n)))
        )
          return name + "check " + id + " revision " + n + ". This version is missing or outdated.";
        ends.push(live ? row! : (version?.requirement ?? row!));
      }
      if (v.review) {
        const expectedReview = verdict(v, edge.versions[i - 1]);
        if (
          v.review.state !== expectedReview.state ||
          v.review.reason !== expectedReview.reason ||
          !Number.isFinite(Date.parse(v.review.at))
        )
          return name + "invalid review record at revision " + v.revision;
      }
      if (!v.active) {
        const prior = edge.versions[i - 1];
        if (!prior?.active || prior.fromVersion !== v.fromVersion || prior.toVersion !== v.toVersion)
          return name + "invalid retirement.";
      }
      // Older registry snapshots can retain the original wording after an
      // editorial change. Current quotes always use the reviewed rows.
      if (
        (live || !graph.digest) &&
        !ends.some(
          (r) =>
            r.source === v.source && r.quote.includes(v.evidence) && (v.evidence.trim() || r.match !== "exact"),
        )
      )
        return name + "the supporting quote does not match the recorded source.";
      if (!live) continue;
      const unique = JSON.stringify([key(edge.from, edge.type, edge.to), v.scope]);
      const token = JSON.stringify([unique, v.applies]);
      const d = expected.get(token);
      if (!d || d.basis !== v.basis || v.source !== d.source || v.evidence !== d.evidence)
        return name + "the scope, evidence or direction differs from the reviewed requirements.";
      expected.delete(token);
    }
  }
  if (expected.size) return "A reviewed relationship is missing for " + expected.values().next().value!.a.id;
  if (graph.digest !== undefined && graph.digest !== digest(graph.edges))
    return "The saved relationship history has changed.";
}
export function checkRelationships(spec?: Specification) {
  const issue = relationshipIssue(spec);
  if (issue) throw new Error(issue + " Restore the reviewed goal record before continuing.");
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
  // Reserve exact scope matches first. A changed scope at the start of
  // a reordered list must never steal a surviving relationship's ID.
  const scopes = new Set<string>();
  for (const r of rows) for (const l of r.meaning!.links) scopes.add(declaration(rows, r, l).unique);
  const changed = new Set<string>();
  const recorded = new Map<string, Scope>();
  for (const r of rows)
    for (const l of r.meaning!.links) {
      const { a, b, type, k, scope, applies, unique, evidence, source } = declaration(rows, r, l);
      const existing = recorded.get(unique);
      if (existing === applies) continue;
      if (existing)
        review.recheck!.push("Verify conflicting applicability for " + a.id + " and " + b.id + " · " + scope);
      recorded.set(unique, applies);

      const candidates = index.get(k) ?? [];
      const pos =
        candidates.find((i) => !seen.has(i) && active(prior[i]) && latest(prior[i]).scope === scope) ??
        candidates.find((i) => !seen.has(i) && latest(prior[i]).scope === scope) ??
        candidates.find((i) => !seen.has(i) && !scopes.has(JSON.stringify([k, latest(prior[i]).scope]))) ??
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
      const same =
        before &&
        before.active &&
        before.fromVersion === v.fromVersion &&
        before.toVersion === v.toVersion &&
        before.scope === v.scope &&
        before.applies === v.applies &&
        before.basis === v.basis &&
        before.source === v.source &&
        before.evidence === v.evidence;
      if (!same) {
        if (old) v.revision++;
        v.review = { ...verdict(v, before), at: new Date().toISOString() };
        edges[pos] = {
          id: old?.id ?? "REL-" + String(pos + 1).padStart(4, "0"),
          from: a.id,
          to: b.id,
          type,
          versions: [...(old?.versions ?? []), v],
        };
        if (
          previous.graph &&
          (!before?.active ||
            before.scope !== scope ||
            before.applies !== applies ||
            before.basis !== v.basis ||
            before.evidence !== v.evidence ||
            before.source !== v.source)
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
      const retired = { ...v, active: false, revision: v.revision + 1 };
      retired.review = { ...verdict(retired, v), at: new Date().toISOString() };
      edges[i] = { ...e, versions: [...e.versions, retired] };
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
  next.graph = { edges, affected, digest: digest(edges) };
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
          v.review
            ? v.review.state + " · " + v.review.reason + " · " + v.review.at
            : "Earlier record without a review date",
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
