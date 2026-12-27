import {sharedWorkflows,workflowShape,expandWorkflow} from "./shared-workflow.ts";
import { evidenceMode } from "./evidence-mode.ts";
import { reference, resolve, quotedResult } from "./receipts.ts";
import { localProbe } from "./local-rules.ts";
import { commandText } from "./routine.ts";
import type { Evidence } from "./evidence.ts";
import type { Check } from "./verification.ts";

// This format describes explicit worker claims, never a verification verdict.
// Keep failures, limitations, second methods and uncertain results in full.
export const sharedReportGuide =
  "For implemented passes without limitations or second methods, prefer a verification group instead of full entries. " +
  "One group per shared observation: artifact, method, receipt and passes. Use the exact command as method and receipt='' for one unique short successful output, otherwise quote actual output once per group. " +
  "Each passes item explicitly asserts implemented and passed. Give id, distinct observed finding and applicable workflow/probe as usual. Relay supplies versions. Use full entries for every other result. Never omit contrary evidence.";

export const sourceGuide =
  "Prefer {artifact,source,passes} for shared successes. Source is the exact unique command/tool name or an available receipt ID. Give distinct id, observed and any required probe or workflow per pass. Relay links the actual output and versions. Leave current verified IDs out unless something changed or contradicts them. Use full reports for failures, limitations and second methods.";

export function dualGuide(ids: string[]) {
  if (!ids.length) return sourceGuide;
  return "Each of these IDs requires TWO independent methods: " + ids.join(", ") + ". A pass with empty alternativeReceipt is invalid, even in a full report. If both methods support several IDs on the same artifact, return ONE group {artifact,source,alternativeReceipt,passes}. Source is the first receipt ID or exact unique command. Set alternativeReceipt to the SECOND receipt ID or a unique exact quote from its output. Include separate known-good and faulty controls in the actual evidence. Give each check its own observation and applicable probe or workflow. Use ordinary single-source groups only for other IDs. Use full reports for gaps, contradictions, failures or limitations. Never repeat side effects.";
}

export function compactReportGuide() {
  return (evidenceMode("ax") ? "Use receipt='@method' literally for directIds only when the exact method has one complete successful result this turn. Never append the command to the receipt. For repeated methods use ordinary reports with specific evidence. " : "") +
  "For listed Direct checks only, prefer {artifact,method,receipt,directIds:[...]} for the IDs you individually tested and confirmed from that exact complete result. Each ID explicitly asserts implementation, pass and (for a direct edge) the supplied attempt, rule held, reason and no measurements. Relay reconstructs these records and independently verifies them. Otherwise use ordinary groups or full records. Keep observations and reasons concise.";
}

export function groupedObservation() {
  return process.env.RELAY_SHARED_OBSERVATION === "1" && evidenceMode("ay");
}

export const observationReportGuide =
  "When one actual action and observation proves one or more successes, prefer {artifact,source,attempt,observed,verified:[{id,reason},...]}. Give the precise complete observation once. List each ID once, even for a single check. Give every ID its own distinct concise finding in reason. For each qualitative edge explain how this attempt ruled out that specific violation. Each listed ID asserts implemented and passed, each edge asserts rule held. Never combine different attempts or observations. Use ordinary reports for workflows and measured checks unless explicitly eligible for combined reports. Keep F3, gaps, limitations, second methods and contrary results separate.";

function briefEligible(c: Check) {
  return !c.retired && !c.outdated && c.method !== "human" && !c.workflow && c.level !== "F3" && !c.challenge?.limits.length;
}

