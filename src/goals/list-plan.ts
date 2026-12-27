import { opendirSync } from "node:fs";
import {
  ruleClauses,
  compileRule,
  template,
  localList,
} from "./local-rules.ts";
import { fileExamples } from "./file-examples.ts";
import { expandDirect } from "./plan-depth.ts";
import { floor } from "./contracts.ts";
import type { Reading } from "./independent.ts";
import type { Review } from "./meaning.ts";

// Generate only when both independent readings match every complete source
// clause and the existing local verifier can model the entire assignment.
export function listProposal(
  request: string,
  reading: Reading,
  root = process.cwd(),
) {
  if (
    !localList(request) ||
    reading.unmatched ||
    floor(request, "structural") > 2
  )
    return;
  const quotes = ruleClauses(request);
  if (
    [reading.first, reading.second].some(
      (rows) =>
        rows.length !== quotes.length ||
        rows.some(
          (r, i) =>
            r.source !== "P" ||
            r.quote !== quotes[i] ||
            ![r.quote, r.quote.replace(/^File /, "")].includes(r.text),
        ),
    )
  )
    return;
  try {
    const dir = opendirSync(root);
    try {
      if (dir.readSync()) return;
    } finally {
      dir.closeSync();
    }
  } catch {
    return;
  }
  const files = new Set<string>();
  const requirements = [];
  const scenarios: NonNullable<Review["scenarios"]> = [];
  const decisions: NonNullable<Review["decisions"]> = [];
  for (const [i, quote] of quotes.entries()) {
    const rule = compileRule(quote);
    const examples = fileExamples(quote);
    if (
      !examples ||
      rule?.kind !== "file" ||
      rule.test.op !== "exact" ||
      rule.path.includes("/") ||
      !quote.startsWith("File " + rule.path + " must contain exactly ") ||
      files.has(rule.path.toLowerCase())
    )
      return;
    files.add(rule.path.toLowerCase());
    const { surface, evidence, fault } = template(rule);
    requirements.push(
      expandDirect(request, {
        direct: quote,
        subject: rule.path,
        action: "contain exactly",
        object: JSON.stringify(rule.test.value),
        kind: "required",
        feature: true,
        surface,
        checks: [quote],
        inspect: quote,
        evidence,
        fault,
      }),
    );
    const n = i + 1;
    decisions.push({
      inputs: ["A" + n, "B" + n],
      outcome: "keep",
      targets: [n],
      source: "",
      quote: "",
      reason:
        "Both readings preserve the exact name and contents for " +
        rule.path +
        ".",
    });
    for (const example of examples.cases)
      scenarios.push({ ...example, targets: [n] });
  }
  const review: Review = {
    choices: [],
    changes: [],
    resolved: [],
    recheck: [],
    decisions,
    workflows: [],
    scenarios,
    passages: [],
    forbidden:
      "A missing file or any difference in the required contents fails its individual check.",
    allowed:
      "Creating the files in any order is allowed when all names and contents match.",
    findings: [],
    questions: [],
    limitations: [],
  };
  return {
    requirements,
    review,
    needs: [],
    overview: ["Create files", "Verify contents"],
    understanding:
      "Create " +
      files.size +
      " separate files with exactly the contents in your request.",
    steps: [
      "Check for unexpected existing files before writing. Create each requested file without extra characters. Read back and compare every file with its own original requirement. Check the complete set and report any mismatch.",
    ],
    stepTargets: [quotes.map((_, i) => i + 1)],
  };
}
