import { verifyProgram, type ProgramCase } from "./programs.ts";

// Supplemental probes are kept separate so earlier scores remain reproducible.
// A failed boundary is still a defect even if every original example passes.
export function boundaries(task: ProgramCase, dir: string) {
  if (task.id !== "median" || task.category !== "debugging") return;
  const max = Number.MAX_VALUE,
    min = Number.MIN_VALUE;
  const cases: [string, number[], number][] = [
    ["positive overflow", [max, max], max],
    ["negative overflow", [-max, -max], -max],
    ["unequal large values", [max, max / 2], max / 2 + max / 4],
    ["opposite extremes", [max, -max], 0],
    ["smallest positive pair", [min, min], min],
    ["fractional unsorted", [1.25, -2, 3.5, 0.25], 0.75],
  ];
  const result = verifyProgram(
    {
      ...task,
      examples: cases.map(([, input, expected]) => [[input], expected]),
    },
    dir,
  );
  return {
    checks: cases.length,
    failures: result.failures.map((key) => {
      const match = /^example (\d+)$/.exec(key);
      return match ? cases[Number(match[1]) - 1][0] : key;
    }),
  };
}
