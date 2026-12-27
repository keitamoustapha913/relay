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
          decisions: [
            {
              inputs: ["A1"],
              outcome: "correct",
              targets: [1],
              reason: "The latest revision requests JSON.",
              source: "",
              quote: "",
            },
            {
              inputs: [],
              outcome: "add",
              targets: [2],
              reason: "The source prohibits emails.",
              source: "",
              quote: "",
            },
          ],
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
  const format = { ...rule, condition: "", exception: "" };
  applyReview(
    g,
    [
      { ...format, text: "Use CSV", quote: "Use CSV.", links: [{ relation: "conflicts", target: 2 }] },
      { ...format, kind: "prohibited", text: "Never use CSV", quote: "Never use CSV." },
    ],
    review,
  );
  assert.throws(() => approve(g), /not ready/);
  assert.match(requirementList(g, true), /Needs your answer/);
  g.autonomous.revisions.push("Use JSON instead.");
  applyReview(g, [{ ...format, text: "Use JSON", quote: "Use JSON instead.", source: "V1" }], {
    ...review,
    changes: [
      {
        action: "merge",
        from: ["R001", "R002"],
        targets: [1],
        reason: "The user replaced both CSV rules with JSON.",
        source: "",
        quote: "",
      },
    ],
  });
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
    {
      ...review,
      changes: [
        { action: "revise", from: ["R001"], targets: [1], reason: "User chose JSON.", source: "", quote: "" },
      ],
    },
  );
  saveGoal("resolved", g);
  const resumed = loadGoal("resolved")!;
  assert.match(requirementList(resumed, true), /Use JSON \[V1\]/);
  assert.deepEqual(resumed.specification!.review!.questions, []);
  assert.equal(resumed.specification!.requirements![0].revision, 2);
  assert.equal(resumed.specification!.review!.readiness?.state, "ready");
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

const { ruleReport, checkedGroups, boundary } = await import("../src/goals/rules.ts");
const sizeTerm = { field: "file size", operator: ">", value: "10", unit: "MB" } as const;
const trigger = { role: "when" as const, join: "all" as const, quote: "exceeding 10 MB", terms: [sizeTerm] };
const category = (field: string, value: string) => ({ field, value, operator: "is" as const, unit: "" });

test("strict and inclusive boundaries, units and exceptions survive a restart and handoff", () => {
  const g = goal();
  g.objective = rule.quote;
  preserve(g);
  applyReview(
    g,
    [
      {
        ...rule,
        groups: [
          trigger,
          { role: "unless", join: "all", quote: "previews", terms: [category("mode", "preview")] },
        ],
      },
    ],
    review,
  );
  saveGoal("structured", g);
  const restored = loadGoal("structured")!;
  const report = ruleReport(restored.specification!, "r001");
  assert.match(report, /below no · exactly no · above yes/);
  assert.match(report, /Except when · mode is preview/);
  assert.match(JSON.stringify(handoff(restored)), /file size above 10 MB/);
  assert.doesNotMatch(JSON.stringify(handoff(restored)), /below no/);
  for (const [operator, outcome] of [
    ["<", "yes no no"],
    ["<=", "yes yes no"],
    ["=", "no yes no"],
    ["!=", "yes no yes"],
    [">=", "no yes yes"],
  ] as const) {
    const term = { ...sizeTerm, operator, value: "10.5" };
    const quote = operator + " 10.5 MB";
    checkedGroups([{ ...trigger, quote, terms: [term] }], quote, "R001");
    assert.equal(
      boundary(term)
        ?.match(/yes|no/g)
        ?.join(" "),
      outcome,
    );
  }
});

test("changed comparisons, quantities, units and ungrounded excerpts cannot replace the last review", () => {
  const g = goal();
  g.objective = rule.quote;
  preserve(g);
  applyReview(g, [{ ...rule, groups: [trigger] }], review);
  const before = JSON.stringify(g.specification);
  for (const patch of [{ operator: ">=" }, { value: "11" }, { unit: "Mb" }, { unit: "" }, { unit: "M" }]) {
    assert.throws(
      () => applyReview(g, [{ ...rule, groups: [{ ...trigger, terms: [{ ...sizeTerm, ...patch }] }] }], review),
      /quantity/,
    );
  }
  assert.throws(
    () =>
      checkedGroups(
        [{ ...trigger, quote: "1", terms: [{ ...sizeTerm, value: "1", unit: "" }] }],
        rule.quote,
        "R001",
      ),
    /quantity/,
  );
  assert.throws(() => checkedGroups([{ ...trigger, quote: "invented" }], rule.quote, "R001"), /excerpt/);
  assert.throws(() => applyReview(g, [{ ...rule, groups: null }], review), /structured rules/);
  assert.equal(JSON.stringify(g.specification), before);
});

test("simple alternatives preserve inclusive, exclusive and joint choices", () => {
  const choices = {
    role: "outcome" as const,
    join: "any" as const,
    quote: "CSV or JSON",
    terms: ["CSV", "JSON"].map((v) => category("format", v)),
  };
  const quote = "Users must authenticate using a password or a passkey.";
  assert.throws(
    () =>
      checkedGroups(
        [{ ...choices, quote, join: "all", terms: ["password", "passkey"].map((v) => category("method", v)) }],
        quote,
        "R001",
      ),
    /alternatives/,
  );
  assert.throws(() => checkedGroups([choices], "CSV or JSON but not both", "R001"), /exactly one/);
  checkedGroups([choices], choices.quote, "R001");
  assert.throws(() => checkedGroups([{ ...choices, join: "all" }], choices.quote, "R001"), /alternatives/);
  assert.throws(() => checkedGroups([{ ...choices, join: "exactly one" }], choices.quote, "R001"), /explicitly/);
  checkedGroups([{ ...choices, join: "exactly one" }], "CSV or JSON but not both", "R001");
  assert.throws(
    () => checkedGroups([{ ...choices, quote: "CSV and JSON" }], "CSV and JSON", "R001"),
    /requires both/,
  );
});

test("combined rules keep direct restrictions, scope, source IDs and preferences across sources", () => {
  const file = join(home, "admin.md");
  const access = "Administrative endpoints require extra verification.";
  writeFileSync(file, access);
  const g = goal([file]);
  const feature = "Administrators can export user records.";
  const privacy = "Exports must hide personal information.";
  const preference = "Prefer CSV.";
  g.objective = [feature, privacy, preference].join("\n");
  preserve(g);
  const row = (text: string) => ({
    text,
    quote: text,
    source: "P",
    kind: "required",
    groups: [],
    links: [],
    condition: "",
    exception: "",
  });
  const link = { target: 2, relation: "requires", scope: "only for administrative endpoints" };
  const items = [
    { ...row(feature), links: [link, link] },
    { ...row(access), source: "F1" },
    { ...row(privacy), links: [{ target: 1, relation: "limits" }] },
    {
      ...row(preference),
      kind: "preference",
      links: [
        { target: 1, relation: "limits" },
        { target: 2, relation: "relates" },
      ],
    },
  ];
  applyReview(g, items, review);
  const result = ruleReport(g.specification!, "R003");
  assert.match(result, /Together for R001/);
  assert.match(result, /R002 · Prerequisite \(only for administrative endpoints\).*\[F1\]/);
  assert.equal(result.match(/Prerequisite/g)?.length, 1);
  assert.match(result, /R003 · Restriction · Exports/);
  assert.match(result, /R004 · preference/);
  assert.doesNotMatch(result, /Together for R002/);
  assert.match(JSON.stringify(handoff(g)), /Together for R001/);
  assert.throws(
    () => applyReview(g, [{ ...items[0], links: [{ ...link, scope: 3 }] }, items[1]], review),
    /relationship/,
  );
  assert.match(ruleReport(g.specification!, "R999"), /Unknown/);
});

