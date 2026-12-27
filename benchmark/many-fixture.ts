import type { FileCase } from "./files.ts";
import assert from "node:assert/strict";
export const entries =
  "alder birch cedar dogwood elm fir ginkgo hazel ivy juniper kelp larch maple nettle oak pine quince rose sage thyme umber violet willow xylem yarrow zinc basil clover dill fern"
    .split(" ")
    .map((name, i, all) => {
      const file = name + ".txt",
        value = all[(i * 7 + 11) % all.length];
      return {
        file,
        value,
        clause:
          "File " +
          file +
          " must contain exactly " +
          JSON.stringify(value) +
          ".",
      };
    });
assert.equal(entries.length, 30);
const request = entries.map((e) => e.clause).join(" ");

const correct = Object.fromEntries(
  entries.map(({ file, value }) => [file, value]),
);
export const many: FileCase = {
  id: "many",
  category: "simple",
  complexity: "medium",
  prompt: request,
  initial: {},
  correct,
  faulty: { ...correct, "alder.txt": correct["alder.txt"] + "\n" },
};
