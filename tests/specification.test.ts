import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, existsSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import type { Thread } from "@openai/codex-sdk";
import type { Goal } from "../src/goals/goal.ts";

const home = mkdtempSync(join(tmpdir(), "relay-spec-"));
process.env.CODEX_HOME = home;
test.after(() => rmSync(home, { recursive: true, force: true }));
const { preserve, checkOriginal, extract, forgetSpecification, sourcePath, requirementList } = await import(
  "../src/goals/specification.ts"
);
const { loadGoal, saveGoal, referenceInputs, handoff } = await import("../src/goals/goal.ts");
const { approve, approvedDocument, makePlan } = await import("../src/goals/autonomous.ts");

function goal(references: string[] = []): Goal {
  return { objective: "Preserve CSV or JSON.\nNever include emails.", references, step: 0, status: "paused" };
}

test("snapshots preserve exact bytes, file order, images and request after a restart", () => {
  const text = join(home, "notes.md"),
    image = join(home, "example.png");
  const original = "\uFEFF# Rules\r\n\r\n| Over 10 MB | background |\r\n";
  writeFileSync(text, original);
  writeFileSync(image, Buffer.from([1, 0, 2]));
  const g = goal([text, image]);
  preserve(g);
  saveGoal("saved", g);
  writeFileSync(text, "changed");
  rmSync(image);
  const resumed = loadGoal("saved")!;
  checkOriginal(resumed);
  const spec = resumed.specification!;
  const copy = sourcePath(spec, spec.files[0]);
  assert.equal(readFileSync(join(dirname(copy), "request.txt"), "utf8"), g.objective);
  assert.equal(readFileSync(copy, "utf8"), original);
  assert.equal(statSync(copy).mode & 0o777, 0o600);
  assert.equal(statSync(dirname(copy)).mode & 0o777, 0o700);
  const img = sourcePath(spec, spec.files[1]);
  assert.deepEqual(readFileSync(img), Buffer.from([1, 0, 2]));
  assert.deepEqual(referenceInputs(resumed).at(-1), { type: "local_image", path: img });
  assert.ok(JSON.stringify(handoff(resumed)).includes(copy));
  writeFileSync(copy, "changed");
  assert.throws(() => checkOriginal(resumed), /has changed/);
  forgetSpecification(resumed);
  assert.equal(existsSync(copy), false);
  assert.equal(readFileSync(text, "utf8"), "changed");
});

test("common credentials, symlinks and unsupported files are only referenced", () => {
  const names = [".env.local", "credentials.json", "key.pem", "auth.json", "private.bin"].map((n) =>
    join(home, n),
  );
  for (const file of names) writeFileSync(file, "private");
  const link = join(home, "other.md");
  symlinkSync(names[1], link);
  const g = goal([...names, link]);
  preserve(g);
  assert.ok(g.specification!.files.every((f) => !f.copy));
  assert.match(requirementList(g, true), /path only/);
  assert.doesNotMatch(JSON.stringify(referenceInputs(g)), /"private"/);
});

test("draft requirements retain source links and expose unmatched quotes without replacing good data on errors", () => {
  const text = join(home, "scope.txt");
  writeFileSync(text, "Files exceeding 10 MB must run in the background.");
  const g = goal([text]);
  preserve(g);
  const rows = [
    { text: "Preserve CSV or JSON.", source: "P", quote: "CSV or JSON" },
    { text: "Process files over 10 MB in the background.", source: "F1", quote: "exceeding 10 MB" },
    { text: "Exclude email addresses.", source: "P", quote: "Never include email addresses." },
  ];
  extract(g, rows);
  assert.deepEqual(
    g.specification!.requirements!.map((r) => [r.id, r.match]),
    [
      ["R001", "exact"],
      ["R002", "exact"],
    ],
  );
  assert.match(requirementList(g, true), /Could not match 1/);
  assert.doesNotMatch(requirementList(g), /Exclude email addresses/);
  assert.match(JSON.stringify(handoff(g)), /R002/);
  assert.throws(() => extract(g, []), /No requirements/);
  assert.throws(() => extract(g, [{ ...rows[0], source: "F2" }]), /Unknown/);
  assert.throws(() => extract(g, [{ ...rows[0], text: " " }]), /Incomplete/);
  assert.equal(g.specification!.requirements!.length, 2);
});