test("the existing review follows references across files and reports circular dependencies after resume", async () => {
  const file = join(home, "exports.md"),
    policy = join(home, "privacy.md");
  writeFileSync(file, "# Section 1 — Exports\nSee [privacy](privacy.md#privacy).");
  writeFileSync(
    policy,
    "# Privacy\nHide emails. See § 2.1.\n## 2.1 Access\nRequire login. See Section “Privacy”.",
  );
  const g = goal([file, policy]);
  g.objective = "Apply Section 1.";
  preserve(g);
  const { readingPrompt } = await import("../src/goals/coverage.ts");
  assert.match(readingPrompt(g), /F2:S001/);
  const item = (text: string, source: string, target: number) => ({
    ...rule,
    quote: text,
    text,
    source,
    groups: [],
    condition: "",
    exception: "",
    links: [{ relation: "requires", target, scope: "only for exports" }],
  });
  applyReview(
    g,
    [
      item("See [privacy](privacy.md#privacy).", "F1", 2),
      item("Hide emails.", "F2", 3),
      item("Require login.", "F2", 2),
    ],
    review,
  );
  saveGoal("refs", g);
  writeFileSync(policy, "changed");
  const restored = loadGoal("refs")!;
  const out = requirementList(restored, true);
  assert.match(out, /4 located · 0 missing · 0 ambiguous/);
  assert.match(out, /P line 1 · Section 1 → F1:S001/);
  assert.match(out, /F1:S001 line 2 .*→ F2:S001 .*R002, R003/);
  assert.match(out, /§ 2.1 → F2:S002 .*R003/);
  assert.match(out, /Section “Privacy” .*circular reference/);
  assert.match(out, /R001 → needs R002 \(only for exports\) · R002 → needs R003/);
  assert.match(out, /R003 → needs R002 \(only for exports\).*circular reference/);
  assert.match(JSON.stringify(handoff(restored)), /Section references/);
  delete restored.specification!.references;
  assert.doesNotMatch(requirementList(restored, true), /Section references|Circular dependencies/);
});

test("duplicate numbers stay local, missing and ambiguous references never invent dependencies", () => {
  const a = join(home, "one.md"),
    b = join(home, "two.md");
  writeFileSync(a, "# 1. Start\nSee Sections 2, 3 and 4.\n# 2. End\nDone.");
  writeFileSync(b, "# Section 2\nOther.");
  const g = goal([a, b]);
  g.objective = "See Section 2. See [outside](other.md#end).";
  preserve(g);
  extract(g, [{ text: g.objective, source: "P", quote: g.objective }]);
  const out = requirementList(g, true);
  assert.match(out, /1 located · 3 missing · 1 ambiguous/);
  assert.match(out, /Section 2 → ambiguous · 2 matches/);
  assert.match(out, /F1:S001 line 2 .*→ F1:S002/);
  assert.doesNotMatch(out, /Together for/);
});

test("one review entry point serves saved goals without treating old shortcuts as work", async () => {
  const { reviewRequest } = await import("../src/goals/specification.ts");
  const g = goal();
  g.objective = rule.quote;
  preserve(g);
  applyReview(g, [{ ...rule, groups: [trigger] }], review);
  for (const command of ["rules", "rules R001", "requirements", "coverage", "structure", "structure F1:P003"]) {
    assert.match(reviewRequest(undefined, command)!, /^Use \/goal review/);
    assert.match(reviewRequest(g, command)!, /^Use \/goal review/);
  }
  assert.equal(reviewRequest(g, "review"), requirementList(g, true));
  assert.match(reviewRequest(g, "review R001")!, /Comparison with 10 MB/);
  assert.match(reviewRequest(g, "review P:P001")!, /Files exceeding/);
  assert.equal(reviewRequest(g, "review the code"), undefined);
  assert.equal(reviewRequest(g, "structure the project"), undefined);
});

