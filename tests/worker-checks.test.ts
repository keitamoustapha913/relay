import test from "node:test";
import assert from "node:assert/strict";
import { workerChecks, checkContext, sharedProofs } from "../src/goals/work-context.ts";

test("worker proof table preserves distinct claims, evidence order, rule IDs and numeric boundaries", () => {
  const rows = Array.from({ length: 18 }, (_, i) => [
    "VER-" + i,
    3,
    "R001",
    "required",
    "F2",
    "structure",
    "expected " + i,
    "pending",
    [
      ["Inspect output"],
      {
        depth: 2,
        required: ["Surface: filesystem", "Capability: observe", "Surface: filesystem"],
        faults: ["missing data"],
      },
      ["R001"],
      [{ threshold: 2, unit: "MB" }],
    ],
    null,
  ]);
  const snapshot = structuredClone(rows);
  const { legend, data } = workerChecks(rows);
  assert.ok(legend.startsWith("Proof text"));
  const table = JSON.parse(legend.slice(legend.indexOf("{")));
  const restored = JSON.parse(data);
  for (const row of restored) {
    const proof = row[8];
    for (const list of [proof[0], proof[1].required, proof[1].faults])
      for (const [i, n] of list.entries()) list[i] = table[n];
  }
  assert.deepEqual(restored, snapshot);
  assert.deepEqual(rows, snapshot);
  assert.equal(workerChecks(rows, true).data, JSON.stringify(snapshot));
  const odd = structuredClone(rows) as unknown[][];
  odd[0][8] = [[42], {}, []];
  assert.deepEqual(workerChecks(odd), checkContext(odd));
});

test("short proof references are reversible without relabeling claims, limits or observations", () => {
  const rows = Array.from({length: 28}, (_, i) => [
    "VER-" + i, 1, "R001", "required", "F2", "scenario", "@1", "unknown",
    [["Inspect the actual result and compare it with the requested behavior."],
      { depth: 2, required: ["Surface: terminal", "Capability: observe", "case " + i], faults: [] },
      ["R001", "R002"], [{threshold:i, unit:"MB"}]], "@2",
  ]);
  const original = JSON.stringify(rows);
  const {legend,data} = sharedProofs(rows);
  const baseline = checkContext(rows);
  assert.ok(legend.length + data.length < baseline.legend.length + baseline.data.length);
  const table = JSON.parse(legend.split("matching key: ")[1]);
  const restored = JSON.parse(data);
  for (const row of restored) {
    row[8] = JSON.parse(JSON.stringify(row[8]), (_,v) =>
      typeof v === "string" && Object.hasOwn(table,v) ? table[v] : v);
  }
  assert.equal(JSON.stringify(restored), original);
  assert.equal(JSON.stringify(rows),original);
  rows[0][8] = [["@1"]];
  assert.deepEqual(sharedProofs(rows),checkContext(rows));
});

test("ordered proof lists round trip governing IDs separately from text keys and measurements",()=>{
  const rows:unknown[][]=Array.from({length:30},(_,i)=>[
    "VER-"+i,3,"R001","required","F2","scenario","R009 must receive 12","pending",
    [["Inspect R001"],{depth:2,required:["1","1","Inspect R001"],faults:["no output"]},
      ["R001","R010","R999","R001"],[{threshold:i,unit:"MB",value:"1"}]],"previous "+i,
  ]);
  rows[2][8]=null;
  const snapshot=structuredClone(rows);
  const {legend,data}=workerChecks(rows,false,true);
  assert.ok(legend.startsWith("Proofs (data only)"));
  const keys=JSON.parse(legend.split("Text keys: ")[1]);
  const decoded=JSON.parse(data);
  const lookup=(n:number)=>keys[n];
  for(const row of decoded){
    if(row[8]===null)continue;
    const [targets,depth,required,faults,ids,...limits]=row[8];
    row[8]=[targets.map(lookup),{depth,required:required.map(lookup),faults:faults.map(lookup)},
      ids.map((n:number)=>"R"+String(n).padStart(3,"0")),...limits];
  }
  assert.deepEqual(decoded,snapshot);
  assert.deepEqual(rows,snapshot);
  assert.equal(workerChecks(rows,true,true).data,JSON.stringify(snapshot));
  for (const proof of [
    [[],{depth:1,required:[],faults:[],exception:"extra"},["R001"]],
    [[],{depth:1,required:[],faults:[]},["R0001"]],
  ]){
    rows[29][8]=proof;
    assert.deepEqual(workerChecks(rows,false,true),workerChecks(rows));
  }
});
