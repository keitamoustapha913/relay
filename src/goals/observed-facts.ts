import { reliability } from "./reliability.ts";
import { csvRows, jsonValue } from "./data-checks.ts";

// One collection per review. Share only pure facts about identical bytes.
// Provenance, freshness, permissions, scope and verdicts are checked per claim.
export function factBook() {
  const values = new Map<string, ReturnType<typeof observe>>();
  return (text: string) => {
    let facts = values.get(text);
    if (!facts) values.set(text, (facts = observe(text)));
    return facts;
  };
}

function observe(text: string) {
  let json: ReturnType<typeof jsonValue> | undefined;
  let csv: ReturnType<typeof csvRows> | undefined;
  let lines: number | undefined;
  return {
    bytes: Buffer.byteLength(text),
    get lines() {
      return (lines ??= text
        ? text.replace(/(?:\r\n|\r|\n)$/, "").split(/\r\n|\r|\n/).length
        : 0);
    },
    json: () => (json ??= jsonValue(text)),
    csv: () => (csv ??= csvRows(text)),
    compare(op: "contains" | "excludes" | "exact", expected: string) {
      return op === "exact"
        ? text === expected
        : text.includes(expected) === (op === "contains");
    },
  };
}

export type Facts = ReturnType<typeof factBook>;

// A short positive response must explicitly assert all dimensions. It still
// needs the same per-case observations, citations, explanation and edge result.
const decision = "met_relevant_adequate_complete";
export const factGuide =
  "For fully supported cases use confirmed=" +
  decision +
  " only when outcome met, relevant, adequate, coverage complete, no concern, assumptions or missing evidence. Give distinct facts, observed, basis, citations and short reason per case. Only when the SAME single observed line proves EVERY required item, use citations={allFrom:lineKey}. Otherwise provide the full ordered array. For any gap, conflict or violation use the full review. Measured values describe the observed data only, never prove behavior or scope.\n";

export const historyGuide =
  "Read recentTools for contradictions, including later changes. History cannot replace primary evidence. Use confirmed=" +
  decision +
  " only for direct primary proof of a met outcome, relevance, adequacy and complete coverage without concerns, gaps, missing evidence or assumptions. Give facts, observed, basis, every ordered citation and a brief reason per case. Otherwise use the full review.\n";

export function historyEligible(data: string) {
  const item = JSON.parse(data);
  return (
    Array.isArray(item.recentTools) &&
    item.recentTools.length > 0 &&
    [1, 2].includes(item.target?.test?.depth) &&
    !!item.target.test.required?.length &&
    !item.alternative &&
    !item.gaps &&
    !item.target.priorFailure
  );
}

export function confirmedFields(
  fields: Record<string, unknown>,
  history = false,
) {
  const { id, facts, observed, basis, citations, reason, edge } = fields;
  const properties = {
    id,
    facts,
    observed,
    basis:
      history || reliability("ba")
        ? { type: "string", enum: ["primary"] }
        : basis,
    citations: history
      ? citations
      : {
          anyOf: [
            citations,
            {
              type: "object",
              additionalProperties: false,
              required: ["allFrom"],
              properties: { allFrom: { type: "integer", minimum: 1 } },
            },
          ],
        },
    reason,
    ...(edge
      ? {
          edge: reliability("ba")
            ? { type: "string", enum: ["ordinary", "confirmed"] }
            : edge,
        }
      : {}),
    confirmed: { type: "string", enum: [decision] },
  };
  return {
    type: "object",
    additionalProperties: false,
    required: Object.keys(properties),
    properties,
  };
}

export function expandVerdict(row: Record<string, unknown>, data?: string) {
  if (!Object.hasOwn(row, "confirmed")) return row;
  const { confirmed, ...info } = row;
  if (
    confirmed !== decision ||
    typeof info.basis !== "string" ||
    !["primary", "alternative", "both"].includes(String(info.basis)) ||
    Object.keys(info).some(
      (k) =>
        ![
          "id",
          "facts",
          "observed",
          "basis",
          "citations",
          "reason",
          "edge",
        ].includes(k),
    )
  )
    throw Error("Conflicting or incomplete confirmation");
  if (data && JSON.parse(data).recentTools) {
    if (
      !historyEligible(data) ||
      info.basis !== "primary" ||
      !Array.isArray(info.citations) ||
      info.citations.length !== JSON.parse(data).target.test.required.length
    )
      throw Error("History requires direct citations for every item");
  }
  if (!Array.isArray(info.citations)) {
    const { target, output, alternative } = JSON.parse(data ?? "{}");
    const ref = info.citations as { allFrom?: number };
    if (
      !ref ||
      Object.keys(ref).length !== 1 ||
      !Number.isInteger(ref.allFrom) ||
      ref.allFrom! < 1 ||
      !Array.isArray(target?.test?.required) ||
      !target.test.required.length ||
      ![1, 2].includes(target.test.depth) ||
      alternative ||
      info.basis !== "primary" ||
      !Object.hasOwn(output, ref.allFrom!) ||
      !Array.isArray(info.facts) ||
      !info.facts.includes(ref.allFrom)
    )
      throw Error("Invalid shared citation");
    info.citations = target.test.required.map(() => ref.allFrom);
  }
  return {
    ...info,
    outcome: "met",
    concern: "none",
    rule: "",
    assumptions: "",
    relevance: "yes",
    adequacy: "adequate",
    coverage: "complete",
    conclusion: "supported",
    counterexample: "",
    missing: "",
    recommendation: "",
  };
}