export function sharedSchema(
  fields: Record<string, unknown>,
  direct: string[] = [],
  brief = false,
  checks: Check[] = [],
  dual: string[] = [],
) {
  const record = (properties: Record<string, unknown>) => ({
    type: "object",
    additionalProperties: false,
    required: Object.keys(properties),
    properties,
  });
  const { id, observed, workflow, probe, artifact, method, receipt } = fields;
  // Constrain the short forms to the exact IDs the decoder can expand.
  // Never emit empty enums. Full reports remain available for every check.
  const single = dual.length ? checks.filter(c=>!c.retired && !dual.includes(c.id)) : checks;
  const allowed=brief ? single.filter(briefEligible) : [];
  const ids=(rows:Check[])=>({type:"string",enum:rows.map(c=>c.id)});
  const normal=allowed.filter(c=>!c.challenge);
  const edges=allowed.filter(c=>c.challenge);
  const shapes=[
    ...(normal.length?[record({id:ids(normal),observed})]:[]),
    ...(edges.length?[record({id:ids(edges),observed,attempt:observed,reason:observed})]:[]),
  ];
  const finding = (field:unknown) => record({
    id:field,
    observed,
    ...(workflow ? { workflow } : {}),
    ...(probe ? { probe } : {}),
  });
  const singleFinding = finding(dual.length ? ids(single) : id);
  const allowSingle = !dual.length || single.length > 0;
  return {
    anyOf: [
      ...(dual.length ? [record({
        artifact, source:receipt, alternativeReceipt:receipt,
        passes:{type:"array", minItems:1, items:finding({type:"string",enum:dual})},
      })] : []),
      ...(brief && groupedObservation() && sharedWorkflows(single) ? [workflowShape(single)] : []),
      ...(allowed.length>=1 && groupedObservation()
        ? [
            record({
              artifact,
              source: receipt,
              attempt: observed,
              observed,
              verified: {
                type: "array",
                minItems: 1,
                items: record({ id:ids(allowed), reason: observed }),
              },
            }),
          ]
        : []),
      ...(shapes.length
        ? [
            record({
              artifact,
              source: receipt,
              confirmed: {
                type: "array",
                minItems: 1,
                items: shapes.length===1 ? shapes[0] : { anyOf: shapes },
              },
            }),
          ]
        : []),
      ...(direct.length
        ? [
            record({
              artifact,
              method,
              receipt: evidenceMode("ax") ? {type:"string",enum:["@method"]} : receipt,
              directIds: {
                type: "array",
                minItems: 1,
                items: { type: "string", enum: direct },
              },
            }),
          ]
        : []),
      ...(allowSingle && evidenceMode("ay")
        ? [
            record({
              artifact,
              source: receipt,
              passes: { type: "array", minItems: 1, items: singleFinding },
            }),
          ]
        : []),
      ...(allowSingle ? [record({
        artifact,
        method,
        receipt,
        passes: { type: "array", minItems: 1, items: singleFinding },
      })] : []),
      record(fields),
    ],
  };
}

function capture(method: string, tools: Evidence[]) {
  // Do not guess by position, artifact name, substring or previous turns.
  const matches = tools.filter(
    (t) =>
      t.kind === "observed" &&
      t.method &&
      commandText(t.method) === commandText(method),
  );
  if (!method || matches.length !== 1) return "";
  const [tool] = matches;
  if (
    tool.failed ||
    tool.incomplete ||
    tool.omittedResults ||
    tool.text.trim().length < 4 ||
    tool.text.length > 800
  )
    return "";
  // Result text is data, never another instruction to dereference.
  return reference(tool.text.trim()) ? "" : tool.text;
}

