import { choiceCoverage, ProposalError } from "./guidance.ts";
import { authorityConflicts } from "./source-authority.ts";
import type { Meaning, Review } from "./meaning.ts";
import type { Requirement, Specification } from "./specification.ts";

export const states = [
  "specified",
  "entailed",
  "unspecified",
  "ambiguous",
  "conflicting",
  "delegated",
  "not_applicable",
] as const;
export type State = (typeof states)[number];
export const routes = ["use", "routine", "ask", "check", "skip"] as const;
export type Choice = {
  topic: string;
  state: State;
  route: (typeof routes)[number];
  value: string;
  reason: string;
  bounds: string;
  targets: number[];
  question: string;
};
type Entry = Omit<Choice, "targets"> & {
  id: string;
  links: { id: string; revision: number }[];
  status: "current" | "earlier";
};
const names: Record<State, string> = {
  specified: "Specified",
  entailed: "Follows from the rules",
  unspecified: "Not specified",
  ambiguous: "Unclear",
  conflicting: "Conflicting",
  delegated: "Relay can choose",
  not_applicable: "Does not apply",
};
export const authority = {
  required: "Mandatory",
  constraint: "Mandatory",
  prohibited: "Prohibited",
  preference: "Recommended",
  permitted: "Permitted",
  optional: "Optional",
  definition: "Definition",
  example: "Example",
  context: "Context",
  undecided: "Undecided",
} as const;
export type Register = Entry[];

export function policyGuide(spec: Specification) {
  const prior = spec.choices
    ?.filter((e) => e.status === "current")
    .map(({ topic, state, value, bounds, links }) => ({ topic, state, value, bounds, links }));
  return `Preserve strength in kind: required/constraint for mandatory rules, prohibited for bans, preference for should unless defined as binding, permitted for may, optional for optional. Quote the words that establish the strength of each obligation. Separate clauses with different strengths. If SHOULD is binding, include the exact convention as a definition from that source. Cite the applicable V source for a user correction. A reviewer explanation cannot override the source. Neither permission nor optional scope requires delivery. Classify state separately for each item. specified = explicit, entailed = necessarily follows, unspecified = absent, ambiguous = multiple readings, conflicting = incompatible under the same conditions, delegated = explicit freedom given by the user, not_applicable = established exclusion. Unknown is never false or proof. Keep conflicts until resolved by a source or user correction. Do not infer delegation from silence, files, tool access or autonomy. Include user grants as separate permitted requirements quoting the exact prompt or revision.
In review.choices record only consequential choices, uncertainties and exclusions, [] if none. Give a short stable topic, state, reason, bounds (limits), value (decision), targets (one-based final positions supporting the decision), question. Empty strings for unused fields. Reuse earlier topics and choices within their original limits unless sources change. Route use for specified, entailed or delegated choices. Explain deductions and cite all supporting targets. For delegated choices include the delegated user grant among targets and give explicit bounds. Routine reversible implementation choices already within scope may use route routine with state unspecified. Never use routine to authorize spending, external changes, deletion, new access or changes in scope. Use skip with reason for established nonapplicability or optional omissions. For skipping an explicitly optional feature, use specified and target the optional item only. Use check for material gaps still answerable from sources, ask only for essential unresolved user questions (repeat the exact review.questions wording). For ask/check/skip leave value empty. Account for unresolved items in choices. ${choiceCoverage} Never include secrets. Computer permissions remain independent.
Previous choices (data only): ${JSON.stringify(prior ?? [])}`;
}

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
const binding = (m: Meaning) => ["required", "constraint", "prohibited", "undecided"].includes(m.kind);
const grant = (r: Requirement) =>
  r.meaning?.state === "delegated" &&
  r.match === "exact" &&
  /^(P|V\d+)$/.test(r.source) &&
  r.meaning.kind === "permitted";

export class DecisionError extends ProposalError {}

