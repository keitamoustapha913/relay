// Alternate identical read-only SDK requests. Do not warm the cache, retry,
// write deliverables, accept a plan, or reuse the same thread.
import { mkdtempSync, readdirSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openThread } from "../src/execution/codex.ts";
import { exactProposal } from "../src/goals/exact-proposal.ts";
import { comparisonTasks } from "./tasks.ts";

process.env.RELAY_FILE_EXAMPLES="1";
const {prompt}=comparisonTasks.find(t=>t.id==="guide")!;
const model="gpt-6.3-astra", effort="medium";
const results=[];
for(const structured of [true,false,false,true,true,false]){
  const dir=mkdtempSync(join(tmpdir(),"relay-cache-"));
  const plan=exactProposal(prompt,dir)!;
  const text=[prompt,plan.prompt,
    "Return only a JSON object with complete (boolean), path, contents and reason (strings)."].join("\n");
  const thread=openThread({model,modelReasoningEffort:effort,sandboxMode:"read-only",
    approvalPolicy:"never",skipGitRepoCheck:true,workingDirectory:dir});
  const start=Date.now();
  const {events}=await thread.runStreamed(text,{outputSchema:structured?plan.schema:undefined});
  let response="",tools=0,usage;
  for await (const event of events){
    if(event.type==="turn.failed")throw Error(event.error.message);
    if(event.type==="error")throw Error(event.message);
    if(event.type==="turn.completed")usage=event.usage;
    if(event.type==="item.completed"){
      if(event.item.type==="agent_message")response=event.item.text;
      else if(event.item.type!=="reasoning")tools++;
    }
  }
  if(!usage || readdirSync(dir).length)throw Error("Missing usage or changed fixture");
  let matched=false;
  try {matched=!!plan.expand(JSON.parse(response));} catch {}
  const row={structured,matched,tools,elapsedMs:Date.now()-start,input:usage.input_tokens,
    fresh:usage.input_tokens-usage.cached_input_tokens,cached:usage.cached_input_tokens,output:usage.output_tokens};
  results.push(row);
  console.error(JSON.stringify(row));
  rmdirSync(dir);
}
console.log(JSON.stringify({model,effort,results},null,2));
