import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Goal } from "../src/goals/goal.ts";
import {
  guidanceDelivery,
  requestLine,
  understandingSchema,
  verificationInstructions,
} from "../src/goals/guidance.ts";

const home = mkdtempSync(join(tmpdir(), "relay-guidance-"));
process.env.CODEX_HOME = home;
test.after(() => rmSync(home, { recursive: true, force: true }));
const { reviewGuide, understandingPrompt, readingPrompt } = await import("../src/goals/coverage.ts");
const { preserve } = await import("../src/goals/specification.ts");
const { draftSchema } = await import("../src/goals/meaning.ts");
const { logicGuide } = await import("../src/goals/logic.ts");
const { scopeGuide } = await import("../src/goals/scope.ts");
const { strategyGuide } = await import("../src/goals/contracts.ts");

const objective = "Describe the aurora.";
const draft = [{ source: "P", text: objective, quote: objective }];
function sample(): Goal {
  const g: Goal = { objective, status: "paused", step: 0, references: [] };
  preserve(g);
  return g;
}

test("original, concise and progressive keep source reconciliation while only progressive requests topics", () => {
  const g = sample();
  process.env.RELAY_GUIDANCE = "original";
  assert.equal(understandingSchema(draftSchema), draftSchema);
  assert.equal(understandingPrompt(g), readingPrompt(g));
  const original = reviewGuide(g, draft, true, undefined, []);
  process.env.RELAY_GUIDANCE = "concise";
  const concise = reviewGuide(g, draft, true, undefined, []);
  assert.equal(understandingSchema(draftSchema), draftSchema);
  delete process.env.RELAY_GUIDANCE;
  const progressive = reviewGuide(g, draft, true, undefined, []);
  assert.ok(understandingSchema(draftSchema).required.includes("guidance"));
  assert.ok(!draftSchema.required.includes("guidance"));
  assert.match(understandingPrompt(g), /guidance/);
  assert.ok(progressive.length < original.length && concise.length < original.length);
  assert.match(progressive, /routine with state unspecified/);
  for (const prompt of [original, concise, progressive]) {
    assert.ok(prompt.includes(objective));
    assert.match(prompt, /review.decisions/);
    assert.match(prompt, /review.passages/);
    assert.match(prompt, /scenarios/);
  }
  assert.equal(reviewGuide(g, draft, true, undefined, [], true), original);
  for (const invalid of [null, undefined, "logic", ["unknown"], ["all"]])
    assert.equal(reviewGuide(g, draft, true, undefined, invalid), original);
});

test("requests add detail but cannot hide dependencies, source revisions or a second reading", () => {
  process.env.RELAY_GUIDANCE = "progressive";
  const g = sample();
  const logic = reviewGuide(g, draft, true, undefined, ["logic"]);
  assert.ok(logic.includes(logicGuide) && !logic.includes(strategyGuide));
  assert.ok(reviewGuide(g, draft, true, undefined, ["verification"]).includes(strategyGuide));
  assert.ok(reviewGuide(g, [...draft, ...draft], true, undefined, []).includes(scopeGuide));
  const reading = { first: draft, second: draft, ms: 1, reason: "independent", unmatched: 0 };
  const full = reviewGuide(g, draft, true, reading, []);
  assert.ok(full.includes(strategyGuide) && full.includes("B1"));
  g.specification!.clarifications = ["Use plain language."];
  assert.ok(reviewGuide(g, draft, true, undefined, []).includes(strategyGuide));
});

test("pending obligations control evidence depth, workflow, measurements and judgment", () => {
  process.env.RELAY_GUIDANCE = "progressive";
  const basic = verificationInstructions(new Set(["F2"]), false, false, false);
  assert.doesNotMatch(basic.proof, /fault injection/);
  assert.doesNotMatch(basic.report, /human assessments|workflow.start|self-pass/);
  assert.match(basic.report, /permissions/);
  assert.match(basic.report, /Relay guidance/);
  const expanded = verificationInstructions(new Set(["F1", "F2", "F3"]), true, true, true);
  assert.match(expanded.report, /human assessments/);
  assert.match(expanded.report, /workflow.start/);
  assert.match(expanded.report, /Never self-pass/);
  assert.match(expanded.proof, /independent observations/);
  assert.match(expanded.probe, /actual decimal/);
});

