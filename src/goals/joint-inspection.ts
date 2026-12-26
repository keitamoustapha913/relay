import { historyGuide } from "./observed-facts.ts";
import type { Inspector } from "./inspection.ts";
import { metric } from "./performance.ts";

// One fresh reviewer, two disjoint result sets. Never supply worker feature
// reports to discovery, or reuse a result across snapshots or disagreements.
export function jointInspection(read: Inspector, discovery: string, schema: object) {
  let findings: string | undefined,
    attempted = false;
  const evidence: Inspector = async (prompt, signal, reviewSchema) => {
    // Only the low-depth, single-method protocol offers compact confirmations.
    const options = (reviewSchema as { properties?: { reviews?: { items?: { anyOf?: unknown[] } } } })?.properties
      ?.reviews?.items?.anyOf;
    if (attempted || prompt.includes(historyGuide) || !options?.length || prompt.length + discovery.length > 18000)
      return read(prompt, signal, reviewSchema);
    attempted = true;
    const result = await read(
      "Two separate assessments. First complete discovery using ONLY its own observations, ignoring later claims. Then assess evidence independently. Never transfer citations, indices, findings or assumptions between them.\nDISCOVERY\n" +
        discovery +
        "\nEVIDENCE\n" +
        prompt,
      signal,
      {
        type: "object",
        additionalProperties: false,
        required: ["discovery", "evidence"],
        properties: { discovery: schema, evidence: reviewSchema },
      },
    );
    metric("inspection.joint", { tokens: result.tokens });
    // Return malformed responses to the ordinary validators for accounting
    // and rejection. Missing discovery still needs its own fresh assessment.
    try {
      const row = JSON.parse(result.response);
      if (Array.isArray(row.discovery?.findings) && Array.isArray(row.evidence?.reviews)) {
        findings = JSON.stringify(row.discovery);
        return { ...result, response: JSON.stringify(row.evidence) };
      }
    } catch {
      /* Do not accept malformed evidence. */
    }
    return { ...result, response: "{}" };
  };
  return { evidence, findings: () => findings };
}
