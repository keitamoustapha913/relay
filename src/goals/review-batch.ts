// Treat IDs as untrusted. Never accept one of two answers to the same
// question. A rejected or malformed claim is not evidence of success.
export function reviewBatch<T>(
  response: string,
  count: number,
  validate: (row: Record<string, unknown>, id: number) => T,
) {
  const rows = JSON.parse(response)?.reviews;
  if (!Array.isArray(rows)) throw Error("Missing reviews");
  const valid = new Map<number, T>(),
    seen = new Set<number>(),
    disputed = new Set<number>();
  for (const row of rows) {
    const id = row?.id;
    if (!Number.isInteger(id) || id < 0 || id >= count) throw Error("Unassigned review");
    if (seen.has(id)) {
      valid.delete(id);
      disputed.add(id);
      continue;
    }
    seen.add(id);
    try {
      valid.set(id, validate(row, id));
    } catch {
      // Do not invite a second opinion to overwrite an adverse finding.
      if (row.outcome === "violation" || row.outcome === "conflict" || row.edge === "violation") disputed.add(id);
    }
  }
  return { valid, disputed };
}
