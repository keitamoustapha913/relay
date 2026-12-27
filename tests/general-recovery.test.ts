import test from "node:test";
import assert from "node:assert/strict";
import {utimesSync,mkdtempSync,mkdirSync,rmSync,writeFileSync,readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {journal,observations,reviewHistory,type Scope} from "../src/runtime/journal.ts";
import {goalContext,promptContext} from "../src/execution/essentials.ts";
import {sessionData} from "../src/execution/session.ts";
import type {Adapter,Backend} from "../src/execution/backend.ts";
import type {Goal} from "../src/goals/goal.ts";

function setup(t:{after:(f:()=>void)=>void}){
  const home=mkdtempSync(join(tmpdir(),"relay-general-"));
  const root=join(home,"work");
  mkdirSync(root);
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  return {home,root};
}
const signal=new AbortController().signal;
const item={type:"command_execution" as const,id:"reuse",command:"npm test",status:"in_progress" as const,aggregated_output:""};
const summary:Adapter={async *run(){
  yield {type:"item.completed",item:{type:"agent_message",id:"answer",text:"Retain original requirements."}};
}};
const workflows:Scope["workflow"][]=["prompt","lean","pair","goal","autonomous","autonomous-pair","autonomous-lean","adaptive"];
for(const workflow of workflows)for(const first of ["agents","codex"] as Backend[]){
  test(workflow+" journal and summary round trip starting on "+first,async t=>{
    const {home,root}=setup(t);
    const session=sessionData(home,"test");
    const goal:Goal={objective:"Export a CSV",reportRun:"run",step:0,references:[],status:"paused"};
    const messages=[{who:"You" as const,text:"Export a CSV",time:1}];
    const command={...item,command:"python export.py"};
    const scope={workflow};
    const backends:Backend[]=[first,first==="agents"?"codex":"agents",first];
    for(const [i,backend] of backends.entries()){
      const log=journal(home,"run",backend,root);
      if(i)assert.match(log.context,/report.csv/);
      const capture=log.turn(signal,"",root,scope);
      capture(command,false);
      writeFileSync(join(root,"report.csv"),"confidential contents "+i);
      capture.close();
      assert.equal(log.progress.recent.at(-1)?.changes?.[0].file,"report.csv");
      assert.equal(log.progress.recent.at(-1)?.observation,"corroborated");
      if(backend==="agents")for(let j=0;j<2;j++){
        const send=log.turn(signal,"",root,scope);
        send(item,false);
        send({...item,aggregated_output:"x".repeat(52000),exit_code:0,status:"completed"},true);
        const context=workflow==="prompt"?promptContext("run",log.progress):goalContext(goal,log.progress);
        await session.autoCompact(summary,messages,signal,context);
        const saved=session.read().summary!.evidence!;
        assert.match(saved,/npm test/);
        assert.match(saved,/report.csv/);
        assert.doesNotMatch(saved,/confidential contents|x{100}/);
      }
      log.finish("paused");
    }
    const p=journal(home,"run",first,root).progress;
    assert.equal(p.interrupted,3);
    assert.equal(new Set(p.recent.map(a=>a.id)).size,p.recent.length);
    assert.deepEqual(p.interruptions?.map(a=>a.backend),backends);
    assert.ok(session.read().compactions!.length>=2);
    assert.equal(p.completed,session.read().compactions!.length);
    assert.match(JSON.stringify(reviewHistory(p)),/npm test/);
  });
}

test("parallel private drafts stay scoped across a switch and only publication updates parent files",t=>{
  const {home,root}=setup(t);
  const a=journal(home,"run","codex",root);
  const workers=[1,2].map(n=>{
    const dir=join(home,"worker"+n);
    mkdirSync(dir);
    const send=a.turn(signal,"",dir,{workflow:"adaptive",role:"builder",assignment:[n]});
    send(item,false);
    writeFileSync(join(dir,"draft"+n+".ts"),"sample");
    return send;
  });
  for(const w of workers)w.close();
  a.finish("paused");
  const b=journal(home,"run","agents",root);
  assert.equal(b.progress.files.length,0);
  assert.doesNotMatch(b.context,/draft[12].ts/);
  for(const n of [1,2]){
    assert.match(b.contextFor([n]),new RegExp("draft"+n+".ts"));
    assert.doesNotMatch(b.contextFor([n]),new RegExp("draft"+(3-n)+".ts"));
  }
  writeFileSync(join(root,"published.ts"),"sample");
  b.reconcile();
  assert.equal(b.progress.files[0].file,"published.ts");
});

test("shared concurrent edits are unattributed and MCP arguments never reach recovery",t=>{
  const {home,root}=setup(t);
  const a=journal(home,"run","agents",root);
  const first=a.turn(signal),second=a.turn(signal);
  first(item,false);
  const tool={type:"mcp_tool_call" as const,id:"reuse",server:"server",tool:"query",arguments:{secret:"private-value"},status:"in_progress" as const};
  second(tool,false);
  writeFileSync(join(root,"out.csv"),"private-value");
  second({...tool,status:"completed"},true);
  first.close();
  assert.ok(a.progress.recent.every(x=>x.overlap && !x.changes));
  assert.equal(observations(a.progress).files?.[0].file,"out.csv");
  const raw=readFileSync(join(home,"terminal-goals/progress/run.actions.jsonl"),"utf8");
  assert.doesNotMatch(raw,/private-value/);
  assert.match(a.context,/query/);
});

test("test outcomes survive noisy inspections and remain separate from verification",t=>{
  const {home,root}=setup(t);
  const a=journal(home,"run","codex",root);
  for(const exit of [1,0,0]){
    const send=a.turn(signal);
    send(item,false);
    send({...item,status:exit?"failed":"completed",exit_code:exit},true);
  }
  for(let i=0;i<14;i++)a.turn(signal)({...item,command:"ls",status:"completed",exit_code:0},true);
  a.finish("paused");
  const b=journal(home,"run","agents",root);
  const tests=reviewHistory(b.progress).filter(x=>x.tool==="npm test");
  assert.deepEqual(tests.map(t=>t.exit),[1,0,0]);
  assert.match(b.context,/npm test/);
});

test("both builders and solo executors bind reported results to every approved step",async()=>{
  const {planSchemaForWork}=await import("../src/goals/autonomous.ts");
  const {builderSchema}=await import("../src/pair/pair.ts");
  for(const schema of [planSchemaForWork(4),builderSchema(true,4)]){
    for(const field of ["actions","evidence"]){
      const shape=(schema.properties as Record<string,{minItems?:number;maxItems?:number}>)[field];
      assert.equal(shape.minItems,4);
      assert.equal(shape.maxItems,4);
    }
  }
  assert.ok(!("actions" in builderSchema(false).properties));
});

test("exact test evidence distinguishes a literal run from flags and shell chains",t=>{
  const {home,root}=setup(t);
  const a=journal(home,"run","codex",root);
  for(const command of ["npm test","/bin/bash -lc 'npm test'","npm test --watch","npm test; true","npm test && echo ok"]){
    a.turn(signal)({...item,command,status:"completed",exit_code:0},true);
  }
  a.finish("paused");
  const history=reviewHistory(journal(home,"run","agents",root).progress);
  assert.deepEqual(history.map(a=>!!a.exact),[true,true,false,false,false]);
});

test("a planner can finish only after the builder has returned results",async()=>{
  const {plannerSchema}=await import("../src/pair/pair.ts");
  for (const ready of [true,false]){
    const schema=plannerSchema({ready} as Parameters<typeof plannerSchema>[0],true);
    assert.equal(schema.properties.decision.enum.includes("finish"),ready);
  }
});

test("small event logs count every occurrence without inferring the meaning of labels",async()=>{
  const {lineCounts}=await import("../src/goals/evidence.ts");
  assert.deepEqual(lineCounts("start\nstart\nstart\npass\nstart\npass\n"),{start:4,pass:2});
  assert.deepEqual(lineCounts("Queued\r\nQueued\r\nAccepted\r\n"),{Queued:2,Accepted:1});
  assert.equal(lineCounts("one\ntwo\n"),undefined);
  assert.equal(lineCounts("event\nevent\npassword=hidden\n"),undefined);
});

test("foreground inspections cannot evict recent exact command observations",t=>{
  const {home,root}=setup(t);
  const a=journal(home,"run","agents",root);
  for (const argv of [["npm","test"],["npm","test"],...Array.from({length:25},()=>["cat","status.txt"])]){
    const command={...item,command:"foreground",argv};
    const send=a.turn(signal);
    send(command,false);
    send({...command,status:"completed",exit_code:0},true);
  }
  a.finish("paused");
  const calls=reviewHistory(journal(home,"run","codex",root).progress).filter(a=>a.exact);
  assert.deepEqual(calls.map(c=>c.tool),["npm test","npm test"]);
  assert.ok(calls.every(c=>c.startedAt && c.endedAt));
});

test("observed counts follow interrupted and repeated commands across a backend switch",t=>{
  const {home,root}=setup(t);
  const request="Count begin and ok in events.txt";
  for(const [i,rows] of ["begin","begin\nbegin\nok","begin\nbegin\nok\nbegin\nok"].entries()){
    const log=journal(home,"counts",i===1?"codex":"agents",root);
    const send=log.turn(signal,request,root);
    send(item,false);
    writeFileSync(join(root,"events.txt"),rows+"\n");
    if(i)send({...item,status:"completed",exit_code:0},true);
    send.close();
    log.finish("paused");
  }
  const history=reviewHistory(journal(home,"counts","agents",root).progress);
  assert.deepEqual(history.map(a=>[a.state,a.transitions?.[0]]),[
    ["interrupted",{file:"events.txt",before:{},after:{begin:1}}],
    ["completed",{file:"events.txt",before:{begin:1},after:{begin:2,ok:1}}],
    ["completed",{file:"events.txt",before:{begin:2,ok:1},after:{begin:3,ok:2}}],
  ]);
});

test("omit unrelated, sensitive, unknown and overlapping label data",t=>{
  const {home,root}=setup(t);
  const log=journal(home,"privacy","agents",root);
  const send=log.turn(signal,"Count ok in summary.txt secret.txt large.txt");
  send(item,false);
  for(const [file,text] of Object.entries({"summary.txt":"unrequested\nok","secret.txt":"ok","large.txt":"ok\n".repeat(900),"other.txt":"ok"}))
    writeFileSync(join(root,file),text);
  send({...item,status:"completed",exit_code:0},true);
  const pair=log.turn(signal,"Count ok in summary.txt");
  pair(item,false);
  pair({...item,id:"other"},false);
  writeFileSync(join(root,"summary.txt"),"ok\nok");
  pair.close();
  assert.ok(reviewHistory(log.progress).every(x=>!x.transitions));
  assert.doesNotMatch(log.context,/unrequested/);
});

test("factual reconciliation preserves approvals, holds and open checks",async()=>{
  const {reconcileCounts}=await import("../src/goals/execution.ts");
  const finding={problem:"Counts disagree for events.txt",steps:[1]};
  const run={history:[],finding};
  const goal={autonomous:{execution:run,approved:"original",evidence:["unchecked"]}} as unknown as Goal;
  const counts=new Map([["events.txt",{ok:2}]]);
  assert.equal(reconcileCounts(goal,counts,"other.txt"),false);
  goal.pending=["change the goal"];
  assert.equal(reconcileCounts(goal,counts,"events.txt"),false);
  goal.pending=[];
  goal.autonomous!.execution!.hold={allowed:[],requirements:[],question:"Which?",affected:[1]};
  assert.equal(reconcileCounts(goal,counts,"events.txt"),false);
  delete goal.autonomous!.execution!.hold;
  assert.equal(reconcileCounts(goal,counts,"events.txt"),true);
  assert.equal(run.finding,undefined);
  assert.equal(goal.autonomous!.approved,"original");
  assert.deepEqual(goal.autonomous!.evidence,["unchecked"]);
  assert.match(goal.autonomous!.recovery!,/"ok":2/);
});

test("literal thresholds give recovery hints without certifying a command",async()=>{
  const {countHint}=await import("../src/goals/evidence.ts");
  const rows=new Map([["events.txt",{queued:4,success:2}]]);
  assert.match(countHint("Run until events.txt shows two successes, then save counts.",rows),/already reached/);
  assert.match(countHint("Run until events.txt contains 3 successes.",rows),/not been reached/);
  assert.equal(countHint("Run until events.txt shows two successes and errors stop.",rows),"");
  assert.equal(countHint("Run until other.txt shows two successes.",rows),"");
});

test("incorrect saved totals cannot pass a line-count request even if a reviewer agrees",async()=>{
  const {countMismatch}=await import("../src/goals/evidence.ts");
  const request="Count in events.txt then save the queued and sent counts in totals.txt.";
  const files=new Map([["events.txt","queued\nqueued\nsent\n"],["totals.txt","1 1"]]);
  const check=()=>countMismatch(request,{files,stamps:new Map(),limited:false});
  assert.match(check()!.reason,/queued=2, sent=1/);
  files.set("totals.txt","sent=1\nqueued=2");
  assert.equal(check(),undefined);
  files.set("totals.txt","2 1");
  assert.equal(check(),undefined);
  files.set("totals.txt","sent: 2\nqueued: 1");
  assert.ok(check());
  files.set("totals.txt","This custom format needs review.");
  assert.equal(check(),undefined);
});

test("literal output redirection preserves command identity and exit state across a switch",t=>{
  const {home,root}=setup(t);
  const a=journal(home,"redirect","codex",root);
  for(const command of ["npm test > /dev/null","/bin/bash -lc 'npm test >>logs.txt 2>&1'",
      "npm test>/dev/null","npm test 1>out.txt 2>err.txt","pytest 2>&1"]){
    const send=a.turn(signal);
    send({...item,command},false);
    send({...item,command,status:"completed",exit_code:0},true);
  }
  a.turn(signal)({...item,command:"npm test > /dev/null",status:"failed",exit_code:1},true);
  a.turn(signal)({...item,command:"npm test > /dev/null"},false);
  a.finish("paused");
  const history=reviewHistory(journal(home,"redirect","agents",root).progress);
  assert.deepEqual(history.filter(x=>x.exact && x.state==="completed" && x.exit===0).map(x=>x.tool),
    ["npm test","npm test","npm test","npm test","pytest"]);
  assert.deepEqual(history.slice(-2).map(x=>x.state),["failed","interrupted"]);
  assert.doesNotMatch(JSON.stringify(history),/logs\.txt|out\.txt|err\.txt/);
});

test("shell syntax and argv arguments cannot masquerade as literal output redirects",t=>{
  const {home,root}=setup(t);
  const a=journal(home,"redirect","agents",root);
  for(const command of ["npm test | tail >out","npm test >out || true","npm test >out && true",
      "npm test >out; true","npm test >out &","npm test >out\ntrue","npm test --watch >out",
      "npm test <in >out","npm test >$(echo out)","npm test >$file","npm test > >(cat)",
      "npm test2>out","npm test 2>&10","npm test >out argument","npm test >out 2>&1 | cat"]){
    a.turn(signal)({...item,command,status:"completed",exit_code:0},true);
    assert.ok(!a.progress.recent.at(-1)?.exactCommand,command);
  }
  const direct={...item,command:"npm test >out",argv:["npm","test",">out"],status:"completed" as const,exit_code:0};
  a.turn(signal)(direct,true);
  assert.ok(!a.progress.exactRuns?.length);
});

for(const scenario of ["late","early and later","late native timestamp","unexpected command","stale","overlap","ambiguous","missing timestamp"]){
  test("Codex count evidence with "+scenario+" notification",t=>{
    const {home,root}=setup(t);
    const file=join(root,"events.txt");
    writeFileSync(file,"begin\n");
    const log=journal(home,"late","codex",root);
    const send=log.turn(signal,"Run npm test until events.txt shows two ok. Count begin and ok.",root);
    const now=Date.now();
    const launch={...item,command:scenario==="unexpected command"?"git status":"npm test",startedAtMs:scenario==="missing timestamp"?undefined:now-50};
    writeFileSync(file,"begin\nbegin\n");
    const modified=(now-(scenario==="stale"?1000:scenario==="late native timestamp" || scenario==="unexpected command"?76:10))/1000;
    utimesSync(file,modified,modified);
    if(scenario==="ambiguous")writeFileSync(join(root,"other.txt"),"unrelated");
    send(launch,false);
    if(scenario==="overlap")send({...item,id:"second"},false);
    if(scenario==="early and later")writeFileSync(file,"begin\nbegin\nok\n");
    send.close();
    log.finish("paused");
    const [action]=reviewHistory(journal(home,"late","agents",root).progress);
    assert.ok(log.progress.files.some(c=>c.file==="events.txt"));
    if(scenario==="late" || scenario==="late native timestamp" || scenario==="early and later"){
      assert.equal(action.outcome,"corroborated");
      assert.deepEqual(action.transitions,[{file:"events.txt",before:{begin:1},
        after:scenario==="early and later"?{begin:2,ok:1}:{begin:2}}]);
    }else{
      assert.equal(action.outcome,"unknown");
      assert.equal(action.changes,undefined);
    }
  });
}

test("reaching a count never assigns a later deliverable",async()=>{
  const {countHint}=await import("../src/goals/evidence.ts");
  const hint=countHint("Run until events.txt shows two successes, then save the queued and success counts in totals.txt.",
    new Map([["events.txt",{queued:4,success:2}]]));
  assert.match(hint,/queued=4, success=2/);
  assert.match(hint,/current assignment/);
  assert.doesNotMatch(hint,/correct remaining deliverables|Compare each saved/);
});

test("pair handoff checks current files before proposing reuse",async()=>{
  const {pairEvidence}=await import("../src/goals/evidence.ts");
  const request="Count in events.txt then save the queued and sent counts in totals.txt.";
  const files=new Map([["events.txt","queued\nqueued\nsent\n"],["totals.txt","2 1"]]);
  const project={files,stamps:new Map(),limited:false};
  const check=()=>pairEvidence(request,project,["old.txt","totals.txt"]);
  assert.match(check(),/totals.txt.*matches/);
  assert.doesNotMatch(check(),/old.txt/);
  files.set("totals.txt","1 1");
  assert.doesNotMatch(check(),/matches/);
  files.set("totals.txt","unknown format");
  assert.doesNotMatch(check(),/matches/);
  files.delete("totals.txt");
  assert.equal(check(),"");
});

test("an explicitly named stopping label can have zero occurrences after interruption", async()=>{
  const {countHint}=await import("../src/goals/evidence.ts");
  const rows=new Map([["events.txt",{queued:2}]]);
  const task="Run until events.txt shows two successes, then save the queued and success counts in totals.txt.";
  assert.match(countHint(task,rows),/queued=2, success=0.*0 of 2.*not been reached/);
  assert.equal(countHint(task.replace("and success","and error"),rows),"");
  assert.equal(countHint(task.replace("two successes","two successes and no errors"),rows),"");
  assert.equal(countHint(task,new Map([["events.txt",{other:2}]])),"");
});

test("Codex exec envelope does not compete with its nested interrupted command",t=>{
  const {home,root}=setup(t);
  const log=journal(home,"nested","codex",root);
  const capture=log.turn(signal,"Run npm test until events.txt shows two passes",root,{workflow:"prompt"});
  capture({type:"tool_call",id:"wrapper",tool:"exec"},false);
  capture(item,false);
  writeFileSync(join(root,"events.txt"),"start\n");
  capture.close();
  const run=log.progress.recent.find(a=>a.label==="npm test");
  assert.equal(run?.state,"interrupted");
  assert.equal(run?.changes?.[0].file,"events.txt");
});

test("incomplete generated strategies enter the review repair path",async()=>{
  const {strategy}=await import("../src/goals/contracts.ts");
  const {ReviewValidationError}=await import("../src/goals/review-error.ts");
  assert.throws(()=>strategy({} as never),ReviewValidationError);
});

test("review sees published worker intervals without inventing tool exits",t=>{
  const {home,root}=setup(t);
  const log=journal(home,"published","agents",root);
  const [worker]=reviewHistory(log.progress,[[{copy:"private",steps:[1],started:10,finished:20,published:["x.js"]}]]);
  assert.equal(worker.strategy,"parallel");
  assert.equal(worker.startedAt,10);
  assert.equal(worker.endedAt,20);
  assert.equal(worker.exit,undefined);
  assert.equal(worker.exact,undefined);
  assert.deepEqual(reviewHistory(log.progress),[]);
});

test("pair review flags a baseline substituted for a whole-file total",async t=>{
  const {root}=setup(t);
  const {countHint,pairEvidence,snapshot,fileCounts}=await import("../src/goals/evidence.ts");
  const task="Run until events.txt shows two successes, then save the queued and success counts in totals.txt.";
  writeFileSync(join(root,"events.txt"),"queued\nqueued\nqueued\nsuccess\nqueued\nsuccess\n");
  writeFileSync(join(root,"totals.txt"),"2\n2\n");
  assert.match(countHint(task,fileCounts(root,task)),/count\(lines equal to "queued"\)/);
  assert.match(pairEvidence(task,snapshot(root),["totals.txt"]),/Expected queued=4, success=2/);
});

test("private command timing stays scoped to the published worker and time interval",t=>{
  const {home,root}=setup(t);
  const copy=join(home,"copy");
  mkdirSync(copy);
  const log=journal(home,"work","codex",root);
  const started=Date.now();
  const turn=log.turn(signal,"Verify with node test-x.js",copy,{assignment:[1],strategy:"parallel"});
  const command={...item,command:"/bin/bash -lc 'node test-x.js'"};
  turn(command,false);
  turn({...command,status:"completed",exit_code:0},true);
  turn.close();
  const worker={copy:"worker",steps:[1],started,finished:Date.now(),published:["x.js"]};
  const rows=reviewHistory(log.progress,[[worker,{...worker,steps:[2]},{...worker,finished:started-1}]]);
  assert.deepEqual(rows.flatMap(r=>r.commands??[]).map(c=>[c.tool,c.exact,c.exit]),[["node test-x.js",true,0]]);
});

test("a shell edit cannot turn an interrupted test into a successful test",async t=>{
  const {interruptedTestGap}=await import("../src/runtime/journal.ts");
  const {home,root}=setup(t);
  const task="Run npm test until events.txt shows two successes, then save the queued and success counts in totals.txt.";
  const log=journal(home,"attempt","agents",root);
  const turn=log.turn(signal,task);
  turn(item,false);
  writeFileSync(join(root,"events.txt"),"queued\n");
  turn.close();
  const next=journal(home,"attempt","codex",root);
  const capture=next.turn(signal,task);
  const edit={...item,id:"edit",command:"printf success >> events.txt"};
  capture(edit,false);
  writeFileSync(join(root,"events.txt"),"queued\nsuccess\nsuccess\n");
  capture({...edit,exit_code:0,status:"completed"},true);
  assert.match(interruptedTestGap(task,next.progress)??"",/no successful npm test/i);
  assert.equal(interruptedTestGap("Read events.txt",next.progress),undefined);
  capture(item,false);
  capture({...item,exit_code:0,status:"completed"},true);
  assert.equal(interruptedTestGap(task,next.progress),undefined);
});

test("timed isolated checks retain the requested invocation and measured duration only for direct launches",t=>{
  const {home,root}=setup(t);
  const copy=join(home,"copy");
  mkdirSync(copy);
  const log=journal(home,"timed","codex",root);
  const turn=log.turn(signal,"Verify with node test-x.js.",copy,{assignment:[1],strategy:"parallel"});
  for(const [id,command] of ["time -p node test-x.js","TIMEFORMAT='Elapsed %3R seconds'\ntime node test-x.js","/usr/bin/time -f '%e' node test-x.js","time node test-x.js; true","time node test-x.js --skip","echo node test-x.js"].entries()){
    const start={...item,id:String(id),command};
    turn(start,false);
    const done={...start,status:"completed" as const,exit_code:0,durationMs:11920,aggregated_output:"PASS\nreal 12.04\nuser 0.02\nsys 0.00\n"};
    turn(done,true);
  }
  turn.close();
  assert.deepEqual(turn.checks.map(c=>[c.tool,c.elapsedMs,c.wallMs]),[["node test-x.js",11920,12040],["node test-x.js",11920,undefined],["node test-x.js",11920,undefined]]);
});

test("timer attribution unwraps SDK shell quoting and argv but rejects changed working directories",t=>{
  const {home,root}=setup(t);
  const cwd=join(home,"copy");
  mkdirSync(cwd);
  const log=journal(home,"wrap","agents",root);
  const turn=log.turn(signal,"Verify with node test-x.js.",cwd,{assignment:[1],strategy:"parallel"});
  const commands=[
    {command:"/bin/bash -lc 'time -p node test-x.js'"},
    {command:"cd "+cwd+" && time -p node test-x.js"},
    {command:"foreground",argv:["/usr/bin/time","-p","node","test-x.js"]},
    {command:"cd /tmp && time -p node test-x.js"},
    {command:"foreground",argv:["/usr/bin/time","-p","node test-x.js",""]},
    {command:"/bin/bash -lc 'time -p node test-x.js || true'"},
  ];
  for(const [index,spec] of commands.entries()){
    const command={...item,...spec,id:String(index)};
    turn(command,false);
    turn({...command,status:"completed",exit_code:0,aggregated_output:"real 12.02\nuser 0.02\nsys 0.01"},true);
  }
  turn.close();
  assert.deepEqual(turn.checks.map(c=>c.wallMs),[12020,12020,12020]);
});

test("Agents measures the entire foreground check independently of worker lifetime",t=>{
  const {home,root}=setup(t);
  const cwd=join(home,"copy");
  mkdirSync(cwd);
  const turn=journal(home,"foreground","agents",root).turn(signal,"Verify with node test-x.js.",cwd,{assignment:[1],strategy:"parallel"});
  const command={...item,command:"foreground",argv:["node","test-x.js"]};
  turn(command,false);
  const done={...command,status:"completed" as const,exit_code:0,durationMs:12255,aggregated_output:"PASS"};
  turn(done,true);
  turn.close();
  assert.deepEqual(turn.checks.map(c=>[c.wallMs,c.elapsedMs]),[[12255,undefined]]);
});

test("live review matches only complete identical commands without saving arguments",async t=>{
  const {matchedInvocations}=await import("../src/runtime/journal.ts");
  const {home,root}=setup(t);
  const log=journal(home,"run","codex",root);
  const send=log.turn(signal);
  const first="node -e 'console.log(12345678)'",second="node -e 'console.log(87654321)'";
  const privateCall="node -e 'console.log(process.env.PATH)'";
  for(const [i,command] of [first,second,privateCall,first].entries()){
    const current={...item,id:String(i),command};
    send(current,false);
    send({...current,exit_code:i===3?1:0,status:i===3?"failed":"completed"},true);
  }
  const history=reviewHistory(log.progress);
  assert.deepEqual(matchedInvocations(history,first,second),[[0,"method"],[1,"second"]]);
  assert.equal(matchedInvocations(history,first+" ",privateCall),undefined);
  assert.equal(matchedInvocations(structuredClone(history),first),undefined);
  assert.equal(matchedInvocations(reviewHistory(journal(home,"run","codex",root).progress),first),undefined);
  for(const suffix of ["actions.jsonl","progress.json"]){
    const data=readFileSync(join(home,"terminal-goals","progress","run."+suffix),"utf8");
    assert.doesNotMatch(data,/12345678|87654321|process\.env/);
  }
});

test("restricted command review requires every recorded call and live evidence without leaking into recovery",async t=>{
  const {scopedCommands,recordedMethods}=await import("../src/runtime/journal.ts");
  const {toolEvidence}=await import("../src/goals/evidence.ts");
  const {home,root}=setup(t);
  const log=journal(home,"scope","codex",root);
  const send=log.turn(signal);
  const edit={id:"edit",type:"tool_call" as const,tool:"relay_edit_file"};
  send(edit,false);send(edit,true);
  const run=(command:string,id:string)=>{
    const call={...item,id,command};
    send(call,false);send({...call,status:"completed",exit_code:0},true);
    return toolEvidence({type:"commandExecution",command,cwd:root,aggregatedOutput:"Observed value",exitCode:0},"read-only")!;
  };
  const make=scopedCommands();
  const first=run("node -p '12131415'","a");
  assert.equal(recordedMethods(make(log.progress,[{...first}],1),"other"),undefined);
  assert.equal(recordedMethods(make(log.progress,[first],2),"other"),undefined);
  assert.deepEqual(recordedMethods(make(log.progress,[first],1),first.method!),[{editor:true},{same:"method"}]);
  const next=run("node -p '41424344'","b");
  assert.equal(recordedMethods(make(log.progress,[],1),"other"),undefined);
  const history=make(log.progress,[next],1);
  assert.deepEqual(recordedMethods(history,next.method!),[{editor:true},{command:first.method},{same:"method"}]);
  assert.doesNotMatch(JSON.stringify([log.progress,history]),/12131415|41424344/);
  assert.equal(recordedMethods(structuredClone(history),"other"),undefined);
  assert.equal(recordedMethods(make(journal(home,"scope","codex",root).progress,[first,next],1),"other"),undefined);
  run("printenv","missing");
  assert.equal(recordedMethods(make(log.progress,[],1),"other"),undefined);
});
