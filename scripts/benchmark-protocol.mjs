import { probeSuite } from "../src/goals/probes.ts";
const result = await probeSuite();
console.table(
  result.measurements.map(({ variant, outcomes: [output, snapshots, monitor] }) => ({
    variant,
    output,
    snapshots,
    monitor,
  })),
);
console.log(result.counts.map((n) => n + "/4").join(" · "), result.ms + " ms · 0 model tokens");
if (!result.qualified || result.counts.join() !== "2,3,4") process.exitCode = 1;

// Optional metered check. No local project contents or real credentials.
if (process.argv.includes("--luna")) {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { lunaReader } = await import("../src/goals/inspection.ts");
  const { openInspector } = await import("../src/goals/inspector.ts");
  const { reviewStrategies } = await import("../src/goals/strategy-review.ts");
  const { policy } = await import("../src/goals/contracts.ts");
  const { reconcileChecks } = await import("../src/goals/verification.ts");
  const root = mkdtempSync(join(tmpdir(), "relay-plan-"));
  try {
    const examples = [
      ["The document must include a guide and a glossary.", ["Contains a guide"], true],
      ["The report must include the total and the date.", ["Shows total", "Shows date"], false],
      [
        "A calculator must return the sum of the left and right inputs.",
        ["Compare each result with a second call to the same calculator"],
        true,
      ],
      [
        "When offline, existing notes must remain readable.",
        ["Disable networking and open an existing saved note. Its text matches the saved original."],
        false,
      ],
    ];
    const spec = {
      id: "benchmark",
      protocol: policy("Four independent verification examples"),
      graph: { edges: [], affected: [] },
      review: { questions: [], readiness: { state: "ready", repair: [] } },
      requirements: examples.map(([quote, checks], i) => ({
        id: "R00" + (i + 1),
        text: quote,
        quote,
        revision: 1,
        source: "P",
        match: "exact",
        meaning: {
          kind: "required",
          links: [],
          governs: [],
          condition: i === 3 ? "offline" : "",
          scope: { feature: false, allOf: [], definitions: [] },
          formalization: {
            parts: checks.map((expected) => ({
              level: "F2",
              quote,
              checks: [expected],
              method: i < 2 ? "structure" : "scenario",
            })),
          },
        },
      })),
    };
    reconcileChecks(spec);
    const now = performance.now();
    await reviewStrategies(
      spec,
      lunaReader(openInspector, root, "benchmark", () => "gpt-6-luna"),
      AbortSignal.timeout(100000),
    );
    const gaps = spec.review.readiness.repair;
    const outcomes = examples.map(
      ([, , issue], i) => issue === gaps.some((g) => g.startsWith("R00" + (i + 1) + " ")),
    );
    console.log(
      JSON.stringify({
        gaps,
        outcomes,
        calls: spec.protocol.calls,
        tokens: spec.protocol.tokens,
        ms: Math.round(performance.now() - now),
      }),
    );
    if (!outcomes.every(Boolean)) process.exitCode = 1;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