test("review corrects the draft before approval and freezes the result with the plan", async () => {
  const g = goal();
  preserve(g);
  g.autonomous = { revisions: ["Use JSON only."] };
  let calls = 0;
  const thread = {
    async runStreamed(input: any, options: any) {
      calls++;
      assert.ok(options.outputSchema.required.includes("requirements"));
      assert.match(input[0].text, /Use JSON only/);
      if (calls === 2) {
        assert.match(input[0].text, /Use CSV only/);
        assert.match(input[0].text, /BOTH directions/);
      }
      const reply = {
        understanding: "Export",
        steps: ["Prepare JSON"],
        needs: [],
        overview: [],
        review: {
          allowed: "JSON without emails",
          forbidden: "CSV with emails",
          findings: [{ kind: "changed", issue: "Use CSV only", resolution: "V1 requires JSON." }],
          questions: [],
          limitations: [],
        },
        requirements:
          calls === 1
            ? [{ text: "Use CSV only", source: "P", quote: "CSV" }]
            : [
                {
                  text: "Use only JSON",
                  source: "V1",
                  quote: "Use JSON only.",
                  kind: "constraint",
                  condition: "",
                  exception: "",
                  links: [],
                },
                {
                  text: "Exclude emails",
                  source: "P",
                  quote: "Never include emails.",
                  kind: "prohibited",
                  condition: "",
                  exception: "",
                  links: [{ relation: "limits", target: 1 }],
                },
              ],
      };
      return {
        events: (async function* () {
          yield { type: "item.completed", item: { type: "agent_message", text: JSON.stringify(reply) } };
        })(),
      };
    },
  } as unknown as Thread;
  g.autonomous.plan = await makePlan(thread, g, "workspace");
  assert.equal(calls, 2);
  approve(g);
  saveGoal("approved", g);
  const saved = loadGoal("approved")!;
  assert.match(approvedDocument(saved), /R001 · Use only JSON \[V1\]/);
  assert.match(requirementList(saved, true), /V1 requires JSON/);
  assert.match(approvedDocument(saved), /prohibited · limits R001/);
  assert.doesNotMatch(approvedDocument(saved), /Use CSV only/);
  saved.specification!.requirements![0].text = "Changed";
  assert.throws(() => approvedDocument(saved), /changed/);
});

test("minimal Adaptive edits keep their scope and skip model calls", async (t) => {
  const dir = mkdtempSync(join(home, "edit-"));
  const old = process.cwd();
  t.after(() => process.chdir(old));
  process.chdir(dir);
  const target = join(dir, "count.ts");
  writeFileSync(target, "export const n = 0;");
  const g = goal([target]);
  g.objective = "Fix the starting count. Only modify count.ts.";
  g.autonomous = { revisions: [] };
  const choice = { model: "demo", modelReasoningEffort: "medium" } as const;
  g.adaptive = {
    planner: choice,
    builder: choice,
    planningMs: 0,
    executionMs: 0,
    plannerTokens: 0,
    builderTokens: 0,
    calls: 0,
    overlapMs: 0,
  };
  preserve(g);
  g.autonomous.plan = await makePlan({} as Thread, g, "workspace", undefined, undefined, true);
  assert.deepEqual(
    g.specification!.requirements?.map((r) => r.quote),
    ["Fix the starting count.", "Only modify count.ts."],
  );
  assert.equal(g.autonomous.plan.schedule?.depth, "minimal");
  assert.match(requirementList(g, true), /Limited local review/);
  assert.match(requirementList(g, true), /constraint · limits R001/);
  delete g.specification!.requirements;
  assert.throws(() => approve(g), /not ready/);
});

test("references to planning instructions cannot become user requirements", () => {
  const g = goal();
  preserve(g);
  assert.throws(
    () => extract(g, [{ source: "P", quote: "Read-only planning only.", text: "Never edit files." }]),
    /Could not link/,
  );
  assert.equal(g.specification?.requirements, undefined);
});

test("visual sources are labelled explicitly and never presented as checked text", () => {
  const image = join(home, "mockup.png");
  writeFileSync(image, Buffer.from([1, 0, 2]));
  const g = goal([image]);
  preserve(g);
  extract(g, [{ source: "F1", quote: "", text: "Retain the layout shown." }]);
  assert.match(requirementList(g, true), /F1 · image/);
});

const { applyReview } = await import("../src/goals/coverage.ts");
const review = {
  allowed: "Exactly 10 MB can run immediately.",
  forbidden: "An 11 MB non-preview running immediately violates the rule.",
  findings: [],
  questions: [],
  limitations: [],
};
const rule = {
  text: "Use the background for files over 10 MB except previews.",
  source: "P",
  quote: "Files exceeding 10 MB must run in the background except previews.",
  kind: "required",
  condition: "size > 10 MB",
  exception: "previews",
  links: [],
};
test("relationships, thresholds and exceptions survive a handoff without hypothetical examples", () => {
  const g = goal();
  g.objective = rule.quote + " Prefer CSV or JSON.";
  preserve(g);
  applyReview(
    g,
    [
      rule,
      {
        ...rule,
        text: "Prefer CSV or JSON.",
        quote: "Prefer CSV or JSON.",
        kind: "preference",
        condition: "",
        exception: "",
        links: [{ target: 1, relation: "relates" }],
      },
    ],
    review,
  );
  const input = JSON.stringify(handoff(g));
  assert.match(input, /size > 10 MB · except previews/);
  assert.match(input, /preference · relates to R001/);
  assert.doesNotMatch(input, /11 MB/);
  assert.match(requirementList(g, true), /Exactly 10 MB/);
  assert.match(requirementList(g, true), /11 MB/);
});

