import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {spawnSync} from "node:child_process";
import {checkpoints} from "../src/runtime/checkpoint.ts";
import {journal,readProgress} from "../src/runtime/journal.ts";

test("ordinary prompt resumes across restart without a confirmation and may repeat an interrupted test",t=>{
  const dir=mkdtempSync(join(tmpdir(),"relay-prompt-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const home=join(dir,"home"),store=checkpoints(home,dir);
  const old=journal(home,"original","agents",dir);
  old.turn(new AbortController().signal)({type:"command_execution",command:"npm test",id:"same",status:"in_progress",aggregated_output:""},false);
  old.finish("paused");
  store.save({kind:"prompt",phase:"paused",reportRun:"original",thread:null,request:"Fix failing tests",readOnly:true});
  const fixture=join(dir,"mock.mjs");
  writeFileSync(fixture,`
    import {Codex} from "${import.meta.resolve("@openai/codex-sdk")}";
    Codex.prototype.startThread = options=>({
      id:null,
      async runStreamed(input) {
        const text=input[0].text;
        if(options.sandboxMode!=="read-only"||!text.includes("Fix failing tests")||!text.includes("test command")||!text.includes("interrupted"))throw Error("Lost context or permissions");
        return {events:(async function*(){
          for(const id of ["same","retry"]){
            const item={type:"command_execution",id,command:"npm test",aggregated_output:""};
            yield {type:"item.started",item:{...item,status:"in_progress"}};
            yield {type:"item.completed",item:{...item,status:"completed",exit_code:0}};
          }
          yield {type:"item.completed",item:{id:"reply",type:"agent_message",text:"Both tests passed"}};
        })()};
      }
    });
  `);
  const result=spawnSync(process.execPath,["--import",pathToFileURL(fixture).href,resolve("src/agent.ts")],{
    cwd:dir,env:{PATH:process.env.PATH,HOME:home,CODEX_HOME:home},input:"/recover\n/exit\n",encoding:"utf8",timeout:10000
  });
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/Recovered from agents/);
  assert.match(result.stdout,/Both tests passed/);
  assert.equal(store.read()?.phase,"done");
  assert.equal(store.read()?.reportRun,"original");
  const p=readProgress(home,"original");
  assert.equal(p.completed,2);
  assert.equal(p.interrupted,1);
});

test("a completed side question preserves interrupted tasks through promotion and restart",t=>{
  const dir=mkdtempSync(join(tmpdir(),"relay-retain-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const store=checkpoints(dir,dir);
  const base={phase:"paused",thread:"local-1",request:"same request",readOnly:true} as const;
  const pair={...base,kind:"pair",goal:{objective:base.request,reportRun:"a",step:1,status:"paused",references:[]}} as const;
  const prompt={...base,kind:"prompt",reportRun:"b"} as const;
  const question={...prompt,reportRun:"c",phase:"running",readOnly:false} as const;
  store.save({...pair,goal:{...pair.goal,references:[]}});
  store.save(prompt);
  store.save(question);
  store.moveThread("local-1","native");
  store.save({...question,thread:"native",phase:"done"});
  const reopened=checkpoints(dir,dir);
  assert.equal(reopened.read()?.reportRun,"b");
  assert.equal(reopened.read()?.readOnly,true);
  assert.equal(reopened.read("local-1"),undefined);
  reopened.save({...prompt,thread:"native",phase:"done"});
  assert.equal(reopened.read()?.goal?.reportRun,"a");
  assert.equal(reopened.read()?.thread,"native");
  reopened.save({...prompt,thread:"another",reportRun:"d"});
  assert.equal(reopened.read("native")?.kind,"pair");
  reopened.clear("a");
  assert.equal(reopened.read("native"),undefined);
  assert.equal(reopened.read()?.reportRun,"d");
});

test("clearing a goal does not discard an interrupted prompt and old checkpoints upgrade without duplication",t=>{
  const dir=mkdtempSync(join(tmpdir(),"relay-legacy-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const store=checkpoints(dir,dir);
  const old={phase:"paused",thread:"same",request:"inspect",readOnly:false,kind:"prompt"} as const;
  store.save(old);
  store.save({...old,kind:"goal",goal:{objective:"task",references:[],reportRun:"goal",step:0,status:"paused"}});
  store.clear("goal");
  assert.equal(store.read()?.kind,"prompt");
  store.save({...old,reportRun:"upgraded",phase:"running"});
  store.save({...old,reportRun:"upgraded",phase:"done"});
  assert.equal(store.read()?.phase,"done");
});
