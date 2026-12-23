import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { workspace } from "../src/codex/workspace.ts";

test("remember sessions by canonical folder without restoring Full Access", async t => {
  const home = mkdtempSync(join(tmpdir(),"relay-workspaces-"));
  t.after(() => rmSync(home,{recursive:true,force:true}));
  const a = join(home,"a"), b = join(home,"b"), alias = join(home,"shortcut");
  mkdirSync(a); mkdirSync(b); symlinkSync(a,alias);
  const list = async () => [a,b].map((cwd,index)=>({
    cwd,id:String(index),name:null,preview:"demo",updatedAt:index,model:null,reasoningEffort:null,
  }));
  workspace(home,a).save("0",{sandboxMode:"danger-full-access",model:"model-a",modelReasoningEffort:"medium"});
  workspace(home,b).save("1",{sandboxMode:"read-only"});
  const previous = await workspace(home,alias).previous(list);
  assert.equal(previous?.session.id,"0");
  assert.equal(previous?.last?.model,"model-a");
  assert.equal(previous?.last?.effort,"medium");
  assert.equal(previous?.last?.readOnly,false);
  assert.equal((await workspace(home,b).previous(list))?.last?.readOnly,true);
  await assert.rejects(workspace(home,a).previous(async()=>[]),/unavailable/);
  workspace(home,b).save("0",{});
  await assert.rejects(workspace(home,b).previous(list),/unavailable/);
});

test("first launch selects only Relay records, and new stays empty across restarts",async t=>{
  const home = mkdtempSync(join(tmpdir(),"relay-legacy-"));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const list = async () => ["old","new","other"].map((id,updatedAt)=>({
    id,updatedAt,name:null,preview:"demo",model:null,reasoningEffort:null,
  }));
  const project = workspace(home,home);
  assert.equal(await project.previous(list),undefined);
  mkdirSync(join(home,"terminal-goals"));
  for (const id of ["old","new"]) writeFileSync(join(home,"terminal-goals",id+".messages.jsonl"),"");
  assert.equal((await project.previous(list))?.session.id,"new");
  project.save("old",{});
  assert.equal((await project.previous(list))?.session.id,"old");
  project.save(null,{});
  assert.equal(await workspace(home,home).previous(list),undefined);
});

test("agents keep separate histories even when the default agent opens last",async t=>{
  const home = mkdtempSync(join(tmpdir(),"relay-agents-"));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const docs = workspace(home,home,"docs");
  const api = workspace(home,home,"api");
  const original = workspace(home,home);
  const list = async()=>["first","second"].map((id,updatedAt)=>({
    id,updatedAt,name:null,preview:"demo",model:null,reasoningEffort:null,
  }));
  docs.save("first",{sandboxMode:"read-only"});
  writeFileSync(join(home,"terminal-goals","first.messages.jsonl"),"");
  assert.equal(await api.previous(list),undefined);
  assert.equal(await original.previous(list),undefined);
  api.save("second",{});
  assert.equal((await docs.previous(list))?.last?.readOnly,true);
  assert.equal((await api.previous(list))?.session.id,"second");
  docs.save(null,{});
  assert.equal(docs.owns("first"),true);
  assert.equal(api.owns("first"),false);
  assert.equal(original.owns("first"),false);
});
