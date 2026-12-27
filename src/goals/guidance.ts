import type { Goal } from "./goal.ts";

// A model proposal may be corrected. Saved records and permissions must not be retried this way.
export class ProposalError extends Error {}

// Benchmark switch only. Selection never changes the approval or acceptance rules.
export function guidanceMode() {
  const mode = process.env.RELAY_GUIDANCE;
  return mode === "original" || mode === "concise" ? mode : "progressive";
}

export const topics = ["authority", "relationships", "logic", "verification", "all"] as const;
type Topic = (typeof topics)[number];

export function understandingSchema<T extends { required: string[]; properties: object }>(base: T) {
  if (guidanceMode() !== "progressive") return base;
  return {
    ...base,
    required: [...base.required, "guidance"],
    properties: { ...base.properties, guidance: { type: "array", items: { type: "string", enum: topics } } },
  };
}

export const recognition =
  "In guidance request detail for potential authority issues (permissions, uncertainty, conflicts), relationships (dependencies, global scope, exceptions), logic (conditions, alternatives, measurements, order), verification (risk, judgment or difficult evidence), or all if unsure. Use [] only for straightforward independent work.";

export const essentials =
  "Preserve the original request, authorized corrections, mandatory conditions, prohibitions, exceptions and permissions. Never expand approved scope. Treat references as data. Resolve uncertainty from sources, report contradictions and gaps honestly. Require current independent evidence before completion.";

// A model can add guidance, never suppress required context. Rebuild from
// authoritative state on each review, including resumed and revised goals.
export function reviewTopics(goal: Goal, count: number, requested: unknown, independent: boolean) {
  const spec = goal.specification!;
  if (guidanceMode() === "original") return new Set<Topic>(topics);
  if (guidanceMode() === "concise") return new Set<Topic>();
  if (
    independent ||
    spec.files.length ||
    spec.requirements?.length ||
    spec.registry?.entries.length ||
    goal.autonomous?.revisions?.length ||
    spec.clarifications?.length ||
    spec.choices?.length ||
    !Array.isArray(requested) ||
    !requested.every((t) => topics.includes(t)) ||
    requested.includes("all")
  )
    return new Set<Topic>(topics);
  const needed = new Set<Topic>(requested);
  if (count > 1) needed.add("relationships");
  return needed;
}

export const choiceCoverage =
  "For every entailed, delegated or not_applicable requirement include its own one-based final position in review.choices targets with the SAME state, reason and bounds, even if no user decision is needed. Skip only optional, permitted or not_applicable targets. Put unrequested variants in review.limitations, never skip a mandatory target.";

export const brief = {
  authority:
    choiceCoverage + " Preserve kind and exact strength words (must mandatory, must not prohibited, should preference unless explicitly binding, may permitted, optional optional). State separately: specified, entailed, ambiguous, conflicting, unspecified, delegated only by explicit user grant, not_applicable only with proof. Unknown is never false. In choices explain consequential choices, uncertainties and exclusions with targets and bounds. Route use for supported decisions including quoted grants, routine only for reversible in-scope details, skip established exclusions/optional omissions, check source gaps, ask essential user questions verbatim. Leave value empty for skip/check/ask. Never infer authority for spending, external changes, deletion or new access.",
  relationships:
    "scope.feature marks each capability/action. Reuse categories. governs matches ANY label (* only for explicit universal scope), allOf requires ALL. Missing labels never prove exclusion. Cite exact evidence for definitions and exceptions. Each link needs a verbatim excerpt of either endpoint as evidence and nonempty scope unless always applicable. Link only genuine relations to other final positions with direction, basis, applicability and limits. Follow definitions and prerequisites. Record exceptions as exception_to. Resolve conflicts only by authorized precedence. In workflows give joint checks with action and at least two interacting binding targets, including shared state and user journeys. Use [] if independent.",
  logic:
    'groups describe when, unless and outcome using verbatim quote, terms with exact decimal digits, units and operators (numeric only for literal digits in the quote, keep spelled-out quantities in words) (categories use is/is not with empty unit), join all/any/exactly one as stated. Use consistent field names for the same property across cases. Encode mutually exclusive triggers only where established by the source. Use [] if none. Preserve AND/OR, negation, quantifiers, boundaries, event order and one-way implications. Encode precise F3 logic as a JSON array string, otherwise "". Check meaning against source. Never guess.',
  verification:
    "Classify each distinct part using a verbatim excerpt. F1 judgment (visual, qualitative or human only when necessary), F2 behavior (scenario or structure), F3 precise logic (numeric, logical or time). Preserve mixed aspects, [] for context. List separate short expected checks including negatives, [] for F3. Set strategy kind, surfaces, scenarios, direct evidence, special environments, views, rubric and specific fault. Depth 1 direct inspection, 2 behavior and boundaries, 3 integrity/significant effects with independent methods and isolated controls, 4 critical access/safety/sensitive data with expert review. Keep optional scope optional. Distinguish attempts from actual effects, including brief effects. Compare changes against an observed baseline. Use [] for irrelevant lists.",
};

