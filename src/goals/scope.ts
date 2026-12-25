import { ReviewValidationError } from "./review-error.ts";
import { describeExpression } from "./logic.ts";
import type { Meaning, Review } from "./meaning.ts";
import type { Requirement } from "./specification.ts";
import type { Link } from "./relationships.ts";

export type CategoryRule = { child: string; parent: string; relation: "subset" | "equivalent"; evidence: string };
export type Scope = { feature: boolean; allOf: string[]; definitions: CategoryRule[] };
export const scopeGuide = `In scope mark feature=true for every described or planned capability, component or action, even when categories are unclear. Keep separate feature entries for separate subjects. Background, definitions and general rules alone are not features. Put applicable labels in categories, e.g. component:page, role:admin, operation:export, data:personal, environment:production. Reuse labels. A rule's governs is ANY of those labels, ["*"] for an explicit project-wide rule. scope.allOf adds mandatory labels that must ALL hold together, including across dimensions. Use [] for unused fields. Never split a conjunction into independent rules. Put actual runtime conditions and authorized exceptions in condition, exception and when precise the trigger of an implies expression in logic. In scope.definitions give only supported category relationships with an exact excerpt of this item's quote as evidence. child subset parent inherits parent rules. equivalent works both ways. Never infer equivalence from similar names alone. For exceptions or exclusions use explicit scoped links with source evidence. Put exceptions under exception_to on the named rule, never classify an exception as another independent global duty. Record an explicit exclusion on the affected feature when established. For a rule and a feature use only one link direction and avoid restating automatic category matches. Uncertain membership is unknown. A missing label never proves exclusion. Review scope again for new features. Flag essential gaps before approval.`;

function label(value: unknown) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > 160 ||
    /[\x00-\x1f]/.test(value) ||
    value.trim() === "*"
  )
    throw new ReviewValidationError("Invalid scope category.");
  return value.trim().toLowerCase();
}
export function readScope(raw: Scope | undefined, quote: string): Scope | undefined {
  if (raw === undefined) return;
  if (!raw || typeof raw.feature !== "boolean" || !Array.isArray(raw.allOf) || !Array.isArray(raw.definitions))
    throw new ReviewValidationError("Incomplete scope classification.");
  const definitions = raw.definitions.map((d) => {
    if (
      !d ||
      !["subset", "equivalent"].includes(d.relation) ||
      typeof d.evidence !== "string" ||
      !d.evidence.trim() ||
      !quote.includes(d.evidence)
    )
      throw new ReviewValidationError("Check the original wording of the category definition.");
    const child = label(d.child),
      parent = label(d.parent);
    if (child === parent) throw new ReviewValidationError("A category cannot define itself.");
    return { child, parent, relation: d.relation, evidence: d.evidence };
  });
  return { feature: raw.feature, allOf: [...new Set(raw.allOf.map(label))].sort(), definitions };
}
const exception = (m: Meaning) => m.links.some((l) => l.relation === "exception_to" || l.relation === "excepts");
export const scoped = (m: Meaning) => !exception(m) && !!(m.governs?.length || m.scope?.allOf.length);
const feature = (m: Meaning) => !!m.scope?.feature || (!m.scope && !!m.categories?.length);
function exceptions(rows: Requirement[]) {
  const byRule = new Map<number, number[]>();
  rows.forEach((row, i) => {
    for (const l of row.meaning!.links) {
      if (l.relation !== "exception_to" && l.relation !== "excepts") continue;
      if (!byRule.has(l.target - 1)) byRule.set(l.target - 1, []);
      byRule.get(l.target - 1)!.push(i);
    }
  });
  return byRule;
}
const uncertain = (r: Requirement) =>
  r.match !== "exact" || ["ambiguous", "conflicting", "unspecified"].includes(r.meaning!.state ?? "");

