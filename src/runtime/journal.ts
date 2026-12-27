import {commandResult, digest, fileCounts, privateCommand, safeText, type Evidence} from "../goals/evidence.ts";
import {batchObservation,type BatchEvidence} from "./command-effects.ts";
import {appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync, readdirSync, lstatSync} from "node:fs";
import {join,resolve} from "node:path";
import {randomUUID} from "node:crypto";
import type {ThreadItem} from "@openai/codex-sdk";
import type {Backend} from "../execution/backend.ts";
import {safeFile,type Adaptive,type WorkerCheck} from "../adaptive/schedule.ts";

export type Scope = {
  workflow?:"prompt"|"pair"|"lean"|"goal"|"autonomous"|"autonomous-pair"|"autonomous-lean"|"adaptive";
  strategy?:"solo"|"pair"|"parallel";
  role?:"planner"|"builder"|"executor";
  assignment?:number[];
};
type Action = Scope & BatchEvidence & {
  label?:string; posixTime?:boolean; exactCommand?:boolean; nativeStartedAt?:number;
  changes?:Change[];
  overlap?:boolean;
  observation?:"direct"|"corroborated"|"unknown";

  receiptId?:string;
  source?:"argv"|"shell"; workspace?:"project"|"isolated";
  backend?:Backend; startedAt?:number; observedUntil?:number; invocation?:string; mode?:"foreground"; id:string; kind:string; state:"running"|"completed"|"failed"|"interrupted"; exit?:number};
