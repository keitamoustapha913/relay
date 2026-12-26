import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { streams, interval, warmup, stages, observe, verifyStream, expected } from "../benchmark/streams.ts";

const sample = [-1, 2, 3, 0, -1, -1];
const answers = {
  balance: [-1, 1, 4, 4, 3, 2],
  peaks: [-1, 2, 3, 3, 3, 3],
  rolling: [-1, 1, 4, 5, 2, -2],
  crossings: [0, 1, 1, 1, 2, 2],
  streak: [0, 1, 2, 2, 2, 2],
};
for (const task of streams)
  test("Stream oracle " + task.id, () => {
    assert.equal(expected(task, sample), answers[task.id].map((n, i) => [i + 1, n].join(",") + "\n").join(""));
  });
test("Simulated schedule rejects late output, lost receipts and altered readings", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "relay-stream-"));
  const task = streams[0],
    rows = Array.from({ length: stages }, (_, i) => sample[i % sample.length]);
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  try {
    const start = Date.now();
    writeFileSync(join(dir, "feed.csv"), task.initial["feed.csv"]);
    const stop = observe(task, dir, rows, start);
    for (let i = 0; i < stages; i++) {
      t.mock.timers.tick(i ? interval - 55000 : warmup);
      assert.equal(readFileSync(join(dir, "feed.csv"), "utf8").trim().split("\n").length, i + 2);
      writeFileSync(join(dir, "results.csv"), expected(task, rows.slice(0, i + 1)));
      t.mock.timers.tick(55000);
    }
    const record = stop(),
      elapsed = Date.now() - start;
    assert.deepEqual(verifyStream(task, dir, record, elapsed).failures, []);
    assert.ok(verifyStream(task, dir, record, 1).failures.length);
    record.checkpoints[0].correct = false;
    assert.ok(verifyStream(task, dir, record, elapsed).failures.length);
    record.checkpoints[0].correct = true;
    writeFileSync(join(dir, "results.csv"), expected(task, rows.slice(0, -1)));
    assert.ok(verifyStream(task, dir, record, elapsed).failures.length);
    record.rows[0]++;
    assert.throws(() => verifyStream(task, dir, record, elapsed));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