for(const split of [false,true]) test("isolated readings preserve sources and remain separate before joint review, split="+split, async t => {
  const {planningMemory}=await import("../src/goals/focus.ts");
  const archive:string[]=[];
  const old=process.env.RELAY_FIRST_READER;
  t.after(()=>{if(old===undefined)delete process.env.RELAY_FIRST_READER;else process.env.RELAY_FIRST_READER=old;});
  process.env.RELAY_FIRST_READER="1";
  const g = goal();
  g.objective = "# Exports\nApply Section 2.\n# 2. Privacy\nNever include emails.";
  g.autonomous = { revisions: split ? [] : ["Use CSV."] };
  preserve(g);
  const first = { text: "FIRST_DRAFT_ONLY", quote: "Apply Section 2.", source: "P" };
  const second = { text: "SECOND_DRAFT_ONLY", quote: "Never include emails.", source: "P" };
  const final = {
    ...rule,
    text: "Hide emails",
    quote: second.quote,
    condition: "",
    exception: "",
    kind: "prohibited",
  };
  const order: string[] = [];
  const controller = new AbortController();
  const events = (reply: unknown, id="child") =>
    (async function* () {
      yield { type: "thread.started", thread_id: id };
      yield { type: "item.completed", item: { type: "agent_message", text: JSON.stringify(reply) } };
      yield { type: "turn.completed", usage: { input_tokens: 100, output_tokens: 8 } };
    })();
  const parent = {
    id: split?null:"parent",
    async runStreamed(input: any) {
      if (!order.length) {
        order.push("first");
        return { events: events({ requirements: [first] }) };
      }
      order.push("review");
      if(split) Object.assign(parent,{id:"joint"});
      assert.match(input[0].text, /FIRST_DRAFT_ONLY/);
      assert.match(input[0].text, /SECOND_DRAFT_ONLY/);
      return {
        events: events({
          requirements: [final],
          review: {
            ...review,
            decisions: [
              {
                inputs: ["A1"],
                outcome: "reject",
                targets: [],
                reason: "The section reference points to the privacy rule.",
                source: "P",
                quote: first.quote,
              },
              {
                inputs: ["B1"],
                outcome: "keep",
                targets: [1],
                reason: "Privacy explicitly excludes email.",
                source: "",
                quote: "",
              },
            ],
          },
          understanding: "Export",
          steps: ["Hide emails"],
          overview: [],
          needs: [],
        },split?"joint":"parent"),
      };
    },
  } as unknown as Thread;
  const reader = {
    home,
    options: { model: "demo", sandboxMode: "danger-full-access" as const },
    start: () => order.push("independent"),
    openBundled(opts: import("@openai/codex-sdk").ThreadOptions){
      assert.ok(split);
      assert.equal(opts.sandboxMode,"read-only");
      assert.equal(opts.approvalPolicy,"never");
      if(order.length)return reader.open(opts);
      return {
        id:null,
        async runStreamed(input:unknown){
          assert.doesNotMatch(JSON.stringify(input),/DRAFT_ONLY/);
          order.push("first");
          Object.assign(this,{id:"first"});
          return {events:events({requirements:[first],guidance:[]},"first")};
        },
      } as unknown as Thread;
    },
    open: (opts: import("@openai/codex-sdk").ThreadOptions) => {
      assert.equal(opts.model, "demo");
      assert.equal(opts.sandboxMode, "read-only");
      assert.equal(opts.networkAccessEnabled, false);
      assert.equal(opts.webSearchMode, "disabled");
      return {
        id: null,
        async runStreamed(input: any, options: any) {
          assert.equal(options.signal, controller.signal);
          assert.match(input[0].text, /Never include emails/);
          if(!split) assert.match(input[0].text, /Use CSV/);
          assert.doesNotMatch(JSON.stringify(input), /FIRST_DRAFT_ONLY/);
          return { events: events({ requirements: [second] }) };
        },
      } as unknown as Thread;
    },
  };
  g.autonomous.plan = await makePlan(parent, g, "workspace", undefined, controller.signal, false, reader,planningMemory(archive));
  assert.deepEqual(order, ["first", "independent", "review"]);
  assert.equal(readFileSync(join(home, "terminal-builders", split?"joint.txt":"parent.txt"), "utf8"), split?"first\nchild\n":"child\n");
  assert.match(archive[0],/FIRST_DRAFT_ONLY/);
  assert.equal(archive.length,2);
  approve(g);
  saveGoal("independent", g);
  const restored = loadGoal("independent")!;
  assert.deepEqual(restored.specification!.reading?.second, [second]);
  assert.match(requirementList(restored, true), /108 tokens/);
  assert.doesNotMatch(approvedDocument(restored), /DRAFT_ONLY/);
  assert.doesNotMatch(JSON.stringify(handoff(restored)), /DRAFT_ONLY/);
});
test("simple goals skip the extra session and cancellation prevents a new reading", async () => {
  const { independentReading } = await import("../src/goals/independent.ts");
  const g = goal();
  preserve(g);
  const reader = { home, options: {}, start: () => assert.fail(), open: () => assert.fail() };
  const item = { text: "Use CSV", source: "P", quote: "CSV" };
  assert.equal(await independentReading(g, [item], "parent", reader), undefined);
  await assert.rejects(
    independentReading(g, Array(6).fill(item), "parent", reader, AbortSignal.abort()),
    /abort/i,
  );
  assert.equal(g.specification?.reading, undefined);
});

test("comparison preserves one-sided discoveries, corrections, splits and newly found rules", () => {
  const g = goal();
  g.objective = "Use CSV or JSON. Hide emails. Log exports. Keep timestamps.";
  preserve(g);
  const source = (text: string) => ({ text, quote: text, source: "P" });
  const a = source("Use CSV or JSON."),
    b = source("Hide emails."),
    c = source("Log exports."),
    d = source("Keep timestamps.");
  const reading = {
    first: [{ ...a, text: "Require both formats." }, source("Add PDF.")],
    second: [a, { ...b, text: "Hide emails and log exports." }],
    reason: "test",
    ms: 1,
    unmatched: 1,
  };
  const row = (item: typeof a) => ({ ...rule, ...item, condition: "", exception: "" });
  const rows = [a, b, c, d].map(row);
  const keep = {
    source: "",
    quote: "",
    reason: "The format rule offers alternatives.",
    inputs: ["A1", "B1"],
    outcome: "correct" as const,
    targets: [1],
  };
  const reject = {
    ...keep,
    inputs: ["A2"],
    outcome: "reject" as const,
    targets: [],
    source: "P",
    quote: a.quote,
    reason: "No PDF was requested.",
  };
  const split = {
    ...keep,
    inputs: ["B2"],
    outcome: "keep" as const,
    targets: [2, 3],
    reason: "Privacy and logging are separate instructions.",
  };
  const add = { ...keep, inputs: [], outcome: "add" as const, targets: [4], reason: "Both missed timestamps." };
  const decisions = [keep, reject, split, add];
  applyReview(g, rows, { ...review, decisions }, reading);
  const report = requirementList(g, true);
  assert.match(report, /Corrected · A1 \+ B1 → R001/);
  assert.match(report, /Kept · B2 → R002, R003/);
  assert.match(report, /Newly found · R004/);
  assert.match(report, /Left out · A2/);
  assert.doesNotMatch(requirementList(g), /PDF|Require both formats/);
  const saved = JSON.stringify(g.specification);
  for (const invalid of [
    decisions.slice(1),
    decisions.slice(0, 3),
    [...decisions, keep],
    [...decisions, { ...add, targets: [1] }],
    [{ ...keep, targets: [9] }, reject, split, add],
    [keep, { ...reject, targets: [1] }, split, add],
    [keep, { ...reject, quote: "invented" }, split, add],
    [keep, reject, { ...split, inputs: ["B9"] }, add],
    [keep, reject, split, { ...add, reason: " " }],
  ]) {
    assert.throws(() => applyReview(g, rows, { ...review, decisions: invalid }, reading));
    assert.equal(JSON.stringify(g.specification), saved);
  }
  assert.throws(() => applyReview(g, rows, review, reading), /Missing decisions/);
});
test("an unresolved comparison blocks approval, and evidence must match the saved revision", () => {
  const g = goal();
  g.autonomous = {
    revisions: ["Choose the file format later."],
    plan: { understanding: "Export", steps: ["Export"], needs: [], overview: [] },
  };
  preserve(g);
  const item = { text: "Use CSV.", source: "P", quote: "CSV" };
  const reading = { first: [item], second: [{ ...item, text: "Use JSON." }], reason: "test", ms: 0, unmatched: 0 };
  const final = { ...rule, text: "Hide emails", quote: "Never include emails.", condition: "", exception: "" };
  const ask = {
    inputs: ["A1", "B1"],
    outcome: "ask" as const,
    targets: [],
    source: "V1",
    quote: "Choose the file format later.",
    reason: "Which file format should be used?",
  };
  const add = {
    inputs: [],
    outcome: "add" as const,
    targets: [1],
    source: "",
    quote: "",
    reason: "Keep the privacy rule.",
  };
  assert.throws(() => applyReview(g, [final], { ...review, decisions: [{ ...ask, source: "P" }, add] }, reading));
  applyReview(g, [final], { ...review, decisions: [ask, add] }, reading);
  assert.deepEqual(g.specification!.review!.questions, [ask.reason]);
  assert.throws(() => approve(g), /not ready/);
});

