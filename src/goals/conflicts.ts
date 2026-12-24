import { detect, overlap } from "./contradictions.ts";
import { cycle, type Graph } from "./relationships.ts";
import { evaluate, type Truth, combine } from "./logic.ts";
import type { Requirement, Specification } from "./specification.ts";
type Edge = Graph["edges"][number];
const last = (e: Edge) => e.versions.at(-1)!;
type Assessment = {
  type: string;
  ids: string[];
  sources: string[];
  scope: string;
  reason: string;
  status: "open" | "resolved" | "check" | "closed";
  question?: string;
  winner?: string;
  link?: string;
  investigation?: string[];
};
export type Register = { id: string; key: string; versions: Assessment[] }[];
export const conflictGuide = `Review conflicts through definitions, shared terms, conditions, exceptions and earlier decisions. Use consistent subject names and fact keys across rules about the same thing. Preserve priority statements as separate exact context quotes. Never infer priority from order or convenience. For each exemption use a separate permitted item with an explicit exception_to link to only the rule it waives (including nested exemptions). In its logic encode ONLY the qualifying case, e.g. ["fact","demo_only"], and mark conditional scope. A waiver does not forbid the action. Record unresolved contradictions as conflicts_with and a conflicting ask choice targeting both rules. Keep unrelated needs separate.`;
export function current(spec: Specification) {
  return (spec.disputes ?? [])
    .map((r) => ({ ...r.versions.at(-1)!, id: r.id }))
    .filter((v) => v.status !== "closed");
}
function section(r: Requirement) {
  const c = r.citation;
  if (!c || c.more || c.locations.length !== 1) return;
  return c.locations[0].section.match(/(?:^| › )Section (\d+)\b/i)?.[1];
}
// Only accept an unqualified priority sentence grounded in the same document.
// Narrower priorities must be represented by an explicit scoped exception.
function priority(a: Requirement, b: Requirement, rows: Requirement[]) {
  if (a.source !== b.source || a.match !== "exact" || b.match !== "exact") return;
  const x = section(a),
    y = section(b);
  if (!x || !y || x === y) return;
  const precedence = new Map<string, string[]>();
  const claims = rows.flatMap((r) => {
    if (
      r.citation?.locations.length !== 1 ||
      r.citation.locations[0].start !== 1 ||
      r.source !== a.source ||
      r.match !== "exact" ||
      r.meaning?.kind !== "context" ||
      r.meaning.state !== "specified" ||
      r.meaning.condition ||
      r.meaning.exception
    )
      return [];
    const m = /^Section (\d+) (?:overrides|takes precedence over) Section (\d+)\.$/i.exec(r.quote);
    if (!m) return [];
    precedence.set(m[1], [...(precedence.get(m[1]) ?? []), m[2]]);
    const winner = m[1] === x && m[2] === y ? a : m[1] === y && m[2] === x ? b : undefined;
    return winner ? [{ winner, r }] : [];
  });
  if (claims.length !== 1) return;
  const winner = claims[0].winner === a ? x : y;
  const reachable = new Set([winner === x ? y : x]);
  for (const id of reachable) {
    if (id === winner) return;
    for (const next of precedence.get(id) ?? []) reachable.add(next);
  }
  if (
    a.meaning?.subject === b.meaning?.subject &&
    a.meaning?.kind !== "undecided" &&
    b.meaning?.kind !== "undecided"
  )
    return claims[0];
}
function exceptionIndex(edges: Edge[]) {
  const incoming = new Map<string, Edge[]>();
  for (const e of edges)
    if (e.type === "exception_to") {
      if (!incoming.has(e.to)) incoming.set(e.to, []);
      incoming.get(e.to)!.push(e);
    }
  return incoming;
}
function circular(e: Edge, index: ReturnType<typeof exceptionIndex>) {
  const queue = new Set([e.from]);
  for (const id of queue) {
    if (id === e.to) return true;
    for (const next of index.get(id) ?? []) queue.add(next.from);
  }
  return false;
}
export function investigate(spec: Specification) {
  const rows = spec.requirements!,
    review = spec.review!;
  if (!spec.graph || rows.some((r) => !r.revision)) return;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const edges = spec.graph.edges.filter((e) => last(e).active && last(e).applies !== "excluded");
  const incoming = exceptionIndex(edges);
  const records: Register = [...(spec.disputes ?? [])],
    positions = new Map(records.map((r, i) => [r.key, i]));
  const seen = new Set<string>();
  const counts = new Map<string, number>();
  for (const r of records) counts.set(r.id.split("-")[0], (counts.get(r.id.split("-")[0]) ?? 0) + 1);
  function save(prefix: string, key: string, v: Assessment) {
    key = prefix + ":" + key;
    const pos = positions.get(key),
      old = pos === undefined ? undefined : records[pos];
    const id = old?.id ?? prefix + "-" + String((counts.get(prefix) ?? 0) + 1).padStart(4, "0");
    if (seen.has(key)) return id;
    seen.add(key);
    if (JSON.stringify(old?.versions.at(-1)) === JSON.stringify(v)) return id;
    if (!old) counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
    const item = { key, id, versions: [...(old?.versions ?? []), v] };
    if (pos === undefined) records.push(item);
    else records[pos] = item;
    return id;
  }
  const source = (r: Requirement) => r.id + " v" + r.revision + " [" + r.source + "] " + r.quote;
  const checked = new Set<string>();
  for (const e of edges) {
    const v = last(e),
      a = byId.get(e.from)!,
      b = byId.get(e.to)!;
    if (!["exception_to", "supersedes"].includes(e.type)) continue;
    const exception = e.type === "exception_to",
      loop = exception && circular(e, incoming);
    const authorized =
      !loop &&
      v.basis === "explicit" &&
      v.applies !== "unknown" &&
      a.match === "exact" &&
      b.match === "exact" &&
      (a.meaning?.state === "specified" || a.meaning?.state === undefined) &&
      (exception
        ? a.quote.includes(v.evidence)
        : b.meaning?.kind === "context" &&
          /\b(replace[sd]?|supersedes?|instead of|overrides?)\b/i.test(v.evidence));
    const reason = loop
      ? "Circular exception. Check which rule applies first."
      : !authorized
        ? "Check the authority and scope before setting aside " + b.id + "."
        : exception
          ? "Waives only " + b.id + " when the stated case holds. It does not forbid the action."
          : "Replaces historical context only.";
    const record: Assessment = {
      type: exception ? "Exception" : "Replacement",
      ids: [a.id, b.id],
      sources: [source(a), source(b), e.id + " v" + v.revision + " · " + v.evidence],
      scope: v.scope || a.meaning!.condition || v.applies,
      reason,
      status: authorized ? "resolved" : "check",
      link: e.id,
    };
    save(exception ? "EXC" : "PRE", e.id, record);
    if (!authorized) review.recheck!.push(a.id + " · " + reason);
    else if (exception) checked.add(e.id);
  }
  function report(type: string, items: Requirement[], reason: string, edge?: Edge) {
    const unique = [...new Set(items)].sort((a, b) => a.id.localeCompare(b.id));
    const [a, b] = items,
      key = unique.map((r) => r.id).join(",");
    if (seen.has("CON:" + key)) return;
    const v = edge && last(edge);
    const relation = overlap(a, b);
    const scope =
      [...new Set([v?.scope, ...unique.map((r) => r.meaning!.condition)].filter(Boolean))].join(" · ") ||
      a.meaning!.subject ||
      "Shared cases";
    const entry: Assessment = {
      type,
      ids: unique.map((r) => r.id),
      sources: unique.map(source),
      scope,
      reason,
      status: "open",
    };
    const definitions = edges.filter((e) => e.type === "defined_by" && entry.ids.includes(e.from));
    entry.investigation = [
      "Compared original wording and revisions · " + unique.map((r) => r.id + " v" + r.revision).join(", "),
      "Conditions · " +
        { apart: "separate cases", same: "matching conditions", uncertain: "overlap needs confirmation" }[
          relation
        ],
      "Direct definition links · " + (definitions.map((e) => e.id).join(", ") || "none"),
      "Exception links · " +
        (entry.ids.flatMap((id) => incoming.get(id)?.map((e) => e.id) ?? []).join(", ") || "none"),
      "Decision records · " +
        ((spec.choices ?? [])
          .filter((c) => c.status === "current" && c.links.some((l) => entry.ids.includes(l.id)))
          .map((c) => c.id)
          .join(", ") || "none"),
    ];
    const dependencies = new Set(entry.ids);
    for (const id of dependencies)
      for (const e of incoming.get(id) ?? []) {
        entry.sources.push(e.id + " v" + last(e).revision + " · " + last(e).evidence);
        dependencies.add(e.from);
      }
    if (edge) entry.sources.push(edge.id + " v" + v!.revision + " · " + v!.evidence);
    const preference = unique.filter((r) => r.meaning!.kind === "preference");
    const exemption =
      unique.length === 2 &&
      edges.find(
        (e) =>
          checked.has(e.id) &&
          entry.ids.includes(e.from) &&
          entry.ids.includes(e.to) &&
          byId.get(e.from)?.meaning?.kind === "permitted",
      );
    const claim = unique.length === 2 && priority(a, b, rows);
    const ask = review.choices?.find(
      (c) =>
        c.route === "ask" &&
        c.state === "conflicting" &&
        c.targets.length === unique.length &&
        unique.every((r) => c.targets.includes(rows.indexOf(r) + 1)),
    );
    if (type === "Dependency") {
      entry.status = "check";
    } else if (relation === "apart" && unique.length === 2) {
      entry.status = "resolved";
      entry.reason = "These conditions cannot hold together. Keep both rules.";
    } else if (exemption) {
      entry.status = "resolved";
      entry.reason = "Apply only the named exception under its condition · " + exemption.id;
    } else if (
      preference.length &&
      unique.every(
        (r) =>
          r.meaning!.kind === "preference" || ["required", "prohibited", "constraint"].includes(r.meaning!.kind),
      )
    ) {
      entry.status = "resolved";
      entry.reason =
        "Keep mandatory rules. Use " + preference.map((r) => r.id).join(", ") + " only where compatible.";
    } else if (
      claim &&
      relation === "same" &&
      (!v || v.applies === "always") &&
      !incoming.has(a.id) &&
      !incoming.has(b.id) &&
      [a, b].every(
        (r) =>
          !r.meaning?.exception &&
          !r.meaning?.condition &&
          (!r.meaning?.logic || ["fact", "not", "eq", "lt", "lte", "gt", "gte"].includes(r.meaning.logic[0])) &&
          (r.meaning?.groups?.length ?? 0) <= 1 &&
          !(r.meaning?.groups ?? []).some((g) => g.role !== "outcome"),
      )
    ) {
      entry.status = "resolved";
      entry.winner = claim.winner.id;
      entry.sources.push(source(claim.r));
      entry.reason = claim.winner.id + " takes priority where both apply. " + claim.r.quote;
    } else if (
      v?.applies === "unknown" ||
      (!edge && (relation === "uncertain" || type === "Definition" || unique.some((r) => incoming.has(r.id))))
    ) {
      entry.status = "check";
      review.recheck!.push(key + " · " + reason + " Verify the shared circumstances and any exceptions.");
    } else {
      entry.question =
        ask?.question.trim() ||
        "Which rule should apply where " +
          unique.map((r) => r.id + " “" + r.text + "”").join(" and ") +
          " disagree?";
      if (!review.questions.includes(entry.question)) review.questions.push(entry.question);
    }
    if (
      ask &&
      entry.status === "resolved" &&
      unique.every((r) => r.meaning?.kind !== "undecided") &&
      !review.choices?.some((c) => c !== ask && c.question.trim() === ask.question.trim())
    ) {
      review.questions = review.questions.filter((q) => q !== ask.question.trim());
      for (const c of spec.choices ?? [])
        if (c.status === "current" && c.topic === ask.topic && c.route === "ask") c.status = "earlier";
    }
    const id = save("CON", key, entry);
    if (entry.status === "resolved") save("PRE", id, { ...entry, type: "Decision for " + id });
  }
  for (const e of edges)
    if (e.type === "conflicts_with")
      report("Reported", [byId.get(e.from)!, byId.get(e.to)!], "These instructions disagree in the same case.", e);
  for (const c of review.choices ?? [])
    if (c.state === "conflicting" && c.route === "ask" && c.targets.length >= 2) {
      const targets = c.targets.map((n) => rows[n - 1]);
      const ids = new Set(targets.map((r) => r.id));
      if (!edges.some((e) => e.type === "conflicts_with" && ids.has(e.from) && ids.has(e.to)))
        report("Reported", targets, c.reason);
    }
  const blocked = cycle(edges);
  if (blocked.length)
    report(
      "Dependency",
      blocked.map((id) => byId.get(id)!),
      "Circular mandatory ordering.",
    );
  detect(rows, spec.graph, report);
  for (const c of spec.choices ?? [])
    if (c.status === "current" && c.state === "delegated" && c.route === "use") {
      const ids = c.links.map((l) => l.id);
      save("PRE", c.id, {
        type: "Delegated choice " + c.id,
        ids,
        sources: ids.map((id) => source(byId.get(id)!)),
        scope: c.bounds,
        reason: c.value + " · " + c.reason,
        status: "resolved",
      });
    }
  for (const [i, r] of records.entries()) {
    const v = r.versions.at(-1)!;
    if (seen.has(r.key) || v.status === "closed") continue;
    if (r.key.startsWith("PRE:change:") && !seen.has("CON:" + v.ids.join(","))) continue;
    const unchanged = v.ids.every(
      (id) =>
        byId.has(id) && v.sources.some((s) => s.startsWith(id + " v") && s.endsWith(" " + byId.get(id)!.quote)),
    );
    if (
      r.id.startsWith("CON-") &&
      unchanged &&
      v.status !== "resolved" &&
      !review.resolved?.some((text) => v.ids.every((id) => text.includes(id)))
    ) {
      review.recheck!.push(r.id + " · Explain why this earlier disagreement no longer applies.");
      continue;
    }
    const retirement = spec.registry?.entries.find(
      (e) => v.ids.includes(e.id) && e.closed?.action === "retire",
    )?.closed;
    const corrected = rows.filter(
      (row) =>
        v.ids.includes(row.id) &&
        /^V[1-9]\d*$/.test(row.source) &&
        row.match === "exact" &&
        !v.sources.includes(source(row)),
    );
    const authority = retirement
      ? retirement.source + " · " + retirement.quote
      : corrected.map(source).join(" · ");
    const reason =
      authority ||
      review.resolved?.find((text) => v.ids.every((id) => text.includes(id))) ||
      "Earlier assessment. The reviewed rules or links changed.";
    records[i] = { ...r, versions: [...r.versions, { ...v, status: "closed", reason }] };
    if (authority && r.id.startsWith("CON-"))
      save("PRE", "change:" + r.id, {
        ...v,
        winner: undefined,
        question: undefined,
        type: "User change for " + r.id,
        status: "resolved",
        reason,
      });
  }
  if (records.length) {
    const changed = new Set<string>();
    for (const [i, r] of records.entries())
      if (r !== spec.disputes?.[i] && r.id.startsWith("CON-"))
        for (const id of r.versions.at(-1)!.ids) changed.add(id);
    if (spec.observations && changed.size)
      spec.observations = spec.observations.map((o) => (changed.has(o.id) ? { ...o, stale: true } : o));
    spec.disputes = records;
  }
}
export function waived(spec: Specification, id: string, facts: unknown): Truth {
  const exceptions = current(spec).filter((r) => r.type === "Exception");
  if (!exceptions.some((e) => e.ids[1] === id)) return false;
  const memo = new Map<string, Truth>();
  function visit(target: string, depth: number): Truth {
    if (depth > 100) return "unknown";
    if (memo.has(target)) return memo.get(target)!;
    memo.set(target, "unknown");
    const values: Truth[] = [];
    for (const e of exceptions)
      if (e.ids[1] === target) {
        const rule = spec.requirements?.find((r) => r.id === e.ids[0])?.meaning;
        const logic = rule?.logic;
        const trigger = logic?.[0] === "implies" ? logic[1] : rule?.kind === "permitted" ? logic : undefined;
        const applies = e.status !== "resolved" || !trigger ? "unknown" : evaluate(trigger, facts).value;
        const nested = visit(e.ids[0], depth + 1);
        values.push(combine("all_of", [applies, nested === "unknown" ? nested : !nested]));
      }
    const result = values.length ? combine("any_of", values) : false;
    memo.set(target, result);
    return result;
  }
  return visit(id, 0);
}
export function disputeLines(spec: Specification, id?: string) {
  const all = current(spec);
  if (!spec.disputes?.length) return [];
  const lines = [
    "Exceptions and conflicts · " +
      all.filter((r) => r.type === "Exception").length +
      " exceptions · " +
      all.filter((r) => r.id.startsWith("CON-")).length +
      " conflicts · " +
      all.filter((r) => r.id.startsWith("CON-") && r.status === "resolved").length +
      " resolved · " +
      all.filter((r) => r.status === "open").length +
      " awaiting a decision · " +
      all.filter((r) => r.status === "check").length +
      " to check",
  ];
  for (const r of spec.disputes) {
    const versions = id ? r.versions : [r.versions.at(-1)!];
    versions.forEach((v, i) => {
      if (id ? !v.ids.includes(id) : v.status === "closed") return;
      lines.push(
        [
          r.id + " v" + (id ? i + 1 : r.versions.length),
          v.type,
          v.status,
          v.ids.join(", "),
          v.scope,
          v.reason,
        ].join(" · "),
      );
      if (id)
        lines.push(
          ...(v.investigation ?? []),
          ...v.sources,
          ...(v.question && v.status === "open" ? [v.question] : []),
        );
    });
  }
  return lines;
}
