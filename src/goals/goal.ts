import {inspectionLines} from "./inspection.ts";
import {decodeRecord,encodeRecord,damaged} from "./record.ts";
import {approvedDocument} from "./autonomous.ts";
import {inspectSaved,completionLine} from "./completion.ts";
import {regressionLines} from "./regression.ts";
import {assessment,counts,saveStates,ensureChecks} from "./verification.ts";
import {changeGuide} from "./changes.ts";
import {collect,explain,discoveryContext} from "./governing.ts";
import {checks} from "./observations.ts";
import { checkOriginal,indexes,requirementList, sourcePath, sourceGuide, type Specification } from "./specification.ts";
import { metrics } from "../adaptive/schedule.ts";
import { output as terminalOutput } from "../terminal/output.ts";
import { rmSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import type { UserInput } from "@openai/codex-sdk";

import {fields,checkpointSchema} from "./checkpoint-schema.ts";
export {checkpointSchema};
type Note = Record<typeof fields[number], string>;
export type ChatLine = { who: "You" | "Agent"; text: string };
export type Goal = {
  reviewDiagnostics?: string[];
  continuous?: import("./continuous.ts").Timeline;
  guardKey?:string;
  scopedFile?:string;
  specification?: Specification;
  adaptive?: import("../adaptive/schedule.ts").Adaptive;
  reportRun?: string;
  planningReplies?: string[];
  pair?: import("../pair/pair.ts").Pair;
  autonomous?: import("./autonomous.ts").Autonomous;
  objective: string;
  references: string[];
  step: number;
  status: "continue" | "blocked" | "done" | "paused";
  note?: Note;
  checkpointActivity?:number;
  reconciled?:Note;
  finalAnswer?: string;
  receiptRetry?: boolean;
  pending?: string[];
  chat?: ChatLine[];
};

export const directory = resolve(process.env.CODEX_HOME || resolve(homedir(), ".codex"), "terminal-goals");

// Never expose a damaged payload to the planner, terminal or save path.
function unavailable(issue:string):Goal{
  return {objective:"Saved goal unavailable",references:[],status:"blocked",step:0,
    specification:{id:"",files:[],integrityIssue:issue}};
}
export function restoreGoal(goal:Goal,legacy:boolean,root=process.cwd()){
  if(typeof goal?.objective!=="string"||!Array.isArray(goal.references)||!Number.isInteger(goal.step)||
    !["continue","blocked","done","paused"].includes(goal.status))throw Error(damaged);
  const spec=goal.specification;
  if(spec){
    if(!Array.isArray(spec.files))throw Error(damaged);
    checkOriginal(goal);
    if(spec.indexDigest)indexes(goal);
    if(legacy){
      // Earlier formats had no whole-record checksum. Retain the reports
      // for context, but no legacy pass, waiver or cached verdict is proof.
      for(const check of spec.verification?.checks??[]){
        for(const report of check.reports)delete report.audit;
      }
      for(const sample of [...(spec.observations??[]),...(spec.earlierChecks??[])])delete sample.audit;
      for(const d of spec.discoveries??[])delete d.audit;
      if(spec.reviews)spec.reviews.cache=[];
    }
    if(!spec.verification&&spec.requirements?.some(r=>r.revision))ensureChecks(spec);
    const issue=inspectSaved(goal,root);
    if(issue)return goal;
    if(spec.verification)saveStates(spec);
  }
  if(goal.autonomous?.approved)approvedDocument(goal);
  return goal;
}

export function loadGoal(id: string | null): Goal | undefined {
  if (!id) return;
  const path = resolve(directory, id + ".json");
  if(!existsSync(path))return;
  try{
    const {data,legacy}=decodeRecord<Goal>("goal:"+id,readFileSync(path,"utf8"));
    return restoreGoal(data,legacy);
  }catch{return unavailable(damaged);}
}

export function clearGoal(id: string) {
  rmSync(resolve(directory, id + ".json"), { force: true });
}

export function saveGoal(id: string, goal: Goal) {
  if(goal.specification?.integrityIssue)throw Error(goal.specification.integrityIssue);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const path = resolve(directory, id + ".json");
  saveStates(goal.specification);
  const temp = path + "." + process.pid + ".tmp";
  writeFileSync(temp, encodeRecord("goal:"+id,goal), { mode: 0o600, flush:true });
  renameSync(temp, path);
}

export function goalTitle(goal: Goal) {
  return goal.specification?.clarifications?.length && !goal.autonomous
    ? "Updated requirements · /goal review" : goal.objective;
}

export function showGoal(goal: Goal, deferAnswer=false) {
  if(goal.specification?.integrityIssue)return terminalOutput.error(goal.specification.integrityIssue);
  const report=goal.specification?checks(goal.specification):[];
  const status = { continue: "Step finished", blocked: "Needs attention", done: report.length?"Work finished":"Goal reached", paused: "Paused" };
  if (goal.finalAnswer && goal.status === "done") {
    terminalOutput.log(status.done, "·", goal.step, "steps saved");
    if (goal.specification?.verification) terminalOutput.log(counts(assessment(goal.specification)));
    if (!deferAnswer) terminalOutput.log(goal.finalAnswer);
    return;
  }
  terminalOutput.log(`Your goal: ${goalTitle(goal)}\n${status[goal.status]} · ${goal.step} ${goal.step === 1 ? "step" : "steps"} saved`);
  if(goal.specification?.verification)terminalOutput.log(counts(assessment(goal.specification)));
  if(goal.specification?.verification && goal.status!=="continue")terminalOutput.log(completionLine(goal));
  if(goal.status!=="continue")for(const line of inspectionLines(goal.specification))terminalOutput.log(line);
  if(goal.specification?.regression)for(const line of regressionLines(goal.specification).slice(0,2))terminalOutput.log(line);
  for(const line of report)terminalOutput.log(line);
  if (goal.references.length) terminalOutput.log("Files you provided:", goal.references.join(", "));
  if (goal.specification) terminalOutput.log(goal.autonomous?.approved?"Approved requirements ·":"Draft requirements ·", goal.specification.requirements?.length ?? "pending", "· /goal review");
  if (goal.pair) {
    const { planner, builder } = goal.pair;
    terminalOutput.log(`Planner: ${planner.model} · ${planner.modelReasoningEffort}   Builder: ${builder.model} · ${builder.modelReasoningEffort}`);
  }
  if (goal.autonomous) {
    const { evidence, approved, review } = goal.autonomous;
    if (approved && evidence) terminalOutput.log(`Plan: ${evidence.filter(Boolean).length} of ${evidence.length} steps checked${review ? " · reviewing results" : ""}`);
    else terminalOutput.log("Waiting for plan approval.");
    const partial=goal.autonomous.partial;
    if(partial)terminalOutput.log("Limited approval · Original steps "+partial.numbers.join(", ")+" only. "+(partial.original.steps.length-partial.numbers.length)+" on hold. Use /goal review for details.");
  }
  if (goal.adaptive) terminalOutput.log(metrics(goal.adaptive,goal.autonomous?.plan?.schedule,goal.specification?.inspection?.tokens));
  const note=goal.reconciled??goal.note;
  if (!note) return;
  const labels = { current: "Progress", verified: "What worked", decisions: "What we learned", remaining: "Still left", next: "Next" };
  for (const key of fields) if (note[key]) terminalOutput.log(labels[key] + ":", note[key]);
}

export function referencePath(input: string) {
  const path = resolve(input.replace(/^~(?=\/|$)/, homedir()));
  if (!statSync(path).isFile()) throw new Error("Expected a file: " + path);
  return path;
}

export const defaultGoalSchema={
  ...checkpointSchema,
  required:[...checkpointSchema.required,"revise","finalAnswer"],
  properties:{...checkpointSchema.properties,revise:{type:"boolean"},finalAnswer:{type:"string"}},
};

// Include the full handoff on every turn, even if Codex compacted the previous one.
export function handoff(goal: Goal, guidance = "", continuous = false): UserInput[] {
  const spec = goal.specification;
  // Keep the entire small input list visible across switches and compaction.
  const list = spec?.brief && spec.files[0]?.copy
    ? readFileSync(sourcePath(spec,spec.files[0]),"utf8").trim().split(/\s+/) : [];
  const roots = !goal.autonomous && spec?.graph
    ? spec.requirements?.filter(r => r.meaning?.scope?.feature).map(r => r.id) : undefined;
  const summary = [roots?.length ? explain(collect(spec!,roots),false).join("\n") : "", !goal.autonomous && discoveryContext(spec)].filter(Boolean).join("\n");
  const input: UserInput[] = [{
    type: "text",
    text: `Goal: ${spec?.clarifications?.length && !goal.autonomous ? "Use the current reviewed requirements below. Later corrections supersede earlier values throughout the work and reply. Do not repeat replaced values." : goal.objective}

Honor later user corrections recorded in the note,
even when they replace parts of that request. The newest user guidance takes priority. Apply messages received during
work before declaring completion. Carry any lasting changes forward in the decisions field.
${continuous ? "Continue through the entire approved plan in this turn, including verification and repairs." : "Work autonomously on one substantial milestone toward the goal. A completed milestone is not completion of the whole goal."} For separate foreground launches issue one direct command per item, with no shell wrapper, loop or pipeline. Wait for each to finish. Check the actual state first.
Use the referenced files as source material and read them as needed. Respect the user's scope.
Reference paths: ${JSON.stringify(goal.references)}
${list.length ? "Complete saved input list ("+list.length+" entries): "+JSON.stringify(list)+". Check the result against this entire list before declaring completion. A partial checkpoint does not shorten the requested scope." : ""}
${goal.autonomous ? "" : requirementList(goal)}${summary ? "\n"+summary : ""}
${goal.autonomous?"":changeGuide(goal)}
${spec&&!goal.autonomous?"Set revise=true only when a new message changes a requirement. Stop at a safe checkpoint before implementing the correction so Relay can update the saved rules. Otherwise return revise=false.":""}
${spec && !goal.autonomous ? "Corrections in order, newest wins: "+JSON.stringify(spec.clarifications ?? [])+"\nWhen done, put the complete user-facing reply in finalAnswer. Honor exact output formatting there, including required endings. Use only current values. Leave next empty when done and finalAnswer empty while working. Do not put the answer in next." : ""}
${goal.reconciled ? "Historical note only. Preserve corrections and decisions, ignore prior progress and next actions: "+JSON.stringify(goal.note) : ""}
Latest checkpoint: ${JSON.stringify(goal.reconciled ?? goal.note ?? null)}
User guidance for this step: ${guidance || "none"}

The user is a beginner. Write all progress messages and note fields in plain everyday language.
If a technical word is necessary, explain it immediately in simple words. Avoid raw commands,
codes and unexplained abbreviations. Before starting work and when changing tasks, tell the user
what you are doing in a short commentary message using these three plain lines:
Now: what you are doing and why
Finished: cumulative verified progress across turns and backend changes. Keep earlier verified work while rechecking. Use "Nothing yet" only when nothing has been established.
Left: concrete tasks still needed to meet the goal
Keep each line under 100 characters and update it as work progresses.
For an important discovery, fix or blocker, add a Report: line in everyday language explaining what changed, why it matters, what you checked and what comes next in up to 60 words. Never include secrets.
When the user sends a message during work or provides new guidance, reply immediately
in a separate commentary message starting with "Reply: ". Answer their question or
briefly explain how you will apply their correction. Keep it short and easy to understand.
Do not use Reply for routine progress updates. Continue working after replying.
Use short sentences. Put the most useful information first in each field.
Do the work and verify it. Replace the entire rolling note, retaining still-relevant facts.
In current describe what changed and why it matters in one short sentence for the progress report. Keep verified and next to one sentence each.
Keep each field under 800 characters. Include current progress, verified results and evidence,
decisions and lessons, remaining targets, and next action. Use "continue" when more work
can proceed, "blocked" only for a genuine blocker (explain what is needed), or "done"
only when all requested results are verified. For done, summarize deliverables in current.`,
  }];
  return [...input, ...referenceInputs(goal)];
}

export function referenceInputs(goal: Goal, includePaths = true) {
  const input: UserInput[] = [];
  if (includePaths && goal.specification?.files.length) input.push({type:"text",text:sourceGuide(goal)});
  const paths = goal.specification ? goal.specification.files.filter(file=>file.copy).map(file=>sourcePath(goal.specification!,file)) : goal.references;
  for (const path of paths) {
    referencePath(path);
    if (/\.(png|jpe?g|webp|gif)$/i.test(path)) input.push({ type: "local_image", path });
  }
  return input;
}

export function checkpoint(goal: Goal, response: string): Goal {
  const result = JSON.parse(response);
  if (!["continue", "blocked", "done"].includes(result.status)) throw new Error("Invalid goal status.");
  const note = {} as Note;
  for (const key of fields) {
    if (typeof result[key] !== "string") throw new Error("Missing checkpoint field: " + key);
    note[key] = Array.from(result[key].trim()).slice(0, 800).join("");
  }
  if (!note.current || (result.status === "done" && !note.verified)) throw new Error("Missing progress or verification.");
  if (!goal.autonomous && result.status === "continue" && JSON.stringify(note) === JSON.stringify(goal.note)) {
    throw new Error("No change since the previous checkpoint.");
  }
  const finalAnswer = !goal.autonomous && !goal.pair && result.status==="done" && typeof result.finalAnswer==="string"
    ? result.finalAnswer.trim() || undefined : undefined;
  return { ...goal, step: goal.step + 1, status: result.status, note, finalAnswer };
}
