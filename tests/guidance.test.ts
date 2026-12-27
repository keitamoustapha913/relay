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
      if (attempts === 2) {
        assert.match(extra, /Invalid decision #1.*Routine choices require state unspecified/);
        assert.doesNotMatch(extra, /For each link use/);
      }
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

test("inline source is verified and falls back for references, changes and long input", async () => {
  const { inlineSource } = await import("../src/goals/specification.ts");
  const goal = sample();
  assert.ok(inlineSource(goal));
  assert.match(readingPrompt(goal), /Source P is complete/);
  assert.doesNotMatch(readingPrompt(goal), /structure\.json/);
  assert.ok(!inlineSource({ ...goal, objective: "x".repeat(4001) }));
  assert.ok(!inlineSource({ ...goal, references: ["other.md"] }));
  assert.throws(() => readingPrompt({ ...goal, objective: "Changed after capture" }), /request has changed/);
  goal.specification!.clarifications = ["Updated wording"];
  assert.match(readingPrompt(goal), /structure\.json/);
});

test("operator choices stay local to each plan and retain real numeric comparisons", async () => {
  const { planReviewFields } = await import("../src/goals/meaning.ts");
  function choices(numeric: boolean) {
    return JSON.parse(JSON.stringify(planReviewFields([], numeric))).requirements.items.properties.groups
      .items.properties.terms.items.properties.operator.enum;
  }
  assert.ok(choices(true).includes(">"));
  assert.deepEqual(choices(false), ["is", "is not"]);
  assert.ok(choices(true).includes("<="));
});

test("shared proof references round-trip independently without altering targets or source values", async () => {
  const { checkContext } = await import("../src/goals/work-context.ts");
  const text = 'Compare against all applicable constraints, including "exceptions" and boundary cases.';
  const rows = Array.from({ length: 8 }, (_, i) => [
    "VER-" + i,
    1,
    "R" + i,
    "required",
    "F2",
    "structure",
    text,
    "pending",
    [[text], { depth: 2, required: [text, "unique " + i], faults: [text] }, ["R" + i]],
    null,
  ]);
  const raw = JSON.stringify(rows);
  const { legend, data } = checkContext(rows);
  assert.ok(legend && legend.length + data.length < raw.length);
  const dictionary = JSON.parse(legend.split("at key N: ")[1]);
  const unpacked = JSON.parse(data, (_, v) => (v?.ref ? dictionary[v.ref] : v));
  assert.deepEqual(unpacked, rows);
  assert.equal(JSON.stringify(rows), raw);
  assert.equal(JSON.parse(data)[0][6], text);
  assert.deepEqual(checkContext(rows, true), { legend: "", data: raw });
  assert.equal(checkContext([rows[0]]).legend, "");
});

test("combined examples require at least two targets and ordinary examples still allow one", async () => {
  const { planReviewFields } = await import("../src/goals/meaning.ts");
  const { focuses } = await import("../src/goals/counterexamples.ts");
  const fields = JSON.parse(JSON.stringify(planReviewFields([])));
  const variants = fields.review.properties.scenarios.items.anyOf;
  for (const focus of focuses) {
    const matches = variants.filter((v: any) => v.properties.focus.enum.includes(focus));
    assert.equal(matches.length, 1);
    assert.equal(matches[0].properties.targets.minItems, focus === "combined" ? 2 : 1);
    assert.equal(matches[0].properties.targets.items.minimum, 1);
  }
});

test("planning retries reuse only a confirmed full guide and resend the source and decisions",async()=>{
 const {planningGuideMemory}=await import("../src/goals/efficiency.ts");
 const g=sample();
 const memory=planningGuideMemory();
 const render=(id:string,retry=true)=>{
   const step=memory.prepare(id,retry);
   const text=reviewGuide(g,draft,true,undefined,["all"],retry,step.render);
   return {...step,text};
 };
 const full=render("one",false);
 assert.ok(full.text.includes(strategyGuide));
 assert.equal(render("one").text,full.text);
 full.commit("one",15000);
 const delta=render("one");
 assert.match(delta.text,/Apply every unchanged/);
 assert.ok(delta.text.includes(objective));
 assert.match(delta.text,/routine with state unspecified/);
 assert.ok(delta.text.length<full.text.length/2);
 delta.commit("one",2000);
 assert.equal(render("one").text,full.text);
 for(const [thread,tokens] of [["two",100],["one",0],["one",50000]] as const){
   render("one",false).commit(thread,tokens);
   assert.equal(render("one").text,full.text);
 }
 render("one",false).commit("one",100);
 assert.equal(render("two").text,full.text);
 render("one",false).commit("one",100);
 const changed="different review instruction ".repeat(100);
 assert.equal(memory.prepare("one",true).render(changed),changed);
});

test("verification help never loads planning memory and both archives page independently", () => {
  let reads = 0;
  const verify = "v".repeat(31999) + "😀end";
  const history = "h".repeat(32001);
  const deliver = guidanceDelivery(() => verify, () => { reads++; return history; });
  const ask = (text: string) => deliver({type:"agentMessage", text});
  const first = ask(requestLine)!;
  assert.equal(first.split("\n")[0], verify.slice(0,31999));
  assert.equal(ask("Relay guidance: history 2"), undefined);
  assert.equal(reads, 0);
  assert.equal(ask("Relay guidance: history")!.split("\n")[0], history.slice(0,32000));
  assert.equal(ask(requestLine), undefined);
  assert.equal(ask(requestLine + " 2"), "😀end");
  assert.equal(ask("Relay guidance: history 2"), "h");
  assert.equal(ask("Relay guidance: history 2"), undefined);
  assert.equal(reads, 1);
});

test("asking for instructions leaves the full checks available on demand", () => {
  let reads = 0;
  const deliver = guidanceDelivery(() => "help", () => "history", () => { reads++; return "checks"; });
  const ask = (text: string) => deliver({type:"agentMessage", text});
  assert.equal(ask(requestLine), "help");
  assert.equal(reads, 0);
  assert.equal(ask("Relay guidance: checks"), "checks");
  assert.equal(ask("Relay guidance: checks"), undefined);
  assert.equal(ask("Relay guidance: history"), "history");
  assert.equal(reads, 1);
});

test("optional recall language keeps the full paged archive accessible", async t => {
  const prior = process.env.RELAY_RECALL_GAPS;
  t.after(() => {
    if (prior === undefined) delete process.env.RELAY_RECALL_GAPS;
    else process.env.RELAY_RECALL_GAPS = prior;
  });
  process.env.RELAY_RECALL_GAPS = "1";
  const { gapGuide } = await import("../src/goals/guidance.ts");
  const help = verificationInstructions(new Set(["F2"]), false, false, false).report;
  for (const instruction of [gapGuide, help]) {
    assert.ok(instruction.includes(requestLine));
    assert.doesNotMatch(instruction, /before proceeding/);
  }
  const archive = "a".repeat(32000) + "Original clarification";
  const deliver = guidanceDelivery(() => archive);
  const ask = (text:string) => deliver({type:"agentMessage",text});
  assert.equal(ask(requestLine)!.split("\n")[0]+ask(requestLine+" 2"),archive);
});

test("numbered check lookups keep full recall and independent pages available", () => {
  const calls: string[] = [];
  const deliver = guidanceDelivery(() => "help", () => "history", ids => {
    const key = ids ? [...ids].join(",") : "all";
    calls.push(key);
    return ids ? "x".repeat(32000) + key : key;
  }, true);
  const base = "Relay guidance: checks";
  const first = base + " VER-0001 VER-0002";
  const second = base + " VER-0003";
  const ask = (text: string) => deliver({ type: "agentMessage", text });
  assert.equal(deliver({type:"agentMessage",phase:"final_answer",text:first}), undefined);
  assert.equal(deliver({type:"commandExecution",text:first}), undefined);
  assert.equal(ask(first + " please"), undefined);
  assert.equal(ask(base + " VER-0001".repeat(13)), undefined);
  assert.equal(ask(first + " 2"), undefined);
  assert.ok(ask(first)?.endsWith(first + " 2"));
  assert.equal(ask(base + " VER-0002 VER-0001"), undefined);
  assert.ok(ask(second)?.endsWith(second + " 2"));
  assert.equal(ask(base), "all");
  assert.equal(ask(first + " 2"), "VER-0001,VER-0002");
  assert.equal(ask(first + " 2"), undefined);
  assert.equal(ask(second + " 2"), "VER-0003");
  assert.equal(ask(requestLine), "help");
  assert.equal(ask("Relay guidance: history"), "history");
  assert.deepEqual(calls, ["VER-0001,VER-0002", "VER-0003", "all"]);
});

test("focused initial review retains both readings and expands for ambiguity, risky work and retries", t=>{
  const prior=process.env.RELAY_FOCUSED_REVIEW;
  t.after(()=>{if(prior===undefined)delete process.env.RELAY_FOCUSED_REVIEW;
    else process.env.RELAY_FOCUSED_REVIEW=prior});
  const g=sample();
  g.autonomous={revisions:[]};
  const reading={first:draft,second:[{...draft[0],text:"Independent wording"}],ms:1,reason:"second",unmatched:0};
  process.env.RELAY_FOCUSED_REVIEW="0";
  const full=reviewGuide(g,draft,true,reading,[]);
  process.env.RELAY_FOCUSED_REVIEW="1";
  const short=reviewGuide(g,draft,true,reading,[]);
  assert.ok(short.length<full.length);
  for (const guide of [short, full, reviewGuide(g,draft,true,reading,["logic"])]) {
    assert.match(guide, /consistent field names/);
    assert.match(guide, /attempts from actual effects/);
  }
  for(const term of ["A1","B1","Independent wording",strategyGuide,"review.scenarios","review.passages","review.decisions"])
    assert.ok(short.includes(term),term);
  assert.ok(reviewGuide(g,draft,true,reading,["logic"]).includes(logicGuide));
  assert.ok(reviewGuide(g,draft,true,reading,["relationships"]).includes(scopeGuide));
  for(const topics of [["authority"],["all"],["unknown"],undefined])
    assert.equal(reviewGuide(g,draft,true,reading,topics),full);
  assert.equal(reviewGuide(g,draft,true,reading,[],true),full);
  assert.equal(reviewGuide(g,draft,true,{...reading,unmatched:1},[]),full);
  g.specification!.clarifications=["Keep the explanation short."];
  assert.ok(reviewGuide(g,draft,true,reading,[]).includes(scopeGuide));
  const sensitive:Goal={objective:"Change authentication.",step:0,status:"paused",references:[],autonomous:{revisions:[]}};
  preserve(sensitive);
  assert.ok(reviewGuide(sensitive,draft,true,reading,[]).includes(scopeGuide));
});
