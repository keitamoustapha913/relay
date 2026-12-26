import type {UserInput} from "@openai/codex-sdk";
import type {Message} from "../sharing/conversation.ts";
import {essentials} from "../execution/essentials.ts";

export function compactionResult(previous:number, current?:{used:number;limit:number}){
  return {freed:current ? previous-current.used : undefined,
    fresh:!!current && current.limit>0 && current.used>=current.limit*0.7};
}

// The current input already contains the plan, assignment, checkpoint and evidence.
// Carry user directions separately without replaying old planner/builder turns.
export function recoveryInput(input:UserInput[],messages:Message[]){
  const seen=new Set<string>();
  const result=input.filter(item=>{
    if(item.type!=="text")return true;
    if(seen.has(item.text))return false;
    seen.add(item.text);
    return true;
  });
  const directions=essentials(messages).filter(s=>!input.some(i=>i.type==="text" && i.text.includes(s)));
  if(directions.length)result.push({type:"text",text:"Earlier user context only. Keep applicable corrections. Current instructions override past requests. "+JSON.stringify(directions)});
  return result;
}

export class ContextStall extends Error {}

// Only restart a read-only sequence. An unfamiliar command, an edit or an
// external tool can have effects that a fresh thread cannot safely infer.
export function pressureWatch(){
  let high=false, unsafe=false, last="";
  const active=new Set<string>();
  const reads=new Set<string>();
  return {
    usage(used:number,limit:number){
      high=limit>0 && used>=limit*0.7;
      if(!high){last="";reads.clear();}
    },
    item(item:{type:string;id?:string;command?:string;aggregatedOutput?:string;exitCode?:number},done:boolean){
      if(item.type==="contextCompaction" && done){
        const key=JSON.stringify([...reads].sort());
        const stalled=high && !unsafe && !active.size && reads.size>0 && key===last;
        last=high ? key : "";
        reads.clear();
        return stalled;
      }
      if(item.type==="commandExecution"){
        if(!done){if(item.id)active.add(item.id);return false;}
        if(item.id)active.delete(item.id);
        const cmd=item.command?.replace(/^\/(?:usr\/)?bin\/(?:ba|z)?sh -l?c '([^']+)'$/,"$1");
        if(cmd && /^(?:cat|ls|stat|wc)(?: [-\w./]+)+$/.test(cmd) && item.aggregatedOutput!==undefined){
          reads.add(JSON.stringify([cmd,item.exitCode,item.aggregatedOutput]));
        }else unsafe=true;
      }else if(["fileChange","mcpToolCall","dynamicToolCall","collabAgentToolCall"].includes(item.type))unsafe=true;
      return false;
    }
  };
}
