import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { defectTrials } from "../benchmark/defects.ts";

test(
  "Relay rejects each defective submission despite a pass claim and clears each control",
  {
    skip: process.platform === "win32" || spawnSync("curl", ["--version"]).status !== 0,
  },
  async () => {
    const results = await defectTrials();
    assert.equal(results.length, 50);
    for (const { kind, index, valid, broken } of results) {
      const key = kind + " " + index;
      assert.deepEqual(valid, { state: "clear", verdict: "passed", calls: 0 }, key);
      assert.equal(broken.verdict, "failed", key);
      assert.notEqual(broken.state, "clear", key);
      assert.equal(broken.calls, 0, key);
    }
  },
);
