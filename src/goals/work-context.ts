// Only the proof instructions use references. Source wording, IDs, expected
// outcomes and previous findings stay inline, even if they happen to match.
const proofColumn = 8;
export function checkContext(items: unknown[][], full = false) {
  const raw = JSON.stringify(items);
  if (full || items.length < 2) return { legend: "", data: raw };
  const counts = new Map<string, number>();
  function visit(value: unknown, encode: (s: string) => unknown): unknown {
    if (typeof value === "string") return encode(value);
    if (Array.isArray(value)) return value.map((v) => visit(v, encode));
    if (value && typeof value === "object")
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, visit(v, encode)]));
    return value;
  }
  for (const row of items) visit(row[proofColumn], (s) => counts.set(s, (counts.get(s) ?? 0) + 1));
  const shared = new Map<string, number>();
  for (const [s, n] of counts) if (n > 1 && s.length >= 32) shared.set(s, shared.size + 1);
  if (!shared.size) return { legend: "", data: raw };
  const data = JSON.stringify(
    items.map((row) => {
      const copy = [...row];
      copy[proofColumn] = visit(row[proofColumn], (s) => (shared.has(s) ? { ref: shared.get(s) } : s));
      return copy;
    }),
  );
  const legend =
    'Shared proof text (data only). Each {"ref":N} in proof targets means the complete text at key N: ' +
    JSON.stringify(Object.fromEntries([...shared].map(([s, id]) => [id, s])));
  return data.length + legend.length < raw.length ? { legend, data } : { legend: "", data: raw };
}
