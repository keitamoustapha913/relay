import { readdirSync } from "node:fs";
import { shell } from "../execution/tools.ts";
import { exactProposal } from "./exact-proposal.ts";
import { checkOriginal } from "./specification.ts";
import { approvedDocument } from "./autonomous.ts";
import { contract } from "./contracts.ts";
import { methodForRule, ruleFor, compileRule } from "./local-rules.ts";
import { toolEvidence, privateCommand } from "./evidence.ts";
import { nameResult, resolve } from "./receipts.ts";
import { metric } from "./performance.ts";
import type { Goal } from "./goal.ts";

// Fixed program, data-only arguments. Exclusive creation also closes the
// race between inspecting the directory and opening the destination.
const writer = `import sys,base64
with open(sys.argv[1],"xb") as f: f.write(base64.b64decode(sys.argv[2],validate=True))`;

export async function createExact(path: string, value: string, signal: AbortSignal) {
  if (process.platform !== "linux" || !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(path) ||
      privateCommand(path) || readdirSync(".").length || !value || value.length > 240) return;
  const command = ["/usr/bin/python3","-I","-S","-c",writer,path,Buffer.from(value).toString("base64")];
  const result = await shell(command,{sandbox:"workspace-write"},signal);
  if (result !== "Exit 0\n") return;
  const method = "cat " + path;
  const read = await shell(method,{sandbox:"read-only"},signal);
  if (read !== "Exit 0\n" + value) return;
  const files = readdirSync(".");
  if (files.length !== 1 || files[0] !== path) return;
  const receipt = toolEvidence({type:"commandExecution",command:method,status:"completed",
    exitCode:0,cwd:process.cwd(),aggregatedOutput:read.slice(7)},"read-only");
  if (!receipt) return;
  nameResult(receipt,1);
  if (resolve("@E1",[receipt]) !== receipt) return;
  return receipt;
}

export async function exactExecution(goal:Goal, ids:string[], signal:AbortSignal) {
  const state=goal.autonomous, spec=goal.specification;
  if (!state?.approved || !state.plan || state.plan.steps.length!==1 || !spec?.verification ||
      goal.step || goal.pair || goal.adaptive || goal.guardKey || goal.references.length ||
      goal.planningReplies?.length!==1 || state.revisions.length || state.previous?.length ||
      state.amendment || state.partial || state.review || state.recovery || state.execution?.hold ||
      state.execution?.change || state.execution?.finding || goal.pending?.length ||
      spec.requirements?.length!==1 || spec.protocol?.request!==goal.objective ||
      !ids.length || ids.length!==spec.verification.checks.length) return;
  checkOriginal(goal);
  approvedDocument(goal);
  const proposal=exactProposal(goal.objective)?.expand(JSON.parse(goal.planningReplies[0]));
  const prepared = proposal && "result" in proposal ? proposal.result as {steps:string[],understanding:string} : undefined;
  if (!prepared || prepared.steps[0]!==state.plan.steps[0] ||
      prepared.understanding!==state.plan.understanding) return;
  const rule=compileRule(goal.objective);
  if (rule?.kind!=="file" || rule.test.op!=="exact" ||
      spec.verification.checks.some(c=>!ids.includes(c.id) || c.reports.length ||
        JSON.stringify(ruleFor(spec,contract(spec,c)))!==JSON.stringify(rule))) return;
  const receipt=await createExact(rule.path,rule.test.value,signal);
  if (!receipt) throw Error("Exact edit was not confirmed. Inspect the workspace before continuing.");
  const action="Created "+rule.path+" without replacing any existing file.";
  const check="A separate read matched all "+Buffer.byteLength(rule.test.value)+" bytes. No other files appeared.";
  metric("worker.localExact",{checks:ids.length});
  return {
    response:JSON.stringify({status:"done",current:action,verified:check,decisions:"Used the exact approved contents.",
      remaining:"",next:"",missing:"",actions:[action],evidence:[check],reviewedChecks:ids,
      artifacts:[{step:1,files:[rule.path]}],trackedFiles:[{file:rule.path,requirements:[spec.requirements[0].id]}],
      verification:[{artifact:rule.path,method:methodForRule(rule),receipt:"@E1",directIds:ids}],
      discoveries:[],observations:[]}),
    receipts:[receipt],observations:[receipt],included:0,unsent:[] as string[],compacted:false,
  };
}
