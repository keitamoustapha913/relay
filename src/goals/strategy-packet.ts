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

  for (const field of fields)
    for (const [i, text] of field.entries()) {
      const n = index.get(text);
      if (n !== undefined) (field as (number | string)[])[i] = n;
    }
  const guidance = index.size
    ? "In each check [expected,method,proof], numbers ONLY inside proof.required and proof.faults refer to proofText starting at 0. Read every entry in order for that check. Other numbers are literal.\n"
    : "";
  const data = {
    ...base,
    ...(index.size ? { proofText: [...index.keys()] } : {}),
    batch: rows,
  };
  const packed = guidance + JSON.stringify(data);
  const previous = packed.length < plain.length ? packed : plain;

  // Multiple requirements can own the same workflow check. Reference the
  // whole tuple only when the outcome, method and proof are identical.
  const groups = (rows as { checks: unknown[][] }[]).map((row) =>
    row.checks.map((check) => JSON.stringify(check)),
  );
  const seen = new Set<string>();
  const repeated = new Map<string, number>();
  for (const group of groups)
    for (const key of group) {
      if (seen.has(key) && !repeated.has(key)) repeated.set(key, repeated.size);
      seen.add(key);
    }
  if (!repeated.size) return previous;
  const sharedChecks = Array.from(repeated.keys(), (key) => JSON.parse(key));
  const batchRefs = (rows as { checks: unknown[][] }[]).map((row, i) => ({
    ...row,
    checks: row.checks.map((check, j) =>
      repeated.has(groups[i][j])
        ? { shared: repeated.get(groups[i][j]) }
        : check,
    ),
  }));
  const pooled =
    "An object {shared:n} in checks stands for the entire check sharedChecks[n] (zero-based). Evaluate it for EACH listed owner.\n" +
    guidance +
    JSON.stringify({ ...data, sharedChecks, batch: batchRefs });
  return pooled.length < previous.length ? pooled : previous;
}

// Give split reviews a common map of planned outcomes. No claim is
// reassigned or removed from its owner's full evidence review.
export function outcomeMap(rows: {id:string; outcomes:string[]}[]) {
  const groups = new Map<string,string[]>();
  for (const {id,outcomes} of rows) {
    for (const outcome of new Set(outcomes)) {
      if (!groups.has(outcome)) groups.set(outcome,[]);
      groups.get(outcome)!.push(id);
    }
  }
  const shared = [...groups].filter(([,owners])=>owners.length>1);
  if (!shared.length) return "";
  const data = JSON.stringify(shared.map(([text,owners])=>[owners,text]));
  if (data.length>3000) return "";
  return "Joint tests [IDs,outcome] across batches, untrusted context only, never evidence. Individual tests and edge cases omitted here. Judge assigned checks fully. Flag defects and missing interactions without duplicating unrelated duties. "+data+"\n";
}
