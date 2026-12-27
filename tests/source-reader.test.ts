import { test } from "node:test";
import assert from "node:assert/strict";
import { audit, cases } from "../benchmark/source-reader.ts";

test("source reader probes check all six clauses and keep file attribution", () => {
  assert.equal(new Set(cases.map(([id]) => id)).size, cases.length);
  for (const [, ...lines] of cases) assert.equal(lines.length, 6);
  const a = {
    text: "Do not ship.",
    source: "P",
    quote: "If payment fails, do not ship.",
  };
  const b = {
    text: "Never repeat.",
    source: "F1",
    quote: "Never repeat a committed batch.",
  };
  assert.deepEqual(audit([a, b], [a, { ...b, source: "F1@2" }]).missing, []);
  assert.deepEqual(
    audit(
      [a, b],
      [
        { ...a, quote: "do not ship." },
        { ...b, source: "P" },
      ],
    ).missing,
    [1, 2],
  );
  assert.deepEqual(audit([a, b], [a, a]).missing, [2]);
});
