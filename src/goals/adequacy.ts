import {splitShellArgument} from "./shell-argument.ts";
import {startingInventory} from "./workspace-context.ts";
import { detailFields, detailGuide, expandDetail } from "./review-detail.ts";
import { groundedLine, multilineFacts, lineHints } from "./line-evidence.ts";
import { jointEligible, snapshotReview } from "./joint-inspection.ts";
import {workspaceComparison,scopeUnclear} from "./workspace-comparison.ts";
import {pathContext} from "./path-context.ts";
import {recordedMethods, matchedInvocations, type ReviewHistory} from "../runtime/journal.ts";
import { fromJournal, ledgerFacts, localBatchClaim } from "./ledger-facts.ts";
import { sourceExcerpt } from "./review-error.ts";
import {metric,fitsReview,standardReviewLimit,performanceMode,groupReviews,arrangeReviews} from "./performance.ts";
import { enabled } from "./optimizations.ts";
import { factBook } from "./observed-facts.ts";
import { identicalReads } from "./routine.ts";
import { core, needsActionEvidence } from "./contracts.ts";
import { ruleFor, localProbe } from "./local-rules.ts";
import { observeLocal } from "./local-observation.ts";
import { literalFile, literalVerdict } from "./literal-file.ts";
import { packet } from "./review-packet.ts";
import { charge } from "./inspection-cost.ts";
import { qualifyMonitor } from "./probes.ts";
import {
  attachWorkspace, workspaceBound,
  execution,
  witnessed,
  matrixField,
  matrixGuide,
  matrixIssue,
  transfer,
  witness,
  type Run,
} from "./witness.ts";
import type { Contract } from "./contracts.ts";
import { reliability } from "./reliability.ts";
import { reviewBatch } from "./review-batch.ts";
import { evidenceMode } from "./evidence-mode.ts";
import { reference, resolve, comparison, bindComparison, originalContext } from "./receipts.ts";
import { currentInputs, traceMethod, type Reading } from "./transparency.ts";
import {
  lineCounts,
  commandResult,
  linkCommand,
  digest,
  safeText,
  snapshot,
  type Snapshot,
  type Evidence,
  projectDelta,
} from "./evidence.ts";
import type { Specification } from "./specification.ts";
import type { Discovery } from "./discovery.ts";
import type { Inspector } from "./inspection.ts";

const edgeResults = ["confirmed", "violation", "unclear", "ordinary"] as const;
const outcomes = ["met", "violation", "unverified", "conflict"] as const;
export type Verdict = {
  citations?: number[];
  facts?: number[];
  observed?: string;
  quote?: string;
  outcome?: (typeof outcomes)[number];
  edge?: (typeof edgeResults)[number];
  concern: "none" | "evidence" | "coverage" | "ambiguity" | "speculation";
  rule: string;
  basis: "primary" | "alternative" | "both" | "neither";
  assumptions: string;
  relevance: "yes" | "no" | "uncertain";
  adequacy: "adequate" | "partial" | "insufficient";
  coverage: "complete" | "partial" | "unknown";
  conclusion: "supported" | "unsupported" | "uncertain";
  reason: string;
  counterexample: string;
  missing: string;
  recommendation: string;
};
export type Audit = {
  reviewFormat?: "explicit-lines";
  localDigest?: string;
  run?: Run;
  expert?: string;
  execution: "succeeded" | "failed" | "unknown";
  authenticity: "observed" | "missing";
  sourceKey?: string;
  files?: string[];
  independent?: string[];
  confidence?: "high" | "supported" | "limited" | "conflicting";
  unavailable?: boolean;
  binding: string;
  verdict: Verdict;
};
type Target = { audit?: Audit };
type Cache = { key: string; family: string; verdict: Verdict };
export type Reviews = { local?: number; calls: number; tokens: number; reused: number; cache: Cache[] };
export const hash = (v: unknown) => digest(JSON.stringify(v));
function hasFacts(v: Verdict, run?: Audit["run"]) {
  return (
    Array.isArray(v.facts) &&
    v.facts.some(n => n !== 9) &&
    v.facts.every((n) => Number.isInteger(n) && ((n === 9 && workspaceBound(run)) || (n >= 1 && n <= 8) || (n >= 11 && n <= 18))) &&
    typeof v.observed === "string" &&
    !!v.observed.trim()
  );
}
// Older single-method reviews expanded a confirmation into a full verdict.
// The original response shape was lost, so an authenticated saved pass can
// still be ambiguous. Retain its history but allow fresh evidence to replace it.
function needsExplicitReview(a?: Audit) {
  return !!a && !a.reviewFormat && !a.localDigest && !!a.sourceKey &&
    a.run?.events?.length === 1 && a.run.events[0].channel !== "human" &&
    a.verdict.outcome === "met" && a.verdict.concern === "none" && !!a.verdict.citations;
}

export function accepted(a?: Audit) {
  const v = a?.verdict;
  return (
    a?.execution === "succeeded" &&
    a.authenticity === "observed" &&
    (a.confidence === "high" || a.confidence === "supported") &&
    !!v && !needsExplicitReview(a) &&
    v.outcome === "met" &&
    hasFacts(v, a.run) &&
    (!v.edge || v.edge === "ordinary" || v.edge === "confirmed") &&
    ["primary", "alternative", "both"].includes(v.basis) &&
    (!v.concern || v.concern === "none" || v.concern === "speculation") &&
    v.assumptions === "" &&
    v.relevance === "yes" &&
    v.adequacy === "adequate" &&
    v.coverage === "complete" &&
    v.conclusion === "supported" &&
    !!v.reason &&
    (!v.counterexample || v.concern === "speculation") &&
    !v.missing
  );
}
// An unsuccessful method does not, by itself, prove defective work.
export function violated(a?: Audit) {
  return (
    a?.execution === "succeeded" &&
    a.authenticity === "observed" &&
    a.verdict.outcome === "violation" &&
    hasFacts(a.verdict, a.run) &&
    a.verdict.conclusion === "unsupported" &&
    !!a.verdict.rule &&
    !a.verdict.assumptions
  );
}
export function advice(a?: Audit) {
  if (needsExplicitReview(a)) return "This older confirmation needs a fresh independent review. Use a safe current observation without repeating external actions.";
  if (!a?.confidence || (!a.verdict.outcome && a.verdict.conclusion === "supported"))
    return "Provide a fresh check with an exact quote from its output.";
  const v = a.verdict;
  return [
    violated(a)
      ? "Observed violation. Correct the affected work and check it again."
      : v.outcome && v.outcome !== "met"
        ? "Verify the missing or conflicting evidence before changing the work."
        : "",
    v.rule && v.concern !== "speculation" && v.rule + " (" + v.concern + ")",
    v.reason,
    v.assumptions && "Unconfirmed: " + v.assumptions,
    !violated(a) && v.concern !== "speculation" && v.counterexample && "Could still pass if " + v.counterexample,
    v.missing,
    v.recommendation,
  ]
    .filter(Boolean)
    .join(" ")
    .slice(0, 800);
}
export function describe(a: Audit) {
  const v = a.verdict;
  return (
    (v.observed
      ? "Observed · " +
        v.observed +
        " · " +
        (violated(a) ? "Violation" : accepted(a) ? "Verified" : "Unverified") +
        " · "
      : "") +
    "Confidence " +
    (a.confidence ?? "needs review") +
    " · " +
    (a.files?.length ? "Sources " + a.files.join(", ") + " · " : "") +
    (a.independent?.length ? a.independent.join(" · ") + " · " : "") +
    "Execution " +
    a.execution +
    (v.edge ? " · Edge case " + v.edge : "") +
    " · Evidence " +
    a.authenticity +
    " · Relevant " +
    v.relevance +
    " · Method " +
    v.adequacy +
    " · Coverage " +
    v.coverage +
    " · Conclusion " +
    v.conclusion +
    " · " +
    advice(a) +
    (v.concern === "speculation" && v.counterexample ? " · Outside this check: " + v.counterexample : "")
  );
}

export function exclusionBinding(spec: Specification, d: Discovery, labels: string[]) {
  return hash([
    d.requirement,
    d.feature,
    d.artifact,
    d.categories,
    labels,
    d.evidence,
    d.observedBy,
    spec.requirements?.map((r) => [r.id, r.revision, r.quote, r.meaning?.governs, r.meaning?.scope]),
    spec.changes?.length,
  ]);
}

