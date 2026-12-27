import { verifyProgram, type ProgramCase } from "./programs.ts";

// Supplemental probes are kept separate so earlier scores remain reproducible.
// A failed boundary is still a defect even if every original example passes.
export function boundaries(task: ProgramCase, dir: string) {
  if (task.id === "quota" && task.category === "complex") {
    // Precomputed cents by units. Include all four flag combinations until
    // even the discounted charge saturates, plus distant capped inputs.
    const ordinary = [0,0,0,0,20,40,60,80,100,130,160,190,200,200,200];
    const discounted = [0,0,0,0,15,30,45,60,75,98,120,143,165,188,200];
    const examples: [unknown[], number][] = [];
    for (const units of [...ordinary.keys(), 1000000, Number.MAX_SAFE_INTEGER])
      for (const member of [false,true])
        for (const priority of [false,true]) {
          const base = (member ? discounted : ordinary)[units] ?? 200;
          examples.push([[units,member,priority], Math.min(200,base+(priority ? 25 : 0))]);
        }
    const result = verifyProgram({...task,examples},dir);
    return {checks:examples.length,failures:result.failures.map(key=>{
      const match = /^example (\d+)$/.exec(key);
      return match ? "charge("+examples[Number(match[1])-1][0].join(",")+")" : key;
    })};
  }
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

// Exercise only the old interface. Check these expectations against the
// unmodified projects in tests before applying them to either system.
const legacy: Record<string, [string, unknown, unknown][]> = {
  prefix: [
    ["outer whitespace", "\tEve\n", "Hello Eve"],
    ["internal spaces", "a  b", "Hello a  b"],
    ["empty name", "", "Hello "],
    ["non-ASCII name", " René ", "Hello René"],
  ],
  join: [
    ["empty collection", [], ""],
    ["single item", [" x "], "x"],
    ["empty items", [" ", "b", ""], ", b, "],
    [
      "internal punctuation",
      ["\tA, B", " C  D\n", " A, B "],
      "A, B, C  D, A, B",
    ],
  ],
  scale: [
    ["negative tie", -1.5, -1],
    ["positive tie", 1.5, 2],
    ["zero", 0, 0],
    ["negative fraction", -2.8, -3],
  ],
  limit: [
    ["empty collection", [], []],
    ["inactive only", [{ active: false }], []],
    [
      "repeated entries",
      [{ active: true }, { active: true }],
      [{ active: true }, { active: true }],
    ],
    [
      "original order",
      [
        { active: true, id: 3 },
        { active: false, id: 2 },
        { active: true, id: 1 },
      ],
      [
        { active: true, id: 3 },
        { active: true, id: 1 },
      ],
    ],
  ],
  discount: [
    ["empty subtotal", [], 0],
    ["zero subtotal", [0, 0], 0],
    ["single cent", [1], 1],
    ["multiple items", [17, 3, 200, 17], 237],
  ],
};
export function legacyCalls(task: ProgramCase, dir: string) {
  if (task.category !== "existing") return;
  const cases = legacy[task.id];
  if (!cases?.length) throw Error("Missing legacy checks for " + task.id);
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