test("passage review counts headings, nested list text and rows once, with gaps first", async () => {
  const { reviewRequest } = await import("../src/goals/specification.ts");
  const path = join(home, "passages.md");
  writeFileSync(
    path,
    [
      "# Policy",
      "",
      "Some background.",
      "",
      "- Rules",
      "  - Hide emails.",
      "  - Log exports.",
      "",
      "| Role | Access |",
      "| --- | --- |",
      "| Admin | Allowed |",
      "| Guest | Denied |",
    ].join("\r\n"),
  );
  const g = goal([path]);
  g.objective = "Explain the policy.";
  preserve(g);
  const row = (quote: string, source = "F1") => ({
    ...rule,
    quote,
    text: quote,
    source,
    condition: "",
    exception: "",
  });
  const rows = [row(g.objective, "P"), row("Hide emails."), row("| Admin | Allowed |")];
  const passages = [
    { ids: ["F1:S001"], kind: "heading" as const, reason: "Names the policy." },
    { ids: ["F1:P001", "F1:P002", "F1:R001"], kind: "background" as const, reason: "Context and labels." },
    { ids: ["F1:I002"], kind: "requirement" as const, reason: "The remaining text is a list marker." },
  ];
  applyReview(g, rows, { ...review, passages });
  const summary = requirementList(g);
  assert.match(summary, /7 classified · 2 need review/);
  assert.doesNotMatch(summary, /Context and labels/);
  saveGoal("passages", g);
  rmSync(path);
  const saved = loadGoal("passages")!;
  const report = requirementList(saved, true);
  assert.match(report, /F1:I003 · Item · line 7 · in F1:L002 · No review recorded/);
  assert.match(report, /F1:R003 · Row · line 12 · in F1:T001 · No review recorded/);
  assert.match(report, /F1:R002 · Row · line 11 · in F1:T001 · R003 required/);
  assert.ok(report.indexOf("No review recorded") < report.indexOf("Names the policy"));
  assert.match(reviewRequest(saved, "review F1")!, /F1:R003 · Row/);
  assert.equal(requirementList(saved), summary);
  const before = JSON.stringify(g.specification);
  for (const invalid of [
    [...passages, passages[0]],
    [{ ...passages[0], ids: ["F1:P900"] }],
    [{ ...passages[0], reason: "" }],
  ]) {
    assert.throws(() => applyReview(g, rows, { ...review, passages: invalid }), /passage/i);
    assert.equal(JSON.stringify(g.specification), before);
  }
});

test("partial and repeated quotes never account for an entire passage on their own", () => {
  const g = goal();
  g.objective = "🌳 Save. Hide emails.\n\nLog exports.\n\nLog exports.";
  g.autonomous = { revisions: ["Keep the timestamp."] };
  preserve(g);
  const row = (quote: string, source = "P") => ({
    ...rule,
    source,
    quote,
    text: quote,
    condition: "",
    exception: "",
  });
  applyReview(g, [row("🌳 Save."), row("Log exports.")], { ...review, passages: [] });
  assert.match(requirementList(g, true), /P:P001 · Paragraph · line 1 · Partly quoted/);
  assert.match(requirementList(g, true), /0 classified · 4 need review/);
  applyReview(g, [row("Hide emails."), row("🌳 Save."), row("Log exports.", "P@3")], {
    ...review,
    passages: [
      { ids: ["V1:P001"], kind: "requirement", reason: "Keep timestamps." },
      { ids: ["P:P003"], kind: "unclear", reason: "Check the duplicate." },
    ],
  });
  const report = requirementList(g, true);
  assert.match(report, /2 classified · 2 need review/);
  assert.match(report, /V1:P001 .*Missing requirement link/);
  assert.match(report, /P:P003 .*Unclear/);
});

test("line-only, binary and path-only sources are reported separately", () => {
  const files = ["test.json", "test.pdf", "test.bin"].map((n) => join(home, n));
  for (const path of files) writeFileSync(path, "test");
  const g = goal(files);
  g.objective = "Read these.";
  preserve(g);
  applyReview(g, [{ ...rule, text: g.objective, quote: g.objective }], { ...review, passages: [] });
  const report = requirementList(g, true);
  assert.match(report, /1 classified · 0 need review · 3 sources without passage tracking/);
  assert.match(report, /F1 · Line locations only/);
  assert.match(report, /F2 · No text outline/);
  assert.match(report, /F3 · Path only/);
});

test("passage totals include entries beyond the prompt and report limits", async () => {
  const { reviewRequest } = await import("../src/goals/specification.ts");
  const { reviewGuide } = await import("../src/goals/coverage.ts");
  const g = goal();
  g.objective = Array.from({ length: 185 }, (_, i) => "Save record " + i + ".").join("\n\n");
  preserve(g);
  const first = { ...rule, text: "Save record 0.", quote: "Save record 0.", condition: "", exception: "" };
  const guide = reviewGuide(g, [first]);
  assert.match(guide, /P:P180/);
  assert.doesNotMatch(guide, /P:P181/);
  applyReview(g, [first], {
    ...review,
    passages: [{ ids: ["P:P001"], kind: "example", reason: "Illustrative only." }],
  });
  const report = requirementList(g, true);
  assert.match(report, /0 classified · 185 need review/);
  assert.match(report, /Check conflicting labels/);
  assert.match(report, /Showing 60 passages/);
  assert.match(reviewRequest(g, "review P")!, /P:P185 .*No review recorded/);
});

test("counterexamples find missing privacy rules and overly strict formats without leaking into execution", () => {
  const g = goal();
  g.objective = "Allow CSV or JSON. Exclude personal information.";
  preserve(g);
  const choices = {
    role: "outcome",
    join: "any",
    quote: "CSV or JSON",
    terms: ["CSV", "JSON"].map((v) => category("format", v)),
  };
  const base = {
    ...rule,
    text: "Allow either format",
    quote: "Allow CSV or JSON.",
    condition: "",
    exception: "",
    groups: [choices],
  };
  const restriction = {
    ...base,
    kind: "prohibited",
    text: "Exclude personal information.",
    quote: "Exclude personal information.",
    links: [{ relation: "limits", target: 1 }],
    groups: [],
  };
  const privacy = {
    targets: [2, 1],
    focus: "combined",
    example: "CSV with fictional email addresses",
    original: "forbidden",
    draft: "allowed",
    final: "forbidden",
    why: "The first list omitted privacy.",
  } as const;
  const alt = {
    targets: [1, 2],
    focus: "alternative",
    example: "JSON with totals only",
    original: "allowed",
    draft: "forbidden",
    final: "allowed",
    why: "CSV alone is too restrictive.",
  } as const;
  const invalid = {
    ...privacy,
    targets: [1],
    focus: "behavior" as const,
    example: "XML with totals only",
    draft: "forbidden" as const,
    why: "Neither format was used.",
  };
  const scenarios = [{ ...privacy, targets: [2, 1] }, { ...alt, targets: [1, 2] }, invalid];
  applyReview(g, [base, restriction], { ...review, scenarios });
  saveGoal("examples", g);
  const restored = loadGoal("examples")!;
  const out = requirementList(restored, true);
  assert.match(out, /3 scenarios · 1 too loose · 1 too strict · 0 uncertain · 0 gaps/);
  assert.match(out, /Original forbidden · First draft allowed · Final forbidden/);
  assert.match(out, /Original allowed · First draft forbidden · Final allowed/);
  assert.doesNotMatch(JSON.stringify(handoff(restored)), /fictional email addresses|JSON with totals only/);
  const saved = JSON.stringify(g.specification);
  for (const patch of [
    { final: "allowed" },
    { targets: [2, 3] },
    { targets: [2, 2] },
    { targets: [2] },
    { why: "" },
    { draft: "maybe" },
  ]) {
    assert.throws(
      () => applyReview(g, [base, restriction], { ...review, scenarios: [{ ...scenarios[0], ...patch }] as any }),
      /Example review/,
    );
    assert.equal(JSON.stringify(g.specification), saved);
  }
  assert.throws(
    () =>
      applyReview(g, [base, restriction], {
        ...review,
        scenarios: [...scenarios, { ...scenarios[0], draft: "forbidden" }],
      }),
    /Contradictory/,
  );
});