// Collapse reviewed synonyms before checking for cycles in the parent hierarchy.
function hierarchy(rows: Requirement[], review: Review) {
  const aliases = new Map<string, string>(),
    parents = new Map<string, Set<string>>();
  function root(s: string) {
    let r = s;
    while (aliases.has(r)) r = aliases.get(r)!;
    while (aliases.has(s)) {
      const next = aliases.get(s)!;
      aliases.set(s, r);
      s = next;
    }
    return r;
  }
  const defs: CategoryRule[] = [];
  for (const row of rows) {
    const rules = row.meaning!.scope?.definitions ?? [];
    if (!rules.length || row.meaning!.state === "not_applicable") continue;
    if (uncertain(row) || ["context", "example"].includes(row.meaning!.kind)) {
      review.limitations.push("Unconfirmed category definition · " + row.text);
      continue;
    }
    for (const d of rules) {
      if (d.relation === "subset") defs.push(d);
      else {
        const a = root(d.child),
          b = root(d.parent);
        if (a !== b) aliases.set(a, b);
      }
    }
  }
  const incoming = new Map<string, number>();
  for (const d of defs) {
    const a = root(d.child),
      b = root(d.parent);
    if (!parents.has(a)) parents.set(a, new Set());
    if (parents.get(a)!.has(b)) continue;
    parents.get(a)!.add(b);
    if (!incoming.has(a)) incoming.set(a, 0);
    incoming.set(b, (incoming.get(b) ?? 0) + 1);
  }
  const queue = [...incoming.keys()].filter((k) => !incoming.get(k));
  for (const k of queue)
    for (const p of parents.get(k) ?? []) {
      incoming.set(p, incoming.get(p)! - 1);
      if (!incoming.get(p)) queue.push(p);
    }
  if (queue.length !== incoming.size) {
    review.recheck!.push(
      "Verify circular category definitions around " + [...incoming.keys()].find((k) => incoming.get(k)) + ".",
    );
    parents.clear();
  }
  return { root, parents, queue };
}

function direct(rows: Requirement[]) {
  const map = new Map<number, Map<number, Link[]>>();
  rows.forEach((r, i) => {
    for (const l of r.meaning!.links) {
      const forward = l.relation === "applies_to" || l.relation === "limits";
      if (!forward && l.relation !== "constrained_by") continue;
      const rule = forward ? i : l.target - 1,
        target = forward ? l.target - 1 : i;
      if (!map.has(rule)) map.set(rule, new Map());
      const links = map.get(rule)!;
      if (!links.has(target)) links.set(target, []);
      links.get(target)!.push(l);
    }
  });
  return map;
}

export function matchesScope(any: string[], all: string[], matches: (name: string) => boolean) {
  return (!any.length || any.some(matches)) && all.every(matches);
}

export function scopeMatcher(rows: Requirement[], review: Review) {
  const { root, parents, queue } = hierarchy(rows, review);
  const rules = new Map<number, { any: string[]; all: string[] }>();
  const wanted = new Set<string>();
  rows.forEach((r, i) => {
    const m = r.meaning!;
    if (!scoped(m)) return;
    const any = m.governs ?? [],
      all = m.scope?.allOf ?? [];
    if (any.includes("*") && any.length > 1)
      throw new ReviewValidationError("Check the project-wide scope and category alternatives.");
    for (const name of [...any, ...all]) wanted.add(root(name));
    rules.set(i, { any, all });
  });
  if (!rules.size) return;
  // Cache only labels used by rules, not every ancestor of every feature.
  const cache = new Map<string, Set<string>>();
  // Children follow parents in reverse topological order, so deep shared
  // ancestry is processed once without recursion or a full transitive matrix.
  for (const name of queue.reverse()) {
    const found = new Set<string>();
    if (wanted.has(name)) found.add(name);
    for (const parent of parents.get(name) ?? []) for (const match of cache.get(parent) ?? []) found.add(match);
    cache.set(name, found);
  }
  function ancestors(name: string) {
    const key = root(name);
    return cache.get(key) ?? [key];
  }
  function membership(labels: string[]) {
    const member = new Set<string>(["*"]);
    for (const name of labels) for (const k of ancestors(label(name))) member.add(k);
    const matches = (s: string) => member.has(root(s));
    return matches;
  }
  return { rules, membership, root };
}

