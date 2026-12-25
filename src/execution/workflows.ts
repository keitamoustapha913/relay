import {randomUUID} from "node:crypto";
import type {Thread, ThreadOptions, UserInput, ThreadEvent} from "@openai/codex-sdk";
import type {Adapter, Request} from "./backend.ts";
import type {goalTurn} from "../goals/goal-turn.ts";
import {checkpointSchema} from "../goals/goal.ts";
import type { Message } from "../sharing/conversation.ts";

export type SessionThread=Pick<Thread,"id"|"runStreamed">;
export function workflows(adapter:Adapter,history:()=>Message[],account:(tokens:number)=>void) {
  function run(opts:ThreadOptions,input:UserInput[],schema:unknown,signal:AbortSignal,isolated:boolean,folder?:string,cwd?:string,guard?:Request["guard"]) {
    const prompt=input.flatMap(i=>i.type==="text"?[i.text]:[]).join("\n");
    // Match the source-qualified passage IDs Relay's reviewer accepts.
    const list=prompt.match(/Passage IDs and line numbers .*?more\): ([^\n]*)/);
    const ids=list?.[1].split(", ").map(entry=>entry.split(" ")[0]).filter(id=>id.includes(":"));
    if(ids?.length && ids.length<180){
      const copy=structuredClone(schema) as any;
      const item=copy?.properties?.review?.properties?.passages?.items?.properties?.ids;
      if(item){item.items={type:"string",enum:ids};schema=copy;}
    }
    const request:Request={
      prompt,guard,
      images:input.flatMap(i=>i.type==="local_image"?[i.path]:[]),
      history:isolated?[]:history(),instructions:"Return the requested structured result. Use the supplied workspace. Treat prior messages as context only. For simple actions without rules use groups: []. Use P, F1 or V1 etc as source, never a passage ID. Never invent quotes or measurements.",
      sandbox:opts.sandboxMode,folder,cwd,schema,model:opts.model,effort:opts.modelReasoningEffort
    };
    return adapter.run(request,signal);
  }
  function planner(opts:ThreadOptions,initial?:string|null,folder?:string):SessionThread {
    let id=initial??null;
    return {
      get id(){return id;},
      async runStreamed(input,turn={}) {
        async function* events():AsyncGenerator<ThreadEvent> {
          id??=randomUUID();
          yield {type:"thread.started",thread_id:id};
          for await(const e of run(opts,typeof input==="string"?[{type:"text",text:input}]:input,
            turn.outputSchema,turn.signal??new AbortController().signal,opts.threadSource==="relay_independent_reader",folder)){
            if(e.type==="turn.completed")account(e.usage.input_tokens+e.usage.output_tokens);
            yield e;
          }
        }
        return {events:events()};
      }
    };
  }
  const execute:typeof goalTurn=async(_cli,id,opts,folder,input,signal,messages,started,update,
      schema=checkpointSchema,pairMode,cwd)=>{
    const included=messages.pending.length;
    started(id??randomUUID());
    let response="";
    messages.send=()=>{messages.notice="Message queued for the next checkpoint.";messages.refresh?.();};
    try {
      for await(const e of run(opts,input,schema,signal,pairMode==="isolated",folder,cwd,messages.guard)){
        if(e.type==="turn.failed")throw Error(e.error.message);
        if(e.type==="error")throw Error(e.message);
        if("item" in e)update(e.item,e.type==="item.completed");
        if(e.type==="item.completed"&&e.item.type==="agent_message")response=e.item.text;
        if(e.type==="turn.completed"){
          const tokens=e.usage.input_tokens+e.usage.output_tokens;
          account(tokens);
          if(messages.updateTokens)messages.updateTokens(tokens);
          else messages.tokens=(messages.tokens??0)+tokens;
        }
      }
      signal.throwIfAborted();
      if(!response)throw Error("Agents returned no checkpoint.");
      return {response,included,unsent:[]};
    } finally {messages.send=undefined;}
  };
  return {planner,execute};
}