test("counterexample coverage distinguishes unchecked boundaries and exceptions from tested cases", () => {
  const g = goal();
  g.objective = rule.quote;
  preserve(g);
  const rows = [{ ...rule, groups: [trigger] }];
  const equal = {
    targets: [1],
    focus: "equal" as const,
    example: "A 10 MB non-preview runs immediately.",
    original: "allowed" as const,
    draft: "forbidden" as const,
    final: "allowed" as const,
    why: "Exactly 10 MB is outside the trigger.",
  };
  const above = {
    ...equal,
    focus: "above" as const,
    example: "An 11 MB non-preview runs immediately.",
    original: "forbidden" as const,
    final: "forbidden" as const,
    why: "Above the threshold.",
  };
  const below = {
    ...equal,
    focus: "below" as const,
    example: "A 9 MB file runs immediately.",
    draft: "allowed" as const,
    why: "The rule does not apply.",
  };
  const preview = {
    ...equal,
    focus: "exception" as const,
    example: "An 11 MB preview runs immediately.",
    why: "Previews are exempt.",
  };
  applyReview(g, rows, { ...review, scenarios: [equal, { ...above, draft: "unclear" }] });
  assert.match(requirementList(g, true), /Missing checks · forbidden, exception, below, above/);
  assert.match(requirementList(g, true), /1 uncertain/);
  applyReview(g, rows, { ...review, scenarios: [equal, above, below, preview] });
  assert.match(requirementList(g, true), /4 scenarios .*0 gaps/);
  for (const example of ["An 8 MB file runs immediately.", "A 10 Mb file runs immediately."]) {
    applyReview(g, rows, { ...review, scenarios: [{ ...equal, example }, above, below, preview] });
    assert.match(requirementList(g, true), /Check the example value or unit/);
    assert.match(requirementList(g, true), /Missing checks · equal/);
  }
  applyReview(g, rows, { ...review, scenarios: [] });
  assert.match(requirementList(g, true), /Missing checks · allowed, forbidden/);
});

test("single draft audit traces lost duties, invented technology and a changed timeout across resume", () => {
  const g = goal();
  const obligations = ["Send the report.", "Encrypt the report.", "Store data securely.", "Maximum 15 minutes."];
  g.objective = obligations.join(" ");
  preserve(g);
  const rows = obligations.map((text) => ({ ...rule, text, quote: text, condition: "", exception: "" }));
  const draft = [
    rows[0],
    rows[2],
    { ...rows[2], text: "Require Redis." },
    { ...rows[3], text: "Maximum 30 minutes." },
  ];
  const keep = {
    inputs: ["A1"],
    targets: [1],
    outcome: "keep" as const,
    reason: "Explicit instruction.",
    source: "",
    quote: "",
  };
  const invented = {
    ...keep,
    inputs: ["A3"],
    targets: [],
    outcome: "invented" as const,
    reason: "No database specified.",
    source: "P",
    quote: obligations[2],
  };
  const decisions = [
    keep,
    { ...keep, inputs: ["A2"], targets: [3] },
    invented,
    { ...keep, inputs: ["A4"], targets: [4] },
    { ...keep, outcome: "add" as const, inputs: [], targets: [2] },
  ];
  applyReview(g, rows, { ...review, decisions }, undefined, draft);
  saveGoal("audit-test", g);
  const restored = loadGoal("audit-test")!;
  const out = requirementList(restored, true);
  assert.match(out, /1 missing from first draft · 1 invented · 1 distorted/);
  assert.match(out, /Invented · A3 · Require Redis.*Store data securely/);
  assert.match(out, /Missing from first draft · Restored R002/);
  assert.match(out, /Distorted · A4 → R004/);
  assert.doesNotMatch(JSON.stringify(handoff(restored)), /Redis|30 minutes/);
  const saved = JSON.stringify(g.specification);
  assert.throws(
    () => applyReview(g, rows, { ...review, decisions: decisions.slice(1) }, undefined, draft),
    /Missing A1/,
  );
  assert.throws(
    () =>
      applyReview(
        g,
        rows,
        { ...review, decisions: decisions.map((d) => (d === invented ? { ...d, quote: "unknown" } : d)) },
        undefined,
        draft,
      ),
    /Unverified comparison evidence/,
  );
  assert.throws(
    () => applyReview(g, [rows[0], rows[1], draft[2], rows[3]], { ...review, decisions }, undefined, draft),
    /invented demand remains/,
  );
  assert.equal(JSON.stringify(g.specification), saved);
});

test("obvious substitutions are caught even when the reviewer marked the proposal as kept", () => {
  const g = goal();
  const decisions = [
    { inputs: ["A1"], targets: [1], outcome: "keep" as const, reason: "Same meaning.", source: "", quote: "" },
  ];
  for (const [quote, text] of [
    ["Must automatically restart", "May automatically restart"],
    ["All users", "Some users"],
    ["Never delete user data", "Avoid deleting user data"],
    ["Password or passkey", "Password and passkey"],
    ["Exceeding 10 MB", "At least 10 MB"],
    ["Only administrators", "All authenticated users"],
    ["Maximum 15 minutes", "Maximum 30 minutes"],
    ["Maximum 15 minutes", "Maximum 15 hours"],
    ["Over 10 MB", "Over 10 Mb"],
  ]) {
    g.objective = quote;
    preserve(g);
    const item = { ...rule, quote, text, condition: "", exception: "" };
    assert.throws(
      () => applyReview(g, [item], { ...review, decisions }, undefined, [item]),
      /final wording still changes/,
    );
    applyReview(g, [{ ...item, text: quote }], { ...review, decisions }, undefined, [item]);
    assert.match(requirementList(g, true), /1 distorted/);
  }
});

test("an explicitly superseded choice is not an invention and examples are not missing duties", () => {
  const g = goal();
  g.objective = "Use CSV. For example, totals.";
  g.autonomous = { revisions: ["Use JSON instead."] };
  preserve(g);
  const rows = [
    { ...rule, text: "Use JSON", source: "V1", quote: "Use JSON instead." },
    { ...rule, kind: "example", text: "Totals", quote: "For example, totals." },
  ];
  const keep = {
    inputs: ["A2"],
    targets: [1],
    outcome: "keep" as const,
    reason: "Latest instruction.",
    source: "",
    quote: "",
  };
  const decisions = [
    keep,
    { ...keep, inputs: ["A1"], targets: [], outcome: "reject" as const, source: "V1", quote: rows[0].quote },
    { ...keep, inputs: [], targets: [2], outcome: "add" as const },
  ];
  applyReview(g, rows, { ...review, decisions }, undefined, [
    { text: "Use CSV.", source: "P", quote: "Use CSV." },
    rows[0],
  ]);
  assert.match(requirementList(g, true), /0 missing from first draft · 0 invented · 0 distorted/);
});

