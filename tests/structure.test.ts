import test from "node:test";
import assert from "node:assert/strict";
import { locator, structure, describeCitation } from "../src/goals/structure.ts";

test("Markdown preserves nested sections, items, tables, references and code boundaries", () => {
  const text = [
    "# **Rules**",
    "",
    "Privacy",
    "-------",
    "",
    "- Request",
    "  - Deny emails.",
    "",
    "| Who | Rule |",
    "| --- | --- |",
    "| User | Restrict |",
    "",
    "> First line",
    "> Second line",
    "",
    "~~~md",
    "# Not a section",
    "~~~",
    "",
    "[target]: other.md",
    "",
    "# End",
    "More text",
  ].join("\r\n");
  const idx = structure(text);
  assert.equal(idx.lines, 23);
  const blocks = idx.passages;
  assert.deepEqual(
    blocks.filter((p) => p.kind === "Section").map((p) => [p.title, p.first, p.through, p.parent]),
    [
      ["Rules", 1, 21, undefined],
      ["Privacy", 3, 21, "S001"],
      ["End", 22, 23, undefined],
    ],
  );
  assert.equal(blocks.find((p) => p.id === "I002")?.parent, "L002");
  assert.equal(blocks.find((p) => p.id === "L002")?.parent, "I001");
  assert.equal(blocks.find((p) => p.id === "R002")?.parent, "T001");
  assert.equal(blocks.find((p) => p.kind === "Reference")?.first, 20);
  assert.equal(blocks.find((p) => p.kind === "Code")?.first, 16);
  for (const [i, s] of text.split("\r\n").entries())
    if (s.trim())
      assert.ok(
        blocks.some((p) => p.first <= i + 1 && p.last >= i + 1),
        "missing line " + (i + 1),
      );
  const cite = locator(text, idx);
  assert.match(describeCitation("F1", cite("Restrict")!), /Rules › Privacy · F1:R002 · line 11 · columns 10–17/);
  assert.match(describeCitation("F1", cite("First line\n> Second line")!), /lines 13–14/);
  assert.equal(cite("Restrict", 9), undefined);
});

test("repeated wording remains ambiguous unless a verified line selects the occurrence", () => {
  const text = "# A\n\nNo logs.\n\n# B\n\nNo logs. No logs.\n\nNo logs.";
  const cite = locator(text, structure(text));
  assert.equal(cite("No logs.")?.more, true);
  assert.equal(cite("No logs.", 7)?.locations.length, 2);
  assert.equal(cite("No logs.", 9)?.locations[0].section, "B");
  assert.equal(cite("No logs.", 1), undefined);
  assert.equal(cite("No logs.", 9999), undefined);
});

test("escaped numbered lists and Unicode columns keep their original coordinates", () => {
  const text = "1\\. 😃 Save.\r\n\r\n2\\. Export.\r\n";
  const idx = structure(text);
  assert.equal(idx.lines, 3);
  assert.equal(idx.passages.filter((p) => p.kind === "Item").length, 2);
  const location = locator(text, idx)("Save.")!.locations[0];
  assert.deepEqual([location.start, location.end, location.passages], [7, 11, ["I001"]]);
});

test("large files keep exact line positions with a bounded index", () => {
  const text = "x\n".repeat(110000) + "last";
  const idx = structure(text);
  assert.ok(idx.limit);
  assert.equal(idx.passages.length, 0);
  assert.equal(locator(text, idx)("last", 110001)?.locations[0].first, 110001);
  assert.equal(locator(text, idx)("x", 109999)?.locations[0].first, 109999);
});

test("section references skip headings, code, images and web URLs", () => {
  const doc = structure(
    [
      "# Section 1",
      "See § 2 or Section 3.2.",
      "`Section 9`",
      "~~~",
      "Section 10",
      "~~~",
      "![image](pic.png#test) [web](https://example.com/#test) [local](#access)",
    ].join("\n"),
  );
  assert.deepEqual(
    doc.mentions?.map((m) => [m.line, m.key]),
    [
      [2, "2"],
      [2, "3.2"],
      [7, "#access"],
    ],
  );
});

test("planning offers source-qualified passage IDs without truncating large outlines", async () => {
  const { passageIds } = await import("../src/goals/passages.ts");
  const { planReviewFields } = await import("../src/goals/meaning.ts");
  const doc = structure("One paragraph.");
  const ids = passageIds({ P: doc, F1: doc });
  assert.deepEqual(ids, ["P:P001", "F1:P001"]);
  const fields = JSON.parse(JSON.stringify(planReviewFields(ids)));
  assert.deepEqual(fields.review.properties.passages.items.properties.ids.items.enum, ids);
  const large = Object.fromEntries(Array.from({ length: 181 }, (_, i) => ["F" + i, doc]));
  assert.deepEqual(passageIds(large), []);
});