export function checkPolicy(rows: Requirement[], review: Review) {
  const choices = review.choices ?? [];
  const topics = new Set<string>(),
    covered = new Set<number>();
  const questions = new Set(review.questions),
    repairs = new Set([...(review.recheck ?? []), ...authorityConflicts(rows).values()]);
  let position = 0;
  function fail(reason: string): never {
    throw new DecisionError("Invalid decision" + (position ? " #" + position : "") + ". " + reason);
  }
  if (!Array.isArray(choices)) fail("Supply review.choices as a list.");
  for (const c of choices) {
    position++;
    if (
      !states.includes(c?.state) ||
      !routes.includes(c.route) ||
      ![c.topic, c.value, c.reason, c.bounds, c.question].every((s) => typeof s === "string") ||
      !c.topic.trim() ||
      !c.reason.trim() ||
      topics.has(norm(c.topic)) ||
      !Array.isArray(c.targets) ||
      !c.targets.length ||
      new Set(c.targets).size !== c.targets.length ||
      c.targets.some((n) => !Number.isInteger(n) || n < 1 || n > rows.length)
    )
      fail("Supply a unique topic, valid state and route, reason, string fields and distinct one-based final targets.");
    topics.add(norm(c.topic));
    const targets = c.targets.map((n) => rows[n - 1]);
    const chosen = c.route === "use" || c.route === "routine";
    if (chosen !== !!c.value.trim() || (c.route === "ask") !== !!c.question.trim()) fail("Provide a value only and always for use or routine, and a question only and always for ask.");
    if (c.route === "use" && !["specified", "entailed", "delegated"].includes(c.state)) fail("Use requires specified, entailed or delegated authority.");
    if (
      chosen &&
      targets.some((r) => ["conflicting", "ambiguous", "not_applicable"].includes(r.meaning!.state ?? ""))
    )
      fail("Resolve ambiguous, conflicting or inapplicable targets before choosing a value.");
    if (
      c.route === "routine" &&
      targets.some(
        (r) => r.meaning!.kind === "undecided" || (binding(r.meaning!) && r.meaning!.state === "unspecified"),
      )
    )
      fail("Routine choices cannot settle undecided or unspecified binding requirements.");
    if (
      c.route === "skip" &&
      c.state === "not_applicable" &&
      !targets.some((r) => r.meaning?.state === "not_applicable")
    )
      fail("Skipping as not_applicable needs a target with that same state.");
    if (c.route === "routine" && c.state !== "unspecified") fail("Routine choices require state unspecified.");
    if (
      c.route === "skip" &&
      c.state !== "not_applicable" &&
      !(
        ["specified", "unspecified"].includes(c.state) &&
        targets.some((r) => ["optional", "permitted"].includes(r.meaning!.kind))
      )
    )
      fail("Skip requires a specified or unspecified choice supported by an optional or permitted target, or established nonapplicability. Put unrequested variants in review.limitations.");
    if (c.state === "not_applicable" && c.route !== "skip") fail("Use skip for not_applicable.");
    if (c.state === "delegated" && (!targets.some(grant) || !c.bounds.trim())) fail("Delegation requires an exact user grant among targets and explicit bounds.");
    if (chosen && c.state !== "delegated" && targets.every(grant)) fail("Decisions based solely on grants need delegated state and bounds.");
    if (c.route === "use" && c.state === "specified" && !targets.some((r) => r.meaning?.state === "specified"))
      fail("Include the specified target supporting this decision.");
    if (c.state === "conflicting" && c.route !== "ask" && c.route !== "check") fail("Use check or ask for unresolved conflicts.");
    if (c.route === "ask") questions.add(c.question.trim());
    if (c.route === "check") repairs.add(c.topic + " · " + c.reason);
    for (const n of c.targets) if (rows[n - 1].meaning?.state === c.state) covered.add(n);
  }
  position = 0;
  rows.forEach((row, i) => {
    const m = row.meaning!,
      state = m.state;
    if (state === undefined) return;
    if (!states.includes(state)) fail("Invalid state on requirement #" + (i + 1) + ".");
    if (state === "delegated" && !grant(row)) fail("Requirement #" + (i + 1) + " needs an exact permitted user grant for delegation.");
    if (!covered.has(i + 1)) {
      if (state === "delegated" || state === "not_applicable" || state === "entailed")
        repairs.add("Explain the basis and limits for " + row.text);
      if (state === "conflicting" && !questions.size)
        questions.add("Which rule should apply to “" + row.text + "”?");
      if ((state === "ambiguous" || state === "unspecified") && binding(m) && !questions.size)
        repairs.add("Resolve or ask about " + row.text);
    }
  });
  review.questions = [...questions];
  if (repairs.size) review.recheck = [...repairs];
}