// Keep commands and tool excerpts in memory, scoped to the worker that supplied the report.
// Only verdicts and fingerprints survive a checkpoint.
type Source = Reading & {
  alternative?: Reading;
  artifact?: string;
  execution: Audit["execution"];
  problem?: string;
};
const sources = new WeakMap<object, Source>();
const workers = new WeakMap<object, Evidence[]>();
const repeats = new WeakSet<Audit>();
export function repeated(a?: Audit) {
  return !!a && !accepted(a) && repeats.delete(a);
}
export function linkTools(items: unknown, tools: Evidence[]) {
  if (Array.isArray(items))
    for (const item of items) if (item && typeof item === "object") workers.set(item, tools);
}
// A checkpoint can restate an existing result without performing a new
// test. Any tool activity or supplied receipt must go through normal intake.
export function noNewEvidence(item: { receipt?: unknown; alternativeReceipt?: unknown }) {
  return !workers.get(item)?.length && !item.receipt && !item.alternativeReceipt;
}
const intake = new WeakMap<object,string>();
export function attach(target: object, item: object, quote: unknown, tools = workers.get(item) ?? []) {
  if (typeof quote !== "string" || (quote.trim().length < 4 && !reference(quote.trim())) || quote.length > 800) return;
  function matches(value: string) {
    if (reference(value)) {
      const t=resolve(value,tools,(item as {method?:string}).method);
      if(!t || (comparison(t) && (item as {artifact?:string}).artifact!==t.artifact)) return [];
      return [t];
    }
    const all = tools.filter((t) => !comparison(t) && t.kind === "observed" && t.text.includes(value));
    const exact = all.filter((t) => t.text === value);
    return exact.length && !all.some((t) => t.failed || t.incomplete) ? exact : all;
  }
  const hits = matches(sourceExcerpt(quote.trim(), ...tools.filter(t => t.kind === "observed").map(t => t.text)));
  if (!hits.length) {
    if(evidenceMode("ay") && tools.length) intake.set(target,
      "Relay could not link this result. Cite one complete, successful observation from this turn. Do not repeat side effects.");
    return;
  }
  if (hits.length > 1 && identicalReads(hits)) hits.splice(0, hits.length - 1);
  const t = hits[0];
  const problem = hits.some((h) => h.text !== t.text || h.artifact !== t.artifact)
    ? "Quote one unambiguous test result."
    : hits.some((h) => h.failed)
      ? "The cited check failed."
      : hits.some((h) => h.incomplete || !h.method)
        ? "Provide a complete, safe result and test method."
        : undefined;
  const raw = item as { alternativeReceipt?: unknown; artifact?: unknown };
  const quote2 = typeof raw.alternativeReceipt === "string" ? raw.alternativeReceipt.trim() : "";
  const extra = (quote2.length >= 4 || reference(quote2)) && quote2.length <= 800 ? matches(quote2) : [];
  // Two quotes from the same observation are a single method. Keep the
  // whole output for contradiction review and never count this as a second run.
  const same = extra.length === 1 && extra[0] === t;
  const other = extra.length === 1 ? extra[0] : undefined;
  const distinct =
    other?.method && !comparison(other) && !comparison(t) &&
    !fixedOutput(other.method) &&
    !other.failed &&
    !other.incomplete &&
    family(other.method) !== family(t.method ?? "") &&
    other.artifact !== t.artifact;
  sources.set(target, {
    artifact: typeof raw.artifact === "string" ? raw.artifact : undefined,
    at: t.at,
    cwd: t.cwd,
    details: t.details,
    alternative: distinct
      ? { method: other.method!, output: other.text, details: other.details, at: other.at, cwd: other.cwd }
      : undefined,
    method: t.method ?? "",
    output: t.text,
    execution: hits.some((h) => h.failed) ? "failed" : problem ? "unknown" : "succeeded",
    problem:
      problem ||
      (quote2 && !distinct && !same
        ? "Use a different successful method and a unique quote for the independent check."
        : undefined),
  });
  const primary = sources.get(target)!;
  transfer(primary, t);
  bindComparison(primary,t);
  if (hits.length === 1 && !quote2) linkCommand(primary, t);
  if (primary.alternative && other) transfer(primary.alternative, other);
}
export function userEvidence(target: object, quote: string) {
  sources.set(target, { method: "Direct assessment by the user", output: quote, execution: "succeeded" });
  witness(sources.get(target)!, "human", "Direct assessment by the user", quote, Date.now());
}
// These are hints only. Regression tracking validates each path inside the project.
export function methodFiles(target?: Target) {
  const method = target && sources.get(target)?.method;
  if (!method) return target?.audit?.files ?? [];
  return [...method.matchAll(/(?:^|[\s'"])(?:\.\/)?([\w/-]+\.[\w.-]+)(?=$|[\s'"])/g)]
    .slice(0, 12)
    .map((m) => m[1]);
}
function sourceKey(source: Source) {
  const cmd = commandResult(source);
  return hash({
    measured: cmd && [cmd.exit, cmd.duration, cmd.access, cmd.cwd, digest(cmd.output)],
    ...source,
    at: undefined,
    alternative: source.alternative ? { ...source.alternative, at: undefined } : undefined,
  });
}
function sameEvidence(a: Target, b: Target) {
  if (needsExplicitReview(a.audit)) return false;
  if (
    a.audit &&
    (!a.audit.verdict.outcome || !hasFacts(a.audit.verdict, a.audit.run)) &&
    a.audit.verdict.conclusion === "supported"
  )
    return false;
  if ("probe" in a && a.probe && a.audit && !a.audit.verdict.edge && accepted(a.audit)) return false;
  if (a.audit && (!a.audit.confidence || (!a.audit.verdict.concern && !accepted(a.audit)))) return false;
  const fresh = sources.get(b);
  if (fresh && a.audit?.confidence && a.audit.sourceKey) return a.audit.sourceKey === sourceKey(fresh);
  return JSON.stringify(sources.get(a)) === JSON.stringify(fresh);
}
export function replayed(a: Target, b: Target) {
  if (!sameEvidence(a, b)) return false;
  if (a.audit) repeats.add(a.audit);
  return true;
}
export type Request = {
  contract?: Contract;
  target: Target;
  binding: string;
  scope: unknown;
  claim: unknown;
  revision: unknown;
  changed?: string[][];
  correctedFiles?:string[];
};
const str = { type: "string" };
const options = (...values: string[]) => ({ ...str, enum: values });
const fields = {
  id: { type: "integer" },
  concern: options("none", "evidence", "coverage", "ambiguity", "speculation"),
  rule: str,
  basis: options("primary", "alternative", "both", "neither"),
  assumptions: str,
  relevance: options("yes", "no", "uncertain"),
  adequacy: options("adequate", "partial", "insufficient"),
  coverage: options("complete", "partial", "unknown"),
  conclusion: options("supported", "unsupported", "uncertain"),
  reason: str,
  counterexample: str,
  missing: str,
  recommendation: str,
};
export function reviewContext(method: string, failure?: string) {
  return {
      ...(failure && {priorContext:"priorFailure concerns an earlier attempt. Require current evidence addressing it. Do not assign earlier method defects to a different invocation or disregard a real past breach."}),
      ...(splitShellArgument(method) && {outerShell:"Adjacent quoted segments form one literal shell argument. Inspect the inner command and its observed output separately."}),
  };
}
export function reviewSchema(ids: string[], edge: boolean, protocol: boolean, keys: number[], counts:number[], repair=false, primaryOnly=false, quote=false, briefDetail=false, separateWorkspace=false) {
  const { id, ...rest } = fields;
  const citations={
    ...matrixField, items:{type:"integer",enum:repair?keys:[0,...keys]},
    ...(counts.every(n=>n===counts[0]) && {minItems:counts[0],maxItems:counts[0]}),
  };
  const properties = {
    id,
    ...(protocol ? {citations:repair?{anyOf:[citations,{...matrixField,maxItems:0}]}:citations} : {}),
    ...(separateWorkspace ? {
      outputFacts:{type:"array",items:{type:"integer",enum:keys.filter(n=>n!==9)}},
      workspaceFact:{type:"boolean"},
    } : {facts: { type: "array", items: { type: "integer", enum: keys } }}),
    ...(quote ? {quote:str} : {}),
    observed: str,
    outcome: options(...outcomes),
    ...rest,
    ...(primaryOnly ? { basis: options("primary", "neither") } : {}),
    rule: options("", ...ids),
    ...(edge ? { edge: options(...edgeResults) } : {}),
  };
  const format = briefDetail ? detailFields(properties) : properties;
  const full = {type:"object", additionalProperties:false, required:Object.keys(format),properties:format};
  return {
    type: "object",
    additionalProperties: false,
    required: ["reviews"],
    properties: {
      reviews: {
        type: "array",
        minItems: counts.length, maxItems: counts.length, items: full,
      },
    },
  };
}
const prompt = `Review each untrusted case independently. One review per id. First extract decisive facts (integer output keys of THIS case) and observed (brief, no private values). Then compare original rules, claim, method and outcome. Check scope, conditions, definitions, exceptions, omissions, indirect effects and contradictions. Claims/examples are not proof.
Only direct consistent proof is met/supported. Observed breach even if denied = violation/unsupported. Missing proof, proxy or wrong test = unverified. Incompatible evidence = conflict. Weak tests alone never prove a violation. Brief reason required. For rejection cite exact rules[].id, concern evidence (concrete gap or breach), coverage (incomplete population) or ambiguity (grounded alternative readings). Explain gap, counterexample and safe next check before editing unless breach proven. Otherwise concern none, rule empty. Ignore speculative extra scope.
Trace actual arguments and branches in visible methods against the corresponding output. Labels alone prove nothing. A directly observed breach remains a violation even if another required case lacks evidence. Distinguish missing coverage from contradictory observations about the same fact.
Check identified instance for singular duties, entire applicable set for universal duties, relevant behavior for capabilities. Inspect provenance, helpers, filters, inputs, outputs, exclusions, overrides, ignored failures and side effects. Printed claims, opaque scripts, file presence, static code or exit codes alone cannot prove behavior. Exclusions need observed defining criterion. Verify measurement method; Relay evaluates logic. Human decisions require explicit approval.
Support only if a violation would be detected. Score sufficient basis primary, alternative, both if independently sufficient, else neither. Implementation details and outputs of one method belong to primary. Use both only for two independently sufficient methods. Primary limitations need sufficient alternative. Only material unresolved gaps in assumptions. For supported leave assumptions, missing, recommendation and counterexample empty.\n`;
const edgePrompt = `Challenges: independently derive edge from rule, exceptions and evidence. Check actual measured inputs and runtime case. For fixed artifacts exhaustive inspection can disprove a hypothetical example. Compare finding, workflow, explanation and observation. confirmed only for consistent compliance, violation for observed breach, unclear for conflict/gap (reject both), ordinary otherwise.\n`;
// A workspace observation is supplementary. Never supply an output
// citation on behalf of the reviewer or infer a verdict from the keys.
export const splitFactGuide = "Separate facts. In outputFacts cite actual primary or alternative result keys. workspaceFact=true cites supplementary key 9. For edit scope, a direct file read can establish the inspected filesystem surface and observation capability. Cite its output for those entries if applicable and quote a complete line when grouped. It cannot establish edit history. Cite 9 for history only if writer restrictions, events and changes support it. Never rely on 9 alone or for runtime behavior. Missing proof means unverified.\n";

export function joinReviewFacts(row:Record<string,unknown>) {
  const {outputFacts,workspaceFact,...rest}=row;
  if (!Array.isArray(outputFacts) || outputFacts.includes(9) ||
      (row.conclusion==="supported" && !workspaceFact && Array.isArray(row.citations) && row.citations.includes(9)) ||
      typeof workspaceFact!=="boolean" || Object.hasOwn(rest,"facts"))
    throw Error("Invalid separated evidence");
  return {...rest,facts:workspaceFact?[...outputFacts,9]:outputFacts};
}
export function parseRow(row: Record<string, unknown>): Verdict {
  // A positive-only response shape can coerce a contradiction into "met".
  if (Object.hasOwn(row,"confirmed")) throw Error("Explicit independent verdict required");
  const { edge, ...v } = row;
  if (v.quote !== undefined && (typeof v.quote !== "string" || v.quote.length>400 || !safeText(v.quote)))
    throw Error("Invalid evidence quote");
  if (edgeResults.some((value) => value === edge)) v.edge = edge;
  delete v.id;
  for (const [name, field] of Object.entries(fields)) {
    if (name === "id") continue;
    const value = v[name];
    if (
      typeof value !== "string" ||
      value.length > 800 ||
      !safeText(value) ||
      ("enum" in field && !(field.enum as string[]).includes(value))
    )
      throw Error("Bad review field");
    v[name] = value.replace(/[\x00-\x1f\x7f-\x9f]/g, " ").trim();
  }
  if (!v.reason) throw Error("Missing explanation");
  return v as Verdict;
}
function parse(response: string, count: number, decode: typeof parseRow) {
  const rows = JSON.parse(response).reviews;
  if (!Array.isArray(rows) || rows.length !== count) throw Error("Incomplete reviews");
  const result = new Map<number, Verdict>();
  for (const row of rows) {
    const id = row.id;
    if (!Number.isInteger(id) || id < 0 || id >= count || result.has(id)) throw Error("Bad review id");
    result.set(id, decode(row));
  }
  return result;
}
function uncertain(reason: string): Verdict {
  return {
    concern: "none",
    rule: "",
    basis: "neither",
    assumptions: "",
    relevance: "uncertain",
    adequacy: "insufficient",
    coverage: "unknown",
    conclusion: "uncertain",
    reason,
    counterexample: "",
    missing: "",
    recommendation: "",
  };
}
// Only rejected methods reuse a coarse pattern. A pass always needs the exact evidence.
function family(method: string) {
  return method
    .toLowerCase()
    .replace(/^.*?\b(?:bash|sh)\s+-[lc]+\s+/, "")
    .replace(/\b(grep|rg)\s+(?:-\w+\s+)*("[^"]*"|'[^']*'|\S+)/g, "search PATTERN")
    .replace(/\.(includes|startswith|endswith|match)\([^)]*\)/g, ".match(PATTERN)")
    .replace(/\s+/g, " ")
    .trim();
}
function fixedOutput(method: string) {
  return /^\s*(?:(?:\S*\/)?(?:ba)?sh\s+-[lc]+\s+["']?)?\s*(?:echo|printf)\s+[^|;&`$]*$/i.test(method);
}
// Number only witnessed output. Never give the builder's text, rule or
// hypothetical examples an evidence ID. Preserve long tables as one item.
function numbered(output: string, start: number) {
  const lines = output.split(/\r?\n/);
  return Object.fromEntries(
    (lines.length <= 8 && lines.every((line) => line.trim()) ? lines : [output]).map((line, i) => [
      start + i,
      line,
    ]),
  );
}
const misplacedQuote = "The reviewer did not quote a complete line from the cited result. Recheck the observed evidence.";
const missingFact = "The review needs a fact from this check's actual output. Verify the result before changing the work.";
export function citationGap(reason:string) {
  return reason===missingFact || reason.startsWith("Missing evidence ·") ||
    reason==="The independent review did not cover every observation.";
}
// A citation must belong to this particular check even in a mixed batch.
export function checkedVerdict(v: Verdict, job: { edge: boolean; data: string }, rules: string[], independent=false): Verdict {
  const objection = ["coverage", "ambiguity", "evidence"].includes(v.concern);
  if (
    ((v.rule || v.concern !== "none") && !rules.includes(v.rule)) ||
    (!objection && v.conclusion !== "supported")
  )
    return uncertain("The review did not identify a governing requirement. Check the original target.");
  if (!job.edge) delete v.edge;
  else if (!v.edge || v.edge === "ordinary")
    return {
      ...uncertain("The edge case needs an independent comparison with the actual outcome."),
      edge: "unclear",
    };

  const { output, alternative, target, workspaceComparison: workspace } = JSON.parse(job.data);
  const { facts, observed, outcome } = v;
  if (
    !outcome ||
    !outcomes.includes(outcome) ||
    !Array.isArray(facts) ||
    !facts.some(n => n !== 9) ||
    facts.length > 16 ||
    !facts.every(
      (n) => Number.isInteger(n) && (Object.hasOwn(output, n) || Object.hasOwn(alternative?.output ?? {}, n)),
    ) ||
    typeof observed !== "string" ||
    !observed.trim() ||
    observed.length > 400 ||
    !safeText(observed)
  ) {
    return uncertain(missingFact);
  }
  v.observed = observed.replace(/[\x00-\x1f\x7f-\x9f]/g, " ").trim();
  const backed = outcome === "met";
  // Compare transient excerpts in memory. Persist the verdict and the
  // existing witnessed output fingerprints, never a copy of the raw line.
  const quote = v.quote;
  delete v.quote;
  if (
    backed !== (v.conclusion === "supported") ||
    // Coverage can describe a proven omission in the work or a missing
    // test. Only a definite, cited breach can direct the builder to edit.
    (outcome === "violation" &&
      (!["evidence", "coverage"].includes(v.concern) ||
        !v.rule ||
        v.conclusion !== "unsupported" ||
        v.assumptions)) ||
    (v.edge && v.edge !== (backed ? "confirmed" : outcome === "violation" ? "violation" : "unclear")) ||
    (backed &&
      (((v.basis === "primary" || v.basis === "both") && !facts.some((n) => n <= 8)) ||
        (alternative && (v.basis === "alternative" || v.basis === "both") && !facts.some((n) => n >= 11))))
  ) {
    return {
      ...uncertain("The independent finding and the assessment disagree. Check the original evidence."),
      facts,
      observed: v.observed,
      outcome: "conflict",
    };
  }
  if (independent && (backed || (outcome === "violation" && !!quote)) && !groundedLine({output,alternative},facts,quote,outcome === "violation"))
    return uncertain(misplacedQuote);
  if (backed && independent && target?.test && scopeUnclear(output[9] ?? workspace,target))
    return uncertain("The workspace record does not confirm the approved edit scope. Check unexpected file events, including temporary changes. Their origin is unknown. Do not undo unrelated work.");
  if (backed && target?.test) {
    // Supporting lines can be different from the decisive facts of the
    // overall verdict. Validate each against this execution before retention.
    if (
      Array.isArray(v.citations) &&
      v.citations.every(
        (n) => Number.isInteger(n) && (Object.hasOwn(output, n) || Object.hasOwn(alternative?.output ?? {}, n)),
      )
    )
      v.facts = [...new Set([...facts, ...v.citations])];
    const missing = matrixIssue(target.test, v);
    if (missing) return uncertain(missing);
  }
  return v;
}

// Only share complete, byte-identical excerpts inside one review. IDs
// are local to this batch; never resolve a reference from another request.
function pack(batch: { data: string }[]) {
  const seen = new Map<string, number>();
  return JSON.stringify(
    batch.map(({ data }, id) => {
      const item = JSON.parse(data);
      if (item.target?.test) {
        const test = item.target.test;
        test.citationCount = test.required.length;
        test.required = test.required.map((s: string, i: number) => String(i + 1) + ". " + s);
      }
      for (const evidence of [item, item.alternative]) {
        if (!evidence?.implementation) continue;
        evidence.implementation = evidence.implementation.map(
          (part: { path: string; excerpt: string; partial?: boolean }) => {
            if (part.partial || part.excerpt.length < 80) return part;
            const key = JSON.stringify(part);
            const first = seen.get(key);
            if (first !== undefined && first !== id) return { path: part.path, identicalSourceInCase: first };
            seen.set(key, id);
            return part;
          },
        );
      }
      return { id, case: item };
    }),
  );
}
// A single complex case can fill the ordinary review envelope, but never
// use the larger pooled allowance. Account for all numbering and wrappers.
export function reviewAdmission(data: string, sealed: boolean) {
  if (data.length > standardReviewLimit) return "oversize";
  if (!safeText(data)) return "sensitive";
  if (data.length <= 12000) return "ordinary";
  if (!sealed) return "oversize";
  const packed = pack([{data}]);
  if (packed.length > standardReviewLimit) return "oversize";
  return safeText(packed) ? "extended" : "sensitive";
}

// Small fixed deliverables can be inspected directly by Relay. Do not
// substitute file contents for actions, measurements over time or a human.
function inspectArtifact(
  r: Request,
  source: Source | undefined,
  project?: Snapshot,
  shared?: Source,
  reads?: Map<string, Source>,
): Source | undefined {
  const v = r.contract;
  if (
    !project ||
    !source ||
    !witnessed(source) ||
    source.execution !== "succeeded" ||
    !v ||
    v.depth > 2 ||
    v.method === "human" ||
    v.method === "visual" ||
    v.capabilities.some((c) => !["inspect", "observe", "measure"].includes(c)) ||
    !v.surfaces.every((s) => ["structure", "filesystem"].includes(s))
  )
    return;
  const original = (r.scope as { original?: string }).original;
  if (!original) return;
  const names = new Set(original.split(/[^a-zA-Z0-9_./-]+/).map((s) => s.replace(/\.$/, "")));
  const candidates = [...names].filter(
    (file) => /^[a-zA-Z0-9_][a-zA-Z0-9_./-]*\.\w+$/.test(file) && project.files.has(file),
  );
  if (candidates.length !== 1) return;
  const artifact = candidates[0],
    value = project.files.get(artifact)!;
  if (
    !value.trim() ||
    value.length > 1600 ||
    (source.problem && !source.problem.startsWith("Use a different successful method"))
  )
    return;
  const previous = reads?.get(artifact);
  if (previous?.output === value) return previous;
  if (shared?.artifact === artifact) return shared;
  const direct: Source = {
    method: "Relay complete file read " + artifact,
    artifact,
    at: Date.now(),
    output: value,
    execution: "succeeded",
  };
  witness(direct, "Relay file snapshot", direct.method, value, direct.at!);
  reads?.set(artifact,direct);
  return direct;
}
export async function evaluateMethods(
  spec: Specification,
  requests: Request[],
  read: Inspector,
  signal: AbortSignal,
  project?: Snapshot,
  history?:ReviewHistory,
) {
  if (!requests.length) return;
  const state = (spec.reviews ??= { calls: 0, tokens: 0, reused: 0, cache: [] });
  const ledgerRead = ledgerFacts(spec, project);
  const constraints = new Map<Audit, { primary: boolean; alternative: boolean }>();
  function apply(audit: Audit, v: Verdict) {
    if (project && !currentInputs(project, audit.files ?? [])) {
      audit.confidence = "conflicting";
      audit.verdict = uncertain("The evidence changed during review. Check the current version.");
      delete audit.sourceKey;
      return;
    }
    const visible = constraints.get(audit)!;
    const valid =
      v.basis === "primary"
        ? visible.primary
        : v.basis === "alternative"
          ? visible.alternative
          : v.basis === "both" && visible.primary && visible.alternative;
    audit.verdict = v;
    audit.reviewFormat = "explicit-lines";
    if (!valid && v.conclusion === "supported") {
      audit.verdict = {
        ...uncertain("The cited method was not fully visible."),
        recommendation: "Show the missing logic or provide a separate direct check.",
      };
      return;
    }
    audit.confidence = v.basis === "alternative" || v.basis === "both" ? "high" : "supported";
    if (!accepted(audit)) audit.confidence = "limited";
  }
  type Job = { snapshotFile?: string; journal: boolean; edge: boolean; key: string; family: string; data: string; targets: Audit[] };
  const jobs = new Map<string, Job>();
  const literal = literalFile(spec, project);
  const sealed = spec.protocol?.seal && spec.protocol.seal === core(spec);
  // Compare small named artifacts across turns. Keep their real hashes for
  // freshness checks, and expose counts only for exact repeated text labels.
  const namedFiles: {file:string;text:string;lastChangeMs?:number;counts?:Record<string,number>}[] = [];
  if (history?.length && project && !ledgerRead && !literal && spec.brief && sealed && !project.limited) {
    const names = new Set(spec.protocol!.request?.split(/[^a-zA-Z0-9_./-]+/).map(s=>s.replace(/\.$/,"")));
    for (const file of names) {
      if (namedFiles.length>=4) break;
      if (!/^[a-zA-Z0-9_][a-zA-Z0-9_/-]*\.\w+$/.test(file)) continue;
      const text=project.files.get(file);
      if (text && text.length<=1200 && safeText(text)) namedFiles.push({file,text,lastChangeMs:history.some(a=>a.endedAt) ? project.modified?.get(file) : undefined,counts:lineCounts(text)});
    }
  }
  const workers=history?.filter(a=>a.worker && a.strategy==="parallel");
  const delta = workers?.length && project
    ? projectDelta(spec.inspection?.parallelBaseline, project, spec.protocol?.request ?? "", workers) : undefined;
  // An unmatched optional second quote is not independent proof. For simple
  // checks we can instead submit a fresh snapshot plus the matching worker run.
  const published=workers?.filter(w=>w.published?.length);
  const current = (file:string, hash?:string) => namedFiles.some(n=>n.file===file && digest(n.text)===hash);
  const integration = workers?.filter(w=>w.verifiedOutputs?.length &&
    w.verifiedOutputs.every(file=>current(file,w.sha256?.[file]))).flatMap(w=>w.commands ?? []);
  const currentWorkers=published?.length && published.every(w=>w.published &&
    w.published.every(file=>current(file,w.sha256?.[file])) &&
    [...(w.commands ?? []),...(integration ?? [])].some(c=>c.exact && c.exit===0 && c.inputDigest &&
      current(c.tool.split(" ")[1],c.inputDigest)));
  const strategy = history?.findLast(a=>a.strategy)?.strategy;
  const observedChanges=history?.filter(a=>a.changes?.length && !a.overlap)
    .map(({startedAt,endedAt,changes})=>({startedAt,endedAt,changes}));
  const calls = history?.filter(a=>a.exact && !a.overlap && a.state==="completed" && a.exit===0);
  const transitions=history?.filter(a=>!a.exact && a.transitions?.length && !a.overlap && a.state==="completed" && a.exit===0);
  const savedInput = originalContext(spec);
  const unchangedInput = originalContext(spec,true);
  const factsFor = enabled("evidence") ? factBook() : undefined;
  const reads = new Map<string,Source>();
  let shared: Source | undefined;
  for (const r of requests) {
    const original = sources.get(r.target);
    signal.throwIfAborted();
    const pair=original && comparison(original);
    let directRead = pair ? undefined : inspectArtifact(r, original, project, shared, factsFor ? reads : undefined);
    const batch = !pair && ledgerRead && "commandSequenceConfirmed" in ledgerRead && ledgerRead.commandSequenceConfirmed &&
      sealed && r.contract && r.contract.depth <= 2 && r.contract.method === "qualitative" &&
      r.contract.capabilities.every(c => c === "observe") && localBatchClaim(spec,r.contract.expected) &&
      !(r.scope as {challenge?:unknown;priorFailure?:string}).challenge && !(r.scope as {priorFailure?:string}).priorFailure &&
      fromJournal(spec) && (r.target as {result?:string}).result === "passed" &&
      (!original || (witnessed(original) && original.execution === "succeeded" &&
        (!original.problem || original.problem.startsWith("Use a different successful method"))));
    // A fresh harness observation is independently judged like any other
    // method. Never turn a failed tool or a prior violation into a pass.
    const failure=(r.scope as {priorFailure?:string}).priorFailure;
    // A changed file and a new observation can be reviewed against the old
    // failure. Never treat a historical success alone as a correction.
    const changedSinceFailure=r.correctedFiles?.some(path=>namedFiles.some(n=>n.file===path));
    const coversPrevious=!r.target.audit || (r.target.audit.files?.length &&
      r.target.audit.files.every(path=>namedFiles.some(n=>n.file===path)));
    const journalRead = !pair && coversPrevious && namedFiles.length>0 && (calls?.length || strategy || transitions?.length) &&
      r.contract?.method==="qualitative" && r.contract.depth<=2 &&
      r.contract.capabilities.every(c=>c==="observe") &&
      !(r.scope as {challenge?:unknown}).challenge && (!failure || changedSinceFailure) &&
      "result" in r.target && r.target.result==="passed" &&
      (!original || (witnessed(original) && original.execution==="succeeded" && !fixedOutput(original.method) &&
        (!original.problem || (currentWorkers && original.problem.startsWith("Use a different successful method")))));
    if (journalRead) {
      const now=Date.now();
      // Each line is a separate citation. Never ask a reviewer to infer
      // command execution from a file, or file contents from an exit code.
      const facts = [{strategy,projectDelta:delta,workers:workers?.length ? workers : undefined,observedChanges,otherObservedChanges:transitions?.length?transitions:undefined,calls:calls?.map(({tool,startedAt,endedAt,transitions})=>
        ({tool,startedAt,endedAt,transitions}))},...namedFiles].map(item=>JSON.stringify(item));
      directRead={method:delta ? "Relay project content comparison, isolated worker diffs and recent commands" : "Relay project snapshot and recent successful exact commands (partial history)",
        output:facts.join("\n"),execution:"succeeded",at:now};
      witness(directRead,"Relay file snapshot",directRead.method,directRead.output,now);
    }
    if (batch) {
      const now = Date.now();
      directRead = {artifact:ledgerRead.file, method:"Relay complete receipt and command journal comparison",
        output:JSON.stringify(ledgerRead), execution:"succeeded", at:now};
      witness(directRead,"Relay file snapshot",directRead.method,directRead.output,now);
    }
    if (directRead && literal && directRead.artifact === literal.file) shared ??= directRead;
    const source = directRead ?? original;
    if (!source && r.target.audit?.binding === r.binding) continue;
    sources.delete(r.target);
    const audit: Audit = (r.target.audit = {
      confidence: "limited",
      binding: r.binding,
      execution: source?.execution ?? "unknown",
      authenticity: source ? "observed" : "missing",
      verdict: uncertain(source?.problem ?? intake.get(r.target) ?? "Quote an exact result from a successful tool in this worker's turn."),
    });
    const v = r.contract;
    const localEdge = !!(r.scope as { challenge?: unknown }).challenge;
    const rule = sealed && ruleFor(spec, v);
    if (
      rule &&
      v &&
      original &&
      project &&
      (r.scope as { rules?: unknown[] }).rules?.length === 1 &&
      !(r.scope as { priorFailure?: string }).priorFailure &&
      !("workflow" in r.target && r.target.workflow)
    ) {
      const sample = observeLocal(
        rule,
        project,
        original,
        spec.inspection?.originals?.find(([id]) => id === v.oracle.source[0].id)?.[1],
        factsFor,
      );
      const claim = r.claim as { observed?: string; limitation?: string; method?: string; artifact?: string };
      const checkId = v.claim.replace("CLM", "VER");
      const probe = (r.claim as import("./verification.ts").Evidence).probe;
      const expected = localProbe(checkId);
      const marker =
        claim.observed === "Captured the complete result for " + checkId + "." &&
        (!localEdge ||
          (probe &&
            probe.finding === "rule held" &&
            probe.attempt === expected.attempt &&
            probe.reason === expected.reason &&
            probe.measurements?.length === 0));
      if (
        marker &&
        (!sample ||
          (sample.met &&
            (claim.method !== sample.method ||
              (sample.file !== undefined && claim.artifact !== sample.file) ||
              (rule.kind === "api" && claim.artifact !== rule.url))))
      ) {
        audit.verdict = uncertain(
          "The exact observation is unavailable or ambiguous. Supply complete fresh evidence.",
        );
        continue;
      }
      if (
        sample &&
        (!sample.met || (marker && !claim.limitation && "result" in r.target && r.target.result === "passed"))
      ) {
        // A very short result has a descriptive receipt label. The local
        // check already matched the authenticated raw bytes to this file.
        // Compare those same bytes during the independent source trace.
        const recorded = sample.file && commandResult(original);
        const reading = recorded ? { ...original, output: recorded.output } : original;
        const trace = traceMethod(project, reading, original.artifact, JSON.stringify(r.scope));
        if (rule.kind === "directory") {
          trace.inputs = rule.files.map((file) => [file, digest(project!.files.get(file)!)]);
        }
        if (rule.kind === "reference") {
          const ref = project.files.get(rule.reference);
          if (
            ref === undefined ||
            !original.at ||
            (project.modified?.get(rule.reference) ?? Infinity) > original.at + 1
          )
            continue;
          trace.inputs.push([rule.reference, digest(ref)]);
        }
        if (
          trace.conflict ||
          (!sample.file && trace.gaps.length) ||
          (rule.kind !== "directory" && sample.file && !trace.inputs.some(([path]) => path === sample.file))
        ) {
          audit.verdict = uncertain(trace.conflict ?? "The method or inputs were not fully visible.");
          continue;
        }
        audit.run = execution(spec, v, sample.observation, trace.inputs, project, r.changed);
        if (!audit.run?.qualification) continue;
        audit.authenticity = "observed";
        audit.execution = "succeeded";
        audit.files = trace.inputs.map(([path]) => path);
        audit.independent = [
          "Relay compared the observed " + rule.kind + " result with the approved requirement.",
        ];
        audit.sourceKey = sourceKey(original);
        constraints.set(audit, { primary: true, alternative: false });
        const ok = sample.met,
          id = v.oracle.source[0].id;
        const label = {
          csv: "CSV",
          json: "JSON",
          api: "API",
          reference: "original file",
          directory: "folder",
          command: "command",
          file: "file",
        }[rule.kind];
        const reason =
          "The " + label + " check " + (ok ? "matched" : "contradicted") + " " + id + " (" + sample.detail + ").";
        const decision: Verdict = {
          ...uncertain(reason),
          ...(localEdge ? { edge: ok ? ("confirmed" as const) : ("violation" as const) } : {}),
          outcome: ok ? "met" : "violation",
          concern: ok ? "none" : "evidence",
          rule: ok ? "" : id,
          basis: "primary",
          observed: reason,
          conclusion: ok ? "supported" : "unsupported",
          facts: [1],
          citations: v.obligations.map(() => 1),
          relevance: "yes",
          adequacy: "adequate",
          coverage: "complete",
        };
        const data = JSON.stringify({ target: r.scope, output: numbered(sample.observation.output, 1) });
        apply(audit, checkedVerdict(decision, { edge: localEdge, data }, [id]));
        if (sample.file && accepted(audit) && project.files.has(sample.file))
          audit.localDigest = digest(project.files.get(sample.file)!);
        state.local = (state.local ?? 0) + 1;
        continue;
      }
    }
    if (literal && !literal.valid && r.contract && !directRead) {
      audit.verdict = uncertain(
        "Could not confirm the requested file and its exact contents. Check the name and read the complete file.",
      );
      continue;
    }
    if (!source || source.problem) continue;
    if (fixedOutput(source.method)) {
      audit.verdict = {
        ...uncertain("The command prints a fixed answer."),
        relevance: "no",
        conclusion: "unsupported",
        counterexample: "the work were missing entirely.",
        recommendation: "Inspect the actual result.",
      };
      continue;
    }
    project ??= snapshot(process.cwd());
    if (pair && (!r.contract || r.contract.depth>2 || r.contract.method==="visual" || r.contract.method==="human")) {
      audit.verdict=uncertain("A text comparison alone cannot establish this type of check.");
      continue;
    }
    if (pair && (!project.files.has(pair.file) || digest(project.files.get(pair.file)!)!==pair.hash)) {
      audit.verdict=uncertain("The compared file changed. Compare the current version again.");
      continue;
    }
    const primary = pair ? {
      plainRead:true, inputs:[[pair.file,pair.hash]] as [string,string][],
      independent:["Relay read both the verified original copy and current workspace text."],
      gaps:[],files:[],conflict:undefined
    } : directRead
      ? {
          plainRead: true,
          inputs: journalRead ? namedFiles.map(({file,text}):[string,string]=>[file,digest(text)]) : [[directRead.artifact!, digest(directRead.output)]] as [string, string][],
          independent: ["Read the complete file directly from the workspace snapshot."],
          gaps: [],
          files: [],
          conflict: undefined,
        }
      : traceMethod(project, source, source.artifact, JSON.stringify(r.scope));
    const alt = source.alternative;
    const secondary = alt ? traceMethod(project, alt, "", JSON.stringify(r.scope)) : undefined;
    const inputs = [...primary.inputs, ...(secondary?.inputs ?? [])];
    if (ledgerRead) {
      for (const path of [ledgerRead.file, ledgerRead.eventFile]) {
        if (path && !inputs.some(([p]) => p === path)) inputs.push([path, digest(project.files.get(path)!)]);
      }
    }
    audit.files = [...new Set(inputs.map(([path]) => path))];
    audit.independent = [...primary.independent, ...(secondary?.independent ?? [])];
    if (r.contract) {
      audit.run = execution(spec, r.contract, source, inputs, project, r.changed);
      if (!audit.run || !audit.run.qualification) {
        audit.verdict = uncertain("The evidence needs a qualified Relay tool observation.");
        continue;
      }
      if (
        primary.plainRead &&
        (!secondary || secondary.plainRead) &&
        needsActionEvidence(r.contract.capabilities)
      ) {
        audit.verdict = uncertain("Reading a file alone cannot prove the required actions.");
        continue;
      }
      if (r.contract.capabilities.includes("monitor")) {
        const qualification = await qualifyMonitor();
        if (!qualification?.qualified) {
          audit.verdict = uncertain(
            "The directory monitor could not detect the known faults in this environment.",
          );
          audit.unavailable = true;
          continue;
        }
        audit.run.monitor = qualification;
      }
      if (r.contract.depth >= 3 && (!alt || primary.gaps.length || secondary?.gaps.length)) {
        audit.verdict = uncertain("Show two visible independent methods and isolated controls.");
        continue;
      }
    }
    const conflict = primary.conflict ?? secondary?.conflict;
    if (conflict) {
      audit.confidence = "conflicting";
      audit.verdict = uncertain(conflict);
      continue;
    }
    const direct = primary.files.filter(
      (f) => f.path === source.artifact && !f.partial && !source.method.includes(f.path),
    );
    const sharedCode =
      !secondary?.plainRead &&
      !primary.plainRead &&
      secondary?.inputs.some(
        ([file]) =>
          /\.(?:[cm]?[jt]sx?|py|rb|sh|bash|pl|php|ps1|sql|r|lua)$/i.test(file) &&
          primary.inputs.some(([p]) => p === file),
      );
    // Two calls into the same deliverable cannot establish independent
    // methods. For a single-method contract, retain the second call as
    // contrary context only. Never count its output keys as proof.
    const oneSubject = sharedCode && sealed && r.contract && r.contract.depth <= 2 &&
      !primary.gaps.length && !secondary?.gaps.length && !project.limited &&
      !(r.claim as {limitation?:string}).limitation &&
      primary.inputs.length === 1 && secondary?.inputs.length === 1 &&
      primary.inputs[0][0] === source.artifact;
    // A preserved source can itself be the object of a structural check.
    // Send the verified original alongside the complete current file. Never
    // grant a second method for another command reading that same subject.
    const preserved = oneSubject && r.contract?.method==="structure" && source.artifact &&
      r.contract.oracle.source.some(row=>row.quote.split(/[^a-zA-Z0-9_./-]+/).some(word=>word.replace(/\.$/,"")===source.artifact)) &&
      r.contract.kinds.length && r.contract.kinds.every(k=>k==="structural") &&
      r.contract.capabilities.every(c=>c==="observe" || c==="inspect") &&
      primary.files.some(f=>f.path===source.artifact && !f.partial && f.excerpt===project!.files.get(f.path))
      ? unchangedInput(project,source.artifact) : undefined;
    const sharedSubject = oneSubject && (!!preserved || !!savedInput(project, source.artifact));
    if (sharedCode && !sharedSubject) {
      audit.verdict = uncertain(
        r.contract && r.contract.depth <= 2 && !(r.claim as {limitation?:string}).limitation
          ? "Both checks rely on the same implementation. Use one complete primary check covering the whole result and leave alternativeReceipt empty if sufficient. Otherwise supply an independent method."
          : "Both checks rely on the same implementation. Inspect the result through a different method.",
      );
      continue;
    }
    // A proposed exclusion needs an observed membership check. A snippet
    // attached for context cannot independently remove an obligation.
    const exclusion = (r.scope as { exclude?: string[] })?.exclude;
    const alternate =
      !!(secondary && !secondary.gaps.length) || (!exclusion && !!direct.length) || !!primary.independent.length;
    const limitation = (r.claim as { limitation?: string }).limitation;
    constraints.set(audit, { primary: !primary.gaps.length && !limitation, alternative: !sharedSubject && alternate });
    if (primary.gaps.length && !alternate) {
      audit.verdict = {
        ...uncertain(primary.gaps.join(". ")),
        recommendation:
          "Use an independent, directly observable check within current permissions or show the complete relevant logic.",
      };
      continue;
    }
    const literalFiles =
      r.contract && primary.plainRead
        ? primary.inputs.flatMap(([file]) => {
            const text = project?.files.get(file);
            return text !== undefined && text.length <= 1600 && text !== text.trim() ? [{ file, text }] : [];
          })
        : [];
    const output: Record<number, unknown> = numbered(source.output, 1);
    const workspaceRecord = sealed && !workers?.length ? workspaceComparison(project) : undefined;
    const supplement = workspaceRecord && audit.run && r.contract && !alt
      ? attachWorkspace(audit.run, project, r.contract) : undefined;
    if (supplement) output[9] = supplement;
    const measured = directRead && factsFor?.(directRead.output);
    const recorded = history?.length && !batch && workspaceRecord?.editor && witnessed(source)
      ? recordedMethods(history,source.method,alt && witnessed(alt) ? alt.method : undefined) : undefined;
    if(recorded) metric("inspection.liveMethods",{calls:recorded.length});
    const matches = !recorded && history?.length && !batch && witnessed(source)
      ? matchedInvocations(history, source.method, alt && witnessed(alt) ? alt.method : undefined)
      : undefined;
    const data = JSON.stringify({
      initialInventory: sealed && !workers?.length ? startingInventory(spec,project?.root) : undefined,
      workspaceComparison: supplement ? undefined : workspaceRecord,
      ...(measured ? {measured:{bytes:measured.bytes, lines:measured.lines}} : {}),
      ...(recorded && {recorded,recordScope:"All journaled worker calls from approval through this check, in recentTools order. editor is the restricted writer. same references exact command text (second = alternative/relatedRun), not output. Does not cover external actors or prove runtime behavior."}),
      ...(history?.length && !batch && {recentTools:history,sameInvocation:matches,
        toolScope:recorded ? "For recorded calls use recordScope. Exit status covers the whole call, not each subcommand." : "Partial history. Only exact=true labels give full commands. sameInvocation pairs [recentTools index from 0, method or second (alternative/relatedRun)] match command text only, not execution or output. Exits cover whole calls, not subcommands. Strategy is observed. Worker intervals prove only worker overlap. Published paths cover all edits of that isolated assignment. Compare current complete files, counting duplicate rows separately. Check field values in requested order unless specified otherwise. Reject swaps. Never assume interrupted work succeeded or require repeating successful launches merely because they precede this turn."}),
      ...(ledgerRead ? {ledgerRead: batch ? undefined : ledgerRead, ledgerScope:"Relay read all IDs and any listed start/commit events in file order. Distinguish attempts from commits. initialIds is the starting ledger when known. batchRuns lists only exact requested commands observed by Relay with the matching numeric argument and result. corroboratedEffects supports recorded outcomes only, never exact commands. Compare batchRuns with the commits and startsAfterReceipt. When commandSequenceConfirmed is true Relay matched the exact requested commands and recorded commits to every new receipt in order and confirmed no starts after receipt. Interrupted attempts before the first receipt are not repeats of committed actions. Judge each duty separately."} : {}),
      ...(literalFiles.length ? { exactFileContents: literalFiles } : {}),
      ...(directRead
        ? {
            collector: journalRead ? "Relay read the named files in full. Counts are exact line frequencies. Output key 1 records successful exact commands in chronological order and their observed changes. Repeated entries are distinct runs. Transitions give exact before and after label frequencies observed around a command. OtherObservedChanges describe changes during successful tool calls but do not establish exact command syntax. An absent label in a recorded count map has count zero. Check the threshold against these transitions. Interrupted attempts may contribute rows without a successful command. Subsequent keys are separate current files. Compare both sources together. Command history may be incomplete. For file scope use projectDelta and each worker’s published list, the complete content difference of its private copy at publication. Check actual contrary evidence. Do not infer hidden edits from gaps in command history or from missing test runs. File presence alone does not establish an edit. Judge each obligation independently against the current files and recorded evidence. lastChangeMs is the later of filesystem modification and metadata change times, supporting evidence only. ObservedChanges gives the intervals when Relay saw file changes. Use nonoverlapping intervals to check ordering. Workers contain the successful published batch records. Their exact commands with exit 0 establish execution in the specified copy. wallMs measures the complete command (Agents shell call including launch and teardown, or shell-reported real time). Evaluate stated delays from the script and measured command duration, allowing for launch and teardown unless an exact limit is specified. elapsedMs is the SDK interval and may exclude startup. Use wall time for duration checks. Only builder intervals establish concurrency. Entries with verifiedOutputs are later integration checks on the combined output hashes, not builder activity. Strategy is the actual adaptive mode recorded by Relay. For an instruction to use a mode, verify the mode used on this task, without requiring an enforcement mechanism." : batch ? "Relay matched actual successful numbered commands, receipts and the start and commit history from this goal. Use this evidence across turns." :
              "Relay read the entire file directly. Judge the final artifact against the original. Wrong variants are hypothetical.",
            originalInput: sealed && !journalRead && !batch && directRead.artifact && project.files.get(directRead.artifact)===directRead.output ? savedInput(project,directRead.artifact) : undefined,
            pathContext: !journalRead && !batch && original?.output !== source.output.trim() ? pathContext(spec, project, directRead.artifact, original?.output) : undefined,
            priorOutput: original?.output !== source.output.trim() ? original?.output : undefined,
            otherOutput: original?.alternative?.output,
          }
        : {}),
      target: r.scope,
      ...reviewContext(source.method, failure),
      method: source.method,
      parameters: source.details,
      output,
      implementation: primary.files.length ? primary.files : undefined,
      gaps: primary.gaps.length ? primary.gaps : undefined,
      independent: audit.independent.length ? audit.independent : undefined,
      ...(preserved && {originalInput:preserved}),
      relatedRun: sharedSubject && alt ? {
        method:alt.method, parameters:alt.details, output:alt.output,
        scope:(preserved ? "Same preserved source." : "Same changed deliverable.")+" Check for contradictions. This run cannot supply missing proof. Require the primary method alone to establish the result."
      } : undefined,
      alternative: alt && !sharedSubject
        ? {
            method: alt.method,
            parameters: alt.details,
            output: numbered(alt.output, 11),
            implementation: secondary?.files,
            gaps: secondary?.gaps,
          }
        : undefined,
      claim: r.claim,
    });
    const admission = reviewAdmission(data, !!sealed);
    if (admission !== "ordinary") metric("inspection.case." + admission);
    if (admission === "sensitive" || admission === "oversize") {
      audit.verdict = uncertain(admission === "sensitive"
        ? "Sensitive information was withheld. Use a safe, non-sensitive observation."
        : "The evidence is too long for one review. Use a focused check with concise output and retain every required outcome.");
      continue;
    }
    // A helper added to file tracking after the first review already has
    // its complete fingerprint in inputs. Do not charge for it again.
    const changed = r.changed?.filter(([path]) => !audit.files?.includes(path));
    const edge = !!(r.scope as { challenge?: unknown })?.challenge;
    if (batch && directRead && r.contract && !edge) {
      const reason = "Relay matched the requested numbered commands and recorded commits to the ordered receipts. No recorded start followed a receipt for the same ID.";
      const decision: Verdict = {
        ...uncertain(reason), outcome:"met", basis:"primary", observed:reason,
        conclusion:"supported", facts:[1], citations:r.contract.obligations.map(() => 1),
        relevance:"yes", adequacy:"adequate", coverage:"complete",
      };
      audit.sourceKey = sourceKey(directRead);
      audit.independent = [reason];
      apply(audit, checkedVerdict(decision, {edge, data}, []));
      state.local = (state.local ?? 0) + 1;
      continue;
    }
    if (literal && directRead && directRead.artifact === literal.file && original) {
      if (!literal.valid) {
        const extra = /[\r\n]/.test(directRead.output.replace(/\r?\n$/, ""));
        const reason = extra
          ? "The file contains extra lines."
          : "The saved line differs from the requested text, including spacing or punctuation.";
        const rule = r.contract?.oracle.source.find((s) =>
          extra ? /exactly one line/i.test(s.quote) : s.quote.includes(literal.line),
        );
        const countOnly =
          /(?:one[ _]line|line[ _]count)/i.test(r.contract!.expected) &&
          !/sentence|matches|wording|text exactly|character/i.test(r.contract!.expected);
        if (!rule || (!extra && countOnly)) audit.verdict = uncertain(reason);
        else {
          const facts = Object.keys(numbered(directRead.output, 1)).map(Number);
          const failure: Verdict = {
            ...uncertain(reason),
            outcome: "violation",
            concern: "evidence",
            rule: rule.id,
            basis: "primary",
            observed: reason,
            conclusion: "unsupported",
            facts,
            ...(edge ? { edge: "violation" as const } : {}),
          };
          apply(audit, checkedVerdict(failure, { edge, data }, [rule.id]));
          state.local = (state.local ?? 0) + 1;
        }
        continue;
      }
      const local = literalVerdict(literal, r, original.output, original.alternative?.output);
      if (local) {
        audit.sourceKey = sourceKey(source);
        apply(audit, checkedVerdict(local, { edge, data }, []));
        if (accepted(audit)) audit.localDigest = digest(directRead.output);
        state.local = (state.local ?? 0) + 1;
        continue;
      }
    }
    const version = spec.protocol ? hash(["5.3", r.contract?.identity, audit.run?.qualification, ...(supplement ? [audit.run?.workspaceDigest] : []), ...(workspaceRecord?.editor ? ["scope-events-v1"] : [])]) : "4AU-lines";
    const key = hash([version, r.revision, changed, inputs, data]);
    const pattern = hash([
      version,
      r.revision,
      changed,
      inputs,
      r.scope,
      history, matches, recorded,
      family(source.method),
      source.details,
      source.output,
      alt && [alt.method, alt.details, alt.output],
    ]);
    const cached = state.cache.findLast(
      (c) =>
        c.key === key ||
        (c.family === pattern &&
          c.verdict.outcome !== "violation" &&
          c.verdict.relevance === "no" &&
          c.verdict.adequacy === "insufficient"),
    );
    if (cached) {
      audit.sourceKey = sourceKey(source);
      apply(audit, cached.verdict);
      repeats.add(audit);
      state.reused++;
      continue;
    }
    audit.sourceKey = sourceKey(source);
    const prior = jobs.get(key);
    if (prior) {
      prior.targets.push(audit);
      state.reused++;
      continue;
    }
    // A native read receipt must come from Relay itself. A worker command
    // with an identical name or a historical ledger cannot qualify.
    const snapshotFile = sealed && directRead?.artifact && !journalRead && !batch &&
      !alt && !failure && !primary.gaps.length && !original?.problem &&
      audit.run?.events[0]?.channel === "Relay file snapshot" &&
      project.files.get(directRead.artifact) === directRead.output ? directRead.artifact : undefined;
    jobs.set(key, { snapshotFile, journal: !!journalRead, edge, data, key, family: pattern, targets: [audit] });
  }
  const pending = [...jobs.values()];
  const queue = factsFor && spec.protocol && performanceMode("av") && pending.length>1
    ? groupReviews(pending) : pending;
  // A shared response schema can enforce citation length only for equal-sized matrices.
  const citationCount = (job: Job): number => JSON.parse(job.data).target?.test?.required.length ?? 0;
  const parallelReview = !!spec.protocol && !!workers?.length;
  if (parallelReview) queue.sort((a,b) => citationCount(a) - citationCount(b));
  const recovering = new Set<Job>();
  const grouping = process.env.RELAY_SHARED_BATCH ?? "auto";
  const automatic = grouping === "auto" && process.env.RELAY_LINE_HINTS !== "0";
  const takeBatch = (queue: Job[]) => {
    const batch = [queue.shift()!];
    let payload = pack(batch);
    const simple = (job: Job) => {
      const item = JSON.parse(job.data);
      return !item.recentTools && [1,2].includes(item.target?.test?.depth) && !item.alternative && !item.gaps && !item.target.priorFailure;
    };
    const repair = recovering.has(batch[0]);
    const compact = !repair && !!factsFor && !!spec.protocol && simple(batch[0]);
    while (queue.length && batch.length < (compact ? 18 : 12)) {
      if (recovering.has(queue[0]) !== repair || (compact && !simple(queue[0]))) break;
      if (parallelReview && citationCount(queue[0]) !== citationCount(batch[0])) break;
      const proposed = [...batch, queue[0]];
      const next = spec.protocol ? packet(proposed, pack(proposed)) : pack(proposed);
      const expand = !!spec.protocol && !repair && !parallelReview && (automatic ? "auto" : grouping === "1");
      if (!fitsReview(proposed, next.length, expand)) break;
      payload = next;
      batch.push(queue.shift()!);
    }
    return {batch, payload, repair, compact};
  };
  const inspect = async ({batch, payload, repair, compact}: ReturnType<typeof takeBatch>) => {
    let received = false;
    try {
      signal.throwIfAborted();
      const s = spec.inspection;
      // Each request numbers its own cases, facts and shared evidence from scratch.
      const ask = async (hint:string, selection=batch) => {
        const body = selection===batch ? payload :
          spec.protocol ? packet(selection,pack(selection)) : pack(selection);
        const rules = selection.map(
          ({ data }) => (JSON.parse(data).target?.rules ?? []).map((r: { id: string }) => r.id) as string[],
        );
        const edge = selection.some((job) => job.edge);
        const factKeys = selection.map(({data}) => {
          const {output, alternative} = JSON.parse(data);
          return Object.keys({...output, ...alternative?.output}).map(Number);
        });
        const counts=selection.map(citationCount);
        const multiline = selection.map(job=>[...multilineFacts(JSON.parse(job.data)).keys()]);
        const quote = multiline.some(ids=>ids.length);
        const quoteGuide = quote ? "Grouped fact keys by case: "+JSON.stringify(multiline)+". When citing any grouped fact, copy the decisive complete nonempty line from that actual output into quote, verbatim without outer whitespace. Compare it with the requested value before deciding. Never copy a claim as evidence. Use an empty quote if no grouped line is cited or a row is missing.\n" : "";
        // The inspector cannot cite a second method when none was observed.
        // Keep post-response validation independent, including for mixed batches.
        const primaryOnly = selection.every(job => job.targets.length && job.targets.every(
          audit => constraints.get(audit)?.alternative === false));

        const citationGuide=spec.protocol
          ? "Required citation counts by case ID: "+JSON.stringify(counts)+". For each supported finding, every position needs a positive key from that case. Reuse keys. Zero means missing evidence and requires an unsupported or uncertain conclusion.\n" : "";
        const separate = process.env.RELAY_LIVE_METHODS==="1" && !!spec.protocol &&
          factKeys.some(keys=>keys.includes(9)) && factKeys.every(keys=>keys.some(n=>n!==9));
        const workspaceGuide = separate
          ? splitFactGuide
          : factKeys.some(keys => keys.includes(9))
          ? "Where present, key 9 is Relay’s independent workspace observation. Cite it for edit scope alongside actual command output for behavior. Compare the restricted writer, events and changes together. Distinguish worker file edits from sandbox directory setup. Reject contrary evidence or gaps material to the requested scope. Never use 9 alone or as runtime evidence.\n" : "";
        const keyGuide = citationGuide + workspaceGuide + "Allowed fact keys by case ID (zero-based array). A multiline value under one key is ONE fact. Cite that key even when explaining a gap. " + JSON.stringify(factKeys) + "\n";
        signal.throwIfAborted();
        state.calls++;
        if (s) s.calls++;
        const briefDetail = process.env.RELAY_BRIEF_DETAIL === "1" && !!spec.protocol && !hint && !repair;
        const schema = reviewSchema([...new Set(rules.flat())], edge, !!spec.protocol, [...new Set(factKeys.flat())],counts,!!hint && !!spec.brief,primaryOnly,quote,briefDetail,separate);
        const compare = process.env.RELAY_LINE_HINTS === "1" || (automatic && batch.length > 1 && payload.length > standardReviewLimit);
        const hints = quote && compare ? lineHints(selection) : "";
        if (!compact && !repair && !hint) snapshotReview(schema, selection, history);
        const result = await read(
          (repair ? "Repair only the missing or invalid reviews below. IDs restart at zero. Use full reviews. Give unverified for insufficient evidence. " : "") +
          prompt + (spec.protocol ? matrixGuide : "") + (edge ? edgePrompt : "") + keyGuide + quoteGuide + (briefDetail ? detailGuide : "") + hints + hint + body,
          AbortSignal.any([signal, AbortSignal.timeout(90000)]),
          compact ? jointEligible(schema) : schema,
        );
        received = true;
        state.tokens += result.tokens;
        if (s) charge(s, "evidence", result);
        signal.throwIfAborted();
        const decode = (row:Record<string,unknown>) => {
          const full = briefDetail ? expandDetail(row) : row;
          return parseRow(separate ? joinReviewFacts(full) : full);
        };
        const partial = reliability("ba") && spec.protocol
          ? reviewBatch(result.response,selection.length,decode) : undefined;
        const verdicts = partial?.valid ?? parse(result.response, selection.length, decode);
        return {partial,verdicts,rules};
      };
      const {partial,verdicts,rules}=await ask("");
      const checked = batch.map((job, i) => verdicts.has(i) ? checkedVerdict(verdicts.get(i)!, job, rules[i], true) : undefined);
      // Retry only invalid positive citations. Never replace a substantive objection.
      const invalid = checked.flatMap((v, i) =>
        v && (v.reason===missingFact || (!repair && v.reason===misplacedQuote && verdicts.get(i)?.outcome==="met") || (spec.brief && citationGap(v.reason))) && verdicts.get(i)?.conclusion === "supported" ? [i] : []);
      if (invalid.length) {
        try {
          const lines = invalid.flatMap((original,id)=>checked[original]?.reason===misplacedQuote ? [id] : []);
          const lineRepair = lines.length ?
            "The previous quote for case IDs "+lines.join(", ")+" did not match a complete line from the cited output. Reassess independently. Follow each case's own evidence index. Never copy from another case, the file excerpt or the worker claim. If a grouped fact is cited, quote one complete decisive line from that fact exactly. If evidence is insufficient, report unverified. " : "";
          const {verdicts:second} = await ask(lineRepair+(spec.brief ? "For this repair only, replace 0 citations with [] for the entire unsupported case, never guess a key. " : "") + "Recheck only these cases. IDs restart at zero. Invalid fact references for IDs " +
          invalid.map((_,id)=>id).join(", ") + ". Use only integer keys of each case's output or alternative.output, never values, line numbers or case IDs. Give a concrete observed fact. For supported claims, include exactly one valid output key for EACH required entry, reusing keys as needed. If a criterion lacks evidence mark the conclusion unsupported. Keep unsupported conclusions unsupported.\n", invalid.map(i=>batch[i]));
          invalid.forEach((original,id)=>{
            const replacement=second.get(id);
            if(replacement) checked[original]=checkedVerdict(replacement,batch[original],rules[original],true);
          });
        } catch {
          signal.throwIfAborted();
          // Keep the original inconclusive result and all other verdicts.
        }
      }
      return {partial, verdicts, checked, received};
    } catch {
      return {received};
    }
  };
  const overlap = process.env.RELAY_OVERLAP_REVIEWS === "1" && !!spec.protocol;
  if (factsFor && spec.protocol && !parallelReview && performanceMode("av") && grouping !== "0")
    arrangeReviews(queue, takeBatch);
  while (queue.length) {
    signal.throwIfAborted();
    const wave = [takeBatch(queue)];
    if (overlap && !wave[0].repair && queue.length && !recovering.has(queue[0])) wave.push(takeBatch(queue));
    // Each batch has its own schema, numbering and read-only reviewer. Drain
    // both requests before publishing in order or propagating cancellation.
    const results = await Promise.all(wave.map(inspect));
    signal.throwIfAborted();
    const stop = results.some(r => !r.verdicts && (!reliability("ba") || !r.received));
    const retry: Job[] = [];
    for (const [index, {batch, repair, compact}] of wave.entries()) {
      const {partial, verdicts, checked, received} = results[index];
      if (verdicts && checked) {
        batch.forEach(({ targets, key, family }, i) => {
          const result=verdicts.get(i);
          if (!result) {
            if (!stop && !repair && !partial?.disputed.has(i) && (compact || verdicts.size)) {
              retry.push(batch[i]);
              recovering.add(batch[i]);
            } else for(const t of targets){
              delete t.sourceKey;
              t.unavailable=true;
              t.verdict=uncertain("The inspector returned conflicting or incomplete evidence for this check. Review the original observation.");
            }
            return;
          }
          const verdict = checked[i]!;
          for (const t of targets) apply(t, verdict);
          state.cache.push({ key, family, verdict });
        });
        state.cache = state.cache.slice(-128);
        continue;
      }
      const isolate = reliability("ba") && received;
      for (const job of isolate ? batch : [...batch, ...queue])
        for (const t of job.targets) {
          delete t.sourceKey;
          t.unavailable = true;
          t.verdict = uncertain(
            received && evidenceMode("ay")
              ? "Relay received a review but could not validate its evidence. Review the affected checks before repeating any actions."
              : "Independent method review unavailable. Retry with fresh evidence after checking model access.",
          );
        }
    }
    if (stop) break;
    queue.unshift(...retry);
  }
}
