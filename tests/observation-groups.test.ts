import test from "node:test";
import assert from "node:assert/strict";
import { observationGroups } from "../src/goals/work-context.ts";
const local: string[][] = [];
const rows: unknown[][] = [];
for (const r of ["R001", "R002", "R003"]) {
  const path = r + ".txt";
  for (const kind of ["direct", "equal", "above"]) {
    const id = "VER-" + (rows.length + 1);
    const direct = kind === "direct";
    const quote = "Keep {id} and · literal " + path;
    const value = direct
      ? quote
      : "Edge case (" + kind + ", " + r + ") · Check violation · " + quote;
    local.push([id, path, "cat " + path]);
    rows.push([
      id,
      1,
      r,
      "required",
      "F2",
      direct ? "structure" : "scenario",
      value,
      "pending",
      [
        ["Observe"],
        {
          depth: direct ? 1 : 2,
          required: [
            ...(direct ? [] : ["Case: " + quote]),
            "Complete contents",
          ],
          faults: ["Mismatch"],
        },
        [r],
      ],
      null,
    ]);
  }
}
test("shared observations recover every check, expectation, proof, and method in order", () => {
  const result = observationGroups(rows, local)!;
  const { profiles, labels, groups } = JSON.parse(result.data) as {
    profiles: [
      number,
      string,
      string,
      string,
      string,
      string[],
      { required: string[] },
    ][];
    labels: string[];
    groups: {
      requirement: string;
      artifact: string;
      method: string;
      first?: string;
      checks: [string, number, number, string][];
    }[];
  };
  assert.equal(profiles.length, 2);
  assert.equal(labels.length, 2);
  const decoded = groups.flatMap((g) =>
    g.checks.map(([id, n, k, value]) => {
      let [version, authority, level, method, status, targets, profile] =
        profiles[n - 1];
      let proof = structuredClone(profile);
      if (g.first) proof.required.unshift(g.first);
      return [
        id,
        version,
        g.requirement,
        authority,
        level,
        method,
        (k ? labels[k - 1].replace("{id}", g.requirement) : "") + value,
        status,
        [targets, proof, [g.requirement]],
        null,
      ];
    }),
  );
  assert.deepEqual(decoded, rows);
  assert.deepEqual(
    groups.flatMap((g) => g.checks.map(([id]) => [id, g.artifact, g.method])),
    local,
  );
});
test("fall back on mismatched methods, multiple rules, limits and prior evidence", () => {
  assert.equal(observationGroups(rows, local.toReversed()), undefined);
  assert.equal(observationGroups(rows, local.slice(1)), undefined);
  for (const [index, value] of [
    [7, "failed"],
    [9, "earlier"],
    [8, [[], { required: [] }, ["R001", "R002"]]],
    [8, [[], { required: [] }, ["R001"], [10]]],
  ] as const) {
    const copy = structuredClone(rows);
    copy[0][index] = value;
    assert.equal(observationGroups(copy, local), undefined);
  }
});