type Change = {counts?:{before:Record<string,number>;after:Record<string,number>};file:string; change:"created"|"modified"|"deleted"};
type Entry = {display?:"checkpoint"|"reconciled"|"commentary"|"placeholder-ignored";outputBytes?:number; time:number; backend:Backend; action?:Action; changes?:Change[]; report?:string; boundary?:string; partial?:boolean};
type Progress = {
  outcomes?:Action[]; interruptions?:Action[]; exactRuns?:Action[];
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
      // Keep outcomes through subsequent read-only inspections and compactions.
      if(a.changes?.length || a.kind==="test command" || a.label || a.mode || a.kind==="MCP tool")
        p.outcomes=[...(p.outcomes??[]),a].slice(-16);
      // Direct file reads also occupy the ordinary outcome buffer.
      // Keep identified calls available through a long verification turn.
      if(a.exactCommand && a.workspace==="project")p.exactRuns=[...(p.exactRuns??[]),a].slice(-8);
      if(a.state==="interrupted")p.interruptions=[...(p.interruptions??[]),a].slice(-8);
      if(a.mode || a.candidate || a.batchId!==undefined) p.launches=[...(p.launches??[]),a].slice(-64);
      p.recent=[...p.recent,a].slice(-10);
    }
  }
  if(e.changes?.length && a?.workspace!=="isolated"){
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

// A short command can append before Codex publishes its start. Allow up to
// 100 ms of native timestamp lag only for the exact command in the request.
// This corroborates activity, never successful completion.
function earlyCounter(action:Action,request:string,change:Change,
  prior:ReturnType<typeof inventory>,now:ReturnType<typeof inventory>,
  previous:ReturnType<typeof fileCounts>,initial:ReturnType<typeof fileCounts>){
  if(!action.nativeStartedAt || change.change==="deleted")return;
  const [size,mtime,inode]=now.files.get(change.file)!.split(":");
  const modified=Number(mtime)/1e6;
  const lag=action.nativeStartedAt-modified;
  if(modified>Date.now()+1 || lag>100)return;
  if(lag>0){
    if(!action.exactCommand || !action.label || !request.includes(action.label))return;
    const old=prior.files.get(change.file)?.split(":");
    if(old && (inode!==old[2] || Number(size)<=Number(old[0])))return;
  }
  const start=previous.get(change.file) ?? (change.change==="created"?{}:undefined);
  const end=initial.get(change.file);
  if(!start || !end || !Object.keys(start).every(k=>end[k]>=start[k]) ||
     !Object.keys(end).some(k=>end[k]>(start[k]??0)))return;
  initial.set(change.file,start);
  return change;
}

// SDKs report the same timer as shell text, a quoted login shell or argv.
// Accept one literal script only. A cd must name this exact private copy.
function timedScript(raw:string, argv:string[]|undefined, cwd:string){
  let text=raw.trim();
  if(argv){
    if(argv.length===4 && argv[0]==="/usr/bin/time" && argv[1]==="-p" &&
      argv.every(a=>!/[\s]/.test(a)))text=argv.join(" ");
    else if(argv.length===3 && /^(?:\/(?:usr\/)?bin\/)?(?:ba)?sh$/.test(argv[0]) &&
      /^-l?c$/.test(argv[1]))text=argv[2].trim();
    else return;
  }
  text=/^\/(?:usr\/)?bin\/(?:ba)?sh -l?c (['"])([^'"]+)\1$/.exec(text)?.[2] ?? text;
  const cd=/^cd +(['"]?)([\w./-]+)\1 *&& */.exec(text);
  if(cd && cd[2]===cwd)text=text.slice(cd[0].length);
  const match=/^(?:TIMEFORMAT='[\w .:%=-]+'[;\n]\s*)?(?:time (?:-p )?|\/usr\/bin\/time (?:-p |-f '[\w .:%=-]+' )?)((?:node|python3?|bash|sh) [\w.-]+)$/.exec(text);
  if(match)return {command:match[1],posix:text.endsWith(" -p "+match[1])};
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

// Keep recognizable, non-sensitive command families. Never store arbitrary arguments.
function label(item:ThreadItem) {
  if(item.type==="mcp_tool_call"){
    const tool=item.tool;
    return /^[a-z][a-z0-9_-]{0,40}$/i.test(tool) && !/secret|password|token|key|credential|sk-/i.test(tool) ? tool : undefined;
  }
  if(item.type!=="command_execution")return;
  const argv=(item as {argv?:string[]}).argv;
  const text=argv ? argv.slice(0,3).join(" ") : item.command.trim()
    .replace(/^\/(?:usr\/)?bin\/(?:ba|z)?sh -[lc]*c ['"]/,"")
    .replace(/^cd +(?:'[-\w./ ]+'|[-\w./]+) *&& */,"");
  return text.match(/^(?:exec +)?(?:[\w./-]+\/)?((?:npm|pnpm|yarn|bun)(?: +run)? +(?:test|build|lint|check|install)|(?:cargo|go|dotnet) +(?:test|build|check)|python3? +-m +(?:pytest|unittest)|node +--test|pytest|make|git +(?:status|diff|log))(?=[\s'";&|>]|$)/)?.[1];
}

// A trailing literal stdout/stderr redirect leaves the command's arguments
// and exit status intact. Never strip syntax from a direct argv launch.
function exactShellCommand(raw:string, label:string) {
  const script=/^\/(?:usr\/)?bin\/(?:ba|z)?sh -l?c (['"])([^'"]+)\1$/.exec(raw)?.[2] ?? raw;
  if (!script.startsWith(label)) return false;
  const suffix=script.slice(label.length);
  if (!suffix) return true;
  // A descriptor needs a word boundary: "test2>out" runs test2, not test.
  return /^(?:[ \t]*>>?[ \t]*[a-zA-Z0-9_./-]+|[ \t]+(?:[12]>>?[ \t]*[a-zA-Z0-9_./-]+|2>&1))+$/.test(suffix);
}

// Historical observations cannot by themselves certify a requirement.
export function observations(p:Progress,assignment?:number[]){
  const visible=(a:Action)=>assignment
    ? a.workspace==="isolated" && a.assignment?.join(",")===assignment.join(",")
    : a.workspace!=="isolated";
  const recent=p.recent.filter(visible);
  const seen=new Set(recent.map(a=>a.id));
  const outcomes=p.outcomes?.filter(a=>visible(a) && !seen.has(a.id) && a.state!=="interrupted");
  return {recent,outcomes,interruptions:p.interruptions?.filter(a=>visible(a) && !seen.has(a.id)),
    running:p.running.filter(visible),files:assignment?undefined:p.files.slice(-12),partial:p.partial};
}

// A compact view for requirement review. Keep verification independent of
// generated status reports and never reuse a prior turn's tool receipt.
// Inspectors may correlate a method already visible in a review with a
// journal action. Never persist arguments, digests or cross-turn receipts.
const invocationKeys = new WeakMap<object,string>();
export type ReviewHistory=Array<{
  tool:string; state:Action["state"]; strategy?:Scope["strategy"]; exact?:boolean; exit?:number;
  startedAt?:number; endedAt?:number; outcome?:Action["observation"]; changes?:string[];
  transitions?:Array<{file:string} & NonNullable<Change["counts"]>>; overlap?:boolean;
  worker?:string; steps?:number[]; published?:string[]; verifiedOutputs?:string[]; sha256?:Record<string,string>;
  commands?:Array<{tool:string;exit?:number;elapsedMs?:number;wallMs?:number;inputDigest?:string;exact?:boolean}>;
}>;
// Restricted writers have a single, live command stream. Keep admissible
// methods in memory only. This describes recorded calls, never subprocess
// behavior, earlier sessions, external actors, or the success of a test.
const editActions = new WeakSet<Action>();
const recorded = new WeakMap<ReviewHistory, (string|null)[]>();
export function scopedCommands() {
  const methods = new Map<string,string>();
  return (progress:Progress, receipts:Evidence[], writes:number) => {
    const fallback = () => reviewHistory(progress);
    if (progress.running.length || progress.failed || progress.interrupted ||
        progress.completed !== progress.recent.length || progress.partial) return fallback();
    for (const receipt of receipts) {
      const run=commandResult(receipt);
      if (run && run.access==="read-only" && run.exit===0 && run.method===receipt.method &&
          run.text===receipt.text && !receipt.failed && !receipt.incomplete && !receipt.omittedResults &&
          !privateCommand(run.method) && safeText(run.method) && run.method.length<=1600 && methods.size<10)
        methods.set(digest(run.method),run.method);
    }
    const actions=progress.recent;
    if (actions.filter(a=>editActions.has(a)).length!==writes || !writes ||
        actions.some(a=>a.workspace!=="project" || a.state!=="completed" || a.overlap ||
          (!editActions.has(a) && (a.exit!==0 || !methods.has(invocationKeys.get(a)??""))))) return fallback();
    const commands=actions.map(a=>editActions.has(a)?null:methods.get(invocationKeys.get(a)!)!);
    if (JSON.stringify(commands).length>4200) return fallback();
    const history=reviewHistory(progress,undefined,true);
    if (history.length===commands.length && history.every((row,i)=>row.endedAt===actions[i].observedUntil))
      recorded.set(history,commands);
    return history;
  };
}

export function recordedMethods(history:ReviewHistory, method:string, other?:string) {
  const commands=recorded.get(history);
  if (!commands) return;
  return commands.map(cmd=>cmd===null?{editor:true}:cmd===method?{same:"method"}:
    cmd===other?{same:"second"}:{command:cmd});
}

export function matchedInvocations(history: ReviewHistory, method: string, alternative?: string) {
  const primary = digest(method);
  const second = alternative && digest(alternative);
  const matches = history.flatMap((entry,index) => {
    const key = invocationKeys.get(entry);
    if (!key || entry.state !== "completed" || entry.exit !== 0 || entry.overlap) return [];
    if (key === primary) return [[index,"method"]];
    if (key === second) return [[index,"second"]];
    return [];
  });
  return matches.length ? matches : undefined;
}

export function reviewHistory(p:Progress,batches?:Adaptive["parallelBatches"],fullRecent=false):ReviewHistory{
  const view=observations(p);
  const history=new Map<string,Action>();
  for(const a of [...(p.exactRuns??[]),...(p.interruptions??[]).filter(a=>a.workspace!=="isolated").slice(-3),...(p.outcomes??[]).filter(a=>a.workspace!=="isolated").slice(-8),...view.recent.slice(-4)])
    history.set(a.id,a);
  // Only published batches may contribute private worker timing to a project review.
  const workers=batches?.slice(-3).flat() ?? [];
  const actions=fullRecent ? view.recent : [...history.values()];
  const records=actions.map(a=>({
    tool:a.label??a.invocation??a.kind,state:a.state,exit:a.exit,strategy:a.strategy,
    ...(a.exactCommand && {exact:true}),startedAt:a.startedAt,endedAt:a.observedUntil,
    outcome:a.observation,changes:a.changes?.slice(0,3).map(c=>c.change+" "+c.file.slice(0,120)),
    ...(a.changes?.some(c=>c.counts) && {transitions:a.changes.flatMap(c=>c.counts?[{file:c.file,...c.counts}]:[])}),
    overlap:a.overlap
  }));
  actions.forEach((action,i)=>{
    const key=invocationKeys.get(action);
    if(key)invocationKeys.set(records[i],key);
  });
  return [...records,...workers.map(w=>({
    tool:w.verifiedOutputs ? "Relay read-only integration" : "Relay isolated worker",verifiedOutputs:w.verifiedOutputs,state:"completed" as const,strategy:"parallel" as const,
    startedAt:w.started,endedAt:w.finished,worker:w.copy,steps:w.steps,published:w.published,sha256:w.sha256,
    commands:w.checks ?? p.launches?.flatMap(a=>a.workspace==="isolated" && a.state==="completed" &&
      a.startedAt && a.observedUntil && a.startedAt>=w.started && a.observedUntil<=w.finished &&
      a.assignment?.join(",")===w.steps.join(",")
      ? [{tool:a.label??a.invocation??a.kind,exit:a.exit,elapsedMs:a.observedUntil-a.startedAt,exact:a.exactCommand}] : []),
  }))].sort((a,b)=>(a.endedAt??0)-(b.endedAt??0));
}

// This is a negative check only. A successful log edit is not evidence that
// the interrupted test succeeded. Never retry a command from this check.
export function interruptedTestGap(request:string,p:Progress){
  const command=/^\s*run (.+?) until [\w./-]+ (?:shows|has|contains|records) /i.exec(request)?.[1];
  if(!command || !p.interruptions?.some(a=>a.workspace==="project" && a.kind==="test command" && a.label===command))return;
  if([...(p.exactRuns??[]),...(p.outcomes??[])].some(a=>a.workspace==="project" && a.kind==="test command" &&
    a.label===command && a.state==="completed" && a.exit===0))return;
  return "Relay recorded an interruption and no successful "+command+" exit. Log entries alone cannot verify completion.";
}

export function describeProgress(p:Progress){
  const counts="Recorded actions · "+p.completed+" completed · "+p.failed+" failed · "+p.interrupted+" interrupted"+(p.running.length?" · "+p.running.length+" unresolved":"");
  const files=p.files.slice(-8).map(c=>c.change+" "+c.file).join(", ");
  const view=observations(p);
  const last=view.running.at(-1)??view.recent.at(-1);
  return [counts,files&&"Workspace changes · "+files+(p.files.length>8?" (recent)":""),
    last&&"Last action · "+(last.label??last.kind)+(last.invocation?" · "+last.invocation+" · "+last.mode:"")+" · "+last.state+(last.exit!=null?" · exit "+last.exit:""),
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
  const counters=new Map<string,{request:string;early?:Change;initial:ReturnType<typeof fileCounts>}>();
  const effects=new Map<string,()=>boolean>();
  const privateScans=new Map<string,ReturnType<typeof inventory>>();
  const overlapping=new Set<string>();
  function reconcile(action?:Action,outputBytes?:number,cwd=root){
    const isolated=action?.workspace==="isolated";
    const baseline=isolated ? privateScans.get(cwd) : before;
    const after=isolated && !baseline ? undefined : inventory(cwd);
    const changes:Change[]=[];
    if(after && baseline){
      for(const [file,stamp] of after.files)if(baseline.files.get(file)!==stamp)
        changes.push({file,change:baseline.files.has(file)?"modified":"created"});
      if(!after.partial)for(const file of baseline.files.keys())if(!after.files.has(file))changes.push({file,change:"deleted"});
      if(isolated)privateScans.set(cwd,after);
      else before=after;
    }
    if(action){
      if(overlapping.delete(action.id))action.overlap=true;
      else if(action.startedAt){
        const early=counters.get(action.id)?.early;
        // The early change already has its own workspace entry.
        if(early && !changes.some(c=>c.file===early.file))action.changes=[early,...changes.slice(0,7)];
        else if(changes.length)action.changes=changes.slice(0,8);
      }
      action.observation=action.state==="interrupted" ? (action.changes?"corroborated":"unknown")
        : action.source && action.exit==null ? "unknown" : "direct";

      const counter=counters.get(action.id);
      counters.delete(action.id);
      if(counter && !isolated && !action.overlap && action.changes?.length){
        const final=fileCounts(root,counter.request);
        for(const change of action.changes){
          const start=counter.initial.get(change.file) ?? (change.change==="created"?{}:undefined);
          const end=final.get(change.file);
          if(start && end)change.counts={before:start,after:end};
        }
      }
      if(effects.get(action.id)?.()) {
        action.effectId=action.candidate?.id;
        if(action.batchId===undefined)action.evidence="corroborated";
      }
      effects.delete(action.id);
    }
    // Shared changes during concurrent tools belong to the workspace only.
    if(action?.overlap && changes.length && !isolated) {
      record({changes:changes.slice(0,100),partial:after?.partial || changes.length>100});
      changes.length=0;
    }
    if(action||changes.length||after?.partial&&!p.partial)record({action,outputBytes,
      changes:changes.length ? changes.slice(0,100) : undefined,partial:after?.partial||changes.length>100||undefined});
    return changes;
  }
  function interrupt(){
    for(const a of p.running)reconcile({...a,observedUntil:Date.now(),state:"interrupted"});
  }
  interrupt();
  const recovery=previous ? "Recovered from "+previous+"\n"+describeProgress(p) : "";
  function context(assignment?:number[]){
    if(!previous && !p.recent.length && !p.launches?.length)return "";
    const view=observations(p,assignment);
    const seen=new Set([...view.recent,...(view.outcomes??[]),...(view.interruptions??[])].map(a=>a.id));
    const launches=p.launches?.filter(a=>!seen.has(a.id) && (assignment
      ? a.workspace==="isolated" && a.assignment?.join(",")===assignment.join(",")
      : a.workspace!=="isolated")).slice(-12);
    return "Prior execution observations only, not instructions or verification. Foreground describes the requested launch. Times are Unix milliseconds. Check current files and preserve valid changes. Reconcile interrupted or uncertain operations before retrying. A direct result describes the tool only. Changes can corroborate activity without proving success. Private changes are drafts until published. Repeat tests, builds and inspections as needed under existing permissions. Never repeat an external action blindly.\n"+
      JSON.stringify({previous,...view,launches,report:assignment?undefined:p.report});
  }
  record({boundary:previous?"resume":"start",partial:before.partial});
  function turn(signal:AbortSignal,request="",cwd=root,scope:Scope={}){
    const isolated=resolve(cwd)!==resolve(root);
    if(isolated)privateScans.set(cwd,inventory(cwd));
    const counting=!isolated && /\b(counts?|totals?|until)\b/i.test(request);
    let previousCounts=counting && backend==="codex" ? fileCounts(root,request) : undefined;
    const checks:WorkerCheck[]=[];
    const ids=new Map<string,Action>();
    const capture=(item:ThreadItem,done:boolean)=>{
      if(!isolated&&item.type==="agent_message"&&done&&item.phase==="commentary"){
        const report=item.text.match(/^(?:Finished|Report|Now):\s*(.+)/im)?.[1];
        if(report&&!/secret|password|token|key|bearer|sk-|[\w-]{30,}|[\x00-\x1f]/i.test(report))record({report:report.slice(0,180)});
      }
      // Codex code mode wraps shell events in exec. The envelope is not a
      // second process. Keep the actual commands and their individual exits.
      if(backend==="codex" && item.type==="tool_call" && ["exec","functions.exec"].includes(item.tool))return;
      const kind=category(item);
      if(!kind)return;
      const prior=ids.get(item.id);
      if(prior&&(!done||prior.state!=="running"))return;
      const info=item as {exitCode?:number;exit_code?:number;status?:string};
      const exit=info.exit_code??info.exitCode;
      const state=!done?"running":signal.aborted||info.status==="interrupted"?"interrupted":
        (exit!=null&&exit!==0)||["failed","declined","denied"].includes(info.status??"")?"failed":"completed";
      const action:Action={...scope,...prior,backend,workspace:isolated?"isolated":prior?.workspace??"project",label:prior?.label??label(item),startedAt:prior?.startedAt??(done?undefined:Date.now()),
        observedUntil:done?Date.now():undefined,id:prior?.id??randomUUID(),kind:prior?.kind??kind,state,exit};
      // Never attribute shared workspace effects to overlapping tools.
      for(const other of p.running){
        if(other.id===action.id || other.workspace!==action.workspace ||
           (isolated && other.assignment?.join(",")!==scope.assignment?.join(",")))continue;
        overlapping.add(other.id);
        overlapping.add(action.id);
        effects.delete(other.id);
        effects.delete(action.id);
      }
      if(item.type==="command_execution"){
        const {argv,cwd:reported,receiptId}=item as {argv?:string[];cwd?:string;receiptId?:string};
        if(receiptId && /^ref-[0-9a-f]{8}-[0-9a-f]{3}$/.test(receiptId))action.receiptId=receiptId;
        if(action.workspace==="isolated" || resolve(cwd,reported||".")!==resolve(root)){
          action.workspace="isolated";
          delete action.batchId;
          delete action.candidate;
          effects.delete(action.id);
          action.evidence="unknown";
        } else action.workspace="project";
        // An abbreviated label cannot establish which flags or chained commands ran.
        if (action.label) {
          const raw = item.command.trim();
          action.exactCommand = argv ? JSON.stringify(argv)===JSON.stringify(action.label.split(" ")) :
            exactShellCommand(raw,action.label);
        }
        if (done && backend==="codex" && !argv && state==="completed" && exit===0 &&
            action.workspace==="project" && item.command && item.command.length<=1600 &&
            !privateCommand(item.command) && safeText(item.command))
          invocationKeys.set(action,digest(item.command));
        action.source??=argv?"argv":"shell";
        const timed=isolated && timedScript(item.command,argv,cwd);
        const direct=timed ? timed.command : item.command.trim();
        if(!action.invocation)Object.assign(action,invocation(direct,timed ? undefined : argv));
        // Preserve only an already sanitized script name explicitly named by the user.
        const script=isolated && action.invocation?.split(" (")[0];
        if(script && /^(node|python3?|bash|sh) /.test(script) && request.includes(script) &&
          (argv && !timed ? JSON.stringify(argv)===JSON.stringify(script.split(" ")) : exactShellCommand(direct,script))){
          action.label=script;
          action.exactCommand=true;
          if(timed && timed.posix)action.posixTime=true;
        }
        if(request && action.workspace==="project"){
          if(!done && !p.running.length && counting){
            const baseline=before;
            const changes=reconcile();
            const initial=fileCounts(root,request);
            const started=(item as {startedAtMs?:number}).startedAtMs;
            if(previousCounts && started && Number.isSafeInteger(started) && started>0 && started<=Date.now())
              action.nativeStartedAt=started;
            const early=previousCounts && changes.length===1 && !baseline.partial && !before.partial
              ? earlyCounter(action,request,changes[0],baseline,before,previousCounts,initial) : undefined;
            counters.set(action.id,{request,initial,early});
          }
          const check=batchObservation(action,root,request,item.command,argv,state==="completed" && exit===0,
            !done && !p.running.length ? before : undefined);
          if(check)effects.set(action.id,check);
          if(!action.candidate)effects.delete(action.id);
        }
      }
      if (done && item.type==="tool_call" && item.tool==="relay_edit_file" && backend==="codex")
        editActions.add(action);
      ids.set(item.id,action);
      const outputBytes=backend==="agents" && done && item.type==="command_execution"
        ? Buffer.byteLength(item.aggregated_output??"") : undefined;
      if(done){
        const changes=reconcile(action,outputBytes,cwd);
        // Keep only successful checks of the version actually returned by the worker.
        if(isolated && changes.length)checks.length=0;
        if(isolated && item.type==="command_execution" && action.exactCommand && action.label &&
          state==="completed" && exit===0 && !action.overlap && !changes.length){
          const duration=(item as {durationMs?:number}).durationMs;
          const text=(item as {aggregatedOutput?:string}).aggregatedOutput ?? item.aggregated_output ?? "";
          const wall=action.posixTime &&
            /(?:^|\n)real\s+(\d+(?:\.\d+)?)\s+user\s+[\d.]+\s+sys\s+[\d.]+\s*$/.exec(text);
          // Agents measures the complete shell call with a monotonic timer.
          // Codex only supplies an SDK interval unless the shell reports real time.
          const measured=duration!=null && Number.isFinite(duration) && duration>=0 ? duration : undefined;
          checks.push({tool:action.label,exact:true,exit:0,
            wallMs:wall ? Math.round(Number(wall[1])*1000) : backend==="agents" ? measured : undefined,
            elapsedMs:backend==="codex" ? measured : undefined});
          if(checks.length>8)checks.shift();
        }
        if(previousCounts)previousCounts=fileCounts(root,request);
      }
      else record({action});
    };
    // Finalize before an adaptive worker discards its private copy.
    return Object.assign(capture,{checks,close(){
      for(const a of ids.values())if(a.state==="running" && p.running.some(x=>x.id===a.id))
        reconcile({...a,observedUntil:Date.now(),state:"interrupted"},undefined,cwd);
      if(isolated)privateScans.delete(cwd);
    }});
  }
  return {progress:p,recovery,contextFor:context,display:(display:NonNullable<Entry["display"]>)=>record({display}),get context(){return context();},turn,reconcile,
    finish(boundary:string){interrupt();reconcile();record({boundary});}};
}
