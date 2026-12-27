// Fixed source-only probes. Run in a separate process, never inside a live goal.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strict as assert } from "node:assert";
import { independentReading } from "../src/goals/independent.ts";
import { preserve, forgetSpecification } from "../src/goals/specification.ts";
import { openSourceReader } from "../src/goals/inspector.ts";
import { openThread } from "../src/execution/codex.ts";
import type { Goal } from "../src/goals/goal.ts";

export const cases = [
  [
    "service",
    "Payment must occur before shipment.",
    "Every administrative endpoint requires MFA.",
    "Public pages may offer MFA.",
    "Exports exceeding 10 MB must run in the background.",
    "Exports must never disclose email addresses.",
    "If payment fails, do not ship.",
  ],
  [
    "interface",
    "Build an offline dashboard.",
    "Every chart must have a text equivalent.",
    "Show the last successful refresh time.",
    "Do not replace saved data when refresh fails.",
    "A dark theme is optional.",
    "Support keyboard navigation without a mouse.",
  ],
  [
    "command",
    "Implement an archive command.",
    "Only accept relative paths.",
    "Reject symbolic links.",
    "Never overwrite an existing archive unless the user passes --replace.",
    "Dry runs must not modify files.",
    "Return exit code 2 on invalid input.",
  ],
  [
    "writing",
    "Write a two-page report.",
    "Distinguish observations from estimates.",
    "Use only the supplied interviews.",
    "Exclude names unless consent is documented.",
    "An appendix may be included.",
    "Provide either a timeline or a map.",
  ],
  [
    "data",
    "Convert the records to JSON.",
    "Keep duplicate rows in their original order.",
    "Represent missing prices as null.",
    "Preserve zero prices.",
    "Never round identifiers.",
    "Reject negative prices except on refunds.",
  ],
  [
    "recovery",
    "Resume interrupted imports.",
    "Record a checkpoint after each successful batch.",
    "Never repeat a committed batch.",
    "Verify the checksum before restoring.",
    "If verification fails, stop and retain the original.",
    "Delete the checkpoint only after the final commit.",
  ],
];

type Row = { text: string; source: string; quote: string };
export function audit(expected: Row[], rows: Row[]) {
  // A citation can cover multiple obligations. A partial quotation needs
  // review. Neither a shared quote nor a matching quote proves the meaning.
  const missing = expected.flatMap(({ source, quote }, i) =>
    rows.some(
      (row) =>
        row.source.split("@")[0] === source &&
        row.quote.includes(quote.replace(/\.$/, "")),
    )
      ? []
      : [i + 1],
  );
  return { missing };
}

async function probe() {
  const cwd = process.cwd();
  const root = mkdtempSync(join(tmpdir(), "relay-reader-"));
  process.chdir(root);
  process.env.RELAY_PLAN_SOURCES = "1";
  try {
    for (const [i, [name, ...lines]] of cases.entries()) {
      const split = i >= 4;
      const references = split
        ? ["rules.md", "limits.txt"].map((f) => join(root, f))
        : [];
      references.forEach((f, j) =>
        writeFileSync(f, lines.slice(2 + j * 2, 4 + j * 2).join("\n")),
      );
      const goal: Goal = {
        objective: lines.slice(0, split ? 2 : 6).join("\n"),
        references,
        status: "continue",
        step: 0,
        autonomous: { revisions: [] },
      };
      const expected = lines.map((quote, j) => ({
        quote,
        text: quote,
        source: split && j >= 2 ? "F" + Math.floor(j / 2) : "P",
      }));
      preserve(goal);
      try {
        for (const restricted of i % 2 ? [true, false] : [false, true]) {
          process.env.RELAY_SOURCE_READER = restricted ? "1" : "0";
          let selected = false;
          const result = await independentReading(
            goal,
            expected,
            "probe",
            {
              home: root,
              start() {},
              open: (opts) => openThread(opts),
              openBundled(opts) {
                selected = true;
                return openSourceReader(opts);
              },
              options: {
                model: "gpt-6.3-astra",
                modelReasoningEffort: "medium",
                skipGitRepoCheck: true,
              },
            },
            AbortSignal.timeout(90000),
          );
          assert.ok(result?.tokens);
          assert.equal(selected, restricted);
          const { second, ms, tokens, unmatched } = result;
          console.log(
            JSON.stringify({
              name,
              restricted,
              ms,
              tokens,
              unmatched,
              ...audit(expected, second),
              second,
            }),
          );
        }
      } finally {
        forgetSpecification(goal);
      }
    }
  } finally {
    process.chdir(cwd);
    rmSync(root, { recursive: true, force: true });
  }
}
if (import.meta.main) await probe();
