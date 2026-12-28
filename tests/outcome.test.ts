import { test } from "node:test";
import assert from "node:assert/strict";
import type { Goal } from "../src/goals/goal.ts";
import { outcome, restoredMessages, reportDetails, reportTitle, reportsForDisplay } from "../src/terminal/outcome.ts";

const summary = "Created the app. Open index.html in your browser.\n\nChrome passed. Firefox is unconfirmed.";
const goal: Goal = {
  status: "done", step: 3, references: [], objective: "Build an app", reportRun: "a",
  pair: { planner: {model:"a"}, builder: {model:"b"}, summary },
  autonomous: { revisions: [], approved: "plan", evidence: ["ok","ok"] },
};

test("a completed goal shows the full result once and keeps later messages in order", () => {
  const messages = [
    { who: "Relay" as const, text: summary, time: 1, run: "a" },
    { who: "You" as const, text: "Another request", time: 2 },
  ];
  const restored = restoredMessages(messages, goal);
  assert.equal(restored.length, 2);
  assert.equal(restored[1], messages[1]);
  assert.equal(messages[0].text, summary);
  assert.match(restored[0].text, /Task complete[\s\S]*Verification · Partial/);
  assert.doesNotMatch(restored[0].text, /2 of 2 steps checked/);
  assert.match(restored[0].text, /Checks and limitations[\s\S]*Firefox is unconfirmed/);
  assert.match(restored[0].text, /Next step\nOpen index.html/);
});

test("old planner reports use the full saved answer only for the matching run", () => {
  const old = {title:"Planner update", text:"Created the…", time:1, run:"a"};
  const unrelated = {...old, run:"b"};
  const [result, other] = reportsForDisplay([old, unrelated], goal);
  assert.equal(reportTitle(result), "Task complete");
  assert.equal(reportDetails(result), outcome(goal));
  assert.equal(other, unrelated);
  assert.match(reportDetails(other), /may be incomplete/);
  assert.equal(reportTitle({...old, step:1, title:"Step 1 · Save tasks. Store every edit."}), "Step 1 · Save tasks.");
});

test("blocked and paused tasks never show success and explain how to continue", () => {
  for (const status of ["paused","blocked"] as const) {
    const text = outcome({...goal, status, pair:undefined, note:{
      current:"Built the page", verified:"Chrome passed", decisions:"", remaining:"Firefox", next:"Install Firefox."
    }});
    assert.doesNotMatch(text, /Task complete/);
    assert.match(text, /Install Firefox\.[\s\S]*\/goal resume/);
  }
});