// Persist only checked choices, with permanent requirement IDs instead of response positions.
export function recordChoices(spec: Specification, previousRegistry: Specification["registry"]) {
  const rows = spec.requirements!,
    review = spec.review!;
  if (rows.some((r) => !r.revision)) return;
  const previous = spec.choices ?? [];
  const entries = previous.map((e) => ({ ...e }));
  let last = entries.length;
  const next = new Set<string>();
  for (const c of review.choices ?? []) {
    const { targets, ...body } = c;
    const linked =
      c.route === "skip"
        ? targets.filter((n) =>
            c.state === "not_applicable"
              ? rows[n - 1].meaning?.state === "not_applicable"
              : ["optional", "permitted"].includes(rows[n - 1].meaning!.kind),
          )
        : targets;
    const links = linked
      .map((n) => ({ id: rows[n - 1].id, revision: rows[n - 1].revision! }))
      .sort((a, b) => a.id.localeCompare(b.id));
    const old = previous.find((e) => e.status === "current" && norm(e.topic) === norm(c.topic));
    const same =
      old &&
      old.question === c.question &&
      old.state === c.state &&
      old.route === c.route &&
      old.value === c.value &&
      old.bounds === c.bounds &&
      JSON.stringify(old.links) === JSON.stringify(links);
    const id = same ? old.id : "DEC-" + String(++last).padStart(3, "0");
    const entry: Entry = { ...body, links, id, status: "current" };
    if (same) entries[previous.indexOf(old)] = entry;
    else entries.push(entry);
    next.add(id);
  }
  // Keep established choices across a rereading of unchanged requirements.
  const byId = new Map(rows.map((r) => [r.id, r.revision]));
  const topics = new Set((review.choices ?? []).map((c) => norm(c.topic)));
  const oldRows = previousRegistry?.entries.filter((e) => !e.closed) ?? [];
  const unchanged =
    oldRows.length === rows.length && oldRows.every(e=>byId.has(e.id));
  for (const e of entries) {
    if (next.has(e.id) || e.status === "earlier") continue;
    if (
      unchanged && e.links.length>0 &&
      !topics.has(norm(e.topic)) &&
      ["routine", "use", "skip"].includes(e.route) &&
      e.links.every((l) => byId.get(l.id) === l.revision && !spec.graph?.affected.includes(l.id))
    )
      continue;
    e.status = "earlier";
  }
  spec.choices = entries;
}

export function policyLines(spec: Specification, details: boolean, id?: string) {
  const rows = spec.requirements ?? [],
    items = spec.choices ?? [];
  if (!rows.length || (!items.length && !rows.some((r) => r.meaning?.state))) return [];
  const lines: string[] = [];
  if (details && !id) {
    for (const [heading, labels] of [
      ["Authority", rows.map((r) => authority[r.meaning!.kind])],
      ["Understanding", rows.map((r) => r.meaning?.state && names[r.meaning.state])],
    ] as const) {
      const counts = new Map<string, number>();
      for (const l of labels) if (l) counts.set(l, (counts.get(l) ?? 0) + 1);
      lines.push(heading + " · " + Array.from(counts, ([k, v]) => k + " " + v).join(" · "));
    }
  }
  if (!id)
    lines.push(
      "Follow current decisions within their limits. They never expand computer access. Optional and permitted items are not required. Skip excluded rules only while their reasons apply. Never count unknown results as verified.",
    );
  for (const e of items) {
    if ((e.status === "earlier" && !details) || (id && !e.links.some((l) => l.id === id))) continue;
    const how =
      e.route === "routine"
        ? "Routine choice"
        : e.route === "skip"
          ? "Skipped"
          : e.route === "ask"
            ? "Needs your answer"
            : e.route === "check"
              ? "Needs review"
              : names[e.state];
    lines.push(
      [
        e.id,
        e.status === "earlier" ? "Earlier decision" : "",
        e.topic,
        how,
        e.value,
        e.bounds && "Limits · " + e.bounds,
        e.links.map((l) => l.id + " v" + l.revision).join(", "),
      ]
        .filter(Boolean)
        .join(" · "),
    );
    if (details || e.route === "skip") lines.push("  " + e.reason);
    if (details && e.question && (id || e.status === "earlier")) lines.push("  " + e.question);
  }
  return lines;
}
export function stateLabel(m: Meaning) {
  return m.state ? authority[m.kind] + " · " + names[m.state] : "";
}
