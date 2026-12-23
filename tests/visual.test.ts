import { test } from "node:test";
import assert from "node:assert/strict";
import { stripVTControlCharacters as strip } from "node:util";
import { cells } from "../src/terminal/ui.ts";
import { parseVisual, renderVisual } from "../src/terminal/visual.ts";

test("diagrams retain meaning on narrow screens with wide and accented characters", () => {
  for (const kind of ["flow","compare","tree","bars"]) {
    const visual = parseVisual("Visual: " + kind + " | Weekly totals | 東京 ~ 12 | Café ~ 0 | Zürich ~ 4.5")!;
    for (const width of [12,25,37,56,96,120]) {
      const rows = renderVisual(visual,width);
      assert.ok(rows.every(row => cells(row) <= width),rows.join("\n"));
      const text = strip(rows.join("\n"));
      for (const value of ["東京","Café","Zürich","12","0","4.5"]) assert.ok(text.includes(value));
      if (kind === "flow") assert.ok(text.includes(width >= 58 ? "──▶" : "↓"));
      if (kind === "tree") assert.ok(text.includes("└─"));
    }
  }
});

test("bar scales include zero and invalid data stays plain text", () => {
  const visual = parseVisual("Visual: bars | Seconds | One ~ 1 | Two ~ 2 | None ~ 0")!;
  const sizes = renderVisual(visual,90).slice(1).map(s => s.match(/█/g)?.length ?? 0);
  assert.deepEqual(sizes,[24,48,0]);
  for (const line of ["Visual: bars | x | Y ~ -1 | Z ~ 5","Visual: flow | title | single",
    "Visual: other | title | a | b","Visual: bars | totals | a ~ foo | b ~ 1"]) assert.equal(parseVisual(line),undefined);
  const zero = parseVisual("Visual: bars | Seconds | One ~ 0 | Two ~ 0")!;
  assert.doesNotMatch(renderVisual(zero,80).join(""),/█/);
});
