import { readdirSync, lstatSync } from "node:fs";
import { shell, readCommands } from "../execution/tools.ts";
import { listProposal } from "./list-plan.ts";
import { exactProposal } from "./exact-proposal.ts";
import { checkOriginal } from "./specification.ts";
import { approvedDocument } from "./autonomous.ts";
import { contract } from "./contracts.ts";
import { methodForRule, ruleFor, compileRule, ruleClauses } from "./local-rules.ts";
import { toolEvidence, privateCommand, type Evidence } from "./evidence.ts";
import { nameResult, resolve } from "./receipts.ts";
import { metric } from "./performance.ts";
import type { Goal } from "./goal.ts";

// Fixed program, data-only arguments. Exclusive creation also closes the
// race between inspecting the directory and opening the destination.
const writer = `import sys,base64
for path,value in zip(sys.argv[1::2],sys.argv[2::2]):
    with open(path,"xb") as f: f.write(base64.b64decode(value,validate=True))`;

type File = {path:string;value:string};
export async function createExact(path: string, value: string, signal: AbortSignal) {
  return (await createFiles([{path,value}],signal))?.[0];
}

export async function createFiles(files: File[], signal: AbortSignal) {
  if (process.platform !== "linux" || !files.length || files.length>32 ||
      new Set(files.map(f=>f.path.toLowerCase())).size!==files.length ||
      files.some(({path,value})=>!/^\w[\w.-]*$/.test(path) || path.length>255 ||
        privateCommand(path) || !value || value.length>240 || !value.isWellFormed()) ||
      readdirSync(".").length) return;
  const command = ["/usr/bin/python3","-I","-S","-c",writer,
    ...files.flatMap(({path,value})=>[path,Buffer.from(value).toString("base64")])];
  const result = await shell(command,{sandbox:"workspace-write"},signal);
  if (result !== "Exit 0\n") return;
  const receipts: Evidence[] = [];
  if (files.some(f=>!lstatSync(f.path).isFile())) return;
  const commands=files.map(f=>["cat",f.path]);
  for await (const read of readCommands(commands,signal)) {
    const i=receipts.length;
    const {path,value}=files[i];
    signal.throwIfAborted();
    if (!lstatSync(path).isFile()) return;
    const method = "cat " + path;

    if (read !== "Exit 0\n" + value) return;
    const receipt = toolEvidence({type:"commandExecution",command:method,status:"completed",
      exitCode:0,cwd:process.cwd(),aggregatedOutput:read.slice(7)},"read-only");
    if (!receipt) return;
    nameResult(receipt,i+1);
    receipts.push(receipt);
    if (resolve("@E"+(i+1),receipts) !== receipt) return;
  }
  if (receipts.length!==files.length || readdirSync(".").length !== files.length || files.some(f=>!lstatSync(f.path).isFile())) return;
  return receipts;
}

export async function exactExecution(goal:Goal, ids:string[], signal:AbortSignal) {
  const state=goal.autonomous, spec=goal.specification;
  if (!state?.approved || !state.plan || state.plan.steps.length!==1 || !spec?.verification ||
      goal.step || goal.pair || goal.adaptive || goal.guardKey || goal.references.length ||
      goal.planningReplies?.length!==1 || state.revisions.length || state.previous?.length ||
      state.amendment || state.partial || state.review || state.recovery || state.execution?.hold ||
      state.execution?.change || state.execution?.finding || goal.pending?.length ||
      !spec.requirements?.length || spec.protocol?.request!==goal.objective ||
      !ids.length || ids.length!==spec.verification.checks.length) return;
  checkOriginal(goal);
  approvedDocument(goal);
  const quotes=ruleClauses(goal.objective);
  if (quotes.length!==spec.requirements.length || quotes.length>32) return;
  const proposal=quotes.length===1 ? exactProposal(goal.objective)?.expand(JSON.parse(goal.planningReplies[0])) : undefined;
  const prepared = proposal && "result" in proposal ? proposal.result as {steps:string[],understanding:string}
    : quotes.length>1 && spec.reading ? listProposal(goal.objective,spec.reading) : undefined;
  if (!prepared || prepared.steps[0]!==state.plan.steps[0] ||
      prepared.understanding!==state.plan.understanding) return;
  const files: File[]=[];
  const verification=[];
  const trackedFiles=[];
  for(const [i,quote] of quotes.entries()){
    const rule=compileRule(quote);
    const row=spec.requirements[i];
    const checks=spec.verification.checks.filter(c=>c.requirement===row.id);
    if (row.quote!==quote || rule?.kind!=="file" || rule.test.op!=="exact" || !checks.length ||
        checks.some(c=>!ids.includes(c.id) || c.reports.length ||
          JSON.stringify(ruleFor(spec,contract(spec,c)))!==JSON.stringify(rule))) return;
    files.push({path:rule.path,value:rule.test.value});
    verification.push({artifact:rule.path,method:methodForRule(rule),receipt:"@E"+(i+1),directIds:checks.map(c=>c.id)});
    trackedFiles.push({file:rule.path,requirements:[row.id]});
  }
  if (new Set(verification.flatMap(v=>v.directIds)).size!==ids.length) return;
  const receipts=await createFiles(files,signal);
  if (!receipts) throw Error("Exact edit was not confirmed. Inspect the workspace before continuing.");
  const action="Created "+(files.length===1 ? files[0].path : files.length+" files")+" without replacing any existing file.";
  const bytes=files.reduce((sum,f)=>sum+Buffer.byteLength(f.value),0);
  const check="Separate readback matched all "+bytes+" bytes. No other files appeared.";
  metric("worker.localExact",{checks:ids.length,files:files.length});
  return {
    response:JSON.stringify({status:"done",current:action,verified:check,decisions:"Used the exact approved contents.",
      remaining:"",next:"",missing:"",actions:[action],evidence:[check],reviewedChecks:ids,
      artifacts:[{step:1,files:files.map(f=>f.path)}],trackedFiles,verification,
      discoveries:[],observations:[]}),
    receipts,observations:receipts,included:0,unsent:[] as string[],compacted:false,
  };
}
