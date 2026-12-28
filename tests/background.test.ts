import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, fork } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { workspace } from "../src/codex/workspace.ts";
import { checkpoints, describeWork, projectKey } from "../src/runtime/checkpoint.ts";

test("recovery keeps the last private checkpoint per folder", t => {
  const home = mkdtempSync(join(tmpdir(),"relay-"));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const store = checkpoints(home);
  assert.equal(store.read(),undefined);
  const work = {kind:"prompt",phase:"running",thread:null,request:"Demo",readOnly:true} as const;
  store.save(work);
  assert.match(describeWork(store.read()),/Interrupted/);
  assert.match(describeWork(store.read(),true),/Running/);
  assert.equal(checkpoints(home,home).read(),undefined);
  const file = join(home,"terminal-goals","stable-recovery",projectKey(home)+".json");
  assert.equal(statSync(file).mode & 0o777,0o600);
  store.save({...work,phase:"paused"});
  assert.match(describeWork(store.read()),/Paused/);
  store.clear();
  assert.equal(store.read(),undefined);
});

test("a running prompt survives disconnect and reconnect, then stops on request", {timeout:15000}, async t => {
  const home = mkdtempSync("/tmp/relay-"); // Keep the socket path short on macOS.
  workspace(home).save(null,{});
  const env = {...process.env,HOME:home,CODEX_HOME:home};
  const agent = resolve("src/agent.ts");
  const fixture = join(home,"mock.mjs");
  writeFileSync(fixture,`
    import {Codex} from "${import.meta.resolve("@openai/codex-sdk")}";
    Codex.prototype.startThread = () => ({
      id:null,
      async runStreamed(input,{signal}) {
        return {events:(async function*(){
          await new Promise(resolve=>signal.addEventListener("abort",resolve,{once:true}));
        })()};
      }
    });
  `);
  const child = fork(agent,["--relay-worker","Demo"],{
    env,execArgv:["--import",pathToFileURL(fixture).href],silent:true
  });
  t.after(()=>{
    if (child.exitCode === null) child.kill();
    rmSync(home,{recursive:true,force:true});
  });
  const control = (op:string)=>execFileSync(process.execPath,[agent,op],{env,encoding:"utf8",timeout:3000});
  await once(child,"message");
  async function attach() {
    const socket = createConnection(join(home,".relay","run",projectKey(home)+".sock"));
    socket.write(JSON.stringify({op:"attach",cols:100,rows:30})+"\n");
    const [frame] = await once(socket,"data");
    assert.match(frame.toString(),/^READY/);
    socket.resume();
    return socket;
  }
  const first = await attach();
  for (let i=0; i<100 && !checkpoints(home).read(); i++) await new Promise(resolve=>setTimeout(resolve,50));
  assert.match(control("status"),/Connected.*Running.*Demo/);
  const candidate = () => createConnection(join(home,".relay","run",projectKey(home)+".sock"));
  async function request(socket: ReturnType<typeof candidate>, takeover=false) {
    socket.write(JSON.stringify({op:"attach",confirm:true,takeover,cols:100,rows:30})+"\n");
    const [frame] = await once(socket,"data");
    return frame.toString().split("\n")[0];
  }
  const declined = candidate();
  assert.equal(await request(declined),"CONFIRM");
  declined.destroy();
  assert.ok(!first.destroyed);
  const pending = candidate(), next = candidate();
  assert.equal(await request(pending),"CONFIRM");
  assert.equal(await request(next),"CONFIRM");
  const replaced = once(first,"close");
  assert.equal(await request(next,true),"READY");
  await replaced;
  // An old confirmation cannot displace the newly connected terminal.
  assert.equal(await request(pending,true),"CONFIRM");
  pending.destroy();
  assert.match(control("status"),/Connected.*Running.*Demo/);
  next.destroy();
  assert.match(control("status"),/Detached.*Running/);
  assert.throws(()=>execFileSync(process.execPath,["scripts/check-idle.mjs"],{env,stdio:"pipe"}),/Close open Relay/);
  const second = await attach();
  const closed = once(second,"close");
  second.write(JSON.stringify({op:"keys",data:Buffer.from("\x04").toString("base64")})+"\n");
  await closed;
  assert.match(control("status"),/Detached.*Running/);
  const exited = once(child,"exit");
  assert.match(control("stop"),/Stop requested/);
  assert.equal((await exited)[0],0);
  assert.match(control("status"),/Paused.*Demo/);
});

test("two named agents run at once and stop independently", {timeout:25000}, async t=>{
  const home = mkdtempSync("/tmp/relay-");
  const fixture = join(home,"mock.mjs");
  writeFileSync(fixture,`
    import {Codex} from "${import.meta.resolve("@openai/codex-sdk")}";
    Codex.prototype.startThread = () => ({
      id:null,
      async runStreamed(input,{signal}) {
        this.id = "thread-"+input[0].text;
        return {events:(async function*(){
          yield {type:"thread.started"};
          await new Promise(resolve=>signal.addEventListener("abort",resolve,{once:true}));
        })()};
      }
    });
  `);
  const env = {...process.env,HOME:home,CODEX_HOME:home,NODE_OPTIONS:"--import="+pathToFileURL(fixture).href};
  const run = (...args:string[])=>execFileSync(process.execPath,[resolve("src/agent.ts"),...args],{env,encoding:"utf8",stdio:"pipe",timeout:3500});
  t.after(()=>{
    for (const name of ["docs","api"]) run("stop",name);
    rmSync(home,{recursive:true,force:true});
  });
  assert.throws(()=>run("start","../oops","Demo"),/agent name/);
  assert.throws(()=>run("start","docs","/goal"),/plain task/);
  assert.match(run("start","docs","Guide"),/Started docs/);
  assert.match(run("start","api","Routes"),/Started api/);
  assert.throws(()=>run("start","docs","Replace"),/already open/);
  const list = run("agents");
  assert.match(list,/docs .*Detached.*Running.*Guide/);
  assert.match(list,/api .*Detached.*Running.*Routes/);
  assert.match(run("status"),/No saved task/);
  const socket = createConnection(join(home,".relay","run",projectKey(home,process.cwd(),"docs")+".sock"));
  socket.setTimeout(3000,()=>socket.destroy(new Error("Missing agent header")));
  socket.write(JSON.stringify({op:"attach",cols:100,rows:30})+"\n");
  let screen = "";
  for await (const chunk of socket) {
    screen += chunk.toString();
    if (screen.includes("[docs]") && screen.includes("Workspace")) break;
  }
  assert.match(screen,/\[docs\]/);
  assert.match(screen,/Workspace/);
  assert.equal(checkpoints(home,process.cwd(),"api").read()?.thread,"thread-Routes");
  assert.equal(checkpoints(home,process.cwd(),"docs").read()?.thread,"thread-Guide");
  assert.match(run("stop","api"),/Stop requested/);
  for (let i=0;i<50 && checkpoints(home,process.cwd(),"api").read()?.phase!=="paused";i++)
    await new Promise(resolve=>setTimeout(resolve,50));
  assert.match(run("status","api"),/Paused.*Routes/);
  assert.match(run("status","docs"),/Running.*Guide/);
  assert.throws(()=>run("start","api","Overwrite"),/Unfinished work/);
  run("stop","docs");
  assert.match(run("status","docs"),/Paused.*Guide/);
});
