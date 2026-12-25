import { commandText } from "./routine.ts";
import type { Evidence } from "./evidence.ts";
import type { Check } from "./verification.ts";

// This format describes explicit worker claims, never a verification verdict.
// Keep failures, limitations, second methods and uncertain results in full.
export const sharedReportGuide =
  "For implemented passes without limitations or second methods, prefer a verification group instead of full entries. " +
  "One group per shared observation: artifact, method, receipt and passes. Use the exact command as method and receipt='' for one unique short successful output, otherwise quote actual output once per group. " +
  "Each passes item explicitly asserts implemented and passed. Give id, distinct observed finding and applicable workflow/probe as usual. Relay supplies versions. Use full entries for every other result. Never omit contrary evidence.";

export function sharedSchema(fields: Record<string, unknown>) {
  const record = (properties: Record<string, unknown>) => ({
    type: "object", additionalProperties: false, required: Object.keys(properties), properties,
  });
  const { id, observed, workflow, probe, artifact, method, receipt } = fields;
  const finding = record({ id, observed, ...(workflow ? { workflow } : {}), ...(probe ? { probe } : {}) });
  return { anyOf: [
    record({ artifact, method, receipt, passes: { type: "array", minItems: 1, items: finding } }),
    record(fields),
  ] };
}

function capture(method: string, tools: Evidence[]) {
  // Do not guess by position, artifact name, substring or previous turns.
  const matches = tools.filter(t => t.kind === "observed" && t.method && commandText(t.method) === commandText(method));
  if (!method || matches.length !== 1) return "";
  const [tool] = matches;
  if (tool.failed || tool.incomplete || tool.omittedResults || tool.text.trim().length < 4 || tool.text.length > 800)
    return "";
  return tool.text;
}

export function workReport(checks: Check[]) {
  const versions = new Map(checks.filter(c => !c.retired).map(c => [c.id, c.version]));
  return (entries: unknown, tools: Evidence[]) => {
    if (!Array.isArray(entries)) return entries;
    return entries.flatMap(group => {
      if (!group || typeof group !== "object" || !("passes" in group)) return [group];
      const { artifact, method, receipt, passes } = group;
      if (!Array.isArray(passes) || !passes.length || typeof artifact !== "string" ||
          typeof method !== "string" || typeof receipt !== "string" ||
          Object.keys(group).some(k => !["artifact", "method", "receipt", "passes"].includes(k)))
        throw Error("Invalid shared verification evidence.");
      const quote = receipt === "" ? capture(method, tools) : receipt;
      return passes.map(finding => {
        if (!finding || typeof finding !== "object" || !versions.has(finding.id) ||
            typeof finding.observed !== "string" ||
            Object.keys(finding).some(k => !["id", "observed", "probe", "workflow"].includes(k)))
          throw Error("Invalid shared verification finding.");
        return {
          ...finding, version: versions.get(finding.id), implementation: "implemented",
          result: quote.trim() ? "passed" : "unknown", method, artifact, receipt: quote, alternativeReceipt: "",
          limitation: quote.trim() ? "" : "No unique complete tool output. Cite a distinctive receipt.",
        };
      });
    });
  };
}
