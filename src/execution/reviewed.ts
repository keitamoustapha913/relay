import { PassThrough } from "node:stream";
import type { ThreadEvent, ThreadOptions, Usage } from "@openai/codex-sdk";
import type { Review } from "../codex/approvals.ts";
import { goalTurn } from "../goals/goal-turn.ts";
import type { SessionThread } from "./workflows.ts";

// Reuse the bidirectional goal transport where codex exec cannot answer server requests.
export function reviewedThread(cli:string, options:ThreadOptions, id:string|null,
  review:Review, executor=false):SessionThread {
  return {
    get id() { return id; },
    async runStreamed(input,turn={}) {
      const events=new PassThrough({objectMode:true});
      const stop=new AbortController();
      const signal=turn.signal ? AbortSignal.any([turn.signal,stop.signal]) : stop.signal;
      const push=(event:ThreadEvent)=>events.write(event);
      const inputs=typeof input==="string" ? [{type:"text" as const,text:input}] : input;
      let usage:Usage|undefined;
      const run=goalTurn(cli,id,options,undefined,inputs,signal,
        {review,pending:[],notice:"",chat:[],draft:"",onUsage:value=>{usage=value;}},
        threadId=>{ id=threadId; push({type:"thread.started",thread_id:threadId}); },
        (item,complete)=>{push({type:complete ? "item.completed" : "item.started",item});},
        turn.outputSchema ?? null,executor ? "isolated" : undefined,options.workingDirectory)
        .then(()=>{
          if (usage) push({type:"turn.completed",usage});
          events.end();
        },error=>{ events.destroy(error); });
      async function* read():AsyncGenerator<ThreadEvent> {
        try { yield* events; }
        finally { stop.abort(); await run; }
      }
      return {events:read()};
    }
  };
}
