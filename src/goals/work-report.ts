import { evidenceMode } from "./evidence-mode.ts";
import { reference, resolve } from "./receipts.ts";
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

export const compactReportGuide =
  "For listed Direct checks only, prefer {artifact,method,receipt,directIds:[...]} for the IDs you individually tested and confirmed from that exact complete result. Each ID explicitly asserts implementation, pass and (for a direct edge) the supplied attempt, rule held, reason and no measurements. Relay reconstructs these records and independently verifies them. Otherwise use ordinary groups or full records. Keep observations and reasons concise.";

export function sharedSchema(fields: Record<string, unknown>, direct: string[] = []) {
  const record = (properties: Record<string, unknown>) => ({
    type: "object",
    additionalProperties: false,
    required: Object.keys(properties),
    properties,
  });
  const { id, observed, workflow, probe, artifact, method, receipt } = fields;
  const finding = record({ id, observed, ...(workflow ? { workflow } : {}), ...(probe ? { probe } : {}) });
  return {
    anyOf: [
      ...(direct.length
        ? [
            record({
              artifact,
              method,
              receipt,
              directIds: { type: "array", minItems: 1, items: { type: "string", enum: direct } },
            }),
          ]
        : []),
      ...(evidenceMode("ay")
        ? [record({ artifact, source: receipt, passes: { type: "array", minItems: 1, items: finding } })]
        : []),
      record({ artifact, method, receipt, passes: { type: "array", minItems: 1, items: finding } }),
      record(fields),
    ],
  };
}

function capture(method: string, tools: Evidence[]) {
  // Do not guess by position, artifact name, substring or previous turns.
  const matches = tools.filter(
    (t) => t.kind === "observed" && t.method && commandText(t.method) === commandText(method),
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

export function workReport(checks: Check[], direct: string[] = []) {
  const versions = new Map(checks.filter((c) => !c.retired).map((c) => [c.id, c.version]));
  return (entries: unknown, tools: Evidence[]) => {
    if (!Array.isArray(entries)) return entries;
    return entries.flatMap((group) => {
      if (!group || typeof group !== "object") return [group];
      if ("directIds" in group) {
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
      let unresolved = false;
      if (evidenceMode("ay") && "source" in group) {
        const { source, ...rest } = group;
        if (typeof source !== "string" || "method" in rest || "receipt" in rest)
          throw Error("Invalid result reference.");
        const ref = reference(source);
        const t = ref ? resolve(source, tools) : undefined;
        unresolved = ref && !t;
        group = {
          ...rest,
          method: ref ? t?.method || "Unavailable tool result" : source,
          receipt: ref && t ? source : "",
        };
      }
      const { artifact, method, receipt, passes } = group;
      if (
        !Array.isArray(passes) ||
        !passes.length ||
        typeof artifact !== "string" ||
        typeof method !== "string" ||
        typeof receipt !== "string" ||
        Object.keys(group).some((k) => !["artifact", "method", "receipt", "passes"].includes(k))
      )
        throw Error("Invalid shared verification evidence.");
      const quote = unresolved ? "" : receipt === "" ? capture(method, tools) : receipt;
      const matching = tools.filter((t) => t.method && commandText(t.method) === commandText(method));
      const issue = !evidenceMode("ay")
        ? "No unique complete tool output. Cite a distinctive receipt."
        : unresolved && tools.length
          ? "Relay could not link that reference. Use the exact unique command or a distinctive safe quote."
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
          Object.keys(finding).some((k) => !["id", "observed", "probe", "workflow"].includes(k))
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
          alternativeReceipt: "",
          limitation: quote.trim() ? "" : issue,
        };
      });
    });
  };
}
