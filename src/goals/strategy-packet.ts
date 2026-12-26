// Transport only. Do not change how original requirements, proof policies,
// review results or their fingerprints are stored or compared.
export function strategyPacket(
  batch: unknown[],
  original?: string,
  savedExamples?: string[][],
) {
  const base = { savedExamples, original, batch };
  const plain = JSON.stringify(base);
  if (!batch.length) return plain;
  const rows = structuredClone(batch);
  const fields: string[][] = [];
  for (const row of rows) {
    if (
      !row ||
      typeof row !== "object" ||
      !("checks" in row) ||
      !Array.isArray(row.checks)
    )
      return plain;
    for (const check of row.checks) {
      if (!Array.isArray(check) || check.length !== 3) return plain;
      for (const field of [check[2]?.required, check[2]?.faults]) {
        if (!Array.isArray(field) || !field.every((v) => typeof v === "string"))
          return plain;
        fields.push(field);
      }
    }
  }
  const counts = new Map<string, number>();
  for (const field of fields)
    for (const text of field) counts.set(text, (counts.get(text) ?? 0) + 1);
  const index = new Map<string, number>();
  for (const [text, n] of counts)
    if (n > 1 && text.length >= 12) index.set(text, index.size);
  if (!index.size) return plain;
  for (const field of fields)
    for (const [i, text] of field.entries()) {
      const n = index.get(text);
      if (n !== undefined) (field as (number | string)[])[i] = n;
    }
  const packed =
    "In each check [expected,method,proof], numbers ONLY inside proof.required and proof.faults refer to proofText starting at 0. Read every entry in order for that check. Other numbers are literal.\n" +
    JSON.stringify({ ...base, proofText: [...index.keys()], batch: rows });
  return packed.length < plain.length ? packed : plain;
}