test("coverage separates evidence from classification, missing sources and open questions", async () => {
  const input = join(home, "spec-coverage.bin");
  writeFileSync(input, "external");
  const g = goal([input]);
  g.objective = "# Rules\nSave CSV. Exclude email.\n\nSee Section 9.";
  g.autonomous = { revisions: ["Use UTF-8."] };
  preserve(g);
  const item = { ...rule, text: "Save CSV.", quote: "Save CSV.", condition: "", exception: "" };
  const decision = {
    inputs: ["A1"],
    targets: [1],
    outcome: "keep" as const,
    source: "",
    quote: "",
    reason: "Original format.",
  };
  applyReview(
    g,
    [item],
    {
      ...review,
      questions: ["What does section 9 say?"],
      passages: [{ ids: ["P:S001"], kind: "heading", reason: "Title only." }],
      scenarios: [],
      decisions: [decision],
    },
    undefined,
    [item],
  );
  const { reviewRequest } = await import("../src/goals/specification.ts");
  const out = reviewRequest(g, "review")!;
  assert.match(out, /^Specification coverage/);
  assert.match(out, /Sources preserved .*67% +2\/3/);
  assert.match(out, /Sources with outlines .*67% +2\/3/);
  assert.match(out, /Passages with evidence .*50% +2\/4/);
  assert.match(out, /Passages classified .*25% +1\/4/);
  assert.match(out, /Reviewed items .*100% +1\/1/);
  assert.match(out, /References located .* 0% +0\/1/);
  assert.match(out, /1 missing reference/);
  assert.match(out, /1 open question/);
  assert.match(out, /Linked pairs checked +Not applicable/);
  assert.match(out, /Rules checked both ways .* 0% +0\/1/);
  assert.match(out, /Overall completeness · Unknown/);
  assert.doesNotMatch(requirementList(g), /Specification coverage/);
  saveGoal("coverage", g);
  assert.equal(reviewRequest(loadGoal("coverage")!, "review"), out);
});

test("coverage distinguishes historical missing data, partial tests and fully tested links", () => {
  const g = goal();
  g.objective = "Use CSV. Hide personal data.";
  preserve(g);
  const first = { ...rule, text: "Use CSV.", quote: "Use CSV.", condition: "", exception: "" };
  const second = {
    ...first,
    text: "Hide personal data.",
    quote: "Hide personal data.",
    links: [{ relation: "limits", target: 1 }],
  };
  const rows = [first, second];
  applyReview(g, rows, review);
  const old = requirementList(g, true);
  assert.match(old, /Passages classified +Not measured/);
  assert.match(old, /Rules checked both ways +Not measured/);
  const item = {
    targets: [1],
    example: "Anonymous CSV",
    focus: "behavior" as const,
    original: "allowed" as const,
    draft: "allowed" as const,
    final: "allowed" as const,
    why: "Only totals.",
  };
  const bad = {
    ...item,
    example: "XML only",
    original: "forbidden" as const,
    draft: "forbidden" as const,
    final: "forbidden" as const,
  };
  const unknown = { ...item, example: "An unidentified field", targets: [2, 1], draft: "unclear" as const };
  applyReview(g, rows, { ...review, scenarios: [item, bad, unknown], passages: [] });
  const out = requirementList(g, true);
  assert.match(out, /Rules checked both ways .*50% +1\/2/);
  assert.match(out, /Linked pairs checked .* 0% +0\/1/);
  assert.match(out, /Examples with clear results .*67% +2\/3/);
  assert.match(out, /1 uncertain example/);
  assert.match(out, /1 pair without a joint example/);
  applyReview(g, rows, {
    ...review,
    scenarios: [{ ...item, targets: [1, 2] }, bad, { ...bad, targets: [2, 1], example: "CSV with emails" }],
    passages: [],
  });
  const full = requirementList(g, true);
  assert.match(full, /Linked pairs checked .*100% +1\/1/);
  assert.match(full, /Rules with all case types .*100% +2\/2/);
  assert.match(full, /Overall completeness · Unknown/);
});

test("near-complete coverage never rounds up to a perfect score", () => {
  const g = goal();
  g.objective = Array.from({ length: 201 }, (_, i) => "Line " + i + ".").join("\n\n");
  preserve(g);
  applyReview(g, [{ ...rule, text: "Line 0.", quote: "Line 0." }], {
    ...review,
    passages: [
      {
        ids: Array.from({ length: 199 }, (_, i) => "P:P" + String(i + 2).padStart(3, "0")),
        kind: "background",
        reason: "Context.",
      },
    ],
  });
  const out = requirementList(g, true);
  assert.match(out, /Passages classified .*99% +200\/201/);
  assert.match(out, /1 passage needs review/);
});

test("readiness separates clear work, review notes and essential decisions without score thresholds", async () => {
  const { reviewBlocked } = await import("../src/goals/readiness.ts");
  const g = goal();
  g.objective = rule.quote;
  preserve(g);
  applyReview(g, [rule], { ...review, resolved: ["The preview exception applies only to processing."] });
  assert.equal(g.specification!.review!.readiness?.state, "ready");
  assert.match(requirementList(g, true), /Resolved by Relay · The preview/);
  applyReview(g, [rule], { ...review, scenarios: [], limitations: ["No preferred theme."] });
  assert.equal(g.specification!.review!.readiness?.state, "notes");
  assert.equal(reviewBlocked(g.specification!.review), false);
  applyReview(g, [rule], { ...review, questions: ["Which account owns these files?"] });
  assert.equal(g.specification!.review!.readiness?.state, "input");
  assert.equal(reviewBlocked(g.specification!.review), true);
  assert.match(requirementList(g, true), /Specification readiness · Needs your answer/);
});

