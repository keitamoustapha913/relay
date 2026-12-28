import { sessionLabel, tokenReport } from "../src/terminal/tokens.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { linkBuilder, emptyUsage, recordUsage, sessionUsage } from "../src/codex/usage.ts";

function turn(id: string, text: string, model = "same-model") {
  return [
    { type: "event_msg", payload: { type: "task_started", turn_id: id } },
    { type: "response_item", payload: { role: "user", content: [{ text }] } },
    { type: "token_usage_record", payload: {
      turn_id: id, response_id: id, model,
      usage: { input_tokens: 100, cached_input_tokens: 80, output_tokens: 10, total_tokens: 110 },
    } },
  ].map(item => JSON.stringify(item));
}

test("roles stay separate even on the same model, and reused input counts only once", () => {
  const stats = emptyUsage();
  const builder = turn("b", "Goal: task\nYou are now the BUILDER. The planner handled design.");
  for (const line of [
    ...turn("a", "Goal for review only: task\nIn firstAssignment give the builder instructions"),
    ...builder, builder[2],
    ...turn("c", "You are the read-only PLANNER. Review the work."),
    ...turn("d", "Ordinary question"),
  ]) recordUsage(stats, line);
  assert.deepEqual(stats.roles, { Planner: 220, Builder: 110, Other: 110 });
  assert.deepEqual(stats.rows.get("Builder · same-model"), { requests: 1, input: 100, cached: 80, output: 10, total: 110 });
});

test("resuming and reading new records keeps totals separate by session", async t => {
  const home = mkdtempSync(join(tmpdir(), "usage-test-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const dir = join(home, "sessions/2026/12/23");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "rollout-one.jsonl");
  const read = sessionUsage(home);
  appendFileSync(file, turn("1", "You are the read-only PLANNER.", "astra").join("\n") + "\n");
  assert.equal((await read("one"))?.roles.Planner, 110);
  appendFileSync(file, turn("2", "Goal: task\nYou are now the BUILDER. The planner handled design.", "luna").join("\n") + "\n");
  assert.equal((await read("one"))?.roles.Builder, 110);
  appendFileSync(join(dir, "rollout-two.jsonl"), turn("3", "Hello").join("\n") + "\n");
  assert.equal((await read("two"))?.roles.Builder, 0);
  assert.deepEqual((await read("one"))?.roles, { Planner: 110, Builder: 110, Other: 0 });
});

test("isolated builders count once, including after a fresh start", async t => {
  const home = mkdtempSync(join(tmpdir(), "usage-link-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const dir = join(home, "sessions/2026/12/23");
  mkdirSync(dir, { recursive: true });
  const read = sessionUsage(home);
  appendFileSync(join(dir,"main-parent.jsonl"), turn("p","You are the read-only PLANNER.","astra").join("\n")+"\n");
  for (const id of ["child1","child2"]) {
    linkBuilder(home, "parent", id);
    appendFileSync(join(dir,"work-"+id+".jsonl"), turn(id,"Goal: x\nYou are now the BUILDER. The planner handled design.","luna").join("\n")+"\n");
    await read("parent");
  }
  linkBuilder(home, "parent", "child1");
  for (const reader of [read, sessionUsage(home)]) {
    const stats = await reader("parent");
    assert.deepEqual(stats?.roles,{Planner:110,Builder:220,Other:0});
    assert.equal(stats?.rows.get("Builder · luna")?.total,220);
    assert.equal(stats?.rows.get("Builder · luna")?.requests,2);
  }
});


test("session totals count cached input once and stay separate from the current context", () => {
  const usage = emptyUsage();
  for (const line of [...turn("a","One"), ...turn("b","Two")]) recordUsage(usage, line);
  const info = { total:220, remaining:"89%", usage, context:{used:110,limit:1000} };
  const summary = tokenReport(info);
  assert.match(summary, /89% context left.*110 of 1,000/);
  assert.match(summary, /220 tokens processed.*2 model requests/);
  assert.match(summary, /Uncached input · 40\n- Reused input · 160\n- Generated output · 20/);
  assert.doesNotMatch(summary, /same-model|replay entries/);
  assert.match(tokenReport(info,true), /Other · same-model/);
  assert.equal(sessionLabel(info.total), "220 tokens this session");
});

test("unknown context and missing cache counts are not reported as zero", () => {
  assert.match(tokenReport({remaining:"?"}), /No usage data available/);
  assert.match(tokenReport({remaining:"100%",total:0}), /No tokens recorded/);
  const fallback = tokenReport({remaining:"90%", total:110, context:{used:100,limit:1000,input:100,output:10}});
  assert.match(fallback,/Input · 100/);
  assert.doesNotMatch(fallback,/Reused input/);
  const agents = {remaining:"?",total:42,agents:{"test-model":42}};
  assert.match(tokenReport(agents),/unavailable[\s\S]*Agents · Session total[\s\S]*42 tokens/);
  assert.match(tokenReport(agents,true),/test-model · 42 tokens/);
});