export function assignScopes(rows: Requirement[], review: Review) {
  const match = scopeMatcher(rows, review);
  if (!match) return;
  const links = direct(rows),
    exemptions = exceptions(rows);
  const { rules } = match;
  let gaps = 0;
  if (!rows.some((r) => feature(r.meaning!)))
    review.limitations.push("No features have been classified for these scope rules yet.");
  rows.forEach((row, i) => {
    const m = row.meaning!;
    if (!feature(m)) return;
    const labels = m.categories ?? [];
    const matches = match.membership(labels);
    for (const [j, { any, all }] of rules) {
      if (i === j) continue;
      const rule = rows[j],
        policy = rule.meaning!;
      const explicit = links.get(j)?.get(i);
      const applies = matchesScope(any, all, matches);
      const outside = [policy.state, m.state].includes("not_applicable");
      const uncertainScope = uncertain(row) || uncertain(rule);
      const trigger =
        policy.condition || (policy.logic?.[0] === "implies" ? describeExpression(policy.logic[1]) : "");
      const named = (exemptions.get(j) ?? []).filter(
        (n) =>
          !uncertain(rows[n]) &&
          rows[n].meaning!.links.some(
            (l) =>
              l.target === j + 1 &&
              l.relation === "exception_to" &&
              l.basis === "explicit" &&
              l.applies !== "unknown" &&
              l.applies !== "excluded",
          ),
      );
      const exemptionsHere = named.filter((n) =>
        links
          .get(n)
          ?.get(i)
          ?.some((l) => l.basis === "explicit" && l.applies !== "unknown" && l.applies !== "excluded"),
      );
      // A conditional exception never exempts the entire feature.
      const waived = exemptionsHere.find(
        (n) =>
          !rows[n].meaning!.condition &&
          !exemptions.has(n) &&
          !rows[n].meaning!.logic &&
          rows[n].meaning!.links.some(
            (l) =>
              l.target === j + 1 &&
              l.relation === "exception_to" &&
              l.basis === "explicit" &&
              l.applies === "always",
          ) &&
          links
            .get(n)
            ?.get(i)
            ?.some((l) => l.basis === "explicit" && l.applies === "always"),
      );
      const guard = [
        trigger && "when " + trigger,
        policy.exception && "except " + policy.exception,
        ...exemptionsHere.map((n) => "check exception · " + rows[n].text),
      ]
        .filter(Boolean)
        .join(" · ");
      if (explicit) {
        const contradictory =
          explicit.some((l) => l.applies === "excluded") && explicit.some((l) => l.applies === "always");
        if (contradictory)
          review.recheck!.push(
            "Verify the conflicting inclusion and exclusion of " + row.text + " under " + rule.text,
          );
        for (const link of explicit) {
          if (contradictory) {
            link.applies = "unknown";
            continue;
          }
          if (outside) continue;
          if (link.applies === "excluded") {
            // A feature name alone is not evidence that a matching duty is waived.
            const supported = !applies || waived !== undefined || (!named.length && !!policy.exception);
            if (link.basis !== "explicit" || !link.evidence || uncertainScope || !supported) {
              link.applies = "unknown";
              review.recheck!.push("Verify the exclusion of " + row.text + " from " + rule.text);
            }
          } else if (uncertainScope || (!applies && link.basis !== "explicit")) link.applies = "unknown";
          else if (guard && link.applies === "always") {
            link.applies = "conditional";
            link.scope = [link.scope, guard].filter(Boolean).join(" · ");
          }
        }
        continue;
      }
      if (waived !== undefined && !uncertainScope && !outside) {
        m.links.push({
          relation: "constrained_by",
          target: j + 1,
          applies: "excluded",
          scope: "Authorized exception · " + rows[waived].text,
          basis: "inferred",
          evidence: rule.quote,
        });
        continue;
      }
      if (!applies && !outside) {
        gaps++;
        continue;
      }
      const matched = [...any.filter(matches), ...all];
      const inherited = matched.filter((k) => k !== "*" && !labels.includes(k));
      const reason = outside
        ? "Outside the reviewed scope"
        : uncertainScope
          ? "Uncertain classification"
          : [
              matched.map((k) => (k === "*" ? "project-wide" : k)).join(" + "),
              inherited.length ? "inherited through " + labels.join(", ") : "",
              guard,
            ]
              .filter(Boolean)
              .join(" · ");
      m.links.push({
        relation: "constrained_by",
        target: j + 1,
        applies: outside ? "excluded" : uncertainScope ? "unknown" : guard ? "conditional" : "always",
        scope: reason,
        basis: "inferred",
        evidence: rule.quote,
      });
    }
  });
  if (gaps)
    review.limitations.push(
      gaps +
        (gaps === 1 ? " scope decision lacks" : " scope decisions lack") +
        " a confirmed match or exclusion. Check affected features before relying on them.",
    );
}

