import { test } from "node:test";
import assert from "node:assert/strict";
import { workingContext, corrections, fullHistory } from "../src/goals/working-context.ts";
import { guidanceDelivery, requestLine } from "../src/goals/guidance.ts";
import { planningMemory } from "../src/goals/focus.ts";
import { decodeRecord, encodeRecord } from "../src/goals/record.ts";
import type { Goal } from "../src/goals/goal.ts";
import type { Message } from "../src/sharing/conversation.ts";

const text = (text: string) => ({ type: "text" as const, text });
const rule = "Verify the current artifact against every mandatory condition. ".repeat(6);
const image = { type: "local_image" as const, path: "example.png" };
const handoff = [text(rule), image, text("approved version one"), text(rule + "\n" + rule + "a")];

test("only exact guidance is reused, including after several checkpoints", () => {
  const memory = workingContext();
  const original = structuredClone(handoff);
  const first = memory.prepare(handoff, undefined, 3, true);
  assert.deepEqual(first.packet.slice(0, 3), handoff.slice(0, 3));
  assert.equal(first.stats.reused, 0);
  first.commit("worker");
  const revised = [text(rule), image, text("approved version two"), text(rule + "\n" + rule + "b")];
  const second = memory.prepare(revised, "worker", 3, true);
  assert.equal(second.stats.reused, rule.length);
  assert.deepEqual(second.packet.slice(0, 3), revised.slice(0, 3));
  assert.deepEqual(second.packet[3], text("Apply unchanged earlier guidance G1.\n[G3] " + rule + "b"));
  second.commit("worker");
  const third = memory.prepare(revised, "worker", 3, true);
  assert.deepEqual(third.packet[3], text("Apply unchanged earlier guidance G1, G3."));
  assert.ok(third.stats.sent < third.stats.original);
  assert.deepEqual(handoff, original);
});

test("no references across retries without a checkpoint, new threads, resets or disabled optimization", () => {
  const memory = workingContext();
  const first = memory.prepare(handoff, "one", 3, true);
  assert.equal(memory.prepare(handoff, "one", 3, true).stats.reused, 0);
  first.commit("one");
  assert.equal(memory.prepare(handoff, "two", 3, true).stats.reused, 0);
  assert.deepEqual(memory.prepare(handoff, "one", 3, false).packet, handoff);
  memory.reset();
  assert.equal(memory.prepare(handoff, "one", 3, true).stats.reused, 0);
});

test("file-based planning, changes and visible discussion survive save and resume", () => {
  const goal: Goal = {
    objective: "Update source",
    references: ["source"],
    status: "paused",
    reportRun: "a",
    step: 1,
    planningReplies: [],
    chat: [{ who: "You", text: "keep Unicode" }],
    autonomous: { approved: "plan", revisions: ["second scope"] },
  };
  const archive = planningMemory(goal.planningReplies);
  archive.record("read the file", true);
  archive.record("draft", false);
  archive.record("revision", false);
  const restored = decodeRecord<Goal>("bb-test", encodeRecord("bb-test", goal)).data;
  const history: Message[] = ["unrelated", goal.objective, "first correction", "second correction"].map(
    (text, i) => ({ who: "You", time: i, run: i ? "a" : "b", text }),
  );
  const active = corrections(restored, history);
  assert.doesNotMatch(active, /unrelated|Update source/);
  assert.match(active, /first correction.*second correction.*keep Unicode/);
  const recalled = fullHistory(history, restored);
  for (const expected of ["unrelated", "read the file", "draft", "revision", "second scope", "keep Unicode"])
    assert.ok(recalled.includes(expected));
  assert.deepEqual(restored, goal);
});

test("large archives are lazy, lossless and paged only on the next exact request", () => {
  const source = "a".repeat(31999) + "😀" + "ß".repeat(40000);
  let calls = 0;
  const send = guidanceDelivery(() => {
    calls++;
    return source;
  });
  const ask = (text: string) => send({ type: "agentMessage", phase: "commentary", text });
  assert.equal(ask(requestLine + " 2"), undefined);
  assert.equal(calls, 0);
  let joined = "";
  for (const suffix of ["", " 2", " 3"]) {
    const part = ask(requestLine + suffix)!;
    assert.ok(part.isWellFormed());
    joined += part.split("\nFor the next part")[0];
    assert.equal(ask(requestLine + suffix), undefined);
  }
  assert.equal(joined, source);
  assert.equal(calls, 1);
});

