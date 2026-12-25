import {numberedCommand} from "../goals/ledger-facts.ts";
import {closeSync,constants,fstatSync,openSync,readSync} from "node:fs";
import {join} from "node:path";
import {privateFile,safeText} from "../goals/evidence.ts";

// Read only the two small ledgers named by a supported batch. No contents
// leave this closure, even when the SDK loses the command's completion.
function read(root:string,file:string) {
  try {
    const fd=openSync(join(root,file),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    try {
      const stat=fstatSync(fd);
      if(!stat.isFile() || stat.size>64000)return;
      const bytes=Buffer.alloc(stat.size);
      if(bytes.length && readSync(fd,bytes,0,bytes.length,0)!==bytes.length)return;
      const text=bytes.toString();
      if(safeText(text))return text;
    } finally {closeSync(fd);}
  } catch(error) {
    if((error as NodeJS.ErrnoException).code==="ENOENT")return "";
  }
}

function observeEffects(root:string,request:string,id:number,eventOffset?:number) {
  const names=request.match(/(?<![\w./\\-])[\w-]+\.jsonl\b/g);
  const field=request.match(/\b(page|item|order)s? \d+/i)?.[1].toLowerCase();
  if(!field || names?.length!==1 || privateFile(names[0]) || names[0]==="events.jsonl")return;
  const file=names[0];
  const receipts=read(root,file), events=read(root,"events.jsonl");
  if(receipts===undefined || events===undefined)return;
  // Codex can deliver item.started after the program has logged its start.
  // Include starts since the previous scan, but require a new commit and
  // receipt after the notification. A rewritten log cannot corroborate either.
  const baseline=eventOffset===undefined ? events : Buffer.from(events).subarray(0,eventOffset).toString();
  function appended(name:string,before:string){
    const text=read(root,name);
    if(!text?.startsWith(before) || (before && !before.endsWith("\n")))return [];
    return rows(text.slice(before.length));
  }
  function rows(text:string){
    return text.split("\n").filter(l=>l.trim()).map(l=>JSON.parse(l));
  }
  return ()=>{
    try {
      const added=appended(file,receipts);
      const early=rows(events.slice(baseline.length));
      if(early.some(e=>e.event==="commit"))return false;
      const log=[...early,...appended("events.jsonl",events)];
      const pair=log.filter(e=>e.event==="start" || e.event==="commit");
      const [start,end]=pair;
      const key=Number.isSafeInteger(added[0]?.[field]) ? field : "id";
      return added.length===1 && added[0][key]===id && pair.length===2 &&
        start.event==="start" && end.event==="commit" && typeof start.run==="string" && !!start.run &&
        log.every(e=>e.run===start.run && e[key]===id);
    } catch {return false;}
  };
}

// Optional exact-method evidence for legacy batch checks. No journal or
// recovery decision depends on recognizing a command or a file format.
export type BatchEvidence = {
  candidate?:ReturnType<typeof numberedCommand>;
  batchId?:number;
  effectId?:number;
  evidence?:"direct"|"corroborated"|"unknown";
};
export function batchObservation(action:BatchEvidence,root:string,request:string,command:string,
  argv:string[]|undefined,success:boolean,baseline?:{files:Map<string,string>;partial:boolean}){
  const match=numberedCommand(request,command,argv,root);
  const candidate=action.candidate??match;
  action.evidence??="unknown";
  if(!candidate)return;
  if(match && match.id!==candidate.id){
    delete action.batchId;
    delete action.candidate;
    action.evidence="unknown";
    return;
  }
  action.candidate=candidate;
  if(candidate.form==="direct" || (candidate.form==="conditional" && success)){
    action.batchId=candidate.id;
    action.evidence="direct";
  }
  if(baseline){
    const stamp=baseline.files.get("events.jsonl");
    const offset=stamp ? Number(stamp.split(":")[0]) : baseline.partial ? undefined : 0;
    return observeEffects(root,request,candidate.id,offset);
  }
}
