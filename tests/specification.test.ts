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

test("one planning call extracts revised requirements and freezes them with the approved plan", async () => {
  const g = goal();
  preserve(g);
  g.autonomous = { revisions: ["Use JSON only."] };
  let calls = 0;
  const thread = {
    async runStreamed(input: any, options: any) {
      calls++;
      assert.ok(options.outputSchema.required.includes("requirements"));
      assert.match(input[0].text, /Use JSON only/);
      const reply = {
        understanding: "Export",
        steps: ["Prepare JSON"],
        needs: [],
        overview: [],
        requirements: [
          { text: "Use only JSON", source: "V1", quote: "Use JSON only." },
          { text: "Exclude emails", source: "P", quote: "Never include emails." },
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
  assert.equal(calls, 1);
  approve(g);
  saveGoal("approved", g);
  const saved = loadGoal("approved")!;
  assert.match(approvedDocument(saved), /R001 · Use only JSON \[V1\]/);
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