test("execution requests only accept a standalone agent message once per turn, then reset for a fresh agent", () => {
  let calls = 0;
  const supply = () => String(++calls);
  const delivery = guidanceDelivery(supply);
  const request = { type: "agentMessage", text: requestLine, phase: "commentary" };
  assert.equal(delivery({ ...request, type: "commandExecution" }), undefined);
  assert.equal(delivery({ ...request, phase: "final_answer" }), undefined);
  assert.equal(delivery({ ...request, text: "Quoted " + requestLine }), undefined);
  assert.equal(delivery(request), "1");
  assert.equal(delivery(request), undefined);
  assert.equal(guidanceDelivery(supply)(request), "2");
});

test("a written quantity converted into invented digits triggers one full retry, never a silent pass", async () => {
  const { finalReview } = await import("../src/goals/coverage.ts");
  process.env.RELAY_GUIDANCE = "progressive";
  const text = "Write exactly one paragraph.";
  const g: Goal = { objective: text, status: "paused", step: 0, references: [] };
  preserve(g);
  const bad = {
    text,
    source: "P",
    quote: text,
    kind: "required",
    condition: "",
    exception: "",
    links: [],
    groups: [
      {
        role: "outcome",
        quote: "exactly one paragraph",
        join: "all",
        terms: [{ field: "count", operator: "=", value: "1", unit: "paragraph" }],
      },
    ],
  };
  let count = 0;
  await assert.rejects(
    finalReview(
      g,
      undefined,
      undefined,
      async (extra) => {
        if (++count === 2) {
          assert.match(extra, /literal source digits/);
          assert.ok(reviewGuide(g, [bad], true, undefined, [], !!extra).includes(strategyGuide));
        }
        return {
          requirements: [bad],
          review: { allowed: text, forbidden: "Two", questions: [], findings: [], limitations: [] },
        };
      },
      () => {},
    ),
    /does not match the quote/,
  );
  assert.equal(count, 2);
  assert.equal(g.specification?.requirements, undefined);
});

test("saved goals and fresh handoffs rebuild verification from the current record", async () => {
  const { applyReview } = await import("../src/goals/coverage.ts");
  const { saveGoal, loadGoal } = await import("../src/goals/goal.ts");
  const { verificationGuide } = await import("../src/goals/verification.ts");
  process.env.RELAY_GUIDANCE = "progressive";
  const g = sample();
  applyReview(
    g,
    [
      {
        ...draft[0],
        kind: "required",
        state: "specified",
        subject: "Writer",
        action: "Describe",
        object: "Aurora",
        condition: "",
        exception: "",
        links: [],
        groups: [],
        parts: [{ level: "F1", method: "qualitative", quote: objective, checks: ["Accurate explanation"] }],
      },
    ],
    { questions: [], findings: [], limitations: [], allowed: "Explain it", forbidden: "Omit it" },
  );
  saveGoal("sample", g);
  const next = loadGoal("sample")!;
  const compact = verificationGuide(next);
  assert.ok(compact.includes("Accurate explanation") && compact.includes(objective));
  assert.ok(compact.includes(requestLine));
  assert.equal(verificationGuide(g), compact);
  const detail = verificationGuide(next, false, undefined, true);
  assert.ok(detail.includes("Accurate explanation") && detail.length > compact.length);
  next.specification!.verification!.checks[0].outdated = true;
  assert.ok(!verificationGuide(next).includes(requestLine));
});

test("unsupported decisions get one read-only correction with the complete authority policy", async () => {
  const { finalReview } = await import("../src/goals/coverage.ts");
  process.env.RELAY_GUIDANCE = "progressive";
  const g = sample();
  let attempts = 0;
  await finalReview(
    g,
    undefined,
    undefined,
    async (extra) => {
      attempts++;
      if (attempts === 2) assert.match(extra, /Invalid decision/);
      return {
        requirements: [
          { ...draft[0], kind: "required", state: "specified", links: [], condition: "", exception: "" },
        ],
        review: {
          allowed: "Explain the lights",
          forbidden: "Skip the aurora",
          questions: [],
          findings: [],
          limitations: [],
          choices: [
            {
              topic: "Layout",
              state: attempts === 1 ? "entailed" : "unspecified",
              route: "routine",
              value: "Use prose",
              reason: "Routine choice",
              bounds: "Within the explanation",
              question: "",
              targets: [1],
            },
          ],
          resolved: attempts === 2 ? ["The layout is an implementation choice."] : [],
        },
      };
    },
    () => {},
  );
  assert.equal(attempts, 2);
  assert.equal(g.specification?.review?.choices?.[0].state, "unspecified");
});
