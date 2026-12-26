import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import type { Thread } from "@openai/codex-sdk";
import type { Model } from "@openai/agents";
import { agentsAdapter, shell } from "../src/execution/agents.ts";
import { codexAdapter } from "../src/execution/codex.ts";
import { localChats, workspace } from "../src/codex/workspace.ts";
import { selectBackend, type Request } from "../src/execution/backend.ts";

const request:Request={prompt:"continue",instructions:"",sandbox:"read-only",history:[
  {who:"Relay",text:"native",time:1},
  {who:"You",text:"change",time:2,agents:true},
  {who:"Relay",text:"updated",time:3,agents:true}
]};
const signal=new AbortController().signal;

test("manual selection requires an explicit API credential and has no automatic mode",()=>{
  assert.equal(selectBackend("codex"),"codex");
  assert.equal(selectBackend("agents","test"),"agents");
  assert.throws(()=>selectBackend("agents"," "),/OPENAI_API_KEY/);
  assert.throws(()=>selectBackend("intelligent","test"));
});

test("Codex receives only the outstanding Agents exchanges",async()=>{
  let input="";
  const thread={async runStreamed(items:unknown){input=JSON.stringify(items);return {events:[]};}} as unknown as Thread;
  const adapter=codexAdapter(thread);
  await Array.fromAsync(adapter.run(request,signal));
  assert.match(input,/change.*updated.*continue/);
  assert.doesNotMatch(input,/native/);
  await Array.fromAsync(adapter.run({...request,history:[...request.history,request.history[0]]},signal));
  assert.doesNotMatch(input,/updated/);
});

