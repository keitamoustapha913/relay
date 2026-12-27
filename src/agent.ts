import {startingInventory} from "./goals/workspace-context.ts";
import { exactExecution } from "./goals/exact-execution.ts";
import {compactionResult,ContextStall,recoveryInput} from "./codex/pressure.ts";
import {efficiency,eligible,contextChoice,batchWork,gapBrief,recoveryKey} from "./goals/efficiency.ts";
import {evidenceMode} from "./goals/evidence-mode.ts";
import {collectComparisons,receiptGuide,workerSources} from "./goals/receipts.ts";
import {nativeTurnUsage} from "./codex/turn-usage.ts";
import {connectedPlanner} from "./codex/planner.ts";
import {performanceMode, timer, metric, batchAdvice} from "./goals/performance.ts";
import {contextMode, corrections, fullHistory, recallGuide, workingContext} from "./goals/working-context.ts";
import { planningMemory, focusGuide, workSummary } from "./goals/focus.ts";
import { sharedWorkflows, workflowGuide } from "./goals/shared-workflow.ts";
import { groupedObservation, observationReportGuide, confirmedGuide, workReport, sharedReportGuide, compactReportGuide, dualGuide } from "./goals/work-report.ts";
import { guidanceMode, separateGuide, checksLine, gapGuide, specificGuide } from "./goals/guidance.ts";
import { continuousGuide, continuousSchema, refresh as refreshProgress, supervise, timeline } from "./goals/continuous.ts";
import { coversPlan, liveCriteriaOnly, reviewOffer, reviewed, withReview, reviewPrompt, finishReviewedTurn } from "./goals/review-turn.ts";
import { briefReview } from "./goals/brief-review.ts";
import { clearWorkerDrafts } from "./adaptive/files.ts";
import { understandingSchema } from "./goals/guidance.ts";
import { planIssue } from "./goals/adjudication.ts";
import {policy,planLines} from "./goals/contracts.ts";
import {linkTools} from "./goals/adequacy.ts";
import {authorityConflicts} from "./goals/source-authority.ts";
import {savedLogicIssues} from "./goals/governing.ts";
import {authorize} from "./goals/witness.ts";
import {completion,guardResume,inspectSaved} from "./goals/completion.ts";
import {inspect,capture,regressionGuide} from "./goals/regression.ts";
import {assessment,directIds,dualIds,ensureChecks,recordDiscoveries,recordVerification,verificationGuide,withVerification} from "./goals/verification.ts";
import {linkFiles,changeSummary} from "./goals/changes.ts";
import { reviseApproved, reviseDefault } from "./goals/revision.ts";
import { reconcileCounts, decide, decisionPrompt, decisionSchema, executionGuide, readySteps, reportConflict, waitForDecision, withConflict } from "./goals/execution.ts";
import { resumeReview } from "./goals/partial.ts";
import {checkReceipts} from "./goals/receipt-check.ts";
import {observationGuide,withObservations,observe,spentRecovery,checkCompletion} from "./goals/observations.ts";
import {seedRegistry} from "./goals/registry.ts";
import {needsRecheck,reviewBlocked} from "./goals/readiness.ts";
import { independentReading, type Reader } from "./goals/independent.ts";
import {finalReview, readingPrompt, understandingPrompt, reviewGuide} from "./goals/coverage.ts";
import {numbered, candidates} from "./goals/reconciliation.ts";
import {draftSchema, reviewSchema, retryReview} from "./goals/meaning.ts";
import { checkOriginal, forgetSpecification, preserve, requirementList, reviewRequest } from "./goals/specification.ts";
import { parseReview } from "./goals/review-error.ts";
import { independentInspection, lunaReader } from "./goals/inspection.ts";
import { openInspector, openSourceReader } from "./goals/inspector.ts";
import { countGuide, countHint, countMismatch, fileCounts, pairEvidence, snapshot, type Evidence } from "./goals/evidence.ts";
import { journalRuns, verificationOnly } from "./goals/ledger-facts.ts";
import { execute } from "./adaptive/run.ts";
import { agentList, startAgent, launch, type Runtime } from "./runtime/background.ts";
import {scopedEditor} from "./runtime/file-editor.ts";
import {codexGuardTools,protection} from "./runtime/guard.ts";
import { interruptedTestGap, journal,readProgress,describeProgress,reviewHistory,scopedCommands } from "./runtime/journal.ts";
import { checkpoints, describeWork, type Work } from "./runtime/checkpoint.ts";
import { Conversation, transcript, userPrompt } from "./sharing/conversation.ts";
import { Share } from "./sharing/share.ts";
import { parseVisual, visualGuide } from "./terminal/visual.ts";
import { Activity, readReports } from "./terminal/activity.ts";
import { randomUUID } from "node:crypto";
import { output as terminalOutput } from "./terminal/output.ts";
import { formatDirection } from "./pair/direction.ts";
import { describeAccess } from "./codex/access.ts";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { globSync, opendirSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { workspace, localChats } from "./codex/workspace.ts";
import { seedThread, compact, listSessions, renameSession, type Session } from "./codex/sessions.ts";
import { defaultGoalSchema, checkpointSchema, clearGoal, checkpoint, handoff, referenceInputs, loadGoal, saveGoal, showGoal, type Goal } from "./goals/goal.ts";
import { goalInput } from "./goals/goal-input.ts";
import { approve, approvedDocument, reusableSections, checkPlan, documentText, instructions, makePlan, planSchemaForWork } from "./goals/autonomous.ts";
import { builderSchema, syncAccess, builderResult, describe, pairedInput, plannerResult, plannerSchema, type Choice, type Pair } from "./pair/pair.ts";
import { goalTurn as nativeTurn, type Messages } from "./goals/goal-turn.ts";
import { liveProgress, addChat } from "./terminal/progress.ts";
import { linkBuilder, sessionUsage, totalTokens, printUsage, splitLabel, type Usage } from "./codex/usage.ts";
import { accent } from "./terminal/ui.ts";
import { createTerminal, menu } from "./terminal/terminal.ts";
import {preferences,apiModels} from "./execution/models.ts";
import {goalContext, promptContext, reconcileProgress, type ProgressContext} from "./execution/essentials.ts";
import {sessionData} from "./execution/session.ts";
import {workflows,type SessionThread} from "./execution/workflows.ts";
import { openThread as nativeThread, codexAdapter } from "./execution/codex.ts";
import { labels, selectBackend, type Backend, type Adapter } from "./execution/backend.ts";
import type { ThreadOptions, ModelReasoningEffort } from "@openai/codex-sdk";

type Model = {
  slug: string;
  description: string;
  visibility: string;
  context_window: number;
  effective_context_window_percent: number;
  default_reasoning_level: string;
  supported_reasoning_levels: { effort: ModelReasoningEffort; description: string }[];
};

const cli = fileURLToPath(import.meta.resolve("@openai/codex/bin/codex.js"));

function listModels(): Model[] {
  const catalog = execFileSync(process.execPath, [cli, "debug", "models"], {
    encoding: "utf8", maxBuffer: 16 * 1024 * 1024, timeout: 15000,
  });
  return JSON.parse(catalog).models.filter((model: Model) => model.visibility === "list");
}

const home = process.env.CODEX_HOME || resolve(homedir(), ".codex");

// SDK turn totals can include several requests. Use the last request's footprint.
function readContext(id: string | null) {
  if (!id) return;
  try {
    const [file] = globSync(`sessions/*/*/*/*-${id}.jsonl`, { cwd: home });
    if (!file) return;
    const tail = execFileSync("tail", ["-c", "1048576", resolve(home, file)], {
      encoding: "utf8", maxBuffer: 2 * 1024 * 1024,
    });
    for (const line of tail.split("\n").reverse()) {
      if (!line.includes('"token_count"') || !line.startsWith("{")) continue;
      const { payload } = JSON.parse(line);
      if (payload?.type !== "token_count" || !payload.info) continue;
      const used = payload.info.last_token_usage?.total_tokens;
      const limit = payload.info.model_context_window;
      const totals = payload.info.total_token_usage;
      if (Number.isFinite(used) && limit > 0) return {
        used, limit, total: totals?.total_tokens as number | undefined,
        input: totals?.input_tokens as number | undefined,
        output: totals?.output_tokens as number | undefined,
        cached: totals?.cached_input_tokens as number | undefined,
      };
    }
  } catch { /* Session data may be unavailable. */ }
}

function displayDefaults() {
  let config = "";
  try {
    // Only read top-level settings, ignoring named profiles and project tables.
    config = readFileSync(resolve(home, "config.toml"), "utf8").split(/^\s*\[/m, 1)[0];
  } catch { /* Codex can run without a config file. */ }
  let model = config.match(/^\s*model\s*=\s*["']([^"']+)["']/m)?.[1];
  let effort = config.match(/^\s*model_reasoning_effort\s*=\s*["']([^"']+)["']/m)?.[1];
  if (!model || !effort) {
    try {
      const models = listModels();
      model ??= models[0]?.slug;
      effort ??= models.find(m => m.slug === model)?.default_reasoning_level;
    } catch { /* Keep the prompt usable when the catalog is unavailable. */ }
  }
  return { model: model ?? "default model", effort: effort ?? "default effort" };
}

const AUTO_COMPACT_REMAINING = 30;

function sessionTitle(session: Session) {
  return (session.name || userPrompt(session.preview || "") || "Untitled")
    .replace(/[\x00-\x1f\x7f-\x9f]/g, " ").replace(/\s+/g," ").trim().slice(0,160);
}

async function main(args:string[], runtime?: Runtime) {
  // Keep the API credential out of Codex and its subprocesses.
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  delete process.env.OPENAI_API_KEY;
  delete process.env.CODEX_API_KEY;
  const local = localChats(home);
  async function availableSessions(current:string|null) {
    const chats=local.list().filter(s=>s.id!==current);
    return [...chats,...await listSessions(cli,current)].map(s=>({...s,name:sessionData(home,s.id).read().name??s.name}));
  }
  const command = !runtime?.background && args.length === 1 ? args[0] : "";
  if (command === "--version" || command === "-v") {
    const pkg = JSON.parse(readFileSync(new URL("../package.json",import.meta.url),"utf8"));
    return console.log("Relay " + pkg.version);
  }
  if (command === "--help" || command === "-h") {
    return console.log(`relay                  Reopen this folder's conversation
relay agents           See agents in this project
relay agent NAME       Open a separate conversation in the same project
relay start NAME "task"  Run a prompt in the background (agents share files)
relay attach [NAME]    Reconnect here, switching terminals if needed
relay status [NAME]    Check running or saved work
relay stop [NAME]      Interrupt the current task and keep its checkpoint
relay recover [NAME]   Continue interrupted work
relay new              Start a fresh conversation
relay resume           Choose a saved session
relay sessions         List sessions in this folder
relay "your question"  Start with a prompt
relay login            Sign in to Codex
relay doctor           Check installation and login
relay update           Install the latest version
relay uninstall        Remove Relay and keep saved sessions
relay --version        Show the installed version`);
  }
  if (command === "sessions") {
    const sessions = await availableSessions(null);
    if (!sessions.length) console.log("No saved sessions in this folder.");
    for (const saved of sessions) console.log(new Date(saved.updatedAt*1000).toLocaleString(),sessionTitle(saved));
    return;
  }
  const workStore=runtime??checkpoints(home);
  const project = workspace(home,process.cwd(),runtime?.name);
  const options: ThreadOptions = { sandboxMode: runtime?.readOnly ? "read-only" : "workspace-write", approvalPolicy: "never", skipGitRepoCheck: true };
  let folder: string | undefined;
  const prefs=preferences(home,runtime?.name);
  let backend:Backend=runtime?.background && process.env.RELAY_WORKER_BACKEND==="agents" ? selectBackend("agents",apiKey) : "codex";
  const apiDefault=process.env.RELAY_AGENTS_MODEL||"gpt-5.4-mini";
  function settings(b:Backend){
    return prefs.get(b)??(b==="agents"?{model:apiDefault,modelReasoningEffort:undefined}:{model:undefined,modelReasoningEffort:undefined});
  }
  Object.assign(options,settings(backend));
  if(backend==="agents" && runtime?.background){
    options.model=process.env.RELAY_WORKER_MODEL||options.model;
    options.modelReasoningEffort=(process.env.RELAY_WORKER_EFFORT as ModelReasoningEffort)||options.modelReasoningEffort;
  }
  const modelsForBackend=async()=>backend==="agents"?apiModels(apiKey!):listModels();
  function apiAdapter():Adapter {
    return {async *run(request,signal) {
      const {agentsAdapter}=await import("./execution/agents.ts");
      const events=agentsAdapter(apiKey!).run({...request,model:request.model??options.model,
        effort:request.model?request.effort:options.modelReasoningEffort},signal);
      for await(const event of events){
        if(event.type==="turn.completed" && chatId()){
          const model=request.model??options.model??apiDefault;
          const models=data().read().models??{};
          models[model]=(models[model]??0)+event.usage.input_tokens+event.usage.output_tokens;
          data().save({models});
        }
        yield event;
      }
    }};
  }
  const api=workflows(apiAdapter(),()=>data().history(conversation.messages),countApi);
  const executeTurn:typeof nativeTurn=(...args)=>(backend==="agents"?api.execute:nativeTurn)(...args);
  function openThread(opts:ThreadOptions,id?:string|null,root?:string):SessionThread {
    return backend==="agents"?api.planner(opts,id,root):nativeThread(opts,id,root);
  }
  let thread = openThread(options);
  let localId:string|undefined;
  const chatId=()=>localId ?? thread.id;
  const data=()=>sessionData(home,chatId());
  let apiTokens=0;
  function countApi(n:number) {
    apiTokens+=n;
    if(chatId())data().save({tokens:apiTokens});
  }
  function ensureLocal(preview:string) {
    if(backend==="agents" && !chatId()){
      localId=local.create(preview);
      thread=openThread(options,localId,folder);
      remember();
      conversation.flush();
    }
  }
  function promote(){
    if(!localId||!thread.id||backend!=="codex")return;
    const old=localId;
    const meta=data().read();
    const saved=loadGoal(old);
    localId=undefined;
    conversation.copyToThread();
    if(saved)saveGoal(thread.id,saved);
    data().save(meta);
    remember();
    workStore.moveThread(old,thread.id);
    if(!conversation.warning)local.retire(old,thread.id);
  }
  async function prepareNativeHistory() {
    const history=localId ? data().history(conversation.messages) : data().pending(conversation.messages);
    if (!localId && !history.length) return;
    const id=await seedThread(cli,options,history,process.env.RELAY_GUARD?codexGuardTools:undefined,localId ? null : thread.id);
    thread=openThread(options,id,folder);
    promote();
    data().markSynced(conversation.messages);
  }
  let mode = runtime?.readOnly ? "read-only" : "workspace";
  function track(goal: Goal, phase: Work["phase"], stop?: () => void) {
    workStore.save({kind: goal.pair && !goal.autonomous ? "pair" : "goal", phase,
      thread:thread.id,request:goal.objective,readOnly:mode === "read-only",goal},stop);
  }
  function remember(fresh = false) {
    if (!chatId() && !fresh) return;
    try { project.save(chatId(),backend==="agents"?{...settings("codex"),sandboxMode:options.sandboxMode}:options); }
    catch { terminalOutput.error("Could not remember this folder’s session. Use /resume next time."); }
  }
  let context: ReturnType<typeof readContext>;
  let autoCompactReady = true;
  const readUsage = sessionUsage(home);
  let usage: Usage | undefined;
  async function refreshUsage() {
    if(backend==="agents"){usage=undefined;context=undefined;return;}
    usage = await readUsage(thread.id);
    context = readContext(thread.id);
  }
  function sessionTotal() {
    if(backend==="agents")return apiTokens;
    if (!usage) return context?.total;
    return totalTokens(usage.roles);
  }

  // The SDK assigns the thread ID on the first turn.
  let sessionName: string | undefined;
  let pendingName: string | undefined;
  async function saveName() {
    if (!pendingName || !chatId()) return;
    try {
      if(!localId && backend==="codex")await renameSession(cli,thread.id!,pendingName);
      data().save({name:pendingName});
      sessionName = pendingName;
      terminalOutput.log("Session renamed to", pendingName);
      pendingName = undefined;
    } catch (error) {
      terminalOutput.error("Could not rename session.", String(error));
      pendingName = undefined;
    }
  }

  function lowContext() {
    return context && 100 * (context.limit - context.used) <= AUTO_COMPACT_REMAINING * context.limit;
  }

  async function compactAgentsIfNeeded(signal:AbortSignal, progress?:ProgressContext) {
    if (backend!=="agents" || signal.aborted) return;
    try {
      const session=data();
      const tokens=await session.autoCompact(apiAdapter(),conversation.messages,signal,progress);
      if (tokens===undefined) return;
      countApi(tokens);
      terminalOutput.log(session.read().summary?.fallback
        ? "Agents history compacted automatically using saved context."
        : "Agents history compacted automatically.");
    } catch {
      if (!signal.aborted) terminalOutput.error("Automatic summary unavailable. Continuing with bounded history.");
    }
  }

  async function compactConversation(automatic = false, report: (text: string) => void = terminalOutput.log) {
    if (!chatId()) {
      terminalOutput.log("Nothing to compact yet.");
      return;
    }
    // Avoid repeating compaction if the summary itself still fills the window.
    autoCompactReady = false;
    report(automatic ? "Making room for more work by summarizing the conversation…" : "Compacting conversation…");
    const activity = new Activity(randomUUID(), () => thread.id);
    activity.start("Summarizing the conversation");
    const stop = report === terminalOutput.log ? showActivity(activity) : () => {};
    try {
      if(backend==="agents"){
        const goal=conversation.goal;
        const progress=goal?.reportRun ? goalContext(goal,readProgress(home,goal.reportRun)) : undefined;
        countApi(await data().compact(apiAdapter(),conversation.messages,new AbortController().signal,progress));
        report("Conversation summarized.");
        return true;
      }
      const previous=context?.used;
      const compacted = await compact(cli, thread.id!, options, folder);
      await refreshUsage();
      context ??= compacted;
      if(previous && context){
        const result=compactionResult(previous,context);
        if(result.fresh)report("Context still high after compaction · "+context.used+" of "+context.limit+" tokens.");
      }
      report("Conversation summarized.");
      return true;
    } catch (error) {
      report("Could not summarize the conversation. " + String(error));
    } finally { stop(); }
  }

  const defaults = displayDefaults();
  const conversation = new Conversation(chatId);
  const share = new Share(conversation);
  const { ask, close, draw, showActivity, clearHistory, restoreHistory, onGoalKey, onPromptPause, prompt, interactive } = createTerminal(share,runtime?.name);
  share.refresh = draw;
  function startGoal(goal: Goal) {
    conversation.goal = goal;
    conversation.add("You",goal.objective,goal.reportRun ??= randomUUID(),backend==="agents");
  }
  function status(model: string, access = mode) {
    return {
      agent: runtime?.name,
      name: pendingName ?? sessionName ?? "New session",
      access,
      model,
      remaining: context ? Math.round(100 * Math.max(0, 1 - context.used / context.limit)) + "%"
        : thread.id ? "?" : "100%",
    };
  }

  async function chooseModel(models: Model[], role: string, preferred?: string, effort?: string): Promise<Choice | undefined> {
    const name = await ask(role ? role + " model › " : "Model › ", models.map(m => [m.slug, m.description]), preferred);
    const model = models.find(m => m.slug === name);
    if (!model) return;
    const levels = model.supported_reasoning_levels;
    if(!levels.length)return {model:model.slug};
    const current = name === preferred && effort ? effort : model.default_reasoning_level;
    const selected = await ask(role ? role + " reasoning › " : "Reasoning › ", levels.map(l => [l.effort, l.description]), current);
    const level = levels.find(l => l.effort === selected);
    if (level) return { model: model.slug, modelReasoningEffort: level.effort };
  }

  async function choosePair(optimized = false): Promise<Pair | undefined> {
    const models = await modelsForBackend();
    const planner = await chooseModel(models, "Planner", models.find(m => m.slug.includes("astra"))?.slug, "medium");
    if (!planner) return;
    const builder = await chooseModel(models, "Builder", models.find(m => m.slug.includes("luna"))?.slug, "medium");
    if (!builder) return;
    terminalOutput.log("Planner:", describe(planner), "· Builder:", describe(builder));
    return { planner, builder, optimized, backend };
  }

  const accessNow = () => describeAccess(options.sandboxMode, folder);
  async function changePermissions(choice = "") {
    if (!choice) {
      choice = await ask("Permissions › ", "permissions", folder ? "folder" : mode) || "";
    }
    if (!choice) return false;
    const selected = /^([1-4])$/.test(choice) ? ["", "read-only", "workspace", "full", "folder"][Number(choice)] : choice;
    if (selected === "folder") {
      const path = await ask("Folder to create or allow › ");
      if (!path) return false;
      try {
        const dir = resolve(path.replace(/^~(?=\/|$)/, homedir()));
        mkdirSync(dir, { recursive: true });
        folder = realpathSync(dir);
        options.sandboxMode = "workspace-write";
        mode = "workspace + " + folder;
      } catch (error) {
        terminalOutput.error(String(error));
        return false;
      }
    } else if (selected === "read-only" || selected === "workspace" || selected === "full") {
      const modes = { "read-only": "read-only", workspace: "workspace-write", full: "danger-full-access" } as const;
      options.sandboxMode = modes[selected];
      folder = undefined;
      mode = selected;
    } else {
      terminalOutput.log(menu);
      return false;
    }
    thread = openThread(options, thread.id, folder);
    remember();
    terminalOutput.log("Permissions:", mode);
    return true;
  }

  async function resolveGap(pair: Pair, gap: string) {
    terminalOutput.log("Builder access:", accessNow());
    terminalOutput.log("Permission needed:", gap);
    const answer = await ask("How should I proceed? › ", [
      ["Keep", "Do what is possible with current access"],
      ["Change", "Choose permissions, then check the plan again"],
      ["Stop", "Return without starting the builder"],
    ]);
    if (answer !== "Keep" && answer !== "Change") return false;
    if (answer === "Change" && !await changePermissions()) return false;
    syncAccess(pair, accessNow());
    pair.accessFixed = true;
    terminalOutput.log("Using", accessNow());
    return true;
  }

  function strategyCritic(id:string){
    if(backend==="agents")return api.inspect;
    return lunaReader(openInspector,home,id,()=>{
      const name=listModels().find(m=>m.slug.includes("luna"))?.slug;
      if(!name)throw Error("Luna is unavailable for independent plan review.");
      return name;
    });
  }
  function switchedRoles(goal:Goal){
    const roles=goal.adaptive??goal.pair;
    return !!roles?.backend && roles.backend!==backend;
  }
  function readerFor(goal:Goal, start:()=>void):Reader {
    return {critic:strategyCritic, openBundled:backend==="codex" ? openSourceReader : undefined, open:opts=>openThread(opts), options:{...options,...(switchedRoles(goal)?{}:(goal.adaptive??goal.pair)?.planner)},home,start};
  }
  function showPlan(goal: Goal) {
    terminalOutput.log(documentText(goal));
    const overview = goal.autonomous?.plan?.overview;
    if (interactive && Array.isArray(overview)) {
      const line = ["Visual: flow", "Plan at a glance", ...overview].join(" | ");
      if (parseVisual(line)) terminalOutput.log(line);
    }
  }

  function goalAccess(goal:Goal){
      return (goal.adaptive || goal.pair) ? accessNow() : mode === "full" ? "Full access as your computer user, including network access."
        : mode === "read-only" ? "Read files only. Cannot save changes."
        : "Can edit files in " + process.cwd() + (folder ? " and " + folder : "") + ".";
  }

  async function reviewGoal(goal:Goal,revision=""){
    ensureLocal(goal.objective);
    const state=goal.autonomous!;
    if(state.plan && goal.specification?.requirements){
      const issues=[...savedLogicIssues(goal.specification.requirements),...authorityConflicts(goal.specification.requirements).values()];
      if(issues.length){
        terminalOutput.log("The saved interpretation needs another review before work can continue.", ...issues);
        if(state.approved){
          approvedDocument(goal);
          resumeReview(goal);
        }else delete state.plan;
      }
    }
    while(true){
      if(state.approved && (state.execution?.change || state.plannedAccess && state.plannedAccess!==goalAccess(goal))){
        approvedDocument(goal);
        terminalOutput.log("The requested work or permissions changed. Review the updated plan before continuing.");
        const last=state.execution?.history.at(-1);
        if(last?.decision.outcome==="change")revision=[...last.messages,revision].filter(Boolean).join("\n");
        resumeReview(goal);
      }
      await reviewAndRun(goal,revision);
      if(!state.execution?.change)return;
      revision="";
    }
  }

  async function reviewAndRun(goal: Goal, revision = "") {
    const draft = goal.autonomous!;
    const archive = contextMode("focus") && !goal.guardKey && !process.env.RELAY_GUARD;
    const initial = !thread.id && !draft.plan && !revision && conversation.messages.length === 1;
    const memory = backend === "codex" && guidanceMode() === "progressive" && !goal.pair && !goal.adaptive &&
      (archive || initial) ? planningMemory(archive ? (goal.planningReplies ??= []) : undefined) : undefined;
    const pair = goal.adaptive ?? goal.pair;
    if (draft.partial && (revision || draft.evidence?.every(Boolean))) {
      if (!revision) return terminalOutput.log("Independent steps finished. Use /goal review then /goal resume followed by your answer.");
      resumeReview(goal);
    }
    if (draft.approved) return runGoal(goal, revision);
    checkOriginal(goal);
    while (true) {
      const access = goalAccess(goal);
      if (pair) syncAccess(pair, access);
      if (!draft.plan || revision || draft.plannedAccess !== access || needsRecheck(goal.specification?.review)) {
        if (goal.specification) seedRegistry(goal.specification,draft.revisions.length);
        if (revision) draft.revisions.push(revision);
        if (goal.specification) {
          // A failed re-plan must never offer the old proposal for approval.
          delete draft.plannedAccess;
          delete goal.specification.requirements;
          delete goal.specification.unmatched;
          delete goal.specification.review;
          delete goal.specification.reading;
          if (thread.id) saveGoal(thread.id, goal);
        }
        terminalOutput.log("Reading your request and preparing a plan. No work will start until you approve.");
        const controller = new AbortController();
        const planningOptions:ThreadOptions = { ...options, ...(switchedRoles(goal)?{}:pair?.planner), sandboxMode:"read-only" };
        const live = process.env.RELAY_PLANNER_TRANSPORT!=="sdk" && performanceMode("av") && memory && !thread.id && !folder && !goal.references.length && !goal.guardKey
          ? connectedPlanner(cli,planningOptions,controller.signal) : undefined;
        const planner = live?.thread ?? openThread(planningOptions, thread.id);
        const planTime=timer("planning");
        const planning = new Activity(goal.reportRun ??= randomUUID(), () => planner.id);
        planning.start(goal.specification ? "Reading the original requirements" : "Preparing a plan", "Planner");
        const stop = showActivity(planning);
        track(goal,"running",()=>controller.abort());
        const startedAt=Date.now();
        const nativeAdaptive = backend==="codex" && !!goal.adaptive;
        const prior = nativeAdaptive && planner.id ? readContext(planner.id) : undefined;
        const counter = nativeAdaptive ? nativeTurnUsage({
          input:prior?.input??0,cached:prior?.cached??0,output:prior?.output??0,
        }) : undefined;
        draft.plan = await makePlan(planner, goal, access, planning,controller.signal,!folder && mode==="workspace",
          readerFor(goal,()=>planning.start("Reading the original again in a separate session","Planner")),memory,counter).finally(async()=>{
          await live?.close();
          planTime();
          if (goal.adaptive) goal.adaptive.planningMs+=Date.now()-startedAt;
          stop();
        });
        if (!draft.plan.permissionGap && !draft.plan.needs.length && !reviewBlocked(goal.specification?.review)) planning.report("Plan ready for review", draft.plan.understanding);
        if (planning.warning) terminalOutput.error(planning.warning);
        draft.plannedAccess = access;
        if (!planner.id && draft.plan.schedule?.depth!=="minimal") throw new Error("Could not save this planning session.");
        if (planner.id) thread = openThread(options, planner.id, folder);
        remember();
        sessionName ??= goal.objective;
        if (thread.id) saveGoal(thread.id, goal);
        await saveName();
        await refreshUsage();
      }
      track(goal,"waiting");
      const gap = draft.plan.permissionGap?.trim();
      if (pair && gap) {
        if (pair.accessFixed) {
          draft.plan = undefined;
          saveGoal(thread.id!, goal);
          return terminalOutput.log("Cannot proceed within the selected access.", gap);
        }
        if (!await resolveGap(pair, gap)) return;
        draft.plan = undefined;
        revision = "";
        saveGoal(thread.id!, goal);
        continue;
      }
      if (pair) terminalOutput.log("Planner:", describe(pair.planner), "· Builder:", describe(pair.builder));
      showPlan(goal);
      conversation.add("Relay",documentText(goal),goal.reportRun,backend==="agents","discussion");
      if(needsRecheck(goal.specification?.review)){
        goal.status="paused";
        if(thread.id) saveGoal(thread.id,goal);
        track(goal,"paused");
        terminalOutput.log("Use /goal review for details. Work has not started.");
        return;
      }
      const needs = draft.plan.needs;
      if (goal.specification?.review) terminalOutput.log("/goal review · View requirements, rules and sources");
      if (needs.length) terminalOutput.log("Answer the questions above or change the request. Never paste a secret key.");
      const approvalPrompt = needs.length ? "Your answer or change (Enter saves for later) › "
        : "Type approve to start, describe a change, or press Enter to save for later › ";
      metric("approval.wait");
      let answer = await ask(approvalPrompt);
      metric("approval.answer");
      while (answer && /^\/goal\s/i.test(answer)) {
        const report = reviewRequest(goal, answer.slice(5).trim());
        if (report === undefined) break;
        terminalOutput.log(report);
        answer = await ask(approvalPrompt);
      }
      if (!answer || answer === "/exit") {
        track(goal,"paused");
        terminalOutput.log("Plan saved. Use /goal resume to review it later.");
        return;
      }
      if(/^approve independent$/i.test(answer)){
        terminalOutput.log("Answer any outstanding questions, then type approve once.");
        continue;
      }
      if (/^(?:i )?(approve|yes|ok|continue|go ahead|approved)[.!]?$/i.test(answer)) {
        if (needs.length) {
          terminalOutput.log("These items still need your answer.");
          continue;
        }
        if (answer.toLowerCase() !== "approve") {
          terminalOutput.log("Please type approve to confirm this plan.");
          continue;
        }
        approve(goal);
        if(process.env.RELAY_CONTINUOUS==="1" && backend==="codex" && eligible(goal))goal.continuous??=timeline();
        if (pair) pair.accessFixed = true;
        if (thread.id) saveGoal(thread.id, goal);
        return runGoal(goal, "", memory?.recall(goal), true);
      }
      if (/^(?:sk-|ghp_|github_pat_|AIza|Bearer |-----BEGIN .*PRIVATE KEY)|^[A-Z_]*(?:KEY|TOKEN|PASSWORD|SECRET)\s*=/i.test(answer)) {
        terminalOutput.log("Please give only a file path or setting name. Never paste the secret.");
        continue;
      }
      conversation.add("You",answer,goal.reportRun,backend==="agents");
      revision = answer;
    }
  }

  async function runGoal(goal: Goal, guidance = "", planningRecall?: string, justApproved = false) {
    ensureLocal(goal.objective);
    checkOriginal(goal);
    if(goal.autonomous && !goal.autonomous.partial && reviewBlocked(goal.specification?.review))throw new Error("The specification still needs review. No work has started.");
    guardResume(goal);
    ensureChecks(goal.specification);
    if (!goal.reportRun) startGoal(goal);
    conversation.goal = goal;
    const ordinary = Boolean(goal.pair && !goal.autonomous);
    if (goal.pair) {
      goal.pair.backend??=backend;
      syncAccess(goal.pair, accessNow());
      if (guidance) {
        goal.pair.lastAssignment = undefined;
        goal.pair.checksOnly = 0;
      }
      terminalOutput.log("Builder access:", accessNow());
    }
    function saveRun(id: string) {
      if (!ordinary) saveGoal(id, goal);
      // A completed worker can still be processing usage, compaction or chat.
      // Publish done only on the synchronous return path after the last input check.
      track(goal,goal.status === "blocked" ? "blocked" : "running",pause);
    }
    const controller = new AbortController();
    const guard=protection(home,backend,goal.reportRun!);
    if(goal.guardKey && goal.guardKey!==guard?.key)throw Error("Restore the original RELAY_GUARD configuration to resume.");
    if(guard){
      if(goal.pair||goal.autonomous)throw Error("Guarded batches require a standard /goal.");
      goal.guardKey=guard.key;
      terminalOutput.log("Execution Guard active · registered batch only · ordinary shell read-only");
    }
    goal.reviewDiagnostics ??= [];
    const log=journal(home,goal.reportRun!,backend);
    const pause = () => {
      if(controller.signal.aborted)return;
      messages.notice="Pausing and checking workspace changes…";
      controller.abort();
      messages.refresh?.();
    };
    let fresh=false;
    const working = workingContext();
    const goalTurn:typeof nativeTurn=async (...args)=>{
      if(goal.adaptive && switchedRoles(goal)){
        args[2]={...args[2],model:options.model,modelReasoningEffort:options.modelReasoningEffort};
      }
      // Reviews and corrections can consume several native turns between
      // checkpoints. Only compact the parent, never a private worker.
      if (backend==="codex" && args[1] && args[1]===thread.id && args[10]!=="isolated") {
        context=readContext(thread.id);
        if (context && !lowContext()) autoCompactReady=true;
        if (!fresh && autoCompactReady && lowContext() && !args[5].aborted) {
          working.reset();
          if (!await compactConversation(true)) throw Error("Could not make room for the next goal turn.");
          args[5].throwIfAborted();
        }
      }
      // Only self-contained execution turns can leave the parent thread.
      // Keep session identity, approvals, chat and recovery on the parent.
      const parent=thread.id;
      const rebuild=backend==="codex" && parent && args[1]===parent && args[12] && !guard &&
        (fresh || (!autoCompactReady && lowContext()));
      if(rebuild){
        if(!fresh)terminalOutput.log("Continuing the goal in fresh Codex context.");
        fresh=true;
        const started=args[7];
        args[1]=null;
        args[10]="isolated";
        args[7]=id=>{linkBuilder(home,parent,id);started(parent);};
      }
      const assignment=args[6].assignment;
      const privateCopy=args[11] && args[11]!==process.cwd();
      const pair=goal.pair;
      const capture=log.turn(args[5],goal.objective,args[11],{
        workflow:goal.adaptive?"adaptive":goal.autonomous?
          (pair?(pair.optimized?"autonomous-lean":"autonomous-pair"):"autonomous"):
          pair?(pair.optimized?"lean":"pair"):"goal",
        strategy:goal.adaptive ? goal.autonomous?.plan?.schedule?.strategy : undefined,
        role:pair ? (pair.assignment?"builder":"planner") : goal.adaptive?"builder":"executor",
        assignment:assignment??(pair?.step?[pair.step]:undefined),
      });
      const showCounts = !privateCopy && (goal.specification?.brief || ordinary || goal.adaptive) &&
        /\b(counts?|totals?)\b/i.test(goal.objective);
      if(showCounts){
        args[6].countRequest=goal.objective;
        args[4]=[...args[4],{type:"text",text:countGuide}];
      }
      if(privateCopy)args[6].workerChecks=capture.checks;
      if(privateCopy && goal.adaptive?.parallelBatches?.length){
        const published=reviewHistory(log.progress,goal.adaptive.parallelBatches).filter(a=>a.worker);
        args[4]=[...args[4],{type:"text",text:"Relay published worker records (data). Worker intervals measure concurrency. wallMs measures the complete command (Agents shell call including launch and teardown, or shell-reported real time). elapsedMs measures the SDK interval and may exclude startup. Only exact=true identifies the full invocation. "+JSON.stringify(published)}];
      }
      const update=args[8];
      args[8]=(item,done)=>{capture(item,done);update(item,done);};
      const history=rebuild
        ? "Prior actions (data only). Verify current files and reconcile interruptions before retrying. Never repeat a completed side effect. "+
          JSON.stringify(reviewHistory(log.progress))
        : log.contextFor(privateCopy?assignment:undefined);
      if(history && (!privateCopy || assignment)) {
        const latest=!privateCopy && goal.reconciled ? "\nActivity since the report supersedes previous progress and next actions. Verify current files first. "+goal.reconciled.verified : "";
        const review=!privateCopy && !guidance && (goal.status==="blocked" || goal.specification?.verification?.checks.some(c=>c.retried))
          ? "\nResume verification of existing results first. Compare the saved attempts with current files. Never repeat a satisfied action to rebuild its proof. If proof is unavailable, state the gap." : "";
        let counts=goal.specification?.brief && !privateCopy
          ? "\nFor a required command use its exact form in a separate call. Reuse earlier successful invocations. Compare actual file contents using one short direct read after the last edit. Cite that exact output or receipt, including for previously completed steps." : "";
        if(showCounts){
          const current=fileCounts(process.cwd(),goal.objective);
          if(current.size)counts+="\nCurrent exact line counts (data). Use each label and its total in request order. Include interrupted attempts when counting lines. "+
            JSON.stringify([...current])+"\n"+countHint(goal.objective,current);
        }
        args[4]=[...args[4],{type:"text",text:history+latest+review+counts}];
      }
      if(guard){
        const enabled=args[2].sandboxMode==="workspace-write"||args[2].sandboxMode==="danger-full-access";
        args[6].guard=enabled?guard:undefined;
        args[6].protected=true;
        args[2]={...args[2],sandboxMode:"read-only",approvalPolicy:"never"};
        if(enabled)args[4]=[...args[4],{type:"text",text:guard.guide()}];
      }
      if(rebuild)args[4]=recoveryInput(args[4],conversation.messages);
      try{return await executeTurn(...args);}finally{capture.close();}
    };
    track(goal,"running",pause);
    const feed = new Activity(goal.reportRun ??= randomUUID(), () => thread.id);
    const messages: Messages = {
      share, activity: feed, defer:!!goal.autonomous, onProgress:log.display,
      recorded:()=>log.progress.completed+" completed · "+log.progress.files.length+" files changed",
      record: (who,text) => conversation.add(who === "You" ? "You" : "Relay",text,feed.run,backend==="agents","discussion"),
      tokens: context?.total ?? (thread.id ? undefined : 0),
      chat: goal.chat ?? [], draft: "", notice: "", pending: goal.pending ?? [],
    };
    share.refresh = () => messages.refresh ? messages.refresh() : draw();
    // Older saves only recorded messages waiting for delivery.
    if (!goal.chat) for (const text of messages.pending) addChat(messages, "You", text);
    goal.chat = messages.chat;
    goal.pending = messages.pending;
    if (guidance) {
      messages.pending.push(guidance);
      addChat(messages, "You", guidance);
    }
    messages.saveChat = () => {
      if (!thread.id) return; // The thread-start callback saves early messages.
      try { saveRun(thread.id); }
      catch { messages.notice = "Could not save chat. Keep this window open."; }
    };
    // Check messages and newly discovered conflicts in read-only mode. No
    // extra turn for the usual case of uninterrupted approved work.
    async function reconcileMessages(sent:string[]) {
      const change=await reviseDefault(goal,sent,async(text,schema)=>{
        const checked=await goalTurn(cli,thread.id,{...options,sandboxMode:"read-only"},undefined,[
          {type:"text",text},...referenceInputs(goal)
        ],controller.signal,{chat:[],draft:"",notice:"",pending:[]},()=>{},()=>{},schema);
        return parseReview(checked.response);
      },controller.signal,thread.id?strategyCritic(thread.id):undefined);
      if(change){
        addChat(messages,"Agent",changeSummary(change));
        terminalOutput.log(changeSummary(change));
      }
    }
    async function beforeWork(){
      if(goal.specification?.protocol){
        checkOriginal(goal);
        const issue=planIssue(goal.specification);
        if(issue)throw Error(issue);
      }
      inspect(goal);
      const state=goal.autonomous;
      if(!state)return true;
      while(state.execution?.finding||messages.pending.length){
        if(controller.signal.aborted)return false;
        checkOriginal(goal);
        const approved=approvedDocument(goal);
        const queued=messages.pending.slice();
        messages.notice="Checking the plan and your instructions…";
        const read=async(text:string,schema:object)=>{
          const panel=liveProgress(goal,messages);
          let reviewTokens=0;
          const baseline=backend==="agents"?0:readContext(thread.id)?.total??0;
          const result=await goalTurn(cli,thread.id,{...options,...(switchedRoles(goal)?{}:(goal.adaptive??goal.pair)?.planner),sandboxMode:"read-only"},undefined,[
            {type:"text",text},...referenceInputs(goal)
          ],controller.signal,{...messages,pending:[],send:undefined,updateTokens(total){
            reviewTokens=Math.max(0,total-baseline);
            messages.tokens=total+(usage?.roles.Inspector??0);
          }},id=>{
            if(!thread.id){thread=openThread(options,id,folder);remember();}
          },panel.update,schema).finally(panel.stop);
          controller.signal.throwIfAborted();
          if(goal.adaptive){
            goal.adaptive.plannerTokens+=reviewTokens;
            goal.adaptive.calls++;
          }
          await refreshUsage();
          return parseReview(result.response);
        };
        const finding=state.execution?.finding;
        if(finding && !queued.length && !state.execution?.hold && !state.execution?.change && goal.specification?.brief){
          const counts=fileCounts(process.cwd(),goal.objective);
          if([...counts.keys()].some(file=>finding.problem.includes(file))){
            const result=await read("Is the entire reported disagreement only a stale tally in a work report, resolved by these current exact line counts? Return the matching filename only in that case. Return an empty file for any ambiguity, conflicting requirement, changed scope, permission, decision, or other issue. Data: "+
              JSON.stringify({finding,counts:[...counts],approved}),
              {type:"object",additionalProperties:false,required:["file"],properties:{file:{type:"string",enum:["",...counts.keys()]}}});
            if(result.file && !messages.pending.length && reconcileCounts(goal,fileCounts(process.cwd(),goal.objective),result.file)){
              if(thread.id)saveRun(thread.id);
              continue;
            }
          }
        }
        const decision=await read(decisionPrompt(goal,approved,queued),decisionSchema);
        if(controller.signal.aborted)return false;
        // A clarification of an unresolved rule must update the saved interpretation
        // before it can release work, even if the answer only clarifies existing scope.
        const heldRevision=state.execution?.hold && state.execution.history.findLast(h=>h.decision.outcome==="ask")?.decision.revise;
        const change=(decision.revise || heldRevision) && decision.outcome==="apply" && queued.length && goal.specification?.requirements?.length
          ? await reviseApproved(goal,queued,decision,read,controller.signal,thread.id?strategyCritic(thread.id):undefined)
          : decide(goal,approved,queued,decision);
        if(change){
          const report=changeSummary(change);
          addChat(messages,"Agent",report);
          terminalOutput.log(report);
        }
        messages.pending.splice(0,queued.length);
        addChat(messages,"Agent",decision.explanation);
        terminalOutput.log(decision.explanation);
        if(thread.id)saveRun(thread.id);
        if(state.execution?.change)break;
      }
      if(waitForDecision(goal)){
        if(thread.id)saveRun(thread.id);
        terminalOutput.log(goal.note!.remaining,goal.note!.next);
        return false;
      }
      return true;
    }
    const handleKey: NonNullable<Parameters<typeof onGoalKey>[0]> = (text, key) => {
      if (key.ctrl && key.name === "c") return pause();
      if (key.ctrl && key.name === "k") return share.open("/copy");
      if (key.ctrl && key.name === "y" && !messages.draft) return share.open("quick");
      if (key.ctrl && key.name === "o" && messages.hasVisual) {
        feed.expanded = false;
        messages.fullChat = !messages.fullChat;
        messages.readingPlan = false;
        messages.detailTop = undefined;
        return messages.refresh?.();
      }
      if (messages.fullChat && (key.name === "escape" || key.name === "tab" || (key.ctrl && key.name === "g"))) {
        messages.fullChat = false;
        if (key.name === "escape") return messages.refresh?.();
      }
      const direction = key.name === "wheelup" ? "up" : key.name === "wheeldown" ? "down" : key.name;
      if (feed.key(direction,key.ctrl)) return messages.refresh?.();
      if (messages.readingPlan && key.name && ["enter", "return", "escape"].includes(key.name)) {
        return messages.scroll?.(key.name);
      }
      if (key.name && ["tab", "up", "down", "wheelup", "wheeldown", "pageup", "pagedown", "home", "end"].includes(key.name)) {
        return messages.scroll?.(key.name);
      }
      if (key.name === "return" || key.name === "enter") {
        const message = messages.draft.trim();
        if (!message) return;
        if (/^\/(copy|handoff|export)$/.test(message)) { messages.draft = ""; return share.open(message); }
        messages.pending.push(message);
        messages.draft = "";
        messages.notice = "Message waiting for the agent.";
        addChat(messages, "You", message);
        messages.send?.(message);
      } else if (key.name === "backspace") {
        messages.draft = Array.from(messages.draft).slice(0, -1).join("");
      } else if (key.name === "escape" || (key.ctrl && key.name === "u")) {
        messages.draft = "";
      } else if (text && !key.ctrl && !key.meta && !/[\x00-\x1f\x7f-\x9f]/.test(text)) {
        messages.draft += text;
      }
      messages.refresh?.();
    };
    onGoalKey(handleKey);
    process.on("SIGINT", pause);
    terminalOutput.log(ordinary ? "Paired task · Ctrl+C to stop" : "Running goal · Ctrl+C to pause");
    let closeInspection: (() => void) | undefined;
    try {
      reconcileProgress(goal,log.progress);
      if (log.recovery) terminalOutput.log(log.recovery);
      if (thread.id) saveRun(thread.id);
      await compactAgentsIfNeeded(controller.signal,goalContext(goal,log.progress));
      const spec = goal.specification;
      if (spec && !goal.autonomous && (!spec.requirements || reviewBlocked(spec.review))) {
        seedRegistry(spec,spec.clarifications?.length??0);
        if (reviewBlocked(spec.review) && guidance) (spec.clarifications ??= []).push(guidance);
        if (!spec.requirements || guidance || needsRecheck(spec.review)) {
          terminalOutput.log("Reading your request and listing what you need before starting work…");
          // Live corrections stay queued for execution, separate from the source material.
          const read = async (text:string,schema:object) => {
            const reading = await goalTurn(cli,thread.id,{...options,sandboxMode:"read-only"},undefined,[
              {type:"text",text}, ...referenceInputs(goal),
            ],controller.signal,{chat:[],draft:"",notice:"",pending:[]},id=>{
              if (!thread.id) thread=openThread(options,id,folder);
              remember();
              conversation.flush();
              saveRun(id);
            },()=>{},schema);
            return parseReview(reading.response);
          };
          if (await briefReview(goal,read,controller.signal)) {
            terminalOutput.log("Reviewed the request in one pass.");
          } else {
            const prompt = readingPrompt(goal);
            const draft = await read(understandingPrompt(goal),understandingSchema(draftSchema));
            const reading = await independentReading(goal,draft.requirements,thread.id,
              readerFor(goal,()=>terminalOutput.log("Reading the original again in a separate session…")),controller.signal);
            terminalOutput.log("Checking for missing or changed requirements…");
            const check=(retry:boolean)=>prompt+"\n"+reviewGuide(goal,draft.requirements,false,reading,draft.guidance,retry);
            await finalReview(goal,draft.requirements,reading,extra=>{
              if (!extra) return read(check(false),reviewSchema);
              const inputs=reading ?? {first:candidates(draft.requirements),second:[]};
              return retryReview(numbered(inputs).map(r=>r.id),check(true)+extra,read);
            },
              ()=>terminalOutput.log("Rechecking the original wording before starting…"),controller.signal,thread.id?strategyCritic(thread.id):undefined);
          }
        }
        terminalOutput.log(requirementList(goal));
        terminalOutput.log(planLines(spec).join('\n'));
        if(needsRecheck(spec.review)){
          goal.status="paused";
          if(thread.id)saveGoal(thread.id,goal);
          track(goal,"paused");
          await refreshUsage();
          return;
        }
        goal.status = reviewBlocked(spec.review) ? "blocked" : "continue";
        saveRun(thread.id!);
        if (goal.status === "blocked") {
          terminalOutput.log("Use /goal resume followed by your answer. No work has started.");
          await refreshUsage();
          return;
        }
      }
      // Persist explicit corrections before another interruption can lose them.
      if (spec?.requirements && !goal.autonomous && !reviewBlocked(spec.review) &&
          messages.pending.some(text=>/^\s*correction\s*:/i.test(text))) {
        const sent=messages.pending.slice();
        await reconcileMessages(sent);
        messages.pending.splice(0,sent.length);
        saveRun(thread.id!);
        if (goal.status==="blocked") return showGoal(goal);
      }
      const editor=scopedEditor(goal,process.cwd(),backend,options.sandboxMode,folder);
      if(editor)terminalOutput.log(editor.guide());
      const inspection=independentInspection(process.cwd(),backend==="codex" && !!goal.autonomous && !goal.pair && !goal.adaptive,editor?.summary);
      closeInspection = inspection.close;
      inspection.start(goal,justApproved);
      let recoveredFiles=inspection.recoveryContext(goal);
      await inspection.ready();
      if(thread.id && goal.specification?.inspection)saveRun(thread.id);
      let luna:string|undefined;
      const recorded=editor && justApproved && process.env.RELAY_LIVE_METHODS==="1" ? scopedCommands() : undefined;
      const inspectChanges=async(observations:Evidence[],final:boolean,receipts:Evidence[]=[])=>{
        if(!thread.id||!goal.specification?.inspection)return;
        const read=backend==="agents"?api.inspect:lunaReader(openInspector,home,thread.id,()=>{
          messages.notice="Luna is checking what changed against your requirements.";
          messages.refresh?.();
          luna??=listModels().find(m=>m.slug.includes("luna"))?.slug;
          if(!luna)throw Error("Luna unavailable");
          return luna;
        });
        const state=goal.specification.inspection, before=state.calls, tokens=state.tokens;
        if (goal.specification.brief) state.batchRuns = journalRuns((log.progress.launches ?? []).flatMap(a =>
          a.batchId === undefined ? [] : [{id:a.batchId,state:a.state,exit:a.exit,...(a.state==="interrupted"?{startedAt:a.startedAt,observedUntil:a.observedUntil}:{})}]));
        if (state.batchRuns) state.corroboratedEffects = log.progress.launches?.flatMap(a =>
          a.evidence==="corroborated" && a.effectId!==undefined ? [a.effectId] : []);
        if (state.batchRuns) state.interruptedLoops = log.progress.launches?.flatMap(a =>
          a.state==="interrupted" && a.invocation?.includes("(sequential loop,") &&
          goal.objective.includes("with "+a.invocation.split(" (")[0]+" N") && a.startedAt && a.observedUntil
            ? [[a.startedAt,a.observedUntil] as [number,number]] : []);
        const inspected=timer("inspection");
        await inspection.review(goal,observations,final,read,controller.signal,recorded && editor ? recorded(log.progress,receipts,editor.summary().writes) : reviewHistory(log.progress,goal.adaptive?.parallelBatches)).finally(()=>inspected({calls:state.calls-before,tokens:state.tokens-tokens}));
        if(state.calls!==before){
          if(messages.roles)messages.roles.Inspector+=state.tokens-tokens;
          messages.tokens=(messages.tokens??0)+state.tokens-tokens;
          messages.notice=state.pending??"Inspection complete. See /goal review for details.";
          messages.refresh?.();
        }
      };
      // A failed inspection can be retried against current files without
      // sending the original work back to a builder first.
      if(thread.id && spec?.inspection?.pending && !guidance && !messages.pending.length){
        await inspectChanges([],true);
        if(spec.inspection.pending){
          goal.status="blocked";
          saveRun(thread.id);
          return showGoal(goal);
        }
        // Re-evaluate the saved checkpoint before delegating any work.
        if (!messages.pending.length && completion(goal).state==="clear") {
          goal.status="done";
          checkCompletion(goal);
          if((goal as Goal).status!=="continue"){
            saveRun(thread.id);
            if (goal.status==="done") track(goal,"done");
            return showGoal(goal);
          }
        }
        messages.notice="Rechecked existing work. Review remaining evidence.";
      }
      if (goal.adaptive) {
        const stats=goal.adaptive;
        const choice=goal.autonomous!.plan!.schedule!.strategy==="solo" ? stats.planner : stats.builder;
        messages.status=status(switchedRoles(goal)?options.model??labels[backend]:describe(choice));
        messages.roles={Planner:stats.plannerTokens,Builder:stats.builderTokens,Other:0,Inspector:goal.specification?.inspection?.tokens??0};
        messages.tokens=totalTokens(messages.roles);
        const save=()=>thread.id ? saveRun(thread.id) : track(goal,"paused");
        try {
          const runSchedule = () => execute(goal,{checkpoint:async()=>{
            log.reconcile();
            goal.checkpointActivity=log.progress.activity??0;
            delete goal.reconciled;
            save();
            await compactAgentsIfNeeded(controller.signal,goalContext(goal,log.progress));
          },usageDelta:backend==="agents",turn:goalTurn,beforeWork,inspectChanges,cli,home,thread:thread.id,options,folder,signal:controller.signal,messages,
            started(id) {
              thread=openThread(options,id,folder);
              remember();
              conversation.flush();
              saveRun(id);
            },
            save,previousTokens:context?.total ?? stats.plannerTokens});
          do {
            await runSchedule();
            await saveName();
            await refreshUsage();
          } while (!controller.signal.aborted && goal.status === "done" && messages.pending.length);
          if (!controller.signal.aborted && goal.status === "done") {
            track(goal,"done");
            return showGoal(goal);
          }
        } catch (error) {
          if (!controller.signal.aborted) {
            goal.status="blocked";
            const message=String(error);
            goal.note={current:"Stopped before finishing.",verified:goal.note?.verified??"",decisions:"",remaining:message.slice(0,800),next:"Review the issue and use /goal resume."};
            addChat(messages,"Agent",message);
            save();
          }
        }
        await refreshUsage();
        if (!controller.signal.aborted) { showGoal(goal); return; }
      }
      let child: string | undefined, childTotal=0, remaining="100%";
      let failures = 0;
      let stalled = 0;
      // Track high-water marks rather than note wording, command count or file mtimes.
      const progressScore=()=>{
        if(!goal.specification?.verification)return 0;
        const checks=assessment(goal.specification);
        return checks.built+checks.passed+(goal.autonomous?.evidence?.filter(Boolean).length??0);
      };
      let best=progressScore();
      while (!controller.signal.aborted) {
        if(messages.pending.length || goal.autonomous?.execution?.finding){
          working.reset();
          child=undefined;
        }
        if(!await beforeWork())return;
        const pair = goal.pair;
        const planning = Boolean(pair && !pair.assignment);
        const role = planning ? pair?.planner : pair?.builder;
        const isolated = Boolean(pair?.optimized && !planning);
        // Preserve the original role choices for the return trip. A different
        // provider may not expose either role's original model or effort.
        const switched=switchedRoles(goal);
        const settings = switched?{...options}:{ ...options, ...role };
        if (planning) settings.sandboxMode = "read-only";
        const guidance = messages.pending.join("\n");
        const selective = backend==="codex" && guidanceMode()==="progressive" && !guard && !pair &&
          !goal.adaptive && !!thread.id && !!goal.autonomous?.approved && !!goal.specification?.verification;
        const continuous = selective && !!goal.continuous && eligible(goal) && !goal.autonomous!.execution?.hold &&
          !goal.autonomous!.partial && evidenceMode("ax") && evidenceMode("ay") && !failures;
        const input = pair ? pairedInput(goal, guidance, accessNow()) : handoff(goal, guidance, continuous);
        const inspectBrief = goal.specification?.brief && goal.specification.inspection;
        const reviewPair = pair && log.progress.files.length;
        const currentFiles = !guidance && (inspectBrief || reviewPair) ? snapshot(process.cwd()) : undefined;
        const recorded = currentFiles && inspectBrief && verificationOnly(goal.specification!, currentFiles);
        if (currentFiles && pair) {
          const existing=pairEvidence(goal.objective,currentFiles,log.progress.files.map(c=>c.file));
          if(existing)input.push({type:"text",text:existing});
        }
        if (recorded) input.push({type:"text",text:"Existing results cover the requested set. Verify using available evidence. Do not replay side effects to obtain proof. "+JSON.stringify(recorded)});
        if (interactive) input.push({type:"text", text:visualGuide + " Put Visual lines ONLY in commentary, separate from Reply and Plan lines. Keep the final JSON unchanged."});
        const reviewing = !!goal.autonomous?.review;
        const offer = reviewOffer(goal);
        const covered = !!offer && coversPlan(goal, offer);
        const recall = covered && thread.id && !messages.pending.length && !failures ? planningRecall : undefined;
        planningRecall = undefined;
        // Keep the native parent intact for planning and corrections. Only a
        // linked worker with its own confirmed checkpoint may reuse guidance.
        const optimize = selective && eligible(goal) && efficiency("bd");
        const grouped = groupedObservation() && selective && eligible(goal) && evidenceMode("ax");
        const compactReports = grouped || continuous || (selective && eligible(goal) && efficiency("bc") && evidenceMode("ay") && evidenceMode("ax"));
        const before = optimize ? assessment(goal.specification!) : undefined;
        const priorRecovery = before && recoveryKey(goal,before);
        const tableOnly = !covered && process.env.RELAY_LIVE_CRITERIA==="1" && !failures &&
          !guidance && !messages.pending.length && selective && eligible(goal) && liveCriteriaOnly(goal);
        const planInput = !pair && goal.autonomous ? instructions(goal, covered || tableOnly, continuous) : "";
        const handoffSize = planInput.length + input.reduce((n,i)=>n+(i.type==="text"?i.text.length:0),0);
        const focused = !!editor || selective && contextMode("focus") && (!optimize || !!child ||
          !!failures || contextChoice(context,handoffSize));
        const privateTurn = isolated || (!!recall && !optimize) || focused;
        const worker = focused ? child ?? null : privateTurn ? null : thread.id;
        if(focused && !worker){
          const updates=corrections(goal, conversation.messages);
          if(updates)input.push({type:"text",text:updates});
        }
        if (selective && focused && !worker && !editor && !reviewing && !guidance && !failures) {
          const sources=workerSources(goal);
          if(sources)input.push({type:"text",text:sources});
        }
        if (planInput) input.push({type:"text",text:planInput});
        // Always resend the current assignment, plan, corrections and attachments.
        const firstGuide=input.length;
        if(goal.autonomous)input.push({type:"text",text:executionGuide});
        const shared = offer || (evidenceMode("ay") && !planning && !pair && !goal.adaptive &&
          goal.autonomous?.approved && goal.specification?.verification?.checks.length);
        const direct = shared ? directIds(goal) : [];
        const automatic = continuous ? direct : [];
        const monitor=continuous ? supervise(goal,automatic,settings.sandboxMode??mode,()=>saveRun(thread.id!)) : undefined;
        const guide=[observationGuide(goal,planning),verificationGuide(goal,planning,undefined,false,automatic),planning?"":regressionGuide(goal)].filter(Boolean).join("\n");
        if(guide)input.push({type:"text",text:guide});
        const inventory = !justApproved && goal.specification && startingInventory(goal.specification,process.cwd());
        if(inventory)input.push({type:"text",text:inventory});
        if(recoveredFiles) {
          input.push({type:"text",text:recoveredFiles});
          recoveredFiles=undefined;
        }
        if (offer) input.push({type:"text", text:reviewPrompt(continuous,offer)});
        const dual = shared ? dualIds(goal) : [];
        const expand = shared && guidanceMode() !== "original"
          ? workReport(goal.specification!.verification!.checks,direct,compactReports,dual) : undefined;
        if (expand) input.push({type:"text", text:(evidenceMode("ay")?dualGuide(dual):sharedReportGuide)+(!continuous && direct.length?" "+compactReportGuide()+" Eligible: "+direct.join(", "):"")});
        if (monitor) {
          input.push({type:"text",text:continuousGuide});
          const recent=monitor.recent();
          if(recent)input.push({type:"text",text:recent});
        }
        if (expand && compactReports) input.push({type:"text",text:grouped ? observationReportGuide + (sharedWorkflows(goal.specification?.verification?.checks ?? []) ? workflowGuide : "") : confirmedGuide});
        if (before && (goal.autonomous?.recovery || reviewing) && before.gaps.length)
          input.push({type:"text",text:gapBrief(before)});
        if (!planning && evidenceMode("ax") && goal.specification?.verification) input.push({type:"text",text:receiptGuide(goal,backend)});
        const delta=selective && contextMode("delta");
        const specific = process.env.RELAY_CHECK_LOOKUP==="1" && backend==="codex" && guidanceMode()==="progressive" &&
          !planning && !pair && !goal.adaptive && !!goal.autonomous?.approved && !!goal.specification?.verification && !!(focused || delta || recall);
        const separate = specific || process.env.RELAY_SEPARATE_RECALL==="1" && !!(focused || delta || recall);
        const helpOnly = specific || separate && process.env.RELAY_GUIDE_FIRST==="1" && !planning && !!goal.specification?.verification;
        if (specific) input.push({type:"text", text:specificGuide});
        else if (separate) input.push({type:"text", text:separateGuide + (helpOnly ? " For the full verification table use: " + checksLine : "")});
        else if (focused || delta) input.push({type:"text", text:process.env.RELAY_RECALL_GAPS==="1" ? gapGuide : recallGuide});
        else if (recall) input.push({type:"text", text:focusGuide});
        if (performanceMode("av") && goal.autonomous && !pair && !planning) {
          let current="";
          try {
            const dir=opendirSync(process.cwd());
            try {
              if (!dir.readSync()) current=" Relay just inspected this working directory. It is empty. Skip a redundant listing. Still guard against concurrent changes.";
            } finally {dir.closeSync();}
          } catch { /* Leave inspection to the worker. */ }
          input.push({type:"text",text:(offer && process.env.RELAY_WORKER_TABLE==="1" ? "Keep each result attributable, separate dependent decisions, and protect existing work." : optimize?batchWork:batchAdvice)+current});
        }
        if (pair?.assignment && (!interactive || !ordinary)) terminalOutput.log("Instructions for the builder:", pair.assignment);
        if (role) terminalOutput.log(planning ? "Planner:" : "Builder:", switched ? settings.model??labels[backend] : describe(role));
        messages.notice = messages.pending.length ? "Including your message in this step." : "";
        messages.tokens = sessionTotal() ?? messages.tokens;
        if (pair) {
          const base = { ...((backend==="agents"?messages.roles:usage?.roles) ?? { Planner: 0, Builder: 0, Inspector: 0, Other: 0 }) };
          const before = isolated || backend==="agents" ? 0 : context?.total ?? 0;
          const key = planning ? "Planner" : "Builder";
          messages.roles = { ...base };
          messages.updateTokens = total => {
            const added = Math.max(0, total - before);
            messages.roles![key] = base[key] + added;
            messages.tokens = totalTokens(base) + added;
          };
        } else {
          // Native totals include previous turns in this thread only. Add
          // usage from the other threads once, including on worker resume.
          const outside = Math.max(0, (sessionTotal() ?? 0) - (privateTurn ? (worker ? childTotal : 0) : context?.total ?? 0));
          messages.updateTokens = total => {
            if(focused)childTotal=total;
            messages.tokens = backend==="agents" ? (messages.tokens??0)+total : total + outside;
          };
        }
        messages.status = status(role && !switched ? describe(role) : `${settings.model ?? defaults.model} · ${settings.modelReasoningEffort ?? defaults.effort}`,
          planning ? "read-only" : mode);
        if (ordinary && pair?.board && (!sessionName || sessionName === goal.objective)) {
          messages.status.name = pair.board.title;
        }
        if (privateTurn) messages.status.remaining = worker ? remaining : "100%";
        const progress = liveProgress(goal, messages);
        let turn:Awaited<ReturnType<typeof goalTurn>>;
        try {
          const steps=goal.autonomous?.plan?.steps.length;
          const work=monitor?continuousSchema:planSchemaForWork(steps);
          const schema = planning ? plannerSchema(pair!, !!goal.autonomous) : pair ? withObservations(goal,builderSchema(!!goal.autonomous,steps))
            : withObservations(goal,goal.autonomous ? (offer ? withReview(work,offer) : work) : goal.specification ? defaultGoalSchema : checkpointSchema);
          if (delta && !privateTurn && worker) context=readContext(worker);
          if (fresh || messages.pending.length || (!privateTurn && (!context || lowContext()))) working.reset();
          const criteria = delta && selective && planInput && process.env.RELAY_SHARED_PROOFS==="1"
            ? planLines(goal.specification).join("\n\n") : "";
          // coversPlan establishes that the complete live table represents the
          // approved checks. A later turn can reference that table only after
          // the normal same-worker, uncompacted checkpoint is committed.
          const liveHeader = criteria && covered && offer && offer.every(c=>guide.includes(c.id))
            ? planLines(goal.specification,false).join("\n\n") : "";
          const sections = delta && planInput && process.env.RELAY_SECTION_REUSE==="1" ? reusableSections(goal) : [];
          const prepared=working.prepare(input, worker ?? undefined, firstGuide, delta, covered && !liveHeader ? "" : criteria, liveHeader, sections);
          let actual:string|undefined;
          const history=()=>[
            focused || delta ? instructions(goal) : "",
            prepared.stats.reused ? input.slice(firstGuide).map(i=>i.type==="text"?i.text:"").join("\n") : "",
            focused || delta ? fullHistory(conversation.messages,goal) : recall,
          ].filter(Boolean).join("\n");
          const detail=()=>[
            verificationGuide(goal, planning, undefined, helpOnly ? "help" : true),
            specific ? specificGuide : helpOnly ? "Use the assigned checks. For the complete table and governing rules send this standalone commentary: " + checksLine : "",
            separate ? "" : history(),
          ].filter(Boolean).join("\n");
          const endWork=timer("worker");
          messages.observeWork=monitor?.observe;
          if(editor){
            if(settings.sandboxMode!=="workspace-write" || goal.scopedFile!==editor.summary().file ||
               goal.autonomous?.execution?.hold || goal.autonomous?.execution?.change || goal.autonomous?.execution?.finding)
              throw Error("Scoped edit access has changed. Review the goal before writing.");
            settings.sandboxMode="read-only";
            settings.approvalPolicy="never";
            messages.guard=editor;
            messages.protected=true;
            const startingText = !worker && process.env.RELAY_EDIT_SOURCE !== "0" ? editor.startingText() : "";
            prepared.packet.push({type:"text",text:editor.guide()+startingText});
          }
          const localExact = process.env.RELAY_EXACT_EXECUTION==="1" && process.env.RELAY_EXACT_PROPOSAL==="1" &&
            selective && covered && justApproved && (recall || goal.specification?.reading) && expand && !monitor && !editor && !folder && !failures &&
            !messages.pending.length && mode==="workspace" && settings.sandboxMode==="workspace-write" &&
            goal.autonomous?.plannedAccess===goalAccess(goal) && eligible(goal) && !dual.length &&
            direct.length===offer?.length;
          justApproved = false;
          const localTurn = localExact ? await exactExecution(goal,direct,controller.signal).then(result=>{
            if(result){ endWork(); progress.stop(); }
            return result;
          },error=>{ endWork(); progress.stop(); throw error; }) : undefined;
          turn = localTurn ?? await goalTurn(cli, worker, settings, planning ? undefined : folder, prepared.packet, controller.signal,
            messages, id => {
              actual=id;
              if(selective && worker && id!==worker) throw Error("Unexpected worker session.");
              if (privateTurn && !worker) linkBuilder(home, thread.id!, id);
              else if (!thread.id) thread = openThread(options, id, folder);
              remember();
              conversation.flush();
              saveRun(thread.id!);
            }, progress.update, planning ? (goal.autonomous?withConflict(schema):schema) : withVerification(goal,goal.autonomous?withConflict(schema):schema, !!expand,compactReports), privateTurn ? "isolated" : pair ? "shared" : undefined,
            undefined, detail, separate ? history : undefined, helpOnly ? ids => verificationGuide(goal, false, undefined, true, [], ids) : undefined, specific).finally(()=>{if(editor){delete messages.guard;delete messages.protected;}delete messages.observeWork;endWork();progress.stop();});
          if (!thread.id || controller.signal.aborted) break;
          if(monitor)turn.response=monitor.finish(turn.response,turn.receipts);
          const report = JSON.parse(turn.response);
          const problem = goal.autonomous && report.conflict?.trim();
          let completedNote: Goal["note"];
          if(problem){
            // Preserve a reported attempt for safe reuse without accepting it
            // as verification of disputed work.
            if(!planning&&Array.isArray(report.actions)){
              const state=goal.autonomous!;
              state.actions=state.plan!.steps.map((_,i)=>report.actions[i]?.trim().slice(0,800)||state.actions?.[i]||"");
            }
            reportConflict(goal,problem,[pair?.step||readySteps(goal)[0]||0].filter(Boolean));
            if(thread.id)saveRun(thread.id);
            continue;
          }
          let reviewingPair = false;
          if (planning) {
            const gap = report.permissionGap?.trim();
            if (gap && !pair!.accessFixed) {
              track(goal,"waiting");
              onGoalKey();
              let proceed;
              try { proceed = await resolveGap(pair!, gap); }
              finally { onGoalKey(handleKey); }
              if (!proceed) break;
              saveRun(thread.id);
              await refreshUsage();
              continue;
            }
            // The read-only planner cannot inspect the result itself. Never
            // accept a finish that contradicts a verified whole-file count.
            if(ordinary && currentFiles && report.decision==="finish"){
              const issue=countMismatch(goal.objective,currentFiles);
              if(issue && log.progress.files.some(c=>c.file===issue.file)){
                Object.assign(report,{decision:"delegate",step:0,assignment:issue.reason,summary:issue.reason});
                turn.response=JSON.stringify(report);
              }
            }
            const firstAssignment = !pair!.direction;
            plannerResult(goal, turn.response);
            if (firstAssignment && pair!.direction && (!interactive || !ordinary)) terminalOutput.log(formatDirection(pair!.direction));
            terminalOutput.log("Planner:", pair!.summary);
          } else {
            const next = checkpoint(goal, turn.response);
            if (ordinary) {
              stalled = next.note?.verified === goal.note?.verified && next.note?.current === goal.note?.current ? stalled + 1 : 0;
            }
            if (next.autonomous) {
              const previous = goal.autonomous?.evidence?.filter(Boolean).length ?? 0;
              if (offer && next.note) completedNote = { ...next.note };
              checkPlan(next, turn.response);
              const checked = next.autonomous.evidence!.filter(Boolean).length;
              const repeating = next.note?.verified === goal.note?.verified || next.autonomous.review;
              if(!next.specification?.verification?.checks.some(c=>c.retried))
                stalled = checked === previous && repeating && next.status === "continue" ? stalled + 1 : 0;
              if (stalled >= 2 && !next.autonomous.execution?.hold) {
                next.autonomous.review = true;
                next.autonomous.recovery = "Progress stalled. Inspect what failed, try another approach and identify genuine blockers.";
              }
            }
            goal = next;
            goal.checkpointActivity=log.progress.activity??0;
            delete goal.reconciled;
            linkFiles(goal,report.artifacts);
            inspect(goal);
            collectComparisons(goal,report.verification,turn.receipts);
            if (expand) report.verification = expand(report.verification,turn.receipts);
            linkTools(report.verification,turn.receipts);
            linkTools(report.observations,turn.receipts);
            observe(goal,report.observations);
            recordVerification(goal,report.verification);
            recordDiscoveries(goal,report.discoveries,undefined,turn.observations);
            capture(goal,report.trackedFiles);
            if(!goal.autonomous&&goal.specification&&report.revise){
              const sent=messages.pending.slice(0,turn.included).filter(m=>!turn.unsent.includes(m));
              if(sent.length){
                await reconcileMessages(sent);
              }
            }
            if (pair) {
              reviewingPair = builderResult(goal, turn.response) === true;
              if (goal.status === "blocked" && !pair.unavailable) terminalOutput.log("Stopped after two attempts without new results.");
            }
          }
          const combined = offer && goal.autonomous?.review && !messages.pending.length &&
            !turn.unsent.length && reviewed(offer, report);
          if(!planning || goal.status==="done")await inspectChanges(planning?[]:turn.observations,goal.status==="done" || !!combined || reviewingPair,turn.receipts);
          // Let the planner review an independently verified result instead
          // of delegating the same checks to the builder again.
          if(reviewingPair && pair && completion(goal).state==="clear"){
            pair.ready=true;
            pair.checksOnly=0;
          }

          const reviewResult = offer && combined && completedNote && !controller.signal.aborted &&
            !messages.pending.length && finishReviewedTurn(goal, offer, report.actions, true);
          if (reviewResult === true) goal.note = completedNote;
          const emptyRetry = !planning && !messages.pending.length && !turn.unsent.length &&
            spentRecovery(goal,report,turn.receipts.length,reviewing);
          const after = before && assessment(goal.specification!);
          const unchanged = !!priorRecovery && !!after && !messages.pending.length && !turn.unsent.length &&
            !turn.receipts.length && !report.discoveries?.length && !report.observations?.length &&
            recoveryKey(goal,after)===priorRecovery;
          if(before && after)metric("worker.gain",{newPasses:after.items.filter(i=>i.status==="passed"&&
            !before.items.some(b=>b.status==="passed"&&b.check.id===i.check.id&&b.check.version===i.check.version)).length,
            open:after.gaps.length,receipts:turn.receipts.length,unchanged:Number(unchanged)});
          checkCompletion(goal, reviewResult === "gaps" || emptyRetry || unchanged);
          checkReceipts(goal);
          if(goal.continuous)refreshProgress(goal);
          if(!planning && !ordinary && goal.specification?.verification && !goal.adaptive){
            const score=progressScore();
            if(goal.specification.verification.checks.some(c=>!c.retired && c.retried)){
              stalled=messages.pending.length || score>best ? 0 : stalled+1;
            }
            best=messages.pending.length ? score : Math.max(best,score);
          }
          conversation.goal = goal;
          feed.checkpoint(goal, planning);
          remaining=messages.status.remaining ?? "100%";
          if(selective && actual && !turn.compacted && parseInt(remaining)>AUTO_COMPACT_REMAINING && !messages.pending.length){
            prepared.commit(actual);
            if(focused)child=actual;
          }else{
            child=undefined;
            working.reset();
          }
          failures = 0;
        } catch (error) {
          working.reset();
          child=undefined;
          if(error instanceof ContextStall){
            if(fresh || isolated || controller.signal.aborted)throw error;
            fresh=true;
            reconcileProgress(goal,log.progress);
            saveRun(thread.id!);
            terminalOutput.log("Repeated reads after compaction. Continuing in fresh Codex context.");
            continue;
          }
          // A denied operation or an identical checkpoint won't improve by replaying the turn.
          if (pair && error instanceof Error && /permission denied|access denied|operation not permitted|no change since the previous checkpoint/i.test(error.message)) throw error;
          if ((!goal.autonomous && !pair) || controller.signal.aborted || ++failures > 2) throw error;
          await refreshUsage();
          terminalOutput.log("The step stopped early. Checking the work and trying again.");
          if (goal.autonomous) goal.autonomous.recovery = "The last attempt stopped early. Inspect existing work before retrying. Return a result for each planned step.";
          continue;
        }
        // Preserve corrections across fresh builder sessions without copying chat history.
        const delivered = messages.pending.splice(0, turn.included, ...turn.unsent);
        if (pair && delivered.length) {
          pair.guidance = [pair.guidance, ...delivered.filter(line => !turn.unsent.includes(line))]
            .filter(Boolean).join("\n").slice(-2000);
        }
        if (!messages.pending.length && messages.chat.at(-1)?.who === "You") {
          addChat(messages, "Agent", planning ? pair!.summary! : goal.note?.current ?? "");
        }
        const result = planning ? pair?.summary : goal.status==="done" && goal.finalAnswer || goal.note?.current;
        // Native parent responses are already present when routing chose reuse.
        const detached = privateTurn && !isolated;
        if (result && (detached || conversation.messages.at(-1)?.text !== result))
          conversation.add("Relay",result,feed.run,backend==="agents","checkpoint",detached ? workSummary(goal) : undefined);
        sessionName ??= ordinary ? pair?.board?.title ?? goal.objective : goal.objective;
        await saveName();
        if (messages.pending.length) {
          goal.status = "continue";
          if (pair) pair.ready = false;
        }
        saveRun(thread.id);
        await compactAgentsIfNeeded(controller.signal,goalContext(goal,log.progress));
        if (pair && !planning && (!interactive || !ordinary || goal.status === "blocked")) {
          terminalOutput.log("Builder report:", goal.note?.current, goal.note?.verified);
          if (pair.unavailable) terminalOutput.log("Could not do:", pair.unavailable);
        }
        if (!ordinary && (!pair || goal.status !== "continue")) showGoal(goal,true);
        await refreshUsage();
        if (ordinary && pair?.board && goal.status !== "continue") {
          terminalOutput.log(accent(goal.status === "done" ? "Task complete" : "Needs attention"));
          pair.board.steps.forEach((step, i) => terminalOutput.log(pair.board!.results[i + 1] ? "✓ Done" : "○ Not confirmed", step));
        }
        const roles=usage?.roles??messages.roles;
        if (pair && roles && goal.status !== "continue") terminalOutput.log(splitLabel(roles));
        if (!ordinary && goal.status === "blocked") terminalOutput.log("Use /goal resume [guidance] when ready.");
        if(messages.pending.length && (goal.autonomous || goal.status==="done")){
          goal.status="continue";
          if(pair) pair.ready=false;
          saveRun(thread.id);
          continue;
        }
        if (goal.status==="done") track(goal,"done");
        if (goal.status !== "continue") return;
        if (stalled >= 4) {
          terminalOutput.log("Several attempts made no verifiable progress. Pausing to avoid repeating the same work.");
          break;
        }
        if (context && !lowContext()) autoCompactReady = true;
        if (!fresh && autoCompactReady && lowContext() && !controller.signal.aborted) {
          working.reset();
          messages.notice = "New messages will go into the next step.";
          messages.status = status(`${options.model ?? defaults.model} · ${options.modelReasoningEffort ?? defaults.effort}`);
          const panel = liveProgress(goal, messages, true);
          let summary = "";
          const ok = await compactConversation(true, text => {
            summary = text;
            panel.update({ type: "agent_message", id: "summary", phase: "commentary", text }, true);
          }).finally(panel.stop);
          terminalOutput.log(summary);
          if (!ok) break;
        }
      }
    } catch (error) {
      if (!controller.signal.aborted) terminalOutput.error(String(error));
    } finally {
      closeInspection?.();
      try { log.finish(controller.signal.aborted?"paused":goal.status); }
      catch(e){terminalOutput.error("Could not save final action summary.",String(e));}
      process.off("SIGINT", pause);
      share.refresh = draw;
      onGoalKey();
      const answer = goal.status==="done" && goal.finalAnswer;
      reconcileProgress(goal,log.progress);
      if (!answer && feed.latest && !goal.reconciled) terminalOutput.log("Latest report ·", feed.latest.title, "\n" + feed.latest.text, "\n/reports · Read earlier updates");
      if (feed.warning) terminalOutput.error(feed.warning);
      if (!answer && messages.chat.length) {
        terminalOutput.log("Recent chat");
        for (const line of messages.chat.slice(-6)) {
          if (line.who === "Agent" && parseVisual(line.text)) terminalOutput.log(line.text);
          else terminalOutput.log(line.who + ":", line.text);
        }
      }
      if (messages.draft) terminalOutput.log("Unsent draft:", messages.draft);
      if (answer) terminalOutput.log(answer);
    }
    goal.status="paused";
    terminalOutput.log(describeProgress(log.progress));
    if(goal.reconciled)terminalOutput.log(goal.reconciled.verified);
    track(goal,"paused");
    if (ordinary) {
      await refreshUsage();
      return terminalOutput.log("Paired task stopped. Use /recover to continue.");
    }
    if (!thread.id) {
      terminalOutput.log(goal.specification ? "Use /goal resume to continue." : "No session was saved. Start again with /goal.");
      return;
    }
    await refreshUsage();
    saveGoal(thread.id, { ...goal, status: "paused" });
    terminalOutput.log("Goal paused. Use /goal resume to continue.");
  }

  async function goalCommand(command: string) {
    // Planning can pause before Codex assigns a thread.
    const pending = !thread.id && (conversation.goal?.specification || conversation.goal?.adaptive) ? conversation.goal : undefined;
    const saved = loadGoal(chatId()) ?? pending;
    if(saved?.specification?.integrityIssue && command!=="clear")return terminalOutput.error(saved.specification.integrityIssue);
    if(saved&&(command==="status"||/^resume(?:\s|$)/.test(command)))inspectSaved(saved);
    const report = reviewRequest(saved, command);
    if (report !== undefined) {
      terminalOutput.log(report);
      return;
    }
    if (command === "plan") {
      if (saved?.autonomous?.plan) {
        showPlan(saved);
        if (saved.autonomous.approved) terminalOutput.log("Saved at", saved.autonomous.approved);
        saved.autonomous.evidence?.forEach((value, i) => terminalOutput.log(i + 1, value || "Still to do"));
      } else terminalOutput.log("No autonomous plan in this session.");
      return;
    }
    if (command === "status") {
      if (saved) {
        showGoal(saved);
        if(saved.reportRun){
          const p=readProgress(home,saved.reportRun);
          if(p.offset)terminalOutput.log(describeProgress(p));
        }
      }
      else terminalOutput.log("No goal in this session.");
      return;
    }
    if (command === "clear") {
      conversation.clearGoal();
      if (chatId()) clearGoal(chatId()!);
      if(saved?.reportRun)workStore.clear(saved.reportRun);
      if (saved?.adaptive) clearWorkerDrafts(saved.autonomous?.approved);
      forgetSpecification(saved);
      terminalOutput.log("Goal and saved goal chat cleared.");
      if (saved?.autonomous?.approved) terminalOutput.log("The approved plan is still saved at", saved.autonomous.approved);
      return;
    }
    if (/^resume(?:\s|$)/.test(command)) {
      if (!saved || saved.status === "done") return terminalOutput.log("No unfinished goal to resume.");
      const guidance = command.slice(6).trim();
      if(saved.specification?.protocol && /^expert [a-f0-9]{64} /.test(guidance)){
        if(!authorize(saved.specification,[{who:"You",text:guidance}]))return terminalOutput.log("The expert signature did not match a current review.");
        inspect(saved);
        capture(saved);
        if(completion(saved).state==="clear")saved.status="done";
        if(thread.id)saveGoal(thread.id,saved);
        track(saved,saved.status==="done"?"done":"blocked");
        return showGoal(saved);
      }
      return saved.autonomous ? reviewGoal(saved, guidance) : runGoal(saved, guidance);
    }
    if (saved && saved.status !== "done") {
      showGoal(saved);
      terminalOutput.log("Use /goal resume [guidance] or /goal clear before starting another goal.");
      return;
    }
    let adaptive = /^adaptive(?:\s|$)/i.test(command);
    let optimized = /^lean(?:\s|$)/i.test(command);
    let paired = optimized || /^pair(?:\s|$)/i.test(command);
    let autonomous = /^autonomous(?:\s|$)/i.test(command);
    if (!command) {
      const modeChoice = await ask("Goal mode › ", [
        ["Default", "Start right away with one model."],
        ["Autonomous", "Approve once, then let one model finish."],
        ["Planner + Builder", "One plans and reviews. One builds and tests."],
        ["Optimized pair", "Two models with shorter reports between them."],
        ["Adaptive","Approve one plan. Use one model, a pair, or two independent builders."],
      ]);
      if (!modeChoice || !/^(default|adaptive|autonomous|optimized pair|planner \+ builder)$/i.test(modeChoice)) return;
      adaptive = modeChoice === "Adaptive";
      optimized = modeChoice === "Optimized pair";
      paired = optimized || modeChoice === "Planner + Builder";
      autonomous = modeChoice.toLowerCase() === "autonomous";
    } else if (autonomous || paired || adaptive) command = command.slice(adaptive ? 8 : paired ? 4 : 10).trim();
    if (adaptive) paired = true;
    const pair = paired ? await choosePair(optimized) : undefined;
    if (paired && !pair) return;
    if (!command) {
      terminalOutput.log("Describe your goal. You can also drop files or images here, or paste with Ctrl+V.");
      terminalOutput.log('Example: Build an HTML page using "my notes.md" and design.png');
    }
    const objective = command || await ask("Goal › ", "goal");
    if (!objective) return;
    const goal: Goal = { ...goalInput(objective), step: 0, status: "paused" };
    preserve(goal);
    goal.specification!.protocol=policy(goal.objective);
    startGoal(goal);
    for(const file of goal.specification!.files) if(!file.copy) terminalOutput.log("Saved path only (private, unsupported, linked or too large):",file.original);
    if (goal.references.length) terminalOutput.log("Attached:", goal.references.join(", "));
    if (!autonomous && !pair) return runGoal(goal);
    if (adaptive && pair) goal.adaptive={...pair,planningMs:0,executionMs:0,plannerTokens:0,builderTokens:0,calls:0,overlapMs:0};
    else goal.pair = pair;
    goal.autonomous = { revisions: [] };
    await reviewGoal(goal);
  }

  async function restore(saved: Session, last?: {model?: string; effort?: ThreadOptions["modelReasoningEffort"]; readOnly?: boolean}) {
    if (last?.readOnly) {
      options.sandboxMode = "read-only";
      mode = "read-only";
    }
    pendingName = undefined;
    sessionName = sessionTitle(saved);
    if(backend==="codex"){
      options.model = prefs.get("codex")?.model??(last ? last.model : saved.model ?? undefined);
      options.modelReasoningEffort = prefs.get("codex")?.modelReasoningEffort??(last ? last.effort : saved.reasoningEffort ?? undefined);
    }
    localId=saved.id.startsWith("local-") ? saved.id : undefined;
    apiTokens=sessionData(home,saved.id).read().tokens??0;
    thread = openThread(options, localId && backend==="codex" ? null : saved.id, folder);
    conversation.reset(home);
    await refreshUsage();
    autoCompactReady = true;
    remember();
    restoreHistory(conversation.messages);
    if (!interactive) terminalOutput.log(transcript(conversation.messages,false));
    terminalOutput.log("Resumed", sessionName);
    if (!conversation.messages.length) terminalOutput.log("No earlier messages were available to display.");
    try {
      const latest = readReports(chatId()).at(-1);
      if (latest) terminalOutput.log("Latest report ·", latest.title, "\n" + latest.text, "\n/reports · Read earlier updates");
    } catch { terminalOutput.error("Could not read saved reports."); }
    const savedGoal = loadGoal(chatId());
    if (savedGoal && savedGoal.status !== "done") {
      showGoal(savedGoal);
      if(!savedGoal.specification?.integrityIssue)terminalOutput.log("Use /goal resume to continue.");
    }
  }

  const recoveryGuide = "The previous run was interrupted. Inspect actual files and results, then continue the unfinished request autonomously within existing permissions. A progress report alone does not complete the request. Repeat local tests as needed to meet the original stopping condition. Skip finished work. If an external action may already have occurred, check for confirmation and never repeat it blindly.";
  async function recover(work=workStore.read()) {
    if (!work || work.phase === "done") {
      terminalOutput.log("No unfinished work to recover.");
      return;
    }
    const saved = work.thread && work.thread !== chatId()
      ? (await availableSessions(null)).find(s => s.id === work.thread) : undefined;
    if (work.thread && work.thread !== chatId() && !saved) throw new Error("The original session is unavailable for this folder and account.");
    terminalOutput.log(describeWork(work));
    if (work.readOnly) { options.sandboxMode = "read-only"; mode = "read-only"; folder = undefined; }
    if (saved) await restore(saved);
    else if (!work.thread || work.readOnly) {
      thread = openThread(options,work.thread && !(backend==="codex" && work.thread.startsWith("local-")) ? work.thread : null,folder);
      if (!work.thread) {
        localId=undefined;
        conversation.reset(home);
        sessionName = undefined;
        context = usage = undefined;
        clearHistory();
      }
    }
    if (work.goal && backend==="codex") await prepareNativeHistory();
    if (work.goal) {
      const goal = work.goal;
      conversation.goal = goal;
      if (!work.thread) startGoal(goal);
      if (goal.autonomous && !goal.autonomous.approved) await reviewGoal(goal);
      else if(goal.autonomous){
        goal.autonomous.recovery=recoveryGuide;
        await reviewGoal(goal);
      }else await runGoal(goal);
      return;
    }
    return work;
  }

  let welcome = true;
  if (!interactive) terminalOutput.log("Relay ·", process.cwd(), "· /backend · /permissions · /model · /compact · /new · /resume · /rename · /goal · /pair · /lean · /tokens · /exit");
  let initial = command === "recover" ? "/recover" : command === "new" ? "/new" : command === "resume" ? "/resume" : args.join(" ").trim();
  try {
    if (interactive && initial !== "/new" && initial !== "/resume") {
      try {
        const previous = await project.previous(() => availableSessions(null));
        if (previous) {
          await restore(previous.session,previous.last);
          welcome = false;
        }
      } catch (error) {
        if (runtime?.background) throw error;
        welcome = false;
        terminalOutput.error("Could not reopen the previous conversation.",String(error));
      }
    }
    if (runtime && !initial) {
      const work = runtime.read(chatId());
      if (work && work.phase !== "done" && work.thread === chatId()) {
        welcome = false;
        terminalOutput.log(describeWork(work),"\nUse /recover to continue.");
      }
    }
    while (true) {
      if (!initial) runtime?.idle();
      if (context && !lowContext()) autoCompactReady = true;
      if (backend==="codex" && autoCompactReady && lowContext()) {
        await compactConversation(true);
        continue;
      }
      const activeModel = options.model ?? defaults.model;
      const activeEffort = options.modelReasoningEffort ?? (backend==="agents"?"default":defaults.effort);
      const info = status(`${labels[backend]} · ${activeModel} · ${activeEffort}`);
      if (backend==="agents") info.remaining="?";
      const remaining = info.remaining;
      const count = (value?: number) => value?.toLocaleString("en-US") ?? (thread.id ? "?" : "0");
      const tokens = count(backend==="agents" ? apiTokens : sessionTotal()) + " tokens";
      if (conversation.warning) { terminalOutput.error(conversation.warning); conversation.warning = ""; }
      const label = prompt(info, tokens, welcome && !initial);
      let task = initial || await ask(label, "commands");
      welcome = false;
      initial = "";
      if (task === undefined || task === "/exit") break;
      if (!task) continue;
      if (/^\/backend(?:\s|$)/.test(task)) {
        const choice=task.slice(8).trim() || await ask("Backend › ",[
          ["codex","ChatGPT subscription"],["agents","OpenAI API · Pay-per-use"]
        ],backend);
        if (!choice) continue;
        try {
          const selected=selectBackend(choice,apiKey);
          if(selected!==backend){
            const id=chatId();
            backend=selected;
            options.model=settings(backend).model;
            options.modelReasoningEffort=settings(backend).modelReasoningEffort;
            thread=openThread(options,backend==="codex"&&localId?null:id,folder);
            await refreshUsage();
          }
          terminalOutput.log("Switched to",labels[backend]);
        } catch(error) { terminalOutput.error(String(error)); }
        continue;
      }
      const inspectGoal=/^\/goal\s+(status|review|plan|clear|requirements|coverage|rules|structure)(?:\s|$)/i.test(task);
      if(backend==="codex" && !inspectGoal && /^\/(goal|pair|lean|compact)(?:\s|$)/.test(task)){
        try {
          await prepareNativeHistory();
        } catch(e){terminalOutput.error(String(e));continue;}
      }
      if (["/copy","/export","/handoff"].includes(task)) {
        if (interactive) share.open(task);
        else terminalOutput.log(task === "/handoff" ? conversation.handoff() :
          task === "/export" ? transcript([...conversation.messages,...conversation.reports()].sort((a,b)=>a.time-b.time)) :
          conversation.messages.findLast(m => m.who === "Relay")?.text || "Nothing to copy yet.");
        continue;
      }
      let resumed:Work|undefined;
      const paused=/^continue$/i.test(task)?workStore.read(chatId()):undefined;
      if (task === "/recover" || (paused?.phase==="paused" && paused.thread===chatId())) {
        try {
          resumed = await recover(paused);
          if (!resumed) continue;
          task = resumed.request;
        } catch (e) { terminalOutput.error(String(e)); continue; }
      }
      let originalTask = task;
      const visual = /^\/visual(?:\s|$)/.test(task);
      if (visual) {
        const topic = task.slice(7).trim() || await ask("What should I illustrate? › ");
        if (!topic) continue;
        originalTask = "/visual " + topic;
        task = "Explain this using a Relay diagram and a short takeaway. Include a Visual line. " + topic;
      }
      if (/^\/(?:pair|lean)(?:\s|$)/.test(task)) {
        try {
          const pair = await choosePair(task.startsWith("/lean"));
          if (!pair) continue;
          const prompt = task.slice(5).trim() || await ask("Task › ", "goal");
          if (prompt) await runGoal({ ...goalInput(prompt), pair, status: "paused", step: 0 });
        } catch (error) {
          terminalOutput.error(String(error));
        }
        continue;
      }
      if (task === "/agents" || /^\/agent(?:\s|$)/.test(task)) {
        try {
          if (task === "/agents") {
            terminalOutput.log(await agentList(home));
            terminalOutput.log("Use /agent NAME task to start one. In another terminal run relay attach NAME.");
          } else {
            const [,givenName,givenTask] = task.match(/^\/agent\s+(\S+)(?:\s+([\s\S]+))?$/) ?? [];
            const name = givenName || await ask("Agent name (example: docs) › ");
            if (!name) continue;
            const request = givenTask || await ask("Agents share files. What should "+name+" do? › ");
            if (!request) continue;
            terminalOutput.log(await startAgent(home,name,request,mode === "read-only",backend==="agents"?apiKey:undefined,options.model,options.modelReasoningEffort));
          }
        } catch (error) { terminalOutput.error(String(error)); }
        continue;
      }
      if (task === "/reports") {
        try {
          const reports = readReports(chatId()).reverse();
          if (!reports.length) terminalOutput.log("No reports yet in this conversation.");
          else if (!interactive) for (const r of reports) terminalOutput.log(r.title, r.text);
          else {
            const rows = reports.map((r,i) => [new Date(r.time).toLocaleTimeString("en-GB"), r.title + " · " + r.text, String(i+1)]);
            const choice = await ask("Reports › ", rows);
            const report = reports[Number(choice)-1];
            if (report) terminalOutput.log(report.title + "\n" + report.text);
          }
        } catch { terminalOutput.error("Could not read the reports for this conversation."); }
        continue;
      }
      if (task === "/tokens") {
        const replay=data().history(conversation.messages);
        const bytes=Buffer.byteLength(JSON.stringify(replay));
        terminalOutput.log("Relay history:",conversation.messages.length,"saved messages ·",
          replay.length,"replay entries ·",replay.length ? Math.ceil(bytes/1024) : 0,"KiB before SDK formatting");
        if(backend==="agents"){
          terminalOutput.log("Agents session tokens:",apiTokens);
          for(const [model,total] of Object.entries(data().read().models??{}))terminalOutput.log(model,"·",total,"tokens");
          continue;
        }
        if (usage) printUsage(usage);
        else {
          terminalOutput.log(`Session total: ${count(context?.total)} tokens`);
          terminalOutput.log(`Read: ${count(context?.input)} (including ${count(context?.cached)} reused from earlier requests)`);
          terminalOutput.log(`Generated: ${count(context?.output)} (including reasoning)`);
        }
        terminalOutput.log(`Room left in the current conversation: ${remaining}`);
        continue;
      }
      if (/^\/goal(?:\s|$)/.test(task)) {
        try {
          await goalCommand(task.slice(5).trim());
        } catch (error) {
          terminalOutput.error("Goal error.", String(error));
        }
        continue;
      }
      if (/^\/rename(?:\s|$)/.test(task)) {
        const name = task.slice("/rename".length).trim() || await ask("Session name (Enter cancels) › ");
        if (!name) continue;
        pendingName = name;
        if (chatId()) await saveName();
        else terminalOutput.log("Will save the name after your first prompt.");
        continue;
      }
      if (task === "/new") {
        localId=undefined; apiTokens=0;
        sessionName = undefined;
        pendingName = undefined;
        thread = openThread(options, null, folder);
        remember(true);
        conversation.reset(home);
        context = undefined;
        usage = undefined;
        autoCompactReady = true;
        clearHistory();
        terminalOutput.log("New conversation started.");
        continue;
      }
      if (task === "/resume") {
        try {
          const sessions = (await availableSessions(chatId())).filter(s=>project.owns(s.id));
          if (!sessions.length) {
            terminalOutput.log("No other saved sessions in this folder.");
            continue;
          }
          const rows = sessions.map(session => {
            const date = new Date(session.updatedAt * 1000);
            const time = date.toLocaleString("sv-SE").slice(0, 16);
            const title = sessionTitle(session);
            return [time, title, session.id];
          });
          const id = await ask("Resume › ", rows);
          const saved = sessions.find(session => session.id === id);
          if (!saved) continue;
          await restore(saved);
        } catch (error) {
          terminalOutput.error("Could not resume session.", String(error));
        }
        continue;
      }
      if (task === "/compact") {
        await compactConversation();
        continue;
      }
      if (task === "/model") {
        try {
          const models = await modelsForBackend();
          if (!models.length) throw new Error("No models available.");
          const choice = await chooseModel(models, "", activeModel, activeEffort);
          if (!choice) continue;
          const model = models.find(m => m.slug === choice.model)!;
          if (context && model.slug !== activeModel) {
            const limit = model.context_window * (model.effective_context_window_percent ?? 100) / 100;
            context = limit > 0 ? { ...context, limit } : undefined;
          }
          prefs.save(backend,choice);
          options.model = model.slug;
          options.modelReasoningEffort = choice.modelReasoningEffort;
          thread = openThread(options, thread.id, folder);
          remember();
          terminalOutput.log("Model:", model.slug, "· Reasoning:", choice.modelReasoningEffort??"default");
        } catch (error) {
          terminalOutput.error(String(error));
        }
        continue;
      }
      if (!/^\/permissions(?:\s|$)/.test(task)) {
        try {
          const paid=backend==="agents";
          const adapter=paid ? apiAdapter() : codexAdapter(thread,localId ? messages=>messages : data().pending);
          ensureLocal(originalTask);
          const reportRun=resumed?.reportRun??randomUUID();
          const log=journal(home,reportRun,backend);
          const feed = new Activity(reportRun, chatId);
          feed.start("Reading your request");
          const stop = showActivity(feed);
          if(!resumed || conversation.messages.at(-1)?.text!==originalTask)
            conversation.add("You",originalTask,undefined,paid);
          const controller = new AbortController();
          const pause=()=>controller.abort();
          const capture=log.turn(controller.signal,originalTask,process.cwd(),{workflow:"prompt",role:"executor"});
          const record = (phase: Work["phase"]) => workStore.save({kind:"prompt",phase,thread:chatId(),
            request:originalTask,reportRun,readOnly:mode === "read-only"},pause);
          let completed=false;
          onPromptPause(pause);
          process.on("SIGINT",pause);
          try {
            record("running");
            if(log.recovery)terminalOutput.log(log.recovery);
            if(resumed)await compactAgentsIfNeeded(controller.signal,promptContext(reportRun,log.progress));
            const input=resumed?[recoveryGuide,interruptedTestGap(originalTask,log.progress) ?? "",log.context,"Original request: "+task].join("\n"):task;
            const history=paid || localId ? data().promptHistory(conversation.messages) : conversation.messages.slice(0,-1);
            const gap=await runTask(adapter,paid,options,folder,countApi,input,feed,interactive,conversation,history,()=>{
              promote();
              remember(); conversation.flush(); record("running");
            },controller.signal,capture,()=>interruptedTestGap(originalTask,log.progress),/\b(counts?|totals?)\b/i.test(originalTask) ? originalTask : undefined);
            completed=!controller.signal.aborted && !gap;
            if (completed) await compactAgentsIfNeeded(controller.signal,promptContext(reportRun,log.progress));
          } catch (error) {
            if (!controller.signal.aborted) throw error;
          } finally {
            process.off("SIGINT",pause);
            onPromptPause();
            stop();
            try{log.finish(completed?"done":"paused");}
            catch(e){terminalOutput.error("Could not save final action summary.",String(e));}
            conversation.flush();remember();
            record(completed?"done":"paused");
            if(!completed)terminalOutput.log(describeProgress(log.progress),"\nTask paused. Use /recover to continue.");
          }
          if (feed.warning) terminalOutput.error(feed.warning);
        } catch (error) {
          terminalOutput.error(apiKey ? String(error).replaceAll(apiKey,"[redacted]") : String(error));
        }
        if (chatId()) sessionName ??= originalTask;
        await saveName(); await refreshUsage();
        continue;
      }

      await changePermissions(task.slice("/permissions".length).trim());
    }
  } finally {
    close();
  }
}

async function runTask(
  adapter: Adapter, paid: boolean, options: ThreadOptions, folder: string | undefined,
  tokens: (n:number)=>void, task: string, feed: Activity, interactive: boolean,
  conversation: Conversation, history: Conversation["messages"], started: () => void, signal: AbortSignal,
  capture:ReturnType<ReturnType<typeof journal>["turn"]>, verify:()=>string|undefined, countRequest?:string,
) {
  const label = (text: string) => interactive ? accent(text) : text;
  if (!interactive) terminalOutput.log(label("Working…"));
  const instructions = interactive ? visualGuide + "\nFor substantial tasks only, give short plain-language commentary as you work. At major milestones, discoveries, fixes or blockers, send a commentary line starting Report: explaining what changed, why it matters, what you checked and what comes next in up to 60 words. Never include secrets. Do not change the requested final format." : "";
  let preview="";
  const events=adapter.run({prompt:task,instructions:countRequest ? instructions+"\n"+countGuide : instructions,countRequest,history,
    sandbox:options.sandboxMode,folder},signal);
  for await (const event of events) {
    if (paid && event.type==="turn.completed") tokens(event.usage.input_tokens+event.usage.output_tokens);
    if (paid && event.type==="item.updated" && event.item.type==="agent_message") {
      preview=(preview+event.item.text).slice(-150);
      feed.current=preview;
    }
    if (event.type === "thread.started") started();
    if (event.type === "turn.failed") throw new Error(event.error.message);
    if (event.type === "error") throw new Error(event.message);
    if (event.type === "item.started" || event.type === "item.completed" || event.type === "item.updated") {
      capture(event.item,event.type==="item.completed");
      feed.update(event.item, event.type === "item.completed");
      if (event.item.type === "todo_list") {
        for (const [i,t] of event.item.items.entries()) if (t.completed) feed.report("Step " + (i+1), t.text, i+1);
      }
    }
    if (!interactive && event.type === "item.started" && event.item.type === "command_execution") {
      terminalOutput.log(label("$"), event.item.command);
    }
    if (event.type !== "item.completed") continue;
    const { item } = event;
    if (!interactive && item.type === "file_change") {
      for (const change of item.changes) terminalOutput.log(change.kind, change.path);
    }
    if (item.type === "agent_message") {
      if (item.phase === "commentary" && interactive) {
        for (const line of item.text.split("\n")) if (parseVisual(line)) {
          conversation.add("Relay",line,undefined,paid);
          terminalOutput.log(line);
        }
        continue;
      }
      if (item.phase !== "commentary") {
        const gap=verify();
        if(gap){
          conversation.add("Relay",gap,undefined,paid);
          terminalOutput.log(gap);
          return gap;
        }
      }
      if (item.phase !== "commentary" && feed.recent.length && !feed.latest) {
        feed.report("Task update", feed.recent.slice(-4).map(entry => entry.text).join(" · "));
      }
      if (interactive && item.phase !== "commentary" && feed.latest && feed.latest.title !== "Task update") {
        terminalOutput.log("Latest report ·", feed.latest.title, "\n" + feed.latest.text, "\n/reports · Read earlier updates");
      }
      if (item.phase !== "commentary") conversation.add("Relay",item.text,undefined,paid);
      if (interactive) terminalOutput.log("\n" + label("Relay"));
      terminalOutput.log(item.text);
    }
  }
}

launch(home,main).catch(error => {
  terminalOutput.error(error.message);
  process.exitCode = 1;
});