export function scopeText(m?: Meaning) {
  if (!m?.scope) return "";
  const any = m.governs ?? [],
    all = m.scope.allOf;
  return [any.length ? (any.includes("*") ? "every feature" : "(" + any.join(" or ") + ")") : "", ...all]
    .filter(Boolean)
    .join(" and ");
}

export function scopeLines(rows: Requirement[], details: boolean, id?: string) {
  if (!rows.some((r) => r.meaning?.scope)) return [];
  const rules: number[] = [],
    features: number[] = [],
    missing: string[] = [];
  const lines: string[] = [];
  rows.forEach((r, i) => {
    const m = r.meaning!;
    if (scoped(m)) rules.push(i);
    if (feature(m)) {
      features.push(i);
      if (!m.categories?.length) missing.push(r.id);
    }
    if (details && (!id || r.id === id))
      for (const d of m.scope?.definitions ?? [])
        lines.push(
          r.id +
            " · " +
            d.child +
            (d.relation === "subset" ? " belongs to " : " means the same as ") +
            d.parent +
            " · “" +
            d.evidence +
            "”",
        );
  });
  if (!rules.length && !lines.length) return [];
  const links = direct(rows),
    exemptions = exceptions(rows);
  const count = { always: 0, conditional: 0, excluded: 0, unknown: 0 };
  const unknown = new Set<string>();
  for (const j of rules) {
    const r = rows[j];
    if (!id || r.id === id) {
      lines.push("Scope S-" + r.id + " · " + scopeText(r.meaning));
      for (const n of exemptions.get(j) ?? [])
        lines.push("  Exception to " + r.id + " · " + rows[n].id + " · " + rows[n].text);
    }
    for (const i of features) {
      const target = rows[i];
      if (i === j || (id && id !== target.id && id !== r.id)) continue;
      const matches = links.get(j)?.get(i) ?? [];
      const states = matches.map((l) => l.applies ?? (l.scope ? "conditional" : "always"));
      const state =
        !states.length || states.includes("unknown")
          ? "unknown"
          : states.every((s) => s === "excluded")
            ? "excluded"
            : states.every((s) => s === "always")
              ? "always"
              : "conditional";
      count[state]++;
      if (state === "unknown") unknown.add(target.id);
      if (id)
        lines.push(
          "S-" +
            r.id +
            " → " +
            target.id +
            " · " +
            state +
            " · " +
            (matches
              .map((l) => l.scope)
              .filter(Boolean)
              .join(" / ") || (!matches.length ? "Membership or exclusion has not been established" : r.text)),
        );
    }
  }
  if (!id) {
    if (unknown.size)
      lines.push(
        "Check uncertain scope before work · " +
          [...unknown].slice(0, 20).join(", ") +
          (unknown.size > 20 ? " …" : ""),
      );
    if (details)
      lines.unshift(
        "Scope · " +
          rules.length +
          " rules · " +
          features.length +
          " reviewed features · " +
          (features.length - missing.length) +
          " classified",
        "Always " +
          count.always +
          " · Conditional " +
          count.conditional +
          " · Excluded " +
          count.excluded +
          " · Unknown " +
          count.unknown,
        ...(missing.length ? ["Missing categories · " + missing.join(", ")] : []),
      );
  }
  return lines;
}

// Absent membership is not represented by an edge. Surface these unresolved
// pairs for the selected features without materializing a project-wide matrix.
export function scopeIndex(rows: Requirement[]) {
  const links = direct(rows);
  const positions = new Map(rows.map((r, i) => [r.id, i]));
  const rules = rows.flatMap((r, i) => (r.meaning && scoped(r.meaning) ? [i] : []));
  return (selected: Set<string>) => {
    const features: number[] = [];
    for (const id of selected) {
      const i = positions.get(id);
      if (i !== undefined && rows[i].meaning?.scope?.feature) features.push(i);
    }
    const gaps = new Map<string, string[]>();
    if (!features.length) return gaps;
    for (const j of rules) {
      const missing = features.filter((i) => i !== j && !links.get(j)?.has(i));
      if (missing.length)
        gaps.set(
          rows[j].id,
          missing.map((i) => rows[i].id),
        );
    }
    return gaps;
  };
}