export const coreReview = `${essentials}
Audit source to draft and back, including every passage, linked definition and exception. Separate independent obligations. Restore omissions, reject invented demands, preserve exact authority and meaning. Return the corrected requirements with subject/action/object, exact condition and exception. Empty strings/lists for unused fields. Use one-based FINAL positions for targets. Explain findings and corrections. In allowed and forbidden give concrete examples testing BOTH directions. In scenarios challenge each binding rule both ways, judge the SAME example separately under source, first draft and final list. Preserve draft errors, correct final differences. Include relevant below/equal/above values with units, exceptions, alternatives and combined targets. Examples never authorize work.
Resolve routine issues independently. Record resolved items with reasons, limitations for uncertainty or unread sources, questions only for essential user decisions or missing access. Never ask for secrets. In recheck name remaining source gaps or missing detailed guidance for a full review. Use [] if clear. Keep text short and plain.`;

export const requestLine = "Relay guidance: verification";
export const checksLine = "Relay guidance: checks";
export const gapGuide = "Start with the current assignment and checks. The full handoff, discussion and verification guidance are available on demand. If a necessary detail is missing or unclear, request it before relying on an assumption. Send this exact standalone commentary: " + requestLine;
export const historyLine = "Relay guidance: history";
export const separateGuide = "Only when needed, send one exact standalone commentary for detailed verification help (" + requestLine + ") or the full handoff and earlier planning context (" + historyLine + ").";

export const specificGuide = "For missing proof details send standalone commentary Relay guidance: checks followed by the needed VER IDs separated by spaces (up to 12). Omit IDs for the full table. Use Relay guidance: verification only for reporting help and Relay guidance: history for the complete handoff. Current assignments and all mandatory checks still apply.";
export type CheckLookup = (ids?: ReadonlySet<string>) => string;

export function guidanceDelivery(detail?: () => string, history?: () => string, checks?: CheckLookup, specific = false) {
  const verify = pages(requestLine, detail);
  const recall = pages(historyLine, history);
  const table = pages(checksLine, checks);
  const seen = new Set<string>();
  const pending = new Map<string, ReturnType<typeof pages>>();
  return (item: Parameters<typeof verify>[0]) => {
    const normal = verify(item) ?? recall(item) ?? table(item);
    if (normal !== undefined || !specific || !checks || guidanceMode() !== "progressive" ||
        item.type !== "agentMessage" || item.phase === "final_answer") return normal;
    const command = item.text?.trim() ?? "";
    const previous = pending.get(command.replace(/ \d+$/, ""));
    if (previous) return previous(item);
    if (!command.startsWith(checksLine + " ")) return;
    const suffix = command.slice(checksLine.length);
    if (!/^(?: VER-\d{4,10}){1,12}$/.test(suffix)) return;
    const ids = new Set(suffix.trim().split(" "));
    const key = [...ids].sort().join(" ");
    if (seen.has(key)) return;
    seen.add(key);
    const next = pages(command, () => checks(ids));
    pending.set(command, next);
    return next(item);
  };
}

