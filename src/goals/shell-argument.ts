// Recognize a single shell-wrapped command as data. Never evaluate shell text.
export function commandText(raw: string) {
  const match = /^\/(?:usr\/)?bin\/(?:ba)?sh -l?c '(.*)'$/s.exec(raw);
  if (!match) {
    // Codex uses double quotes when the command itself contains single quotes.
    // Accept one literal argument only. Reject expansions and trailing shell syntax.
    const literal = /^\/(?:usr\/)?bin\/(?:ba)?sh -l?c "((?:[^"\\$`]|\\["\\$`])*)"$/.exec(raw);
    return literal ? literal[1].replace(/\\(["\\$`])/g, "$1") : raw;
  }
  return match[1].replaceAll(`'"'"'`, "'").replaceAll("'\\''", "'");
}
// Codex can split a single shell argument at !, e.g. "prefix"'!flag'"suffix".
// Decode only adjacent literal segments, for sizing and tracing only. Never change the
// authenticated command or use reconstructed text as an execution receipt.
export function traceArgument(raw: string) {
  if (raw.length <= 1600) {
    const decoded = commandText(raw);
    if (decoded !== raw) return decoded;
  }
  return literalSegments(raw)?.value ?? raw;
}

// This describes only the outer wrapper. The inner program may still be invalid.
export function splitShellArgument(raw: string) {
  return (literalSegments(raw)?.count ?? 0) > 1;
}

function literalSegments(raw: string) {
  const prefix = /^\/(?:usr\/)?bin\/(?:ba)?sh -l?c /.exec(raw);
  if (!prefix || raw.length > (process.env.RELAY_RENDERED_METHOD==="1" ? 4096 : 1600) || prefix[0].length === raw.length) return;
  const part = /"((?:[^"\\$`]|\\["\\$`])*)"|'([^']*)'/y;
  let index = prefix[0].length, value = "", count = 0;
  while (index < raw.length) {
    part.lastIndex = index;
    const match = part.exec(raw);
    if (!match) return;
    count++;
    value += match[2] ?? match[1].replace(/\\(["\\$`])/g, "$1");
    index = part.lastIndex;
  }
  return {value,count};
}

// Count a literal shell wrapper separately from the command body. Do not
// truncate the signed method or increase the limit on program text.
export function withinMethodBudget(method: string) {
  return method.length <= 1600 || (process.env.RELAY_RENDERED_METHOD === "1" &&
    method.length <= 4096 && traceArgument(method).length <= 1600);
}
