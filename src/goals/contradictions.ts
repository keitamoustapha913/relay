import { compare, type Expression } from "./logic.ts";
import { governingWalk, type Graph } from "./relationships.ts";
import type { Requirement } from "./specification.ts";
const norm = (s = "") =>
  s
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, " ");
type Bound = ["gt" | "gte" | "lt" | "lte" | "eq", string, string, string];
const bound = (e?: Expression): e is Bound => !!e && ["gt", "gte", "lt", "lte", "eq"].includes(e[0]);
function incompatible(a: Bound, b: Bound): boolean {
  if (a[1] !== b[1] || a[3] !== b[3]) return false;
  if (a[0] === "eq") return !compare(b[0], a[2], b[2]);
  if (b[0] === "eq") return incompatible(b, a);
  if (a[0][0] === b[0][0]) return false;
  if (a[0][0] === "l") return incompatible(b, a);
  return compare(a[0] === "gte" && b[0] === "lte" ? "gt" : "gte", a[2], b[2]);
}
const trigger = (r: Requirement) => (r.meaning?.logic?.[0] === "implies" ? r.meaning.logic[1] : undefined);
const literal = (e?: Expression) =>
  e?.[0] === "fact" ? e[1] : e?.[0] === "not" && e[1][0] === "fact" ? "!" + e[1][1] : undefined;
