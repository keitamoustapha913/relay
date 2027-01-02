import type { Goal } from "../goal.ts";
import { capture, changed, validPath, type Capture, type Snapshot } from "./evidence.ts";
import type { Criterion } from "./planning.ts";

type Outcome = "passed" | "failed" | "pending" | "blocked";
type Check = {
  id: number;
  expected: string;
  observed: string;
  evidence: string;
  covered: boolean;
  comparison: "exact" | "descriptive";
  applicability: "applies" | "absent" | "unknown";
  basis: string;
  shared_check: string;
  files: string[];
  absent_files: string[];
  rechecked: boolean;
  outcome: Outcome | "not_applicable";
};
export type SoloState = {
  outcomes: Outcome[];
  checks: Check[];
  limitations: string[];
  remaining_required: number[];
  blocker: "none" | "work" | "verification" | "restricted";
  stamps: Snapshot;
  stale: number[];
  failures: number[];
  conflicts: string[];
  clarify?: boolean;
  clarified?: boolean;
  confirmed?: boolean;
};

const text = (value: unknown): value is string => typeof value === "string" && !!value.trim();
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === "string");
const outcomes = ["passed", "failed", "pending", "blocked"];

function validate(m: SoloState, count: number, steps: number) {
  if (
    !strings(m.outcomes) ||
    m.outcomes.length !== steps ||
    m.outcomes.some((v) => !outcomes.includes(v)) ||
    !strings(m.limitations) ||
    !["none", "work", "verification", "restricted"].includes(m.blocker) ||
    !Array.isArray(m.remaining_required) ||
    new Set(m.remaining_required).size !== m.remaining_required.length ||
    m.remaining_required.some((id) => !Number.isInteger(id) || id < 1 || id > count) ||
    !Array.isArray(m.checks) ||
    m.checks.length !== count ||
    m.checks.some(
      (c, i) =>
        c.id !== i + 1 ||
        !strings([c.expected, c.observed, c.evidence, c.shared_check, c.basis]) ||
        !strings(c.files) ||
        !c.files.every(validPath) ||
        !strings(c.absent_files) ||
        c.absent_files.some((f) => !c.files.includes(f)) ||
        typeof c.covered !== "boolean" ||
        typeof c.rechecked !== "boolean" ||
        !["exact", "descriptive"].includes(c.comparison) ||
        !["applies", "absent", "unknown"].includes(c.applicability) ||
        ![...outcomes, "not_applicable"].includes(c.outcome),
    )
  )
    throw Error("Invalid Solo checkpoint. Return every approved step and criterion in order.");
}

export function satisfied(rule: Criterion["rule"], c: Check) {
  if (!text(c.evidence) || !text(c.observed) || !text(c.expected)) return false;
  if (c.outcome === "not_applicable")
    return rule === "conditional" && c.applicability === "absent" && text(c.basis);
  if (!c.covered || c.applicability !== "applies") return false;
  if (rule === "observe") return c.outcome === "passed" || c.outcome === "failed";
  return c.outcome === "passed" && (c.comparison !== "exact" || c.expected === c.observed);
}

export async function refreshEvidence(goal: Goal, signal: AbortSignal, read: Capture = capture) {
  const state = goal.solo;
  if (!state) return;
  const now = await read(
    state.checks.flatMap((c) => c.files),
    signal,
  );
  for (const c of state.checks) {
    if (changed(c.files, state.stamps, now) && !state.stale.includes(c.id)) state.stale.push(c.id);
  }
  if (state.stale.length) {
    state.clarify = false;
    state.confirmed = false;
  }
}