for (const delta of [false,true]) test("one read-only recheck repairs a missing link before approval, delta="+delta, async t => {
  const {planningMemory}=await import("../src/goals/focus.ts");
  const old = { ...process.env };
  t.after(()=>{
    for(const key of ["RELAY_PLAN_DELTA","RELAY_PLAN_RETAIN"]) {
      if(old[key]===undefined)delete process.env[key];else process.env[key]=old[key];
    }
  });
  process.env.RELAY_PLAN_DELTA=delta?"1":"0";
  process.env.RELAY_PLAN_RETAIN="1";
  const sizes:number[]=[];
  const g = goal();
  g.objective = "Store data.\n\nExclude emails.";
  g.autonomous = { revisions: [] };
  preserve(g);
  const item = (text: string) => ({ ...rule, text, quote: text, condition: "", exception: "" });
  const first = item("Store data."),
    second = item("Exclude emails.");
  const keep = { inputs: ["A1"], targets: [1], outcome: "keep", reason: "Required.", source: "", quote: "" };
  const add = { ...keep, inputs: [], outcome: "add", targets: [2], reason: "The privacy rule was missing." };
  let calls = 0;
  const thread = {
    id: "planner",
    async runStreamed(input: any, options: any) {
      calls++;
      sizes.push(input[0].text.length);
      const repaired = calls === 3;
      if (repaired) {
        assert.match(input[0].text, /Final read-only recheck/);
        assert.equal(input[0].text.includes("Apply every unchanged review instruction"),delta);
        assert.match(input[0].text,/Exclude emails/);
        assert.match(input[0].text, /P:P002 · Missing requirement link/);
        assert.equal(g.specification!.requirements, undefined);
      }
      const reply = {
        requirements: repaired ? [first, second] : [first],
        review: {
          ...review,
          decisions: repaired ? [keep, add] : [keep],
          passages: [{ ids: ["P:P002"], kind: "requirement", reason: "Email restriction." }],
          resolved: repaired ? ["Added the missing privacy rule."] : [],
          recheck: [],
        },
        understanding: "Storage",
        steps: [repaired ? "Store without emails" : "Store records"],
        needs: [],
        overview: [],
      };
      return {
        events: (async function* () {
          yield { type: "item.completed", item: { type: "agent_message", text: JSON.stringify(reply) } };
          yield {type:"turn.completed",usage:{input_tokens:12000,output_tokens:1000}};
        })(),
      };
    },
  } as unknown as Thread;
  g.autonomous.plan = await makePlan(thread, g, "workspace",undefined,undefined,false,undefined,planningMemory());
  if(delta)assert.ok(sizes[2]<sizes[1]/2);
  t.diagnostic("Planning input characters: "+sizes.join(", "));
  assert.equal(calls, 3);
  assert.deepEqual(g.autonomous.plan.steps, ["Store without emails"]);
  assert.equal(g.specification!.review!.readiness?.state, "ready");
  assert.equal(g.specification!.requirements!.length, 2);
  approve(g);
  saveGoal("repaired", g);
  const restored = loadGoal("repaired")!;
  assert.match(approvedDocument(restored), /Relay rechecked the source once/);
  assert.doesNotMatch(approvedDocument(restored), /Store records/);
  assert.match(requirementList(restored, true), /Rechecked · P:P002/);
});

test("unresolved rechecks stop after one retry and cannot be approved after a restart", async () => {
  const { finalReview } = await import("../src/goals/coverage.ts");
  const g = goal();
  g.objective = rule.quote;
  g.autonomous = { revisions: [], plan: { understanding: "Files", steps: ["Process files"], needs: [] } };
  preserve(g);
  let calls = 0;
  const decision = {
    inputs: ["A1"],
    targets: [1],
    outcome: "keep" as const,
    reason: "Required.",
    source: "",
    quote: "",
  };
  const response = {
    requirements: [rule],
    review: { ...review, decisions: [decision], recheck: ["Verify the exception in the supplied text."] },
  };
  await finalReview(
    g,
    [rule],
    undefined,
    async () => {
      calls++;
      return response;
    },
    () => {},
  );
  assert.equal(calls, 2);
  assert.equal(g.specification!.review!.readiness?.state, "retry");
  saveGoal("paused-recheck", g);
  assert.throws(() => approve(loadGoal("paused-recheck")!), /not ready/);
  assert.match(requirementList(g, true), /Review incomplete/);
  calls = 0;
  await finalReview(
    g,
    [rule],
    undefined,
    async () => {
      calls++;
      return { ...response, needs: ["Provide the missing source file."] };
    },
    () => assert.fail(),
  );
  assert.equal(calls, 1);
  assert.equal(g.specification!.review!.readiness?.state, "input");
  assert.throws(() => approve(g), /not ready/);
  const saved = JSON.stringify(g.specification);
  const controller = new AbortController();
  await assert.rejects(
    finalReview(
      g,
      [rule],
      undefined,
      async () => {
        controller.abort();
        return response;
      },
      () => assert.fail(),
      controller.signal,
    ),
    /abort/i,
  );
  assert.equal(JSON.stringify(g.specification), saved);
});

test("a recheck cannot erase a disputed passage by dropping its classification", async () => {
  const { finalReview } = await import("../src/goals/coverage.ts");
  const g = goal();
  g.objective = rule.quote + "\n\nExclude emails.";
  preserve(g);
  let calls = 0;
  const decision = {
    inputs: ["A1"],
    targets: [1],
    outcome: "keep" as const,
    reason: "Required.",
    source: "",
    quote: "",
  };
  await finalReview(
    g,
    [rule],
    undefined,
    async () => ({
      requirements: [rule],
      review: {
        ...review,
        decisions: [decision],
        resolved: ["Checked the text."],
        passages: ++calls === 1 ? [{ ids: ["P:P002"], kind: "requirement" as const, reason: "Privacy." }] : [],
      },
    }),
    () => {},
  );
  assert.equal(calls, 2);
  assert.equal(g.specification!.review!.readiness?.state, "retry");
  assert.match(requirementList(g, true), /Still to verify · P:P002/);
});

test("repair a repeated draft ID once without changing the saved draft or replaying execution", async () => {
  const { finalReview } = await import("../src/goals/coverage.ts");
  const g = goal();
  g.objective = rule.quote;
  preserve(g);
  const original = JSON.stringify(g.specification);
  const response = (inputs: string[]) => ({
    requirements: [rule],
    review: { ...review, resolved: ["Checked the IDs."], decisions: [
      { inputs, targets: [1], outcome: "keep" as const, reason: "Required.", source: "", quote: "" },
    ] },
  });
  let calls = 0, retries = 0;
  await assert.rejects(finalReview(g, [rule], undefined, async () => {
    calls++;
    return response(["A1","A2"]);
  }, () => retries++), /Repeated or unknown draft item/);
  assert.equal(calls, 2);
  assert.equal(retries, 1);
  assert.equal(JSON.stringify(g.specification), original);
  calls = 0;
  await finalReview(g, [rule], undefined, async extra => {
    if (++calls === 1) return response(["A1","A1"]);
    assert.match(extra, /Repeated or unknown draft item/);
    assert.match(extra, /exactly once/);
    assert.match(extra, /draft ID checklist: A1/);
    assert.equal(JSON.stringify(g.specification), original);
    return response(["A1"]);
  }, () => retries++);
  assert.equal(calls, 2);
  assert.equal(retries, 2);
  assert.equal(g.specification!.requirements?.length, 1);
  assert.notEqual(g.specification!.review!.readiness?.state, "retry");
});

test("keyed retry preserves equivalent drafts and additions for normal validation", async()=>{
  const {retryReview}=await import("../src/goals/meaning.ts");
  const {checkComparison}=await import("../src/goals/reconciliation.ts");
  const keep={outcome:"keep",targets:[1],reason:"Required",source:"",quote:""};
  const result=await retryReview(["A1","B1"],"check",async(_,schema)=>{
    const fields=JSON.parse(JSON.stringify(schema)).properties.review.properties;
    assert.deepEqual(fields.decisions.required,["A1","B1"]);
    assert.equal(fields.decisions.additionalProperties,false);
    return {requirements:[{draftIds:["A1","B1"],additionReason:""},{draftIds:[],additionReason:"Missing constraint"}],
      review:{decisions:{A1:keep,B1:keep}}};
  });
  assert.deepEqual(result.review.decisions.map((d:{inputs:string[]})=>d.inputs),[["A1"],["B1"],[]]);
  const drafts={first:[rule],second:[rule]};
  assert.deepEqual(checkComparison(drafts,result.review,2),[]);
  assert.throws(()=>checkComparison(drafts,result.review,3),/no decision/);
});