const opposite = (v: string) => (v.startsWith("!") ? v.slice(1) : "!" + v);
function when(r: Requirement) {
  return (r.meaning?.groups ?? []).filter((g) => g.role === "when" && g.join === "all").flatMap((g) => g.terms);
}
export function overlap(a: Requirement, b: Requirement) {
  const environments = (r: Requirement) =>
    [...(r.meaning?.scope?.allOf ?? []), ...(r.meaning?.categories ?? [])].filter((label) =>
      label.startsWith("environment:"),
    );
  const left = environments(a),
    right = environments(b);
  if (
    left.length === 1 &&
    right.length === 1 &&
    left[0] !== right[0] &&
    [left[0], right[0]].every((label) => /^environment:(production|development|test|staging)$/.test(label))
  )
    return "apart";
  const x = trigger(a),
    y = trigger(b);
  if (literal(x) && opposite(literal(x)!) === literal(y)) return "apart";
  if (bound(x) && bound(y) && incompatible(x, y)) return "apart";
  for (const l of when(a))
    for (const r of when(b)) {
      if (norm(l.field) !== norm(r.field) || !l.field) continue;
      if (
        l.operator === "is" &&
        r.operator === "is" &&
        /^(environment|mode|platform)$/i.test(l.field) &&
        norm(l.value) !== norm(r.value)
      )
        return "apart";
      if (
        l.value === r.value &&
        ["is", "is not"].includes(l.operator) &&
        ["is", "is not"].includes(r.operator) &&
        l.operator !== r.operator
      )
        return "apart";
    }
  const scope = (r: Requirement) =>
    JSON.stringify([
      trigger(r),
      norm(r.meaning?.condition),
      norm(r.meaning?.exception),
      when(r),
      r.meaning?.scope?.allOf ?? [],
      r.meaning?.categories ?? [],
      r.meaning?.governs ?? [],
    ]);
  return scope(a) === scope(b) ? "same" : "uncertain";
}
function* parts(e: Expression): Generator<Expression> {
  if (e[0] === "all_of") {
    for (const child of e.slice(1)) yield* parts(child as Expression);
  } else yield e;
}
function outcomes(r: Requirement) {
  const m = r.meaning!,
    e = m.logic;
  if (e) return [...parts(e[0] === "implies" ? e[2] : e)];
  const result: Expression[] = [];
  for (const g of m.groups ?? []) {
    if (g.role !== "outcome" || g.join !== "all") continue;
    for (const t of g.terms) {
      const ops: Partial<Record<typeof t.operator, Bound[0]>> = {
        ">": "gt",
        "<": "lt",
        ">=": "gte",
        "<=": "lte",
        "=": "eq",
      };
      const op = ops[t.operator];
      if (op && m.kind !== "prohibited") result.push([op, t.field, t.value, t.unit]);
    }
  }
  return result;
}
export type Finding = (type: string, rows: Requirement[], reason: string) => void;
export function detect(rows: Requirement[], graph: Graph, report: Finding) {
  const walk = governingWalk(graph);
  const bounds = new Map<string, [Requirement, Bound][]>(),
    facts = new Map<string, Requirement[]>(),
    alternatives: [Requirement, string[]][] = [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const candidates = rows.filter(
    (r) =>
      r.meaning &&
      ["specified", "entailed", "conflicting"].includes(r.meaning.state ?? "specified") &&
      ["required", "constraint", "prohibited", "preference"].includes(r.meaning.kind),
  );
  const actions = new Map<string, Requirement[]>(),
    includes = new Map<string, Requirement[]>();
  function add<T>(map: Map<string, T[]>, key: string, value: T) {
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(value);
  }
  const key = (r: Requirement, v: string) => JSON.stringify([norm(r.meaning?.subject), v]);
  for (const r of candidates) {
    const m = r.meaning!,
      action = norm(m.action),
      object = norm(m.object);
    if (action && object) {
      const k = key(r, action + " " + object);
      for (const other of actions.get(k) ?? [])
        if ((other.meaning!.kind === "prohibited") !== (m.kind === "prohibited"))
          report("Direct", [other, r], "The same action is required and forbidden.");
      add(actions, k, r);
      if (/^(include|contain|show|export)$/.test(action) && m.kind !== "prohibited")
        add(includes, norm(m.subject), r);
    }
    for (const e of outcomes(r)) {
      if (bound(e)) {
        const k = key(r, e[1]);
        for (const [other, b] of bounds.get(k) ?? [])
          if (incompatible(e, b)) report("Numerical", [other, r], "No value for " + e[1] + " meets both limits.");
        add<[Requirement, Bound]>(bounds, k, [r, e]);
      }
      const v = literal(e);
      if (v) {
        for (const other of facts.get(key(r, opposite(v))) ?? [])
          report("Direct", [other, r], "Opposite results for " + v.replace(/^!/, "") + ".");
        add(facts, key(r, v), r);
      }
      if (e[0] === "any_of" || e[0] === "exactly_one_of") {
        const terms = e.slice(1).map((x) => literal(x as Expression));
        if (terms.every((t) => !!t)) alternatives.push([r, terms as string[]]);
      }
    }
  }
  for (const [r, terms] of alternatives) {
    const blockers = terms.map((t) =>
      facts.get(key(r, opposite(t)))?.find((x) => overlap(r, x) === "same" && x.meaning?.kind !== "preference"),
    );
    if (blockers.every(Boolean))
      report("Logical", [r, ...(blockers as Requirement[])], "Every allowed alternative is forbidden.");
  }
  for (const r of candidates) {
    const m = r.meaning!,
      a = norm(m.action),
      o = norm(m.object);
    if (!o || !(m.kind === "prohibited" ? /^(include|contain|show|export)$/ : /^(exclude|omit|remove)$/).test(a))
      continue;
    const matches = includes.get(norm(m.subject));
    if (!matches) continue;
    const defs = walk([r.id])
      .included.filter((i) => i.edge.type === "defined_by")
      .map((i) => byId.get(i.target)!)
      .filter((d) => d?.meaning?.kind === "definition");
    for (const other of matches) {
      const item = norm(other.meaning?.object);
      if (o === item) report("Direct", [r, other], "The same item must be included and excluded.");
      else
        for (const d of defs)
          if (item && norm(d.quote).includes(item) && norm(d.quote).includes(o))
            report(
              "Definition",
              [r, other, d],
              "Check whether the definition includes " + item + " in " + o + ".",
            );
    }
  }
}
