import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { snapshot, digest } from "../src/goals/evidence.ts";
import {
  compareWorkspace,
  recordEditor,
} from "../src/goals/workspace-comparison.ts";
import {
  execution,
  witness,
  attachWorkspace,
  workspaceBound,
  matrixIssue,
} from "../src/goals/witness.ts";
import type { Contract } from "../src/goals/contracts.ts";
import type { Specification } from "../src/goals/specification.ts";
import type { Verdict } from "../src/goals/adequacy.ts";

test(
  "a workspace observation supplements one qualified test without altering its command receipt",
  { skip: process.platform !== "linux" },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), "relay-scope-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const file = join(root, "a.txt");
    writeFileSync(file, "before");
    const compare = compareWorkspace(snapshot(root), true, true)!;
    t.after(compare.close);
    await compare.ready;
    writeFileSync(file, "after");
    const now = snapshot(root);
    await compare.sample(now);
    const c = {
      depth: 2,
      identity: "v1",
      obligations: ["return value", "files changed"],
    } as Contract;
    const source = { method: "node test", output: "42" };
    const spec = { id: "spec" } as Specification;
    assert.equal(execution(spec, c, source, [], now), undefined);
    witness(source, "command", source.method, source.output, 1, 0);
    const run = execution(spec, c, source, [], now)!;
    const before = structuredClone(run.events);
    assert.equal(attachWorkspace(run, now, c), undefined);
    recordEditor(now, {
      file: "a.txt",
      attempts: 1,
      writes: 1,
      expected: digest("after"),
    });
    assert.equal(attachWorkspace(run, structuredClone(now), c), undefined);
    assert.equal(attachWorkspace(run, now, { ...c, depth: 3 }), undefined);
    assert.deepEqual(attachWorkspace(run, now, c)?.changed, ["a.txt"]);
    assert.deepEqual(run.events, before);
    assert.equal(workspaceBound(JSON.parse(JSON.stringify(run))), true);
    assert.equal(
      workspaceBound({ ...run, workspaceDigest: "0".repeat(64) }),
      false,
    );
    assert.equal(workspaceBound({ ...run, workspaceDigest: undefined }), false);
    assert.equal(workspaceBound({ ...run, inputs: [["other", "bad"]] }), false);
  },
);
test("workspace context cannot be the whole test, a control or a second method", () => {
  const check = (citations: number[], depth = 2, second = "files changed") =>
    matrixIssue({ required: ["result", second], depth }, {
      citations,
      facts: citations,
    } as Verdict);
  assert.equal(check([1, 9]), undefined);
  assert.ok(check([9, 9]));
  assert.ok(check([1, 9], 2, "Isolated fault"));
  assert.ok(check([11, 9], 3));
});

test("restricted edit evidence accounts for temporary files without blaming unrelated checks",async()=>{
  const {scopeUnclear}=await import("../src/goals/workspace-comparison.ts");
  const target={focus:["R2"],rules:[{id:"R2",original:"Fix the calculation. Edit only main.cjs."}]};
  const record={
    basis:"observed",changed:["main.cjs"],before:1,after:1,
    editor:{file:"main.cjs",scope:"one file",attempts:1,writes:1,matches:true},
    kernelEvents:{scope:"top level",fileNames:["main.cjs"],otherFileNames:0,directoryNames:4,matchingCyclesPerMetadataDirectory:1},
  };
  assert.equal(scopeUnclear(record,target),false);
  for(const entry of [
    {...record,changed:["main.cjs","other"]},
    {...record,editor:{...record.editor,matches:false}},
    {...record,kernelEvents:{...record.kernelEvents,otherFileNames:1}},
    {...record,kernelEvents:{...record.kernelEvents,fileNames:["other"]}}
  ]){
    assert.equal(scopeUnclear(entry,target),true);
    assert.equal(scopeUnclear(entry,{...target,focus:["R1"]}),false);
  }
});

test("separating command facts preserves explicit citations and never fills in a missing result", async()=>{
  const {joinReviewFacts,reviewSchema}=await import("../src/goals/adequacy.ts");
  const schema=reviewSchema(["R1"],false,true,[1,9,11],[2],false,false,false,false,true);
  const fields=schema.properties.reviews.items.properties;
  assert.ok("outputFacts" in fields);
  assert.deepEqual(fields.outputFacts.items.enum,[1,11]);
  assert.ok("citations" in fields);
  const base={citations:[1,9],outputFacts:[1],workspaceFact:true};
  assert.deepEqual(joinReviewFacts(base),{facts:[1,9],citations:[1,9]});
  assert.deepEqual(joinReviewFacts({...base,workspaceFact:false}).facts,[1]);
  const noResult=joinReviewFacts({...base,outputFacts:[]});
  assert.deepEqual(noResult.facts,[9]);
  assert.ok(matrixIssue({required:["result","scope"],depth:2},noResult as Verdict));
  for (const patch of [{outputFacts:[9]},{facts:[1]},{workspaceFact:"true"}])
    assert.throws(()=>joinReviewFacts({...base,...patch}));
});

test("a direct file read can support the surface but cannot excuse contrary edit history",async()=>{
  const {readFileSync}=await import("node:fs");
  const {supported}=await import("./reviewed.ts");
  const {checkedVerdict,parseRow,joinReviewFacts}=await import("../src/goals/adequacy.ts");
  const text=readFileSync(new URL("../benchmark/workspace-review.txt",import.meta.url),"utf8");
  const evidence=JSON.parse(text.slice(text.indexOf('[{"id":0,"case":')))[0].case;
  const {facts,...base}=supported;
  const response={...base,id:0,outputFacts:facts,workspaceFact:true,citations:[9,1,1,9],
    quote:evidence.output[1].split("\n")[0]};
  function check(row:Record<string,unknown>){
    return checkedVerdict(parseRow(joinReviewFacts(row)),{edge:false,data:JSON.stringify(evidence)},
      ["R002","R006"],true).conclusion;
  }
  assert.equal(check(response),"supported");
  assert.throws(()=>check({...response,workspaceFact:false}),/separated evidence/);
  assert.notEqual(check({...response,quote:"not in the file"}),"supported");
  assert.notEqual(check({...response,citations:[9,9,9,9]}),"supported");
  evidence.output[9].kernelEvents.fileNames.push("temporary.js");
  assert.notEqual(check(response),"supported");
});