test("a resumed worker receives requested context in the same turn and flags native compaction", async (t) => {
  const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { goalTurn } = await import("../src/goals/goal-turn.ts");
  const dir = mkdtempSync(join(tmpdir(), "relay-context-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cli = join(dir, "server.cjs");
  writeFileSync(
    cli,
    `
 const send=value=>console.log(JSON.stringify(value));
 require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
 const {method,id,params}=JSON.parse(line);
 if(method==='initialize')send({id,result:{}});
 if(method==='thread/resume')send({id,result:{thread:{id:params.threadId}}});
 if(method==='turn/start'){
 send({id,result:{turn:{id:'t'}}});
 send({method:'thread/compacted',params:{threadId:'child'}});
 send({method:'item/completed',params:{threadId:'child',item:{type:'agentMessage',phase:'commentary',text:'Relay guidance: verification'}}});
 }
 if(method==='turn/steer'){
 if(params.input[0].text==='reject')return send({id,error:{message:'unavailable'}});
 send({id,result:{}});
 send({method:'item/completed',params:{threadId:'child',item:{type:'agentMessage',phase:'final_answer',text:params.input[0].text}}});
 send({method:'turn/completed',params:{threadId:'child',turn:{status:'completed'}}});
 }
 });`,
  );
  const run = (content: string) =>
    goalTurn(
      cli,
      "child",
      { sandboxMode: "read-only" },
      undefined,
      [text(rule)],
      AbortSignal.timeout(8000),
      {
        chat: [],
        draft: "",
        notice: "",
        pending: [],
      },
      (id) => assert.equal(id, "child"),
      () => {},
      undefined,
      "isolated",
      dir,
      () => content,
    );
  const result = await run("restored");
  assert.equal(result.response, "restored");
  assert.equal(result.compacted, true);
  await assert.rejects(run("reject"), /Could not deliver/);
});

test("only the exact approved verification section survives a confirmed same-session checkpoint",()=>{
  const memory=workingContext();
  const block=rule.repeat(4);
  const send=(id?:string, criteria=block, plan="before\n"+criteria+"\nafter")=>
    memory.prepare([text(block),text(plan)],id,2,true,criteria);
  const initial=send();
  assert.equal(send("worker").stats.reused,0);
  initial.commit("worker");
  const next=send("worker");
  assert.equal(next.stats.reused,block.length);
  assert.deepEqual(next.packet[0],text(block));
  assert.deepEqual(next.packet[1],text("before\nApproved checks C1 unchanged. Apply every earlier criterion. Request the full handoff if unavailable.\nafter"));
  next.commit("worker");
  assert.equal(send("worker").stats.reused,block.length);
  assert.equal(send("worker",block+"!").stats.reused,0);
  assert.equal(send("other").stats.reused,0);
  assert.equal(send("worker",block,block+block).stats.reused,0);
  memory.reset();
  assert.equal(send("worker").stats.reused,0);
});

test("a confirmed live table can supply the approved criteria on the first follow-up", () => {
  const memory = workingContext();
  const header = "## How I will check the work";
  const criteria = header + "\n\n" + rule.repeat(4);
  const initial = (plan = header) =>
    memory.prepare([text(plan), text("VER-0001 complete live check")], undefined, 1, true, criteria, header);
  const retry = (id = "worker", block = criteria) =>
    memory.prepare([text("new instruction"), text(block), text("VER-0001 unresolved")], id, 2, true, block);
  const sent = initial();
  assert.match(JSON.stringify(sent.packet), /Approved checks C1/);
  assert.equal(retry().stats.reused, 0);
  sent.commit("worker");
  const next = retry();
  assert.equal(next.stats.reused, criteria.length);
  assert.deepEqual(next.packet[0], text("new instruction"));
  assert.deepEqual(next.packet[2], text("VER-0001 unresolved"));
  assert.equal(retry("other").stats.reused, 0);
  assert.equal(retry("worker", criteria + " revised").stats.reused, 0);
  memory.reset();
  assert.equal(retry().stats.reused, 0);
  for (const ambiguous of [header + header, "missing", criteria]) {
    initial(ambiguous).commit("worker");
    assert.equal(retry().stats.reused, 0);
  }
});

test("approved sections are scoped to the current plan and confirmed worker", () => {
  const memory = workingContext();
  const section = "## Draft requirements\n" + rule.repeat(3);
  const steps = "## How I will do it\n" + "Test each feature. ".repeat(45);
  const criteria = "## Verification\n" + "Check evidence. ".repeat(48);
  const send = (id?: string, current = section, extra = "", enabled = true) => memory.prepare(
    [text(section), image, text(["Access read-only", current, criteria, steps, "Correction: exclude private data", extra].join("\n")), text("New results")],
    id, 3, enabled, criteria, "", [current, steps],
  );
  const first = send();
  assert.ok(JSON.stringify(first.packet[2]).includes("Approved section S1"));
  assert.equal(send("worker").stats.reused, 0);
  first.commit("worker");
  const next = send("worker");
  assert.equal(next.stats.reused, section.length + steps.length + criteria.length);
  assert.deepEqual(next.packet.slice(0, 2), [text(section), image]);
  assert.match(JSON.stringify(next.packet[2]), /Access read-only.*S1 unchanged.*C3 unchanged.*S2 unchanged.*Correction: exclude private data/);
  assert.deepEqual(next.packet[3], text("New results"));
  assert.equal(send("other").stats.reused, 0);
  assert.equal(send("worker",section,"",false).stats.reused, 0);
  assert.equal(send("worker",section,section).stats.reused, steps.length + criteria.length);
  const changed = send("worker", section + "new condition");
  assert.match(JSON.stringify(changed.packet[2]), /new condition/);
  assert.equal(changed.stats.reused, steps.length + criteria.length);
  changed.commit("worker");
  assert.equal(send("worker").stats.reused, steps.length + criteria.length);
  memory.reset();
  assert.equal(send("worker").stats.reused, 0);
});