test("a comparison repair can be followed by one distinct rule repair",async()=>{
  const {finalReview}=await import("../src/goals/coverage.ts");
  const g=goal();
  g.objective=rule.quote;
  g.reviewDiagnostics=[];
  preserve(g);
  let calls=0;
  await finalReview(g,[rule],undefined,async extra=>{
    calls++;
    if(calls===2)assert.match(extra,/Decision and final requirements disagree/);
    if(calls===3)assert.match(extra,/literal source digits/);
    return {
      requirements:[calls===2?{...rule,groups:[{role:"when",join:"all",quote:"11 MB",terms:[]}]}:rule],
      review:{...review,resolved:["Verified against the original."],decisions:[
        {inputs:["A1"],targets:calls===1?[]:[1],outcome:"keep" as const,reason:"Required.",source:"",quote:""}
      ]}
    };
  },()=>{});
  assert.equal(calls,3);
  assert.deepEqual(g.reviewDiagnostics.slice(0,2),["retry:comparison","retry:rules"]);
  assert.equal(g.specification!.requirements?.length,1);
});

test("semantic recheck restores omitted wording or leaves a genuine choice for the user",async()=>{
  const {finalReview}=await import("../src/goals/coverage.ts");
  const {policy}=await import("../src/goals/contracts.ts");
  for (const needsAnswer of [false,true]) {
    const g=goal();
    g.objective="Store the report and include a chart.";
    preserve(g);
    g.specification!.protocol=policy(g.objective);
    const row=(text:string)=>({...rule,text,quote:text,condition:"",exception:""});
    let calls=0;
    await finalReview(g,undefined,undefined,async hint=>{
      calls++;
      if (calls===2) assert.match(hint,/Re-read the flagged passages/);
      return {
        requirements:[row(calls===1?"Store the report":g.objective)],
        review:{...review,resolved:calls===2?["Restored chart requirement."]:[],
          questions:calls===2 && needsAnswer?["Which private data source should be used?"]:[]},
      };
    },()=>{});
    assert.equal(calls,2);
    assert.equal(g.specification!.requirements![0].quote,g.objective);
    assert.equal(g.specification!.review!.readiness!.state==="input",needsAnswer);
    assert.notEqual(g.specification!.review!.readiness!.state,"retry");
  }
});

test("short autonomous work repairs a missing step mapping without rewriting or approving the plan",async()=>{
  const objective="Run the build and check the output.";
  const g:Goal={objective,references:[],step:0,status:"paused",autonomous:{revisions:[]}};
  preserve(g);
  const replies=[
    {complex:false,allowed:"Build the project",forbidden:"Skip the build",
      requirements:[{text:objective,kind:"required",source:"P",quote:objective,previous:""}]},
    {understanding:objective,steps:[objective],overview:["Build","Verify"],needs:[],stepTargets:[]},
    {stepTargets:[[1]]},
  ];
  const thread={runStreamed:async()=>({events:(async function*(){
    yield {type:"item.completed",item:{type:"agent_message",text:JSON.stringify(replies.shift())}};
  })()})} as unknown as Thread;
  const plan=await makePlan(thread,g,"workspace");
  assert.equal(g.specification?.brief,true);
  assert.deepEqual(plan.stepRoots,[["R001"]]);
  assert.deepEqual(plan.steps,[objective]);
  assert.equal(g.autonomous!.approved,undefined);
  assert.equal(replies.length,0);
});

test("small source files retain exact line coverage across restarts without parsing Markdown",async t=>{
  const {indexes,passageAudit}=await import("../src/goals/specification.ts");
  const old=process.env.RELAY_TEXT_PASSAGES;
  t.after(()=>{if(old===undefined)delete process.env.RELAY_TEXT_PASSAGES;else process.env.RELAY_TEXT_PASSAGES=old;});
  process.env.RELAY_TEXT_PASSAGES="1";
  const files=["one.cjs","two.csv","oversize.py","broken.js","empty.json"].map(f=>join(home,f));
  writeFileSync(files[0],"# literal\r\n\r\nmodule.exports = 1;\r\n");
  writeFileSync(files[1],"item,price\ntoy,1\n");
  writeFileSync(files[2],"x".repeat(4097));
  writeFileSync(files[3],Buffer.from([255,0,254]));
  writeFileSync(files[4],"");
  const g=goal(files);
  g.objective="Review the supplied files.";
  preserve(g);
  saveGoal("line-rollout",g);
  process.env.RELAY_TEXT_PASSAGES="0";
  const next=loadGoal("line-rollout")!;
  const idx=indexes(next);
  assert.deepEqual(idx.F1.passages.map(p=>[p.id,p.first,p.kind]),[["B001",1,"Text"],["B002",3,"Text"]]);
  assert.equal(idx.F2.passages.length,2);
  for(const id of ["F3","F4","F5"])assert.equal(idx[id].limit,"Line locations only");
  const notes=[{ids:["P:P001","F1:B001","F2:B001","F2:B002"],kind:"background" as const,reason:"Read the input."}];
  assert.match(passageAudit(next,notes).gaps.join(" "),/F1:B002/);
  notes[0].ids.push("F1:B002");
  assert.deepEqual(passageAudit(next,notes).gaps,[]);
});

test("a second quantity cannot stand in for the named field during plan review", async () => {
  const {policy} = await import("../src/goals/contracts.ts");
  const {boundaryConflicts} = await import("../src/goals/counterexamples.ts");
  const g = goal();
  g.objective = rule.quote;
  preserve(g);
  g.specification!.protocol = policy(rule.quote);
  const c = {targets:[1],focus:"below" as const,example:"The report is 9 MB with file size set to 10 MB.",
    original:"allowed" as const,draft:"allowed" as const,final:"allowed" as const,why:"Non-preview"};
  applyReview(g,[{...rule,groups:[trigger]}],{...review,scenarios:[c]});
  const s = g.specification!;
  assert.equal(s.review!.readiness!.state,"retry");
  assert.match(s.review!.readiness!.repair.join(" "),/file size as 10.*below 10 MB/);
  const rows=s.requirements!;
  for(const example of ["File size: 9 MB, limit 10 MB.", "A 9 MB file.", "Profile size is 10 MB and input 9 MB."])
    assert.deepEqual(boundaryConflicts(rows,[{...c,example}]),[]);
  const term=rows[0].meaning!.groups![0].terms[0];
  Object.assign(term,{field:"hard_timeout",value:"390",unit:"seconds",operator:"="});
  assert.equal(boundaryConflicts(rows,[{...c,example:"Finished in 150 seconds with a hard timeout set to 390 seconds."}]).length,1);
  assert.deepEqual(boundaryConflicts(rows,[{...c,focus:"equal",example:"Finished in 150 seconds with a hard timeout set to 390 seconds."}]),[]);
});
