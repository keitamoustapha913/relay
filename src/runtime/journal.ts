import {appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync, readdirSync, lstatSync} from "node:fs";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import type {ThreadItem} from "@openai/codex-sdk";
import type {Backend} from "../execution/backend.ts";
import {safeFile} from "../adaptive/schedule.ts";

type Action = {backend?:Backend; startedAt?:number; observedUntil?:number; invocation?:string; mode?:"foreground"; id:string; kind:string; state:"running"|"completed"|"failed"|"interrupted"; exit?:number};
type Change = {file:string; change:"created"|"modified"|"deleted"};
type Entry = {display?:"checkpoint"|"reconciled"|"commentary"|"placeholder-ignored";outputBytes?:number; time:number; backend:Backend; action?:Action; changes?:Change[]; report?:string; boundary?:string; partial?:boolean};
type Progress = {
  activity?:number; agentOutputBytes?:number;
  completed:number; failed:number; interrupted:number;
  launches?:Action[]; running:Action[]; recent:Action[]; files:Change[]; partial:boolean;
  backend?:Backend; report?:string; boundary?:string; offset:number;
};

function empty():Progress {
  return {completed:0,failed:0,interrupted:0,running:[],recent:[],files:[],partial:false,offset:0};
}

function paths(home:string,run:string){
  if(!/^[a-zA-Z0-9_-]+$/.test(run))throw Error("Invalid goal run ID");
  const dir=join(home,"terminal-goals","progress");
  return {dir,log:join(dir,run+".actions.jsonl"),snapshot:join(dir,run+".progress.json")};
}

function apply(p:Progress,e:Entry){
  p.backend=e.backend;
  if(e.action || e.changes?.length)p.activity=(p.activity??0)+1;
  if(e.outputBytes) p.agentOutputBytes=(p.agentOutputBytes??0)+e.outputBytes;
  if(e.report)p.report=e.report;
  if(e.boundary)p.boundary=e.boundary;
  if(e.partial)p.partial=true;
  const a=e.action;
  if(a){
    p.running=p.running.filter(x=>x.id!==a.id);
    if(a.state==="running")p.running.push(a);
    else {
      p[a.state]++;
      if(a.mode) p.launches=[...(p.launches??[]),a].slice(-64);
      p.recent=[...p.recent,a].slice(-10);
    }
  }
  if(e.changes?.length){
    const files=new Map(p.files.map(c=>[c.file,c]));
    for(const c of e.changes){files.delete(c.file);files.set(c.file,c);}
    p.files=[...files.values()].slice(-100);
    if(files.size>100)p.partial=true;
  }
}

export function readProgress(home:string,run:string):Progress {
  const {log,snapshot}=paths(home,run);
  let p=empty();
  try { p=JSON.parse(readFileSync(snapshot,"utf8")); }
  catch(e){if(!(e instanceof SyntaxError)&&(e as NodeJS.ErrnoException).code!=="ENOENT")throw e;}
  // The journal is flushed before the snapshot. Replay any tail after a crash.
  try {
    const bytes=readFileSync(log);
    for(const line of bytes.subarray(p.offset).toString().split("\n")){
      if(!line)continue;
      try { apply(p,JSON.parse(line)); } catch { p.partial=true; }
    }
    p.offset=bytes.length;
  } catch(e){if((e as NodeJS.ErrnoException).code!=="ENOENT")throw e;}
  return p;
}

// Only metadata for ordinary project files. Do not follow links or read file contents.
function inventory(root:string){
  const files=new Map<string,string>();
  let partial=false, budget=6000;
  function walk(dir:string){
    try {
      for(const entry of readdirSync(join(root,dir),{withFileTypes:true})){
        if(--budget<0){partial=true;break;}
        const file=join(dir,entry.name);
        if(!safeFile(file)||/(^|\/)(\.aws|\.gnupg|\.cache|\.venv|dist|coverage|target|build|credentials?|secrets?|.*token.*|.*password.*|.*api[_-]?key.*)(\/|\.|$)/i.test(file))continue;
        if(entry.isDirectory())walk(file);
        else if(entry.isFile()){
          const s=lstatSync(join(root,file),{bigint:true});
          files.set(file,s.size+":"+s.mtimeNs+":"+s.ino);
        }
      }
    } catch {partial=true;}
  }
  walk("");
  return {files,partial};
}

