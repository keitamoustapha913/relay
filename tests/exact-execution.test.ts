import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, symlinkSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createExact} from "../src/goals/exact-execution.ts";
import {commandResult} from "../src/goals/evidence.ts";
import {resolve} from "../src/goals/receipts.ts";
import {localExecutionAudit} from "../benchmark/saved-audit.ts";

test("the sandboxed writer creates only a new file and returns an independent read-only receipt",
  {skip: process.platform!=="linux"}, async t=>{
  const dir=mkdtempSync(join(tmpdir(),"relay-exact-worker-"));
  const home=process.cwd();
  process.chdir(dir);
  t.after(()=>{process.chdir(home);rmSync(dir,{recursive:true,force:true});});
  const signal=new AbortController().signal;
  const path="report.txt", value="A note: $(touch injected) 'quoted' 🦊\r\n";
  for(const unsafe of ["../report.txt","folder/report.txt",".env","a;ls","-n","x token"])
    assert.equal(await createExact(unsafe,value,signal),undefined);
  await assert.rejects(createExact(path,value,AbortSignal.abort()),/abort/i);
  assert.deepEqual(readdirSync("."),[]);
  symlinkSync("absent",path);
  assert.equal(await createExact(path,value,signal),undefined);
  assert.deepEqual(readdirSync("."),[path]);
  rmSync(path);
  const proof=await createExact(path,value,signal);
  assert.ok(proof);
  assert.equal(resolve("@E1",[proof]),proof);
  assert.equal(commandResult(proof)?.access,"read-only");
  assert.equal(commandResult(proof)?.output,value);
  assert.equal(commandResult(proof)?.exit,0);
  assert.deepEqual(readdirSync("."),[path]);
  assert.equal(readFileSync(path,"utf8"),value);
  assert.equal(await createExact(path,"replacement",signal),undefined);
  assert.equal(readFileSync(path,"utf8"),value);
  rmSync(path);
  writeFileSync("existing","keep");
  assert.equal(await createExact(path,value,signal),undefined);
  assert.deepEqual(readdirSync("."),["existing"]);
  assert.equal(localExecutionAudit(dir,'File existing must contain exactly "keep".',0,Date.now(),1),false);
});

test("batch creation checks every name before writing and keeps receipts distinct for identical bytes",
  {skip: process.platform!=="linux"}, async t=>{
  const {createFiles}=await import("../src/goals/exact-execution.ts");
  const dir=mkdtempSync(join(tmpdir(),"relay-multiple-"));
  const home=process.cwd();
  process.chdir(dir);
  t.after(()=>{process.chdir(home);rmSync(dir,{recursive:true,force:true});});
  const signal=new AbortController().signal;
  const first={path:"a.txt",value:"same\n"};
  for(const path of ["A.txt","nested/a.txt",".env","../bad","bad;ls"])
    assert.equal(await createFiles([first,{path,value:"other"}],signal),undefined);
  assert.deepEqual(readdirSync("."),[]);
  const files=[first,{path:"b.txt",value:first.value},{path:"c.txt",value:"λ\r\n"}];
  const receipts=await createFiles(files,signal);
  assert.ok(receipts);
  assert.equal(receipts.length,files.length);
  for (const [i,f] of files.entries()){
    const receipt=resolve("@E"+(i+1),receipts);
    assert.ok(receipt);
    assert.equal(commandResult(receipt)?.method,"cat "+f.path);
    assert.equal(commandResult(receipt)?.output,f.value);
    assert.equal(commandResult(receipt)?.access,"read-only");
    assert.equal(readFileSync(f.path,"utf8"),f.value);
  }
  assert.equal(await createFiles([{path:"new.txt",value:"new"},first],signal),undefined);
  assert.deepEqual(readdirSync(".").sort(),files.map(f=>f.path));
});

test("readback commands keep separate results and stop before the next command on cancellation",
  {skip: process.platform!=="linux"}, async t=>{
  const {readCommands}=await import("../src/execution/tools.ts");
  const dir=mkdtempSync(join(tmpdir(),"relay-readback-"));
  const home=process.cwd();
  process.chdir(dir);
  t.after(()=>{process.chdir(home);rmSync(dir,{recursive:true,force:true});});
  const controller=new AbortController();
  const results=readCommands([["printf","%s","first"],["touch","forbidden"],["printf","%s","third"],["sleep","10"]],controller.signal);
  assert.equal((await results.next()).value,"Exit 0\nfirst");
  assert.doesNotMatch(String((await results.next()).value),/^Exit 0/);
  assert.deepEqual(readdirSync("."),[]);
  assert.equal((await results.next()).value,"Exit 0\nthird");
  controller.abort();
  await assert.rejects(results.next(),/abort/i);
});
