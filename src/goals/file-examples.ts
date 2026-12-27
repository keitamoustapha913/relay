import { compileRule } from "./local-rules.ts";
import type { Scenario } from "./counterexamples.ts";

// Only a whole, independently recognized file contract has one correct
// serialization. Keep arbitrary prose and additional tests in the normal review.
export function fileExamples(request: string) {
  if (process.env.RELAY_FILE_EXAMPLES !== "1") return;
  const rule = compileRule(request);
  if (rule?.kind !== "file" || rule.test.op !== "exact") return;
  const value = rule.test.value,
    path = rule.path;
  if (
    !value.isWellFormed() ||
    value.length > 240 ||
    /\s{2}/.test(JSON.stringify(value))
  )
    return;
  const cases: Scenario[] = [];
  const seen = new Set<string | null>();
  function add(text: string | null, focus: Scenario["focus"], why: string) {
    if (seen.has(text)) return;
    seen.add(text);
    const verdict = text === value ? "allowed" : "forbidden";
    const example = path + " = " + JSON.stringify(text);
    cases.push({
      targets: [1],
      focus,
      example,
      original: verdict,
      draft: verdict,
      final: verdict,
      why,
    });
  }
  add(
    value,
    "equal",
    "The complete file matches the required text and ending.",
  );
  add(null, "behavior", "The required file is missing.");
  add("", "below", "The required text is missing.");
  const ending = value.match(/(\r\n|\n)$/)?.[0] ?? "";
  const body = value.slice(0, value.length - ending.length);
  const lf = ending || "\n";
  add(value + lf, "above", "An additional line ending changes the file.");
  add(value + "Extra" + lf, "above", "Additional text changes the file.");
  if (ending) add(body, "below", "The final line ending is missing.");
  add(
    body + (ending === "\r\n" ? "\n" : "\r\n"),
    "alternative",
    "The line ending differs.",
  );
  if (body)
    add(
      Array.from(body).slice(0, -1).join("") + ending,
      "alternative",
      "A required character is missing.",
    );
  add(body + " " + ending, "alternative", "An extra space changes the text.");
  if (cases.some((c) => c.example.replace(/\s+/g, " ") !== c.example)) return;
  return { value, cases };
}