// Commit a new checkpoint only after validating the entire response and its dependencies.
export async function assess(goal: Goal, response: string, signal: AbortSignal, read: Capture = capture) {
  const draft = goal.autonomous!,
    criteria = draft.plan!.criteria!,
    steps = draft.plan!.steps.length;
  const m = JSON.parse(response);
  validate(m, criteria.length, steps);
  if (
    !strings(m.actions) ||
    !strings(m.evidence) ||
    m.actions.length !== steps ||
    m.evidence.length !== steps ||
    typeof m.missing !== "string"
  )
    throw Error("Missing step actions or evidence.");
  const { checks, outcomes, limitations, blocker, remaining_required }: SoloState = m;
  const prev = goal.solo;
  const conflicts: string[] = [],
    stale: number[] = [],
    open: number[] = [];
  const seen = new Map<string, Check>();
  const failures = new Set(prev?.failures);
  for (const c of checks) {
    const old = prev?.checks[c.id - 1];
    if (old) c.files = [...new Set([...old.files, ...c.files])];
  }
  const stamps = await read(
    checks.flatMap((c) => c.files),
    signal,
  );
  signal.throwIfAborted();
  for (const c of checks) {
    const old = prev?.checks[c.id - 1];
    const deferred =
      blocker === "work" && c.outcome === "not_applicable" && remaining_required.includes(c.id);
    const valid = satisfied(criteria[c.id - 1].rule, c) && !deferred;
    const key = c.evidence.trim().replace(/\s+/g, " ");
    const other = seen.get(key);
    if (
      valid &&
      other &&
      (!text(c.shared_check) ||
        c.shared_check !== other.shared_check ||
        !c.files.every((f) => other.files.includes(f)) ||
        c.files.length !== other.files.length)
    )
      conflicts.push("Unlinked duplicate evidence for criterion " + c.id);
    if (valid) seen.set(key, c);
    const dirty =
      c.files.some(
        (f) => !Object.hasOwn(stamps, f) || (stamps[f] === "absent") !== c.absent_files.includes(f),
      ) ||
      (!c.rechecked &&
        (prev?.stale.includes(c.id) ||
          !old ||
          changed(c.files, prev!.stamps, stamps) ||
          !satisfied(criteria[c.id - 1].rule, old) ||
          old.observed !== c.observed ||
          old.outcome !== c.outcome));
    if (c.outcome === "failed" && !valid) failures.add(c.id);
    // A changed/removed deliverable cannot become an acceptable verification gap.
    const lost =
      old && satisfied(criteria[c.id - 1].rule, old) && changed(old.files, prev!.stamps, stamps) && !valid;
    if (lost || (prev?.stale.includes(c.id) && !valid)) stale.push(c.id);
    if (valid && c.rechecked && !dirty) failures.delete(c.id);
    if (dirty && valid) stale.push(c.id);
    if (!valid || dirty) open.push(c.id);
    if (!valid && !deferred && (c.outcome === "passed" || c.outcome === "not_applicable"))
      conflicts.push("Unsupported result for criterion " + c.id);
  }
  if (open.length !== remaining_required.length || open.some((id) => !remaining_required.includes(id)))
    conflicts.push("Outstanding criteria must match the evidence.");
  const evidence = m.evidence.map((s: string, i: number) =>
    outcomes[i] === "passed" && text(m.actions[i]) ? s.trim() : "",
  );
  const allSteps = evidence.every(Boolean);
  if (outcomes.some((v, i) => v === "passed" && !evidence[i]))
    conflicts.push("Missing evidence for a completed step.");
  const blocked = goal.status === "blocked" && blocker !== "none" && text(m.missing);
  if (!blocked && (blocker !== "none" || text(m.missing) || goal.status === "blocked"))
    conflicts.push("Inconsistent blocker information.");
  if (failures.size && !open.length) conflicts.push("Recheck previously failed requirements.");
  const complete = allSteps && !open.length && !remaining_required.length && !conflicts.length && !blocked;
  if (goal.status === "done" && !complete)
    conflicts.push("Completion claimed with outstanding work or checks.");
  const state: SoloState = {
    checks,
    outcomes,
    limitations,
    blocker,
    remaining_required,
    stamps,
    conflicts,
    stale,
    failures: [...failures],
  };
  goal.solo = state;
  goal.autonomous = { ...draft, actions: m.actions, evidence, review: false, recovery: undefined };
  const next = goal.autonomous;
  if (complete && goal.status === "done") return;
  if (blocked && !conflicts.length && (open.length || !allSteps)) {
    if (
      draft.review &&
      prev?.blocker === blocker &&
      JSON.stringify(prev.remaining_required) === JSON.stringify(remaining_required)
    ) {
      state.confirmed = true;
      goal.note!.remaining = m.missing;
      return;
    }
    next.review = true;
    next.recovery = "Confirm this specific blocker and finish any remaining feasible work: " + m.missing;
  } else if (conflicts.length || complete || blocked) {
    state.clarify = !prev?.clarified;
    if (!state.clarify) {
      goal.status = "paused";
      goal.note!.remaining = conflicts.join(" ") || "Inconsistent completion report.";
      goal.note!.next = "Review the unresolved checkpoint and resume with guidance.";
      return;
    }
  }
  goal.status = "continue";
  goal.note!.next =
    next.recovery ||
    (state.clarify ? "Resolve conflicting results." : "Finish outstanding work and verification.");
}