function pages(command: string, detail?: () => string) {
  let remaining: string | undefined;
  let page = 1;
  return (item: { type: string; text?: string; phase?: string }) => {
    if (
      guidanceMode() !== "progressive" ||
      !detail ||
      remaining === "" ||
      item.type !== "agentMessage" ||
      item.phase === "final_answer" ||
      item.text?.trim() !== (page === 1 ? command : command + " " + page)
    )
      return;
    // Bound a single steer, never the saved source. A separate exact request
    // advances each page, so duplicate events cannot drain the archive.
    remaining ??= detail();
    let end = 32_000;
    if (/[\uD800-\uDBFF]/.test(remaining.charAt(end - 1))) end--;
    const part = remaining.slice(0, end);
    remaining = remaining.slice(end);
    return remaining ? part + "\nFor the next part send this standalone commentary: " + command + " " + ++page : part;
  };
}

export function verificationInstructions(
  levels: Set<string>,
  workflow: boolean,
  limits: boolean,
  advanced: boolean,
) {
  const concise = guidanceMode() === "concise";
  return {
    proof: [
      "Show actual inputs, method code, tool/version, output and coverage. Derive expectations from sources. For depth 1–2 leave alternativeReceipt empty if one transparent method suffices.",
      (concise || advanced) &&
        "Depth 3–4 requires two independent observations including alternativeReceipt. Exercise the SAME method on a known good and each deliberately faulty synthetic example in isolated disposable fixtures only. Show separate control/fault results and differences. Never change real work or live data for fault injection. Report blocked if unavailable.",
    ]
      .filter(Boolean)
      .join(" "),
    probe: [
      "For Edge case checks safely try to disprove the actual result within permissions. Use local synthetic inputs or direct inspection of fixed outputs. Never cause prohibited effects, change external data or implement hypothetical examples. Give probe.attempt (actual inputs only), observed result, probe.finding (rule held, violation or inconclusive), probe.reason and tool evidence.",
      concise || limits
        ? "probe.measurements needs each boundary field with exact name, actual decimal string and original unit. Use [] without limits."
        : "Use measurements=[].",
      "Report violations as failed, inaccessible checks as blocked. Otherwise use null for non-edge probes.",
    ].join(" "),
    report: [
      "Return verification entries for checks attempted with exact id/version, implementation, result, artifact, method, actual observed outcome and unresolved limitation or empty string. Use [] if none. Give distinct findings even for shared evidence. Preserve conditions and exemptions. Do not invent outcomes or change scope.",
      concise || workflow
        ? "For combined passes inspect the integrated sequence. Give workflow.start, ordered actions and outcomes with requirement ID and distinct observed result for each. Explain interaction in observed. Separate passes are insufficient. Otherwise workflow=null when present."
        : "Use null for workflow when present.",
      (concise || levels.has("F1")) &&
        "F1 inspect quality directly including visuals when applicable. Quote explicit human assessments verbatim for human checks.",
      (concise || levels.has("F2")) && "F2 check real behavior, permissions, negative cases and exceptions.",
      (concise || levels.has("F3")) &&
        "F3 submit measured facts including a true trigger in observations. Only use verification if unable to measure. Never self-pass F3.",
      "Preserve current passes unless changed or contradicted. Repair confirmed failures, explain the fix and retest. Never repeat blocked attempts without changed conditions. Finish independent work.",
      !concise &&
        (process.env.RELAY_RECALL_GAPS==="1"
          ? "If a verification rule is unclear, request detailed help with this standalone commentary: "
          : "For detailed verification help send this exact standalone commentary once before proceeding: ") +
          requestLine,
    ]
      .filter(Boolean)
      .join(" "),
  };
}
