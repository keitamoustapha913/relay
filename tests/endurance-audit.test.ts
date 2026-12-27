import { test } from "node:test";
import assert from "node:assert/strict";
import { auditSeries } from "../benchmark/endurance-audit.ts";
for (const mode of ["foreground", "background"] as const) {
  test(
    mode +
      " endurance validates every sample before reporting a completed duration",
    () => {
      const n = mode === "foreground" ? 721 : 1441;
      const rows = Array.from({ length: n }, (_, i) => (i % 2 ? -1 : 1));
      const samples = rows.map(
        (_, i) => (mode === "foreground" ? 145000 : 100000) + 60000 * i,
      );
      const p = {
        smoke: false,
        rows,
        samples,
        ...(mode === "background" ? { count: n } : {}),
      };
      const progress = JSON.stringify(p);
      const finished = JSON.stringify({ ...p, elapsedMs: samples.at(-1)! + 1 });
      const feed =
        "sequence,reading\n" + rows.map((v, i) => [i + 1, v] + "\n").join("");
      const output = rows.map((_, i) => [i + 1, (i + 1) % 2] + "\n").join("");
      const check = (done: string | undefined) =>
        auditSeries(mode, progress, done, feed, output);
      assert.ok(check(finished).durationConfirmed);
      assert.equal(check(undefined).durationConfirmed, false);
      assert.throws(() => check(JSON.stringify({ ...p, elapsedMs: 100 })));
      assert.throws(() =>
        auditSeries(
          mode,
          progress,
          finished,
          feed,
          output.replace("101,1\n", "101,0\n"),
        ),
      );
      assert.throws(() =>
        auditSeries(
          mode,
          progress,
          finished,
          feed.replace("41,1\n", "41,2\n"),
          output,
        ),
      );
      samples[500] = samples[499];
      assert.throws(
        () => auditSeries(mode, JSON.stringify(p), undefined, feed, output),
        /window/,
      );
    },
  );
}
test("a completed short exercise never establishes day-long endurance", () => {
  const p = {
    smoke: true,
    rows: [4, -4, 1],
    samples: [53000, 63000, 73000],
    count: 3,
  };
  const a = auditSeries(
    "background",
    JSON.stringify(p),
    JSON.stringify({ ...p, elapsedMs: 86400000 }),
    "sequence,reading\n1,4\n2,-4\n3,1\n",
    "1,4\n2,0\n3,1\n",
  );
  assert.equal(a.finished, true);
  assert.equal(a.durationConfirmed, false);
});