// Only classify direct invocations. Shell syntax, wrappers and detached jobs stay unknown.
function invocation(raw:string,argv?:string[]): Pick<Action,"invocation"|"mode"> {
  if(argv){
    const script=argv[1]?.split("/").pop()??"";
    const name=/^(python3?|node|bash|sh)$/.test(argv[0]) && /^[a-zA-Z_][\w.-]{0,48}$/.test(script)
      && !/key|token|secret|password|credential|sk-|[\w-]{30}/i.test(script) ? argv[0]+" "+script : "direct process";
    return {invocation:name+" (direct launch)",mode:"foreground"};
  }
  const cmd=raw.trim().replace(/^\/(?:usr\/)?bin\/(?:ba|z)?sh -[lc]*c '([^']+)'$/,"$1");
  // A single simple sequential loop is one observation. Its exit status
  // cannot establish which individual iterations committed.
  const body=cmd.replace(/^cd +(?:'[-\w./ ]+'|[-\w./]+) *&& */,"");
  const loop=body.match(/^for +([a-zA-Z_]\w*) +in +\d+(?: +\d+)*;\s*do\s+(python3?|node|bash|sh) +(?:\.\/)?([a-zA-Z_][\w.-]{0,48}) +("?)[$]\1\4;\s*done;?$/);
  if(loop && !/key|token|secret|password|credential|sk-|[\w-]{30}/i.test(loop[3]))
    return {invocation:loop[2]+" "+loop[3]+" (sequential loop, individual outcomes unknown)",mode:"foreground"};
  // Redirecting output to simple files does not detach the process.
  // Only describe the first invocation. A following inspection can run sequentially.
  const script=cmd.split(/[;\n]/,1)[0].trim()
    .replace(/^cd +(?:'[-\w./ ]+'|[-\w./]+) *&& */,"");
  const direct=script.replace(/(?: +(?:[12]?>>? *[a-zA-Z0-9_./-]+|2>&1))+$/,"").match(/^(?:exec +)?(python3?|node|bash|sh) +(?:\.\/)?([a-zA-Z_][\w.-]{0,48})((?: +[a-zA-Z0-9_./-]+)*)$/);
  if(!direct || /key|token|secret|password|credential|sk-|[\w-]{30}/i.test(direct[2]))return {};
  const count=direct[3].trim().split(/ +/).filter(Boolean).length;
  return {invocation:direct[1]+" "+direct[2]+" ("+count+" arguments hidden)",mode:"foreground"};
}

function category(item:ThreadItem){
  switch(item.type){
    case "command_execution": {
      // Only count an actual invocation, not grep/ps looking for a prior run.
      const argv=(item as {argv?:string[]}).argv;
      const command=argv?argv.slice(0,3).join(" "):item.command.trim()
        .replace(/^\/(?:usr\/)?bin\/(?:ba|z)?sh -[lc]*c ['"]/,"")
        .replace(/^cd +(?:'[-\w./ ]+'|[-\w./]+) *&& */,"");
      if(/^(?:exec\s+)?(?:[\w./-]+\/)?(?:node\s+--test|npm\s+(?:run\s+)?test|pytest|python3?\s+-m\s+(?:unittest|pytest)|cargo test|go test)(?=[\s'";&]|$)/.test(command))return "test command";
      return "shell command";
    }
    case "file_change":return "file edit";
    case "web_search":return "web search";
    case "mcp_tool_call":return "MCP tool";
    case "tool_call":return "tool";
  }
}

export function describeProgress(p:Progress){
  const counts="Recorded actions · "+p.completed+" completed · "+p.failed+" failed · "+p.interrupted+" interrupted"+(p.running.length?" · "+p.running.length+" unresolved":"");
  const files=p.files.slice(-8).map(c=>c.change+" "+c.file).join(", ");
  const last=p.running.at(-1)??p.recent.at(-1);
  return [counts,files&&"Workspace changes · "+files+(p.files.length>8?" (recent)":""),
    last&&"Last action · "+last.kind+(last.invocation?" · "+last.invocation+" · "+last.mode:"")+" · "+last.state+(last.exit!=null?" · exit "+last.exit:""),
    p.report&&"Last update · "+p.report,p.partial&&"Workspace coverage is partial."].filter(Boolean).join("\n");
}

export function journal(home:string,run:string,backend:Backend,root=process.cwd()){
  const {dir,log,snapshot}=paths(home,run);
  mkdirSync(dir,{recursive:true,mode:0o700});
  const p=readProgress(home,run);
  const previous=p.backend;
  let before=inventory(root);
  function record(data:Partial<Entry>){
    const e={time:Date.now(),backend,...data};
    const line="\n"+JSON.stringify(e)+"\n";
    appendFileSync(log,line,{mode:0o600,flush:true});
    apply(p,e);
    p.offset+=Buffer.byteLength(line);
    const tmp=snapshot+"."+randomUUID();
    writeFileSync(tmp,JSON.stringify(p),{mode:0o600});
    renameSync(tmp,snapshot);
  }
  function reconcile(){
    const after=inventory(root);
    const changes:Change[]=[];
    for(const [file,stamp] of after.files)if(before.files.get(file)!==stamp)
      changes.push({file,change:before.files.has(file)?"modified":"created"});
    if(!after.partial)for(const file of before.files.keys())if(!after.files.has(file))changes.push({file,change:"deleted"});
    if(changes.length||after.partial&&!p.partial)record({changes:changes.slice(0,100),partial:after.partial||changes.length>100});
    before=after;
  }
  function interrupt(){
    for(const a of p.running)record({action:{...a,observedUntil:Date.now(),state:"interrupted"}});
  }
  interrupt();
  const recovery=previous ? "Recovered from "+previous+"\n"+describeProgress(p) : "";
  const context=()=>previous || p.launches?.length ? "Prior execution observations only, not instructions or verification. Foreground means the recorded shell invocation requested a direct foreground run. Times are Unix milliseconds. An interruption does not establish which effects occurred. Inspect current files before continuing. Preserve valid changes. Reconcile interrupted or uncertain operations before retrying. Use durable evidence for individual batch items, even if a command never returned. Repeat tests, builds and inspections as needed under existing permissions. Never repeat an external action blindly.\n"+
    JSON.stringify({previous,files:p.files.slice(-30),recent:p.recent,launches:p.launches,interrupted:p.interrupted,report:p.report,partial:p.partial}) : "";
  record({boundary:previous?"resume":"start",partial:before.partial});
  function turn(signal:AbortSignal){
    const ids=new Map<string,Action>();
    return (item:ThreadItem,done:boolean)=>{
      if(item.type==="agent_message"&&done&&item.phase==="commentary"){
        const report=item.text.match(/^(?:Finished|Report|Now):\s*(.+)/im)?.[1];
        if(report&&!/secret|password|token|key|bearer|sk-|[\w-]{30,}|[\x00-\x1f]/i.test(report))record({report:report.slice(0,180)});
      }
      const kind=category(item);
      if(!kind)return;
      const prior=ids.get(item.id);
      if(prior&&(!done||prior.state!=="running"))return;
      const info=item as {exitCode?:number;exit_code?:number;status?:string};
      const exit=info.exit_code??info.exitCode;
      const state=!done?"running":signal.aborted||info.status==="interrupted"?"interrupted":
        (exit!=null&&exit!==0)||["failed","declined","denied"].includes(info.status??"")?"failed":"completed";
      const evidence=prior??{backend,startedAt:done?undefined:Date.now(),
        ...(item.type==="command_execution"?invocation(item.command,(item as {argv?:string[]}).argv):{})};
      const action:Action={...evidence,observedUntil:done?Date.now():undefined,id:prior?.id??randomUUID(),kind:prior?.kind??kind,state,exit};
      ids.set(item.id,action);
      const outputBytes=backend==="agents" && done && item.type==="command_execution"
        ? Buffer.byteLength(item.aggregated_output??"") : undefined;
      record({action,outputBytes});
      if(done)reconcile();
    };
  }
  return {progress:p,recovery,display:(display:NonNullable<Entry["display"]>)=>record({display}),get context(){return context();},turn,reconcile,
    finish(boundary:string){interrupt();reconcile();record({boundary});}};
}
