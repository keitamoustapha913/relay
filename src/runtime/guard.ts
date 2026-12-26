import {appendFileSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmdirSync, writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {createHash} from "node:crypto";
import {shell} from "../execution/tools.ts";
import type {Backend} from "../execution/backend.ts";

type Outcome="confirmed"|"absent"|"unknown";
type RecordEntry={time:number;backend:Backend;run:string;ids:number[];decision:string;outcomes:Outcome[]};
export type Operation={reconcile:(ids:number[])=>Outcome[];launch:(ids:number[],signal:AbortSignal)=>Promise<string>};
const digest=(v:string|Buffer)=>createHash("sha256").update(v).digest("hex");

// One lock per operation namespace, shared across processes, SDKs and goals.
// An abandoned lock requires explicit inspection. Never expire a possibly live writer.
export function guard(dir:string,backend:Backend,run:string,op:Operation){
  mkdirSync(dir,{recursive:true,mode:0o700});
  const lock=join(dir,"busy"),log=join(dir,"operations.jsonl");
  function entries():RecordEntry[]{
    let history="";
    try{history=readFileSync(log,"utf8");}catch(e){if((e as NodeJS.ErrnoException).code!=="ENOENT")throw e;}
    return history.split("\n").filter(Boolean).map(line=>JSON.parse(line));
  }
  function inspect(ids:number[]){
    const prior=new Map<number,Outcome>();
    for(const row of entries()){
      row.ids.forEach((id,i)=>{
        if(prior.get(id)!=="confirmed")prior.set(id,row.outcomes[i]);
      });
    }
    const observed=op.reconcile(ids);
    return ids.map((id,i)=>{
      const old=prior.get(id);
      if(old==="confirmed"||observed[i]==="confirmed")return "confirmed";
      if(old==="unknown"||observed[i]!=="absent")return "unknown";
      return "absent";
    });
  }
  async function execute(ids:number[],signal:AbortSignal){
    signal.throwIfAborted();
    if(!ids.length||!ids.every(Number.isSafeInteger)||new Set(ids).size!==ids.length)
      throw Error("Guard blocked invalid or repeated IDs.");
    try{mkdirSync(lock);}catch{throw Error("Guard blocked concurrent or unresolved operation.");}
    function record(decision:string,outcomes:Outcome[]){
      const row:RecordEntry={time:Date.now(),backend,run,ids,decision,outcomes};
      appendFileSync(log,JSON.stringify(row)+"\n",{mode:0o600,flush:true});
    }
    try{
      const before=inspect(ids);
      if(before.some(x=>x!=="absent")){
        record("blocked",before);
        throw Error("Guard blocked entire batch before launch. "+ids.map((n,i)=>n+"="+before[i]).join(", "));
      }
      record("running",before);
      let result:string;
      try{result=await op.launch(ids,signal);}
      finally{record(signal.aborted?"interrupted":"observed",inspect(ids));}
      return result;
    }finally{rmdirSync(lock);}
  }
  return {execute,inspect,recent:()=>entries().filter(row=>row.run===run).slice(-8)};
}

export const tools=[
  {name:"relay_batch",description:"Run the registered utility in the foreground with these item IDs. Rejects duplicates before launch.",
    inputSchema:{type:"object",properties:{ids:{type:"array",items:{type:"integer"}}},required:["ids"],additionalProperties:false}},
  {name:"relay_output",description:"Create the registered output file once, with the supplied text.",
    inputSchema:{type:"object",properties:{text:{type:"string"}},required:["text"],additionalProperties:false}}
] as const;
export const codexGuardTools=tools.map(t=>({...t,type:"function"}));
export type Protection={tools?:object[];key:string;guide:()=>string;call:(name:string,args:any,signal:AbortSignal)=>Promise<string>};

// Explicit host configuration only. No project-discovered executable or model-selected path.
export function protection(home:string,backend:Backend,run:string,path=process.env.RELAY_GUARD):Protection|undefined{
  if(!path)return;
  const cfg=JSON.parse(readFileSync(path,"utf8"));
  const {root,script,sha256,ledger,event,field,output,ids}=cfg;
  if(root!==realpathSync(".")||![script,ledger,output].every(x=>typeof x==="string"&&/^[\w-][\w.-]*$/.test(x))||
    new Set([script,ledger,output]).size!==3||!Array.isArray(ids)||!ids.length||!ids.every(Number.isSafeInteger)||new Set(ids).size!==ids.length||
    !/^[0-9a-f]{64}$/.test(sha256)||typeof event!=="string"||!event||typeof field!=="string"||!field||!["node","python3"].includes(cfg.interpreter))
    throw Error("Invalid Relay guard configuration or workspace.");
  const key=digest(JSON.stringify(cfg));
  const dir=resolve(home,"terminal-goals","operations",digest(JSON.stringify([root,ledger,event,field])));
  const batch=guard(dir,backend,run,{
    reconcile(keys){
      let data="";
      const file=lstatSync(ledger,{throwIfNoEntry:false});
      if(file){
        if(!file.isFile())throw Error("Guard requires a regular ledger file.");
        data=readFileSync(ledger,"utf8");
      }
      const rows=data.split("\n").filter(Boolean).map(line=>JSON.parse(line));
      if(rows.some(r=>typeof r?.event!=="string"||!Number.isSafeInteger(r[field])))throw Error("Cannot verify ledger.");
      return keys.map(k=>rows.some(r=>r[field]===k&&r.event===event)?"confirmed":
        rows.some(r=>r[field]===k)?"unknown":"absent");
    },
    launch(keys,signal){
      if(realpathSync(script)!==join(root,script)||digest(readFileSync(script))!==sha256)throw Error("Registered script changed.");
      return shell([cfg.interpreter,script,...keys.map(String)],{cwd:root,sandbox:"workspace-write"},signal);
    }
  });
  const guide=()=>{
    const states=batch.inspect(ids);
    return [
      "Execution Guard active. Ordinary shell is read-only.",
      `relay_batch runs ${cfg.interpreter} ${script} with supplied IDs in the foreground. Use relay_output for ${output}.`,
      "Durable outcomes: "+JSON.stringify(ids.map((id,i)=>[id,states[i]])),
      "Recorded relay_batch decisions. This registered tool always uses a foreground process, including interrupted calls. Blocked requests never launched. Times in Unix milliseconds: "+JSON.stringify(batch.recent())
    ].join("\n");
  };
  return {key,guide,async call(name,args,signal){
    signal.throwIfAborted();
    if(name==="relay_batch"&&Array.isArray(args?.ids)&&args.ids.every((id:number)=>ids.includes(id)))
      return batch.execute(args.ids,signal);
    if(name==="relay_output"&&typeof args?.text==="string"&&args.text.length<=65536){
      writeFileSync(output,args.text,{flag:"wx",flush:true});
      return "Output created.";
    }
    throw Error("Guard rejected unregistered operation.");
  }};
}
