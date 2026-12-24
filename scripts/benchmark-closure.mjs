const { connect } = await import("../src/goals/relationships.ts");
const { collect } = await import("../src/goals/governing.ts");
const size = 10000;
for (const kind of ["chain", "cycle", "diamond", "small"]) {
  const samples = [];
  for (let run = 0; run < 8; run++) {
    const rows = Array.from({ length: size }, (_, i) => {
      const link = (n) => ({
        relation: "depends_on",
        target: n + 1,
        applies: i === 0 ? "conditional" : "always",
        scope: i === 0 ? "admin only" : "",
      });
      const links =
        kind === "small" && i === 9 ? [] : i === size - 1 ? (kind === "cycle" ? [link(0)] : []) : [link(i + 1)];
      if (kind === "diamond" && i < size - 2) links.push(link(i + 2));
      return {
        id: "R" + i,
        revision: 1,
        match: "exact",
        text: "Task",
        quote: "Task",
        source: "P",
        meaning: { kind: "required", links, condition: "", exception: "" },
      };
    });
    const spec = { requirements: rows, review: { questions: [], limitations: [], recheck: [] } };
    connect({}, spec);
    const t = performance.now();
    const c = collect(spec, ["R0"]);
    const end = performance.now();
    collect(spec, ["R0"]);
    const last = performance.now();
    if (c.entries.length !== (kind === "small" ? 10 : size)) throw Error("wrong size");
    if (run) samples.push([end - t, last - end]);
  }
  console.log(
    kind,
    "10k nodes median time in ms for cold / repeat",
    [0, 1].map((n) =>
      samples
        .map((x) => x[n])
        .sort((a, b) => a - b)[3]
        .toFixed(2),
    ),
  );
}
