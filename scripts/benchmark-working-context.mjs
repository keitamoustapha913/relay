// Local transport regression. No model or credentials required.
import assert from "node:assert/strict";
import { handoff } from "../src/goals/goal.ts";
import { executionGuide } from "../src/goals/execution.ts";
import { verificationInstructions, guidanceDelivery, requestLine } from "../src/goals/guidance.ts";
import { fullHistory, workingContext } from "../src/goals/working-context.ts";
import { encodeRecord, decodeRecord } from "../src/goals/record.ts";

const text = (text) => ({ type: "text", text });
const goal = {
  objective: "Revise the existing document",
  references: [import.meta.filename],
  status: "continue",
  step: 1,
  autonomous: { revisions: ["Keep the original headings"] },
  planningReplies: ["first reading", "revised reading"],
};
const history = Array.from({ length: 160 }, (_, i) => ({
  who: i % 2 ? "Relay" : "You",
  text: i + " " + "A past decision 🌍 ".repeat(45),
  time: i,
}));
const saved = encodeRecord("context-benchmark", goal);
const worker = workingContext();
const dictionary = new Map();
let original = 0,
  sent = 0,
  reused = 0;
for (let turn = 0; turn < 8; turn++) {
  const restored = decodeRecord("context-benchmark", saved).data;
  if (turn === 4) {
    worker.reset();
    dictionary.clear();
  }
  const core = handoff(restored, "Current checkpoint " + turn);
  const guide = verificationInstructions(new Set(["F1", "F2", "F3"]), turn >= 2, true, true);
  const input = [...core, text(executionGuide), text(Object.values(guide).join("\n"))];
  const result = worker.prepare(input, "child", core.length, true);
  if (turn % 4 === 0) assert.equal(result.stats.reused, 0);
  else assert.ok(result.stats.reused > 0);
  const restoredInput = result.packet.map((item, index) => {
    if (index < core.length) return item;
    return text(
      item.text
        .split("\n")
        .map((line) => {
          const tag = line.match(/^\[(G\d+)\] (.*)$/);
          if (tag) {
            dictionary.set(tag[1], tag[2]);
            return tag[2];
          }
          if (line.startsWith("Apply unchanged earlier guidance "))
            return line
              .match(/G\d+/g)
              .map((k) => dictionary.get(k))
              .join("\n");
          return line;
        })
        .join("\n"),
    );
  });
  assert.deepEqual(restoredInput, input);
  result.commit("child");
  original += result.stats.original;
  sent += result.stats.sent;
  reused += result.stats.reused;
}
const expected = fullHistory(history, goal);
const deliver = guidanceDelivery(() => fullHistory(history, decodeRecord("context-benchmark", saved).data));
let recovered = "",
  pages = 0;
while (recovered.length < expected.length) {
  const part = deliver({
    type: "agentMessage",
    phase: "commentary",
    text: requestLine + (pages ? " " + (pages + 1) : ""),
  });
  assert.ok(part);
  recovered += part.split("\nFor the next part")[0];
  pages++;
}
assert.equal(recovered, expected);
console.log({ turns: 8, original, sent, reused, historyCharacters: expected.length, pages, exact: true });