export function clarify(goal: Goal, response: string) {
  const { decision, reason } = JSON.parse(response);
  if (!text(reason) || !["continue", "pause", "done"].includes(decision))
    throw Error("Invalid clarification.");
  const state = goal.solo!;
  if (!state.clarify) throw Error("No clarification pending.");
  state.clarify = false;
  state.clarified = true;
  const complete =
    !state.conflicts.length &&
    !state.stale.length &&
    !state.remaining_required.length &&
    state.blocker === "none" &&
    !text(goal.note?.remaining) &&
    goal.autonomous!.evidence!.every(Boolean) &&
    text(goal.note?.verified);
  if (decision === "done" && complete) {
    goal.status = "done";
    goal.note!.remaining = "";
    goal.note!.next = reason;
  } else {
    goal.status = decision === "continue" ? "continue" : "paused";
    goal.note!.remaining = [...state.conflicts, reason].join(" ");
    goal.note!.next =
      goal.status === "paused" ? "Resolve the conflict and resume." : "Recheck the disputed results.";
    goal.autonomous!.recovery = goal.note!.remaining;
  }
}

export function soloStatus(goal: Goal) {
  const s = goal.solo,
    accepted = goal.status === "accepted",
    done = goal.status === "done";
  const waiting = !goal.autonomous?.approved;
  const failed =
    s?.failures.length ||
    s?.outcomes.includes("failed") ||
    s?.checks.some(
      (c, i) => c.outcome === "failed" && !satisfied(goal.autonomous!.plan!.criteria![i].rule, c),
    );
  const gap = s && (s.blocker === "verification" || s.blocker === "restricted");
  const canAccept = !!(
    goal.status === "blocked" &&
    !waiting &&
    !goal.pending?.length &&
    gap &&
    s.confirmed &&
    goal.autonomous?.actions?.some(text) &&
    !failed &&
    !s.conflicts.length &&
    !s.stale.length &&
    s.remaining_required.length &&
    s.outcomes.every((o) => o === "passed" || o === "blocked") &&
    s.remaining_required.every((id) => s.checks[id - 1]?.outcome === "blocked" && !s.checks[id - 1].covered)
  );
  const implementation = waiting
    ? "Pending"
    : done || accepted || canAccept
      ? "Complete"
      : goal.status === "paused"
        ? "Paused"
        : goal.status === "blocked"
          ? "Blocked"
          : "In progress";
  const verification = waiting
    ? "Pending"
    : failed
      ? "Failed"
      : done
        ? "Passed"
        : s?.blocker === "restricted"
          ? "Restricted by permissions"
          : s?.checks.some((c) => c.covered)
            ? "Partial"
            : "Pending";
  return { implementation, verification, canAccept, accepted };
}
