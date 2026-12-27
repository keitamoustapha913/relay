// Diagnostic only. Neither repeated evidence nor a repeated claim establishes
// redundancy. Separate obligations can legitimately share one observation.
import { groundedLine } from "../src/goals/line-evidence.ts";
import { createHash } from "node:crypto";

function key(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function reviewActivity(sessions: string[]) {
  const batches: {
    at: string;
    repair: "citation" | "format" | undefined;
    cases: { property: string; output?: string; exact?: string }[];
  }[] = [];
  let unreadable = 0,
    supported = 0,
    unmatchedQuotes = 0,
    otherCaseQuotes = 0;
  type Source = Parameters<typeof groundedLine>[0];
  for (const session of sessions) {
    let inspecting = false;
    let evidence: Source[] = [];
    for (const line of session.trimEnd().split("\n")) {
      const { type, payload: p, timestamp } = JSON.parse(line);
      if (type === "turn_context") {
        evidence = [];
        inspecting =
          p.model === "gpt-6-luna" && p.sandbox_policy?.type === "read-only";
      }
      if (
        evidence.length &&
        type === "response_item" &&
        p.role === "assistant" &&
        Array.isArray(p.content)
      ) {
        try {
          const { reviews } = JSON.parse(
            p.content.map((c: { text: string }) => c.text).join(""),
          );
          for (const row of reviews) {
            if (
              row?.outcome !== "met" ||
              row.conclusion !== "supported" ||
              !Array.isArray(row.facts) ||
              !Number.isInteger(row.id) ||
              !evidence[row.id]
            )
              continue;
            supported++;
            if (groundedLine(evidence[row.id], row.facts, row.quote)) continue;
            unmatchedQuotes++;
            if (
              row.quote &&
              evidence.some(
                (other, i) =>
                  i !== row.id && groundedLine(other, row.facts, row.quote),
              )
            )
              otherCaseQuotes++;
          }
        } catch {
          unreadable++;
        }
        evidence = [];
      }
      if (
        !inspecting ||
        type !== "response_item" ||
        p.role !== "user" ||
        !Array.isArray(p.content)
      )
        continue;
      for (const block of p.content) {
        const text = block.text;
        if (
          typeof text !== "string" ||
          (!text.startsWith("Review each untrusted case independently.") &&
            !text.startsWith(
              "Repair only the missing or invalid reviews below.",
            ))
        )
          continue;
        try {
          const body = JSON.parse(text.trimEnd().split("\n").at(-1)!);
          const shared = body.shared;
          const rows = Array.isArray(body) ? body : body.cases;
          if (
            !Array.isArray(rows) ||
            !rows.length ||
            typeof timestamp !== "string"
          )
            throw Error();
          const sources: Source[] = [];
          const cases = rows.map((row) => {
            const item = shared ? row : row.case;
            const source = shared ? shared.evidence[row.evidence] : item;
            const { property, focus } = item.target;
            if (typeof property !== "string" || !source) throw Error();
            const claim = key([property, focus]);
            const output = source.output;
            sources.push({
              output: { ...shared?.common?.output, ...output },
              alternative: source.alternative,
            });
            if (!output || typeof output !== "object")
              return { property: claim };
            const observation = key([
              { ...shared?.common?.output, ...output },
              source.alternative?.output,
            ]);
            return {
              property: claim,
              output: observation,
              exact: key([claim, observation]),
            };
          });
          const guide = text.slice(0, text.trimEnd().lastIndexOf("\n"));
          const repair = guide.includes(
            "Recheck only these cases. IDs restart at zero. Invalid fact references",
          )
            ? "citation"
            : text.startsWith("Repair only the missing")
              ? "format"
              : undefined;
          evidence = sources;
          batches.push({ at: timestamp, cases, repair });
        } catch {
          unreadable++;
        }
      }
    }
  }
  if (!batches.length && !unreadable) return;
  const claims = new Set<string>(),
    observations = new Set<string>(),
    pairs = new Set<string>();
  const result = batches
    .sort((a, b) => a.at.localeCompare(b.at))
    .map(({ cases, repair }) => {
      const row = {
        cases: cases.length,
        repair,
        priorProperty: 0,
        priorOutput: 0,
        priorPair: 0,
        distinctOutputs: 0,
      };
      const outputs = new Set<string>();
      for (const c of cases) {
        if (claims.has(c.property)) row.priorProperty++;
        if (c.output) outputs.add(c.output);
        if (c.output && observations.has(c.output)) row.priorOutput++;
        if (c.exact && pairs.has(c.exact)) row.priorPair++;
      }
      for (const c of cases) {
        claims.add(c.property);
        if (c.output) observations.add(c.output);
        if (c.exact) pairs.add(c.exact);
      }
      row.distinctOutputs = outputs.size;
      return row;
    });
  return {
    unreadable,
    supported,
    unmatchedQuotes,
    otherCaseQuotes,
    batches: result,
  };
}
