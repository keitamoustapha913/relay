// A single fact ID can represent an entire multi-line result. Ask for the
// decisive row, preserving exact values, units and negations. Never use a
// worker claim, an adjacent case or the expected text as the source.
type Output = Record<number, string>;
type Case = { output: Output; alternative?: { output: Output } };
export function multilineFacts(item: Case) {
  const sources = new Map<number, string[]>();
  for (const [key, text] of Object.entries({
    ...item.output,
    ...item.alternative?.output,
  })) {
    if (typeof text !== "string" || !text.includes("\n")) continue;
    const lines = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length > 1 && lines.every((line) => line.length <= 400))
      sources.set(Number(key), lines);
  }
  return sources;
}

export function groundedLine(item: Case, facts: number[], quote: unknown) {
  const sources = multilineFacts(item);
  const cited = facts.filter((id) => sources.has(id));
  if (!cited.length) return !quote;
  return (
    typeof quote === "string" &&
    cited.some((id) => sources.get(id)!.includes(quote.trim()))
  );
}