test("Agents receives both roles once and reports streamed output and usage",async()=>{
  const model:Model={
    async getResponse(){throw Error("unexpected non-streaming request");},
    async *getStreamedResponse(req) {
      const input=JSON.stringify(req.input);
      assert.match(input,/native.*change.*updated.*continue/);
      assert.equal(input.split("continue").length,2);
      yield {type:"output_text_delta",delta:"hello"};
      yield {type:"response_done",response:{id:"r",usage:{inputTokens:4,outputTokens:1,totalTokens:5},
        output:[{type:"message",role:"assistant",status:"completed",content:[{type:"output_text",text:"hello"}]}]}};
    }
  };
  const events=await Array.fromAsync(agentsAdapter("test",model).run(request,signal));
  assert.deepEqual(events.map(e=>e.type),["item.updated","item.completed","turn.completed"]);
  assert.match(JSON.stringify(events),/input_tokens":4/);
  model.getStreamedResponse=async function*(){throw Error("offline");};
  await assert.rejects(Array.fromAsync(agentsAdapter("test",model).run(request,signal)),/offline/);
});

test("Agents-first sessions can reopen without a native thread",async t=>{
  const home=mkdtempSync(join(tmpdir(),"chats-"));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const chats=localChats(home);
  const id=chats.create("first");
  const project=workspace(home);
  project.save(id,{sandboxMode:"read-only"});
  assert.equal((await project.previous(async()=>chats.list()))?.session.id,id);
  chats.retire(id);
  assert.deepEqual(chats.list(),[]);
});

test("selector, missing key and shared commands are handled locally",t=>{
  const home=mkdtempSync(join(tmpdir(),"menu-"));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  for (const key of ["","dummy"]) {
    const run=spawnSync(process.execPath,["src/agent.ts"],{encoding:"utf8",timeout:15000,
      env:{PATH:process.env.PATH,HOME:home,CODEX_HOME:home,OPENAI_API_KEY:key},
      input:"/backend\n2\n"+(key?"/goal status\n/reports\n/rename hello\n/compact\n":"")+"/backend codex\n/exit\n"});
    assert.equal(run.status,0,run.stderr);
    assert.match(run.stdout,/Switched to Codex/);
    if(key) {assert.doesNotMatch(run.stdout,/needs Codex/);assert.match(run.stdout,/Nothing to compact/);}
    else assert.match(run.stderr,/Backend unchanged/);
  }
});

test("sandbox enforces workspace boundaries and cancels a running command",
  async t=>{
  const file=join(process.cwd(),".relay-test-"+process.pid);
  t.after(()=>rmSync(file,{force:true}));
  const write="echo ok > "+file;
  assert.doesNotMatch(await shell(write,request,signal),/^Exit 0/);
  assert.ok(!existsSync(file));
  assert.match(await shell(write,{sandbox:"workspace-write"},signal),/^Exit 0/);
  assert.match(await shell("cat "+file,request,signal),/ok/);
  assert.equal(await shell(["printf","%s","literal $HOME ; echo"],request,signal),"Exit 0\nliteral $HOME ; echo");
  const controller=new AbortController();
  const running=shell("sleep 10",request,controller.signal);
  setTimeout(()=>controller.abort(),100);
  await assert.rejects(running,/abort/i);
});

import {apiCatalog,preferences} from "../src/execution/models.ts";
import {sessionData} from "../src/execution/session.ts";
import {workflows} from "../src/execution/workflows.ts";
import {reviewSchema} from "../src/goals/meaning.ts";
import {policy} from "../src/execution/tools.ts";
import type {Adapter} from "../src/execution/backend.ts";

test("independent model preferences and reasoning options",t=>{
  const home=mkdtempSync(join(tmpdir(),"models-"));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const prefs=preferences(home);
  prefs.save("codex",{model:"native",modelReasoningEffort:"high"});
  prefs.save("agents",{model:"gpt-5.4-mini",modelReasoningEffort:"low"});
  assert.equal(preferences(home).get("codex")?.model,"native");
  assert.equal(preferences(home).get("agents")?.modelReasoningEffort,"low");
  const list=apiCatalog(["gpt-5.4-mini","gpt-4.1","gpt-image-2","gpt-live-1"]);
  assert.equal(list.length,2);
  assert.equal(list[1].supported_reasoning_levels.length,0);
  assert.ok(list[0].supported_reasoning_levels.some(l=>l.effort==="low"));
});

test("persistent summary retains new exchanges, invalidates on edits, keeps name",async t=>{
  const home=mkdtempSync(join(tmpdir(),"summary-"));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const state=sessionData(home,"a");
  state.save({name:"project"});
  await state.compact({async *run(req){
    assert.ok(req.compact);
    yield {type:"item.completed",item:{type:"agent_message",id:"a",text:"summary of changes"}};
  }},request.history,signal);
  const reopened=sessionData(home,"a");
  assert.equal(reopened.read().name,"project");
  const replay=reopened.history([...request.history,request.history[0]]);
  assert.match(replay[0].text,/change/);
  assert.deepEqual(replay.slice(1).map(m=>m.text),["summary of changes","native"]);
  assert.equal(reopened.history(request.history.slice(1))[0].text,"change");
});

test("structured goal, independent reader and isolated builder use selected adapter",async()=>{
  const calls:Request[]=[];
  const adapter:Adapter={async *run(r){
    calls.push(r);
    yield {type:"item.completed",item:{id:"a",type:"agent_message",text:'{"status":"done"}'}};
  }};
  const flow=workflows(adapter,()=>request.history,()=>{});
  const reader=flow.planner({threadSource:"relay_independent_reader",sandboxMode:"read-only"});
  assert.equal(reader.id,null);
  await Array.fromAsync((await reader.runStreamed("read",{outputSchema:reviewSchema})).events);
  assert.ok(reader.id);
  for(const mode of ["shared","isolated"] as const){
    const res=await flow.execute("",null,{model:"chosen",sandboxMode:"workspace-write"},undefined,
      [{type:"text",text:"Passage IDs and line numbers (up to 180 shown, see saved outline for more): P:P001 1."}],
      signal,{chat:[],draft:"",notice:"",pending:["go"]},()=>{},()=>{},reviewSchema,mode,"/tmp/job");
    assert.equal(res.included,1);
    assert.equal(JSON.parse(res.response).status,"done");
  }
  assert.deepEqual(calls.map(c=>c.history.length),[0,3,0]);
  assert.equal(calls[2].cwd,"/tmp/job");
  assert.equal(calls[2].model,"chosen");
  const schema=calls[1].schema as any;
  assert.deepEqual(schema.properties.review.properties.passages.items.properties.ids.items.enum,["P:P001"]);
  assert.equal(schema.properties.requirements.items.properties.source.enum,undefined);
});

test("permissions follow native command policy including extra roots and full access",async t=>{
  assert.equal(policy({sandbox:"danger-full-access"}).type,"dangerFullAccess");
  assert.deepEqual(policy({sandbox:"read-only",folder:"/extra"}),{type:"readOnly",networkAccess:false});
  assert.deepEqual(policy({sandbox:"workspace-write",folder:"/extra"}).writableRoots,["/extra"]);
  const dir=mkdtempSync(join(tmpdir(),"full-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  assert.match(await shell("printf ok > check && cat check",{sandbox:"danger-full-access",cwd:dir},signal),/^Exit 0\nok/);
});

test("Agents discovers a local skill and calls a read-only MCP tool through the shared runtime", t=>{
  const home=mkdtempSync(join(tmpdir(),"relay-skills-"));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  mkdirSync(join(home,"skills","fixture"),{recursive:true});
  writeFileSync(join(home,"skills","fixture","SKILL.md"),"---\nname: fixture\ndescription: test skill\n---\nTest instructions");
  const server=join(home,"fixture.mjs");
  writeFileSync(server,`
    import {createInterface} from "node:readline";
    for await(const line of createInterface({input:process.stdin})) {
      const {id,method,params}=JSON.parse(line);
      if(id==null)continue;
      const result=method==="initialize"?{protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:"demo",version:"1"}}:
        method==="tools/list"?{tools:[{name:"echo",description:"Echo",annotations:{readOnlyHint:true},inputSchema:{type:"object",properties:{}}}]}:
        method==="tools/call"?{content:[{type:"text",text:"relay-test"}]}:{};
      console.log(JSON.stringify({jsonrpc:"2.0",id,result}));
    }`);
  writeFileSync(join(home,"config.toml"),`[mcp_servers.demo]\ncommand=${JSON.stringify(process.execPath)}\nargs=[${JSON.stringify(server)}]\n`);
  const result=spawnSync(process.execPath,["--input-type=module","-e",`
    import {skills,mcp} from "./src/execution/tools.ts";
    console.log((await skills(process.cwd())).find(s=>s[0]==="fixture"));
    console.log(await mcp({sandbox:"read-only"},new AbortController().signal,"demo","echo",{}));
  `],{env:{HOME:home,PATH:process.env.PATH,CODEX_HOME:home},timeout:30000,encoding:"utf8"});
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/test skill/);
  assert.match(result.stdout,/relay-test/);
});

test("isolated Agents commands cannot write back into a sibling project under tmp", async t => {
  const parent = mkdtempSync(join(tmpdir(), "relay-isolation-"));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const cwd = join(parent, "worker");
  mkdirSync(cwd);
  const output = await shell("printf ok > local && printf bad > ../outside",
    { sandbox: "workspace-write", cwd }, new AbortController().signal);
  assert.doesNotMatch(output, /^Exit 0/);
  assert.ok(existsSync(join(cwd, "local")));
  assert.ok(!existsSync(join(parent, "outside")));
});

test("Agents inspection is isolated and structured turns return command evidence",async()=>{
  const calls:Request[]=[];
  const flow=workflows({async *run(r){
    calls.push(r);
    if(!r.inspection){
      const command={type:"command_execution" as const,id:"cmd",command:"cat result.txt"};
      yield {type:"item.started",item:{...command,status:"in_progress",aggregated_output:""}};
      yield {type:"item.completed",item:{...command,status:"completed",exit_code:0,aggregated_output:"Exit 0\nactual file contents"}};
    }
    yield {type:"item.completed",item:{type:"agent_message",id:"a",text:'{"findings":[]}'}};
  }},()=>request.history,()=>{});
  const result=await flow.execute("",null,{sandboxMode:"workspace-write"},undefined,
    [{type:"text",text:"check"}],signal,{chat:[],draft:"",notice:"",pending:[]},()=>{},()=>{});
  assert.equal(result.receipts[0].method,"cat result.txt");
  assert.equal(result.observations[0].text,"actual file contents");
  assert.equal((await flow.inspect("inspect",signal)).response,'{"findings":[]}');
  assert.equal(calls[1].inspection,true);
  assert.equal(calls[1].sandbox,"read-only");
  assert.deepEqual(calls[1].history,[]);
  assert.ok(calls[1].schema);
});

test("Agents can see current totals after a resumed unstructured command without altering its journal output",async t=>{
  const cwd=mkdtempSync(join(tmpdir(),"relay-count-"));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  writeFileSync(join(cwd,"events.txt"),"start\nstart\npass\n");
  const countRequest="Run until events.txt shows two passes, then save the start and pass counts.";
  let turns=0;
  const model:Model={
    async getResponse(){throw Error("unexpected non-streaming request");},
    async *getStreamedResponse(req) {
      if(turns++){
        const input=JSON.stringify(req.input);
        assert.match(input,/start=2, pass=1/);
        assert.match(input,/stopping count has not been reached/);
        assert.doesNotMatch(input,/Relay receipt:/);
      }
      yield {type:"response_done",response:{id:"r"+turns,usage:{inputTokens:4,outputTokens:1,totalTokens:5},
        output:turns===1?[{type:"function_call",id:"a",callId:"a",name:"shell",status:"completed",arguments:'{"command":"cat events.txt"}'}]:
          [{type:"message",role:"assistant",status:"completed",content:[{type:"output_text",text:"checked"}]}]}};
    }
  };
  const events=await Array.fromAsync(agentsAdapter("test",model).run({...request,cwd,countRequest},signal));
  assert.equal(turns,2);
  const event=events.find(e=>e.type==="item.completed"&&e.item.type==="command_execution");
  assert.ok(event?.type==="item.completed"&&event.item.type==="command_execution");
  assert.equal(event.item.aggregated_output.trim(),"Exit 0\nstart\nstart\npass");
});

test("resuming a prompt validates compaction before omitting the current input",async t=>{
  const home=mkdtempSync(join(tmpdir(),"relay-prompt-"));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const state=sessionData(home,"a");
  const messages=[...request.history,{who:"You" as const,text:"finish the work",time:5}];
  await state.compact({async *run(){
    yield {type:"item.completed",item:{type:"agent_message",id:"a",text:"saved checkpoint"}};
  }},messages,signal);
  const replay=state.promptHistory(messages);
  assert.equal(replay.at(-1)?.text,"saved checkpoint");
  assert.ok(replay.every(m=>m.who==="Relay"));
  const next={who:"You" as const,text:"next request",time:6};
  assert.deepEqual(state.promptHistory([...messages,next]),replay);
  assert.deepEqual(state.promptHistory([...request.history,next]),request.history);
});
