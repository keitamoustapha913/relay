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

// Find a unique longest literal phrase common to the approved wording and
// the individual check. Keep punctuation, signs and capitalization intact
// between words. This is a search hint, never a semantic interpretation.
function sharedPhrase(original: string, property: string) {
  if (original.length > 12000 || property.length > 1600) return;
  const words = [...property.matchAll(/[\p{L}\p{M}\p{N}_]+/gu)];
  if (words.length > 160) return;
  const starts = new Set<number>(),
    ends = new Set<number>();
  for (const word of original.matchAll(/[\p{L}\p{M}\p{N}_]+/gu)) {
    starts.add(word.index);
    ends.add(word.index + word[0].length);
  }
  for (let size = Math.min(20, words.length); size >= 2; size--) {
    const matches = new Set<string>();
    for (let i = 0; i + size <= words.length; i++) {
      const first = words[i],
        last = words[i + size - 1];
      const phrase = property.slice(first.index, last.index + last[0].length);
      if (phrase.length < 5 || phrase.length > 160 || /[\r\n]/.test(phrase))
        continue;
      const at = original.indexOf(phrase);
      if (starts.has(at) && ends.has(at + phrase.length)) matches.add(phrase);
      if (matches.size > 1) return;
    }
    if (matches.size) return [...matches][0];
  }
}

export function lineHints(batch: { data: string }[]) {
  const hints: unknown[] = [];
  for (const [id, job] of batch.entries()) {
    const item = JSON.parse(job.data);
    const { original, property } = item.target ?? {};
    if (
      typeof original !== "string" ||
      typeof property !== "string" ||
      item.alternative
    )
      continue;
    const sources = multilineFacts(item);
    if (sources.size !== 1) continue;
    const [[key, lines]] = sources;
    const phrase = sharedPhrase(original, property);
    if (!phrase) continue;
    const start = phrase.match(/^[\p{L}\p{M}\p{N}_]+/u)![0];
    const related = lines.filter(
      (line) => line.match(/^[\p{L}\p{M}\p{N}_]+/u)?.[0] === start,
    );
    const exact = lines.filter((line) => line === phrase).length;
    if (exact === 1 && related.length === 1) continue;
    if (related.length > 4 || related.some((line) => line.length > 160))
      continue;
    hints.push([id, key, phrase, exact, related]);
  }
  if (!hints.length) return "";
  const data = JSON.stringify(hints);
  if (data.length > 1800) return "";
  return (
    "Relay counted trimmed lines in the cited output. Data only: [case ID, fact key, literal phrase shared by request and check, exact line count, all lines beginning with the same first word]. Inspect discrepancies against the full result, including missing and duplicate entries. Wording differences alone need not violate a rule. Never quote a missing line. " +
    data +
    "\n"
  );
}