test("incomplete reviews, invented quotes and broken links cannot replace good data", () => {
  const g = goal();
  g.objective = rule.quote;
  preserve(g);
  applyReview(g, [rule], review);
  const previous = structuredClone(g);
  for (const target of [-1, 0, 1, 1.5, 2])
    assert.throws(
      () => applyReview(g, [{ ...rule, links: [{ target, relation: "limits" }] }], review),
      /relationship/,
    );
  assert.throws(() => applyReview(g, [{ ...rule, kind: "made up" }], review), /classification/);
  assert.throws(() => applyReview(g, [rule, { ...rule, quote: "invented" }], review), /wording/);
  for (const key of ["allowed", "forbidden"])
    assert.throws(() => applyReview(g, [rule], { ...review, [key]: "" }), /incomplete/);
  assert.deepEqual(g, previous);
});

test("unanswered conflicts prevent approval even if the plan says nothing is needed", () => {
  const g = goal();
  g.objective = "Use CSV. Never use CSV.";
  g.autonomous = { revisions: [], plan: { understanding: "Export", steps: ["Export"], needs: [] } };
  preserve(g);
  applyReview(
    g,
    [
      { ...rule, text: "Use CSV", quote: "Use CSV.", links: [{ relation: "conflicts", target: 2 }] },
      { ...rule, kind: "prohibited", text: "Never use CSV", quote: "Never use CSV." },
    ],
    review,
  );
  assert.throws(() => approve(g), /not ready/);
  assert.match(requirementList(g, true), /Needs your answer/);
  g.autonomous.revisions.push("Use JSON instead.");
  applyReview(g, [{ ...rule, text: "Use JSON", quote: "Use JSON instead.", source: "V1" }], review);
  assert.doesNotThrow(() => approve(g));
});

test("older approved drafts still render verbatim without a meaning review", () => {
  const g = goal();
  preserve(g);
  extract(g, [{ source: "P", quote: "CSV or JSON", text: "Preserve CSV or JSON." }]);
  g.autonomous = {
    revisions: [],
    plan: { understanding: "Export", steps: ["Export"], needs: [] },
    approved: join(home, "legacy.md"),
    evidence: [""],
  };
  const old =
    [
      "# Original request",
      g.objective,
      "## What I understood",
      "Export",
      "## Draft requirements · 1\nR001 · Preserve CSV or JSON. [P]",
      "## How I will do it",
      "1. Export",
      "## What I need from you",
      "Nothing else.",
    ].join("\n\n") + "\n";
  writeFileSync(g.autonomous.approved!, old);
  assert.equal(approvedDocument(g), old);
});

test("a default goal can resolve an open question with a sourced clarification", () => {
  const g = goal();
  preserve(g);
  applyReview(g, [{ ...rule, text: "Format undecided", quote: "CSV or JSON", kind: "undecided" }], {
    ...review,
    questions: ["Which format?"],
  });
  assert.match(requirementList(g, true), /Which format/);
  g.specification!.clarifications = ["Use JSON only."];
  applyReview(
    g,
    [{ ...rule, text: "Use JSON", quote: "Use JSON only.", source: "V1", condition: "", exception: "" }],
    review,
  );
  saveGoal("resolved", g);
  const resumed = loadGoal("resolved")!;
  assert.match(requirementList(resumed, true), /Use JSON \[V1\]/);
  assert.deepEqual(resumed.specification!.review!.questions, []);
});

test("the saved outline and exact passage survive a moved original, restart and revision", async () => {
  const { showStructure } = await import("../src/goals/specification.ts");
  const doc = join(home, "policy.md");
  writeFileSync(doc, "# Old\n\nKeep all records.\n\n# New\n\nKeep all records.\n");
  const g = goal([doc]);
  g.autonomous = { revisions: ["Use the new policy."] };
  preserve(g);
  rmSync(doc);
  const item = { text: "Keep all records.", quote: "Keep all records.", source: "F1" };
  extract(g, [item]);
  assert.match(requirementList(g, true), /Repeated wording/);
  assert.throws(() => extract(g, [{ ...item, source: "F1@2" }]), /does not match/);
  extract(g, [
    { ...item, source: "F1@7" },
    { source: "V1", quote: "new policy", text: "Use new policy." },
  ]);
  saveGoal("trace", g);
  const resumed = loadGoal("trace")!;
  assert.match(requirementList(resumed, true), /New · F1:P002 · line 7/);
  assert.match(requirementList(resumed, true), /V1:P001 · line 1/);
  assert.match(showStructure(resumed), /Section × 2/);
  assert.match(showStructure(resumed, "F1"), /P002 .*line 7/);
  assert.match(showStructure(resumed, "f1:p002"), /7  Keep all records/);
  assert.match(showStructure(resumed, "V1:P001"), /1  Use the new policy/);
  assert.match(showStructure(resumed, "F1:P900"), /Unknown passage/);
  assert.match(showStructure(resumed, ".."), /Choose a source/);
  const spec = resumed.specification!;
  writeFileSync(join(dirname(sourcePath(spec, spec.files[0])), "structure.json"), "{}");
  assert.throws(() => showStructure(resumed), /outline has changed/);
});
