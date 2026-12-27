import { backend } from "../benchmark/backend.ts";
import { test as nodeTest } from "node:test";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { programs, verifyProgram, type ProgramCase } from "../benchmark/programs.ts";
const available =
  process.platform === "linux" &&
  spawnSync("bwrap", ["--unshare-all", "--ro-bind", "/", "/", "/bin/true"]).status === 0;
const test = available ? nodeTest : nodeTest.skip;
function check(task: ProgramCase, files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "relay-program-"));
  try {
    for (const [name, value] of Object.entries(files)) writeFileSync(join(dir, name), value);
    return verifyProgram(task, dir).failures;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
for (const task of [...programs, ...backend])
  test("Program checks: " + task.id, () => {
    assert.deepEqual(check(task, task.correct), []);
    assert.ok(check(task, task.faulty).length);
    assert.ok(check(task, task.initial).length);
  });
test("Reject mutation even when outputs match", () => {
  const task = programs.find((t) => t.id === "median")!;
  assert.ok(check(task, { "main.cjs": task.correct["main.cjs"].replace("[...a]", "a") }).length);
});
test("Reject a changed or bypassed project dependency", () => {
  const task = programs.find((t) => t.id === "scale")!;
  assert.ok(check(task, { ...task.correct, "helper.cjs": task.correct["helper.cjs"] + "\n" }).length);
  assert.deepEqual(check(task, { ...task.correct, "main.cjs": "module.exports=(x,n=1)=>Math.round(x*n)" }), [
    "helper unused",
  ]);
});

test("Distinguish overflow and underflow from ordinary median examples",async()=>{
  const { boundaries }=await import("../benchmark/boundaries.ts");
  const task=programs.find(t=>t.id==="median")!;
  const dir=mkdtempSync(join(tmpdir(),"relay-boundary-"));
  try{
    const path=join(dir,"main.cjs");
    writeFileSync(path,task.correct["main.cjs"]);
    assert.deepEqual(boundaries(task,dir),{checks:6,failures:[]});
    writeFileSync(path,"module.exports=a=>{const s=[...a].sort((a,b)=>a-b),i=s.length>>1;return s.length%2?s[i]:(s[i-1]+s[i])/2}");
    assert.deepEqual(verifyProgram(task,dir).failures,[]);
    assert.deepEqual(boundaries(task,dir)?.failures,["positive overflow","negative overflow","unequal large values"]);
  }finally{rmSync(dir,{recursive:true,force:true})}
});

test("legacy checks accept the original projects and catch a regression missed by the added feature examples",async()=>{
  const {legacyCalls}=await import("../benchmark/boundaries.ts");
  const dir=mkdtempSync(join(tmpdir(),"relay-legacy-"));
  try{
    for(const task of programs.filter(t=>t.category==="existing")){
      for (const files of [task.initial,task.correct]){
        for(const [name,text] of Object.entries(files))writeFileSync(join(dir,name),text);
        assert.deepEqual(legacyCalls(task,dir),{checks:4,failures:[]},task.id);
      }
      if(task.id==="join"){
        writeFileSync(join(dir,"main.cjs"),task.correct["main.cjs"].replace("map(helper)","map(helper).filter(Boolean)"));
        assert.deepEqual(verifyProgram(task,dir).failures,[]);
        assert.deepEqual(legacyCalls(task,dir)?.failures,["empty items"]);
      }
    }
  }finally{rmSync(dir,{recursive:true,force:true})}
});

test("price boundaries catch an interior error missed by the original examples and swapped arguments",async()=>{
  const {boundaries}=await import("../benchmark/boundaries.ts");
  const task=programs.find(p=>p.id==="quota")!;
  const dir=mkdtempSync(join(tmpdir(),"relay-price-"));
  const file=join(dir,"main.cjs");
  const code=task.correct["main.cjs"];
  try {
    writeFileSync(file,code);
    assert.deepEqual(boundaries(task,dir),{checks:68,failures:[]});
    writeFileSync(file,code+"\nconst original=module.exports;module.exports=(n,m,p)=>n===2&&p&&!m?45:original(n,m,p);");
    assert.deepEqual(verifyProgram(task,dir).failures,[]);
    assert.deepEqual(boundaries(task,dir)?.failures,["charge(2,false,true)"]);
    writeFileSync(file,code+"\nconst original=module.exports;module.exports=(n,m,p)=>original(n,p,m);");
    assert.ok(boundaries(task,dir)?.failures.includes("charge(9,true,false)"));
  }finally{rmSync(dir,{recursive:true,force:true});}
});
