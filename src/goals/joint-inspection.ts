import type { ReviewHistory } from "../runtime/journal.ts";
import type { Inspector } from "./inspection.ts";
import { metric } from "./performance.ts";

// Only Relay's low-depth single-method path can opt in. Schema shape is
// independent of eligibility, and the marker never enters model context.
const eligible = new WeakSet<object>();
export function jointEligible<T extends object>(schema: T) {
  eligible.add(schema);
  return schema;
}

// A worker's claim or command label cannot establish file provenance.
// Only the internal snapshot reader supplies a file identity here.
const files = new WeakMap<object, string>();
export function snapshotReview<T extends object>(
  schema: T,
  batch: { snapshotFile?: string }[],
  history?: ReviewHistory,
) {
  const file = batch[0]?.snapshotFile;
  if (
    file &&
    history?.length &&
    batch.every((job) => job.snapshotFile === file) &&
    history.every(
      (h) =>
        h.state === "completed" &&
        h.exit === 0 &&
        !h.overlap &&
        !h.worker &&
        !h.strategy &&
        !h.transitions?.length &&
        !h.exact &&
        (!h.outcome || h.outcome === "direct") &&
        (!h.changes ||
          h.changes.every(
            (change) =>
              change === "created " + file || change === "modified " + file,
          )),
    )
  ) {
    files.set(schema, file);
  }
  return schema;
}

// One fresh reviewer, two disjoint result sets. Never supply worker feature
// reports to discovery, or reuse a result across snapshots or disagreements.
export function jointInspection(
  read: Inspector,
  discovery: string,
  schema: object,
  singleFile?: string,
) {
  let findings: string | undefined,
    attempted = false;
  const evidence: Inspector = async (prompt, signal, reviewSchema) => {
    if (
      attempted ||
      !reviewSchema ||
      (!eligible.has(reviewSchema) &&
        (!singleFile || files.get(reviewSchema) !== singleFile)) ||
      prompt.length + discovery.length > 18000
    )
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
      if (
        Array.isArray(row.discovery?.findings) &&
        Array.isArray(row.evidence?.reviews)
      ) {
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