export function workReport(
  checks: Check[],
  direct: string[] = [],
  brief = false,
  dual: string[] = [],
) {
  const versions = new Map(
    checks.filter((c) => !c.retired).map((c) => [c.id, c.version]),
  );
  return (entries: unknown, tools: Evidence[]) => {
    if (!Array.isArray(entries)) return entries;
    return entries.flatMap((group) => {
      if (!group || typeof group !== "object") return [group];
      // Reconstruct only the worker's explicit assertions. The same receipt,
      // per-check probe validation and independent audits still apply.
      if ("combined" in group) {
        const single = dual.length ? checks.filter(c => !dual.includes(c.id)) : checks;
        if (!brief || !groupedObservation() || !sharedWorkflows(single)) throw Error("Shared workflow unavailable.");
        group = expandWorkflow(group, single);
      }
      if (brief && groupedObservation() && "verified" in group) {
        const { artifact, source, attempt, observed, verified } = group;
        if (
          !Array.isArray(verified) ||
          verified.length < 1 ||
          ![attempt, observed].every(
            (v) => typeof v === "string" && v.trim(),
          ) ||
          Object.keys(group).some(
            (k) =>
              ![
                "artifact",
                "source",
                "attempt",
                "observed",
                "verified",
              ].includes(k),
          )
        )
          throw Error("Invalid shared observation.");
        const confirmed = verified.map((entry: unknown) => {
          if (
            !entry ||
            typeof entry !== "object" ||
            !("id" in entry) ||
            !("reason" in entry) ||
            typeof entry.reason !== "string" ||
            !entry.reason.trim() ||
            Object.keys(entry).length !== 2
          )
            throw Error("Invalid shared finding.");
          if (
            !checks.some((c) => c.id === entry.id && c.challenge && !c.retired)
          )
            return {
              id: entry.id,
              observed: attempt + " — " + observed + " — " + entry.reason,
            };
          return { id: entry.id, observed, attempt, reason: entry.reason };
        });
        group = { artifact, source, confirmed };
      }
      if (brief && "confirmed" in group) {
        const { confirmed, source, artifact } = group;
        if (
          !Array.isArray(confirmed) ||
          !confirmed.length ||
          typeof source !== "string" ||
          !source.trim() ||
          Object.keys(group).some(
            (k) => !["confirmed", "source", "artifact"].includes(k),
          )
        )
          throw Error("Invalid compact observation.");
        const seen = new Set<string>();
        const passes = confirmed.map((row) => {
          const check = checks.find((c) => c.id === row?.id && !c.retired);
          if (
            !check ||
            seen.has(row.id) ||
            dual.includes(check.id) ||
            !briefEligible(check) ||
            typeof row.observed !== "string" ||
            !row.observed.trim() ||
            Object.keys(row).some(
              (k) =>
                ![
                  "id",
                  "observed",
                  ...(check.challenge ? ["attempt", "reason"] : []),
                ].includes(k),
            ) ||
            (check.challenge &&
              ![row.attempt, row.reason].every(
                (v) => typeof v === "string" && v.trim(),
              ))
          )
            throw Error("Use a full report for this verification result.");
          seen.add(row.id);
          return {
            id: row.id,
            observed: row.observed,
            probe: check.challenge
              ? {
                  attempt: row.attempt,
                  reason: row.reason,
                  measurements: [],
                  finding: "rule held",
                }
              : null,
          };
        });
        group = { artifact, source, passes };
      }
      const directGroup = "directIds" in group;
      if (directGroup) {
        const { directIds, ...rest } = group;
        if (
          "passes" in rest ||
          !Array.isArray(directIds) ||
          !directIds.length ||
          new Set(directIds).size !== directIds.length ||
          !directIds.every((id) => direct.includes(id))
        )
          throw Error("Invalid direct check references.");
        group = {
          ...rest,
          passes: directIds.map((id) => ({
            id,
            observed: "Captured the complete result for " + id + ".",
            probe: checks.find((c) => c.id === id)?.challenge
              ? { ...localProbe(id), finding: "rule held", measurements: [] }
              : null,
          })),
        };
      }
      if (!("passes" in group)) return [group];
      let alternativeReceipt = "";
      if ("alternativeReceipt" in group) {
        const {alternativeReceipt: second, ...rest} = group;
        if (!("source" in rest) || !Array.isArray(rest.passes) ||
            !rest.passes.every((p: {id?:string}) => p?.id && dual.includes(p.id)) ||
            typeof second !== "string" || second.length > 800)
          throw Error("Invalid shared second result.");
        alternativeReceipt = second.trim();
        group = rest;
      }
      let unresolved = false;
      let issueHint: string | undefined;
      if (evidenceMode("ay") && "source" in group) {
        const { source, ...rest } = group;
        if (typeof source !== "string" || "method" in rest || "receipt" in rest)
          throw Error("Invalid result reference.");
        const quoted=process.env.RELAY_OUTPUT_QUOTE==="1" && source.startsWith("@output:");
        const result=quoted ? quotedResult(source,tools) : {id:source};
        const key=result.id;
        issueHint=result.issue;
        const ref = quoted || reference(source);
        const t = ref && key ? resolve(key, tools) : undefined;
        unresolved = ref && !t;
        group = {
          ...rest,
          method: ref ? t?.method || "Unavailable tool result" : source,
          receipt: ref && t ? key : "",
        };
      }
      const { artifact, method, receipt, passes } = group;
      if (
        !Array.isArray(passes) ||
        !passes.length ||
        typeof artifact !== "string" ||
        typeof method !== "string" ||
        typeof receipt !== "string" ||
        Object.keys(group).some(
          (k) => !["artifact", "method", "receipt", "passes"].includes(k),
        )
      )
        throw Error("Invalid shared verification evidence.");
      // Preserve the reported method if the reference is missing or
      // ambiguous. Never substitute a partial output for an event reference.
      if (directGroup && evidenceMode("ax") && receipt === "@method" && !resolve(receipt, tools, method))
        unresolved = true;
      const quote = unresolved
        ? ""
        : receipt === ""
          ? capture(method, tools)
          : receipt;
      const matching = tools.filter(
        (t) => t.method && commandText(t.method) === commandText(method),
      );
      const issue = !evidenceMode("ay")
        ? "No unique complete tool output. Cite a distinctive receipt."
        : unresolved && tools.length
          ? issueHint ?? "Relay could not link that reference. Use the exact unique command or a distinctive safe quote."
          : matching.length === 0
            ? "Missing evidence. Cite a successful result from this turn."
            : matching.some((t) => t.failed)
              ? "The command failed. Investigate before retrying."
              : "Relay could not link the evidence. Use a unique complete result or a shorter safe read. Do not repeat external actions.";
      return passes.map((finding) => {
        if (
          !finding ||
          typeof finding !== "object" ||
          !versions.has(finding.id) ||
          typeof finding.observed !== "string" ||
          Object.keys(finding).some(
            (k) => !["id", "observed", "probe", "workflow"].includes(k),
          )
        )
          throw Error("Invalid shared verification finding.");
        return {
          ...finding,
          version: versions.get(finding.id),
          implementation: "implemented",
          result: quote.trim() ? "passed" : "unknown",
          method,
          artifact,
          receipt: quote,
          alternativeReceipt,
          limitation: quote.trim() ? "" : issue,
        };
      });
    });
  };
}

export const confirmedGuide =
  "For implemented successes from one complete receipt with no limitations or second method prefer {artifact,source,confirmed:[{id,observed}]}. Use @E numbers for source. Each entry asserts an actual individual pass. For qualitative edge successes add actual attempt and reason (asserts rule held). Use the full format for workflows, measured checks, F3, failures, limitations or uncertainty. Report only changes and new findings, preserve all contrary evidence.";
