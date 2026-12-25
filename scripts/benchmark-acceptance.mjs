// A fixed file with real command output. The acceptance decision,
// including plan construction, recovery, tampering and regression, is local.
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { openInspector } from "../src/goals/inspector.ts";
const root = mkdtempSync(join(tmpdir(), "relay-contract-"));
const previous = process.cwd();
const home = process.env.CODEX_HOME;
const state = process.env.XDG_STATE_HOME;
process.env.XDG_STATE_HOME = join(root, ".authority");
process.env.CODEX_HOME = join(root, ".codex");
process.chdir(root);
try {
  const { preserve } = await import("../src/goals/specification.ts");
  const { applyReview } = await import("../src/goals/coverage.ts");
  const { approve, approvedDocument } = await import("../src/goals/autonomous.ts");
  const { saveGoal, loadGoal } = await import("../src/goals/goal.ts");
  const { capture } = await import("../src/goals/regression.ts");
  const { toolEvidence, snapshot } = await import("../src/goals/evidence.ts");
  const { linkTools } = await import("../src/goals/adequacy.ts");
  const { recordVerification } = await import("../src/goals/verification.ts");
  const { lunaReader } = await import("../src/goals/inspection.ts");
  const { reviewMethods } = await import("../src/goals/methods.ts");
  const { completion } = await import("../src/goals/completion.ts");
  if (home) process.env.CODEX_HOME = home;
  else delete process.env.CODEX_HOME;
  const objective = "Create guide.md containing exactly one line that says Run relay --help for commands.";
  const g = {
    objective,
    step: 0,
    references: [],
    status: "paused",
    autonomous: {
      revisions: [],
      plan: { understanding: objective, steps: ["Write the requested line."], needs: [] },
    },
  };
  preserve(g);
  const strategy = {
    kind: "structural",
    surfaces: ["filesystem"],
    depth: 1,
    scenarios: ["Read guide.md in full"],
    environments: [],
    views: [],
    rubric: [],
    evidence: ["Full saved text"],
    fault: "An additional line or a missing hyphen",
  };
  applyReview(
    g,
    [
      {
        source: "P",
        quote: objective,
        text: objective,
        kind: "required",
        state: "specified",
        subject: "guide.md",
        action: "contain",
        object: "one line",
        links: [],
        condition: "",
        exception: "",
        parts: [
          {
            level: "F2",
            method: "structure",
            quote: objective,
            checks: ["guide.md has one line", "Text exactly matches the sentence"],
            strategy,
          },
        ],
      },
    ],
    {
      questions: [],
      findings: [],
      limitations: [],
      allowed: "One trailing newline",
      forbidden: "Extra blank lines",
      passages: [],
    },
  );
  approve(g);
  const doc = approvedDocument(g);
  assert.match(doc, /CLM-0002/);
  const s = g.specification;
  const variants = {
    typo: "Run relay -help for commands.\n",
    blank: "Run relay --help for commands.\n\n",
    trailing: "Run relay --help for commands. \n",
    correct: "Run relay --help for commands.\n",
  };
  const variant = process.argv[2] ?? "correct";
  assert.ok(Object.hasOwn(variants, variant));
  writeFileSync("guide.md", variants[variant]);
  const result = spawnSync("cat", ["guide.md"], { encoding: "utf8" });
  const event = toolEvidence(
    {
      type: "commandExecution",
      command: "cat guide.md",
      exitCode: result.status,
      aggregatedOutput: result.stdout,
    },
    "workspace-write",
  );
  const reports = s.verification.checks.map((c, i) => ({
    id: c.id,
    version: c.version,
    result: "passed",
    implementation: "implemented",
    artifact: "guide.md",
    method: "Read all lines with cat",
    observed: i
      ? "The text includes both hyphens and the final period."
      : "guide.md contains a single line of text.",
    receipt: event.text,
    limitation: "",
  }));
  linkTools(reports, [event]);
  recordVerification(g, reports);
  capture(g);
  const reader = lunaReader(openInspector, root, "benchmark", () => "gpt-6-luna");
  const start = performance.now();
  await reviewMethods(s, reader, AbortSignal.timeout(100000), snapshot(root));
  const ms = Math.round(performance.now() - start);
  capture(g);
  g.status = "done";
  g.autonomous.evidence = ["Saved and reopened the file."];
  const decision = completion(g);
  console.log({
    variant,
    state: decision.state,
    local: s.reviews.local ?? 0,
    reason: decision.reason,
    calls: s.reviews.calls,
    tokens: s.reviews.tokens,
    ms,
  });
  if (variant !== "correct") {
    assert.notEqual(decision.state, "clear");
    assert.ok(!s.verification.checks.some((c) => c.reports.at(-1)?.audit?.unavailable));
  } else {
    assert.equal(decision.state, "clear");
    saveGoal("sample", g);
    assert.equal(loadGoal("sample").status, "done");
    writeFileSync("guide.md", "Run relay -help for commands.\n");
    assert.equal(loadGoal("sample").status, "paused");
    const file = join(root, ".codex/terminal-goals/sample.json");
    const raw = JSON.parse(readFileSync(file, "utf8"));
    raw.specification.verification.checks[0].reports[0].observed = "changed";
    writeFileSync(file, JSON.stringify(raw));
    assert.equal(loadGoal("sample").status, "blocked");
    console.log("Restart verified · changed file reopened · altered record blocked");
  }
} finally {
  process.chdir(previous);
  if (state) process.env.XDG_STATE_HOME = state;
  else delete process.env.XDG_STATE_HOME;
  rmSync(root, { recursive: true, force: true });
}
