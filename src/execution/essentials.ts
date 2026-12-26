import type {Message} from "../sharing/conversation.ts";
import type {Goal} from "../goals/goal.ts";
import {receiptEvidence} from "../goals/receipt-check.ts";
import {observations,type readProgress} from "../runtime/journal.ts";

export type ProgressContext = {run:string; bytes:number; evidence:()=>string};

type Progress=ReturnType<typeof readProgress>;

// Activity advances on actions and file changes, never just on pause/resume.
export function reconcileProgress(goal:Goal, progress:Progress) {
  const receipts=receiptEvidence(goal,progress.files.map(f=>f.file));
  const changed=goal.checkpointActivity===undefined
    ? !!(progress.completed || progress.failed || progress.interrupted || progress.running.length || progress.files.length)
    : goal.checkpointActivity!==(progress.activity??0);
  if(!changed || goal.status==="done") {
    delete goal.reconciled;
    return receipts;
  }
  const ids=receipts?.lastIds;
  const contiguous=receipts?.key==="page" && ids?.length===receipts.entries && ids.every((id,i)=>id===i+1);
  const observed=observations(progress);
  const last=observed.running.at(-1)??observed.recent.at(-1);
  const action=last && [last.label??last.invocation??last.kind,last.state,last.exit!=null && "exit "+last.exit].filter(Boolean).join(" · ");
  const files=(observed.files??[]).slice(-4).map(f=>f.change+" "+f.file).join(", ");
  const recorded=contiguous ? "Pages 1 through "+receipts.entries+" are recorded in "+receipts.file+"."
    : receipts && ids?.length
    ? receipts.file+" records "+receipts.entries+" entries. Latest "+receipts.key+" values: "+ids.join(", ")+"."
        : ["Activity since the last report needs verification.",action,files].filter(Boolean).join(" ");
  goal.reconciled={
    current:"Checking work since the last report.",verified:recorded,decisions:"",
    remaining:"Verify current results against the goal and continue unfinished work.",
    next:"Check the workspace before retrying any unfinished action."
  };
  return receipts;
}

export function promptContext(run:string,progress:Progress):ProgressContext {
  return {run,bytes:progress.agentOutputBytes??0,evidence:()=>JSON.stringify(observations(progress))};
}

export function goalContext(goal:Goal, progress:Progress):ProgressContext {
  return {
    run:goal.reportRun!, bytes:progress.agentOutputBytes??0,
    evidence:()=>{
      const receipts=reconcileProgress(goal,progress);
      return JSON.stringify({
        task:goal.objective.slice(0,1200),
        revisions:goal.specification?.clarifications?.slice(-3).map(s=>s.slice(0,500)),
        status:goal.status, checkpoint:goal.reconciled??goal.note, checkpointStale:!!goal.reconciled, pending:goal.pending?.slice(-2).map(s=>s.slice(0,500)),
        completedActions:progress.completed, interruptedActions:progress.interrupted,
        ...observations(progress), receipts,
        checkedSteps:goal.autonomous?.evidence?.flatMap((v,i)=>v?[i+1]:[]),
        assignment:goal.pair?.step, strategy:goal.autonomous?.plan?.schedule?.strategy,
      });
    },
  };
}

// Rebuild from source messages, never from earlier generated summaries.
// Older goal records predate kind, so treat unmarked replies in this run as reports.
export function narrativeHistory(messages:Message[], run:string) {
  let excludedReports=0, acknowledgements=0;
  const history:Message[]=[];
  for(let i=0;i<messages.length;i++){
    const m=messages[i];
    if(m.who==="Report" || (m.who==="Relay" && m.run===run && m.kind!=="discussion")){
      excludedReports++;
      continue;
    }
    const next=messages[i+1];
    const ack=m.who==="You" && m.text.match(/(?:^|[.!?]\s+)(?:please )?reply only ([\w-]+)[.!]?\s*$/i);
    if(ack && next?.who==="Relay" && next.text.trim()===ack[1]){
      const text=m.text.slice(0,ack.index).trim();
      if(text)history.push({...m,text});
      acknowledgements++;
      i++;
    } else history.push(m);
  }
  return {history,excludedReports,acknowledgements};
}

// Select the first request, recent corrections and recent user directions in order.
export function essentials(messages:Message[]) {
  const selected=new Map<number,string>();
  let space=8000;
  function keep(i:number) {
    const m=messages[i];
    if(!m || selected.has(i) || space<128)return;
    const n=Math.min(1800,space);
    const text=m.text.length<=n ? m.text : (m.text.slice(0,n/2)+" … "+m.text.slice(-n/2)).toWellFormed();
    selected.set(i,text);
    space-=text.length;
  }
  keep(messages.findIndex(m=>m.who==="You"));
  for(let i=messages.length-1;i>=0 && space>=128;i--)
    if(messages[i].who==="You" && /^\s*correction\s*:/i.test(messages[i].text)) keep(i);
  for(let i=messages.length-1;i>=0 && space>=128;i--)
    if(messages[i].who==="You" && messages[i].text.length<=1800)keep(i);
  return [...selected.entries()].sort(([a],[b])=>a-b).map(([,s])=>s);
}
