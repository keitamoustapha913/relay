import { approvalSummary, reviewAccess, reviewName, type Review } from "./codex/approvals.ts";
import { askApproval, pendingApprovals } from "./terminal/approval.ts";
import { reviewedThread } from "./execution/reviewed.ts";
import { acceptGoal, closed, assessmentTitle } from "./goals/status.ts";
import { Director, delegation, describeDelegate, withDelegateUsage, type Delegate, type Ledger } from "./delegate/run.ts";
import { approvalRetry, planningRequest, readProposal, executionRequest, assessGoal, correctionRequest, proposal, result } from "./delegate/goal.ts";
import { chatMode, goalMode, modeReport } from "./terminal/mode.ts";
import { execute } from "./adaptive/run.ts";
import { agentList, startAgent, launch, type Runtime } from "./runtime/background.ts";
import { checkpoints, describeWork, type Work } from "./runtime/checkpoint.ts";
import { Conversation, transcript, userPrompt } from "./sharing/conversation.ts";
import { Share } from "./sharing/share.ts";
import { parseVisual, visualGuide } from "./terminal/visual.ts";
import { sessionLabel, tokenReport } from "./terminal/tokens.ts";
import { reportChoice } from "./terminal/report-menu.ts";
import { outcome, restoredMessages, reportDetails, reportsForDisplay } from "./terminal/outcome.ts";
import { Activity, readReports } from "./terminal/activity.ts";
import { randomUUID } from "node:crypto";
import { output as terminalOutput } from "./terminal/output.ts";
import { formatDirection } from "./pair/direction.ts";
import { describeAccess } from "./codex/access.ts";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { globSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { workspace, localChats } from "./codex/workspace.ts";
import { seedThread, compact, listSessions, renameSession, type Session } from "./codex/sessions.ts";
import { clearGoal, checkpoint, handoff, loadGoal, saveGoal, showGoal, type Goal } from "./goals/goal.ts";
import { goalInput } from "./goals/goal-input.ts";
import { solo } from "./goals/solo/planning.ts";
import { assess, clarify, refreshEvidence } from "./goals/solo/completion.ts";
import { executionGuide, clarificationPrompt, clarificationSchema } from "./goals/solo/execution.ts";
import { approvedDocument, soloWorkSchema, approve, checkPlan, documentText, instructions, makePlan, workSchema } from "./goals/autonomous.ts";
import { builderSchema, syncAccess, builderResult, describe, pairedInput, plannerResult, plannerSchema, type Choice, type Pair } from "./pair/pair.ts";
import { goalTurn as nativeTurn, type Messages } from "./goals/goal-turn.ts";
import { liveProgress, addChat } from "./terminal/progress.ts";
import { linkBuilder, sessionUsage, printUsage, splitLabel, type Usage } from "./codex/usage.ts";
import { accent } from "./terminal/ui.ts";
import { createTerminal, menu } from "./terminal/terminal.ts";
import {preferences,apiModels} from "./execution/models.ts";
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
    const id=await seedThread(cli,options,history,undefined,localId ? null : thread.id);
    thread=openThread(options,id,folder);
    promote();
    data().markSynced(conversation.messages);
  }
  let mode = runtime?.readOnly ? "read-only" : "workspace";
  function track(goal: Goal, phase: Work["phase"], stop?: () => void) {
    workStore.save({kind: goal.delegate && !goal.autonomous ? "prompt" : goal.pair && !goal.autonomous ? "pair" : "goal", phase,
      thread:chatId(),request:goal.objective,readOnly:mode === "read-only",goal},stop);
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
    const native=usage ? usage.roles.Planner + usage.roles.Builder + usage.roles.Other : context?.total;
    if (!ledger) return native;
    return Object.values(ledger).reduce((sum,row)=>sum+row.total,native ?? 0);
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

  async function compactAgentsIfNeeded(signal:AbortSignal) {
    if (backend!=="agents" || signal.aborted) return;
    try {
      const session=data();
      const tokens=await session.autoCompact(apiAdapter(),conversation.messages,signal);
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
        countApi(await data().compact(apiAdapter(),conversation.messages,new AbortController().signal));
        report("Conversation summarized.");
        return true;
      }
      const compacted = await compact(cli, thread.id!, options, folder);
      await refreshUsage();
      context ??= compacted;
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
    conversation.add("You",goal.objective,goal.reportRun ??= randomUUID(),!!goal.delegate || backend==="agents");
  }
  let automaticPending=0;
  function reviewFor(feed:Activity,role:string):Review|undefined {
    if (backend!=="codex" || !reviewName(mode)) return;
    return {
      role, reviewer:mode==="ask" ? "user" : "auto_review",
      ask:askApproval,
      pending:delta=>{automaticPending+=delta;},
      record(title,details) {
        feed.report(title,details);
        if (!interactive) terminalOutput.log(title,details);
      }
    };
  }
  function status(model: string, access = mode) {
    return {
      agent: runtime?.name,
      name: pendingName ?? sessionName ?? "New session",
      access:reviewName(access) ?? access,
      permissions:()=>approvalSummary(readReports(chatId()),pendingApprovals()+automaticPending),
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

  // The Director's isolated thread is ephemeral. Relay owns the conversation
  // record, while the Executor's native thread ID survives pauses and restarts.
  let activeDelegate: Delegate | undefined;
  let ledger: Ledger | undefined;
  const directors = new Map<string,Director>();
  async function closeDirectors() {
    await Promise.all([...directors.values()].map(d=>d.close()));
    directors.clear();
  }
  function delegateAccess() {
    if (reviewName(mode)) return reviewName(mode)+" · Workspace";
    if (options.sandboxMode==="read-only") return "Read-only";
    if (options.sandboxMode==="danger-full-access") return "Full access · including network";
    return "Workspace · "+process.cwd()+(folder ? " + "+folder : "")+" · offline";
  }
  function requireCodex() {
    if (backend!=="codex") throw Error("Delegate requires Codex. Switch with /backend codex.");
  }
  function delegateSession(preview:string) {
    requireCodex();
    if (!chatId()) {
      localId=local.create(preview);
      remember();
      conversation.flush();
    }
  }
  async function chooseDelegate(previous?:Delegate) {
    requireCodex();
    const models=await modelsForBackend();
    const select=async(role:string, preferred:string, saved?:Choice)=>{
      const model=saved?.model ?? models.find(m=>m.slug===preferred)?.slug;
      if (!interactive && !model) throw Error("No default "+role+" available. Select models interactively.");
      if (!interactive) return saved ?? {model:model!,modelReasoningEffort:"medium" as const};
      return chooseModel(models,role,model,saved?.modelReasoningEffort ?? "medium");
    };
    const director=await select("Director","gpt-6.3-astra",previous?.director);
    if (!director) return;
    const executor=await select("Executor","gpt-6-luna",previous?.executor);
    if (executor) return delegation(director,executor);
  }
  async function delegateCommand(command:string) {
    if (command==="status") {
      terminalOutput.message("Report",backend==="codex" && activeDelegate
        ? "## Delegate chat\nMessages go to the Director.\n"+describeDelegate(activeDelegate)+"\nAccess · "+delegateAccess()+"\n/delegate off · Return to normal chat"
        : "Delegate chat is off. Use /delegate to enable it.");
      return;
    }
    if (command==="off") {
      if (activeDelegate) {
        await directors.get(activeDelegate.id)?.close();
        directors.delete(activeDelegate.id);
        activeDelegate=undefined;
        data().save({delegate:undefined});
      }
      terminalOutput.log("Delegate chat is off.");
      return;
    }
    requireCodex();
    const configure=!command || command==="models";
    const state=activeDelegate && command!=="models" ? activeDelegate : await chooseDelegate(activeDelegate);
    if (!state) return;
    delegateSession(configure ? "Delegate chat" : command);
    if (configure) {
      if (activeDelegate && activeDelegate!==state) {
        await directors.get(activeDelegate.id)?.close();
        directors.delete(activeDelegate.id);
      }
      activeDelegate=state;
      data().save({delegate:state});
      terminalOutput.message("Report","## Delegate chat enabled\n"+describeDelegate(state)+"\nThe Director supervises. Only the Executor uses workspace tools.\nAccess · "+delegateAccess()+"\n/delegate off · Return to normal chat");
      return;
    }
    await delegateTask(state,command);
  }

  async function delegateTask(state:Delegate,command:string) {
    const goal:Goal={objective:command,references:[],delegate:state,status:"paused",step:0,reportRun:randomUUID()};
    conversation.add("You",command,goal.reportRun,true);
    await runGoal(goal);
  }

  async function delegateTurn(goal:Goal, feed:Activity, controller:AbortController, planning:boolean, messages?:Messages) {
    const state=goal.delegate!;
    const draft=goal.autonomous;
    const id=chatId()!;
    ledger ??= {};
    const save=()=>{
      if (activeDelegate?.id===state.id) activeDelegate=state;
      data().save({delegateUsage:ledger,...(activeDelegate?.id===state.id ? {delegate:state} : {})});
      if (draft) saveGoal(id,goal);
      track(goal,"running",()=>controller.abort());
      if (messages) messages.tokens=state.directorTokens+state.executorTokens;
    };
    const engine=directors.get(state.id) ?? new Director(cli,home,state);
    directors.set(state.id,engine);
    if (messages) messages.tokens=state.directorTokens+state.executorTokens;
    const progress=messages ? liveProgress(goal,messages) : undefined;
    feed.start(planning?"Preparing a plan":"Reviewing the request","Director");
    try {
      let stalled=0;
      const review=reviewFor(feed,"Executor · "+state.executor.model);
      let prompt=planning ? planningRequest(goal,delegateAccess(),review?.reviewer) : draft ? executionRequest(goal) : goal.objective;
      const rejected=draft && !planning ? goal.assessmentAttempts?.at(-1) : undefined;
      let correction=0;
      if (rejected?.reason && !messages?.pending.length) {
        prompt+="\n"+correctionRequest(rejected);
        correction=1;
      }
      do {
        const waiting=messages?.pending.slice() ?? [];
        if (waiting.length) prompt+="\nUser guidance:\n"+waiting.join("\n");
        // A live Director may remember older permissions or a plan approved under different access.
        const goalExecution=!!draft && !planning;
        const retry=goalExecution && review && options.sandboxMode==="workspace-write" ? approvalRetry+"\n" : "";
        const current=planning ? prompt : "Current Executor permissions override earlier access descriptions. "+accessNow()+"\n"+retry+prompt;
        const answer=await engine.run(state,ledger,current,{
          signal:controller.signal,sandboxMode:options.sandboxMode,folder,planning,goalExecution,assessmentOnly:correction>0,
          review:planning ? undefined : review,
          schema:planning ? proposal : draft ? result : undefined,
          history:()=> {
            const previous=conversation.messages.filter(m=>m.run!==goal.reportRun);
            const reports=readReports(id).filter(r=>r.run===goal.reportRun);
            return previous.length || reports.length ? JSON.stringify({previous,reports}) : "";
          },
          save,activity:(item,completed)=>feed.update(item,completed),
          event(role,text,n) {
            const title=(role==="Director" ? "Director → Executor" : "Executor → Director")+" · Round "+n;
            feed.report(title,text);
            if (!interactive) terminalOutput.log(title,"\n"+text);
            feed.start(role==="Director" ? text : "Reviewing the Executor’s report",role==="Director"?"Executor":"Director");
            if (messages) {
              messages.chat.push({who:"Agent",text:"## "+title+"\n"+text});
              messages.refresh?.();
            }
            save();
          }
        });
        if (planning) return readProposal(answer);
        messages!.pending.splice(0,waiting.length);
        if (messages!.pending.length) {
          correction=0;
          prompt="Apply the latest guidance before finishing. "+(draft ? executionRequest(goal) : "");
          continue;
        }
        if (draft) {
          const previous=goal.note;
          const retryPrompt=assessGoal(goal,answer,correction,save);
          if (retryPrompt) {
            prompt=retryPrompt;
            correction++;
            feed.start("Correcting assessment ("+correction+"/2)","Director");
            continue;
          }
          correction=0;
          if (goal.status==="continue") {
            // A repeated in-progress response must not spin forever without new evidence.
            stalled=!waiting.length && previous?.verified===goal.note!.verified &&
              previous?.remaining===goal.note!.remaining && previous?.next===goal.note!.next ? stalled+1 : 0;
            if (stalled>=4) throw Error("No new evidence or next action after repeated assessments. Use /goal resume to continue.");
            save();
            const update=[goal.note!.current,goal.note!.remaining,goal.note!.next].filter(Boolean).join("\n");
            feed.report("Goal in progress",update);
            if (!interactive) terminalOutput.log("Goal in progress",update);
            feed.start("Reassessing outstanding work","Director");
            prompt=executionRequest(goal);
            continue;
          }
        } else {
          goal.status="done";
          goal.note={current:answer,verified:"",remaining:"",decisions:"",next:""};
        }
        const response=draft ? outcome(goal) : goal.note!.current;
        feed.report(draft ? assessmentTitle(goal)! : "Director response",response);
        conversation.add("Relay",response,goal.reportRun,true);
        return;
      } while (!controller.signal.aborted);
    } catch (error) {
      directors.delete(state.id);
      throw error;
    } finally {
      progress?.stop();
      if (!directors.has(state.id) || (!planning && activeDelegate?.id!==state.id)) {
        directors.delete(state.id);
        await engine.close();
      }
    }
  }

  const accessNow = () => reviewName(mode)
    ? reviewAccess(mode==="ask" ? "user" : "auto_review")
    : describeAccess(options.sandboxMode, folder);
  async function changePermissions(choice = "") {
    if (!choice) {
      choice = await ask("Permissions › ", backend==="codex" ? "permissions" : "basicPermissions", folder ? "folder" : mode) || "";
    }
    if (!choice) return false;
    const selected = /^([1-6])$/.test(choice) ? ["", "read-only", "workspace", "full", "folder","ask","auto"][Number(choice)] : choice;
    if (reviewName(selected) && backend!=="codex") {
      terminalOutput.log("Approval modes require /backend codex. Permissions unchanged.");
      return false;
    }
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
    } else if (selected === "read-only" || selected === "workspace" || selected === "full" || selected==="ask" || selected==="auto") {
      const modes = { ask:"workspace-write", auto:"workspace-write", "read-only": "read-only", workspace: "workspace-write", full: "danger-full-access" } as const;
      options.sandboxMode = modes[selected];
      folder = undefined;
      mode = selected;
    } else {
      terminalOutput.log(menu);
      return false;
    }
    thread = openThread(options, thread.id, folder);
    remember();
    terminalOutput.log("Permissions:", reviewName(mode) ?? mode);
    if (!interactive && reviewName(mode)) terminalOutput.log("Requests needing a person are declined without an interactive terminal.");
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

  function showPlan(goal: Goal) {
    terminalOutput.message("Relay", documentText(goal));
    const overview = goal.autonomous?.plan?.overview;
    if (interactive && Array.isArray(overview)) {
      const line = ["Visual: flow", "Plan at a glance", ...overview].join(" | ");
      if (parseVisual(line)) terminalOutput.log(line);
    }
  }

  // A saved pair can contain model IDs available on only one backend.
  function alignRoles(goal: Goal) {
    const pair = goal.adaptive ?? goal.pair;
    if (!pair || pair.backend === backend) return;
    if ((pair.backend ?? "codex") !== backend) {
      const current = {model:options.model ?? defaults.model,modelReasoningEffort:options.modelReasoningEffort};
      pair.planner = pair.builder = current;
      terminalOutput.log("Resuming both roles with",describe(current),"on",labels[backend]);
    }
    pair.backend = backend;
  }

  async function reviewGoal(goal: Goal, revision = "") {
    alignRoles(goal);
    if (goal.delegate) delegateSession(goal.objective);
    ensureLocal(goal.objective);
    const draft = goal.autonomous!;
    const pair = goal.adaptive ?? goal.pair;
    if (draft.approved) return runGoal(goal, revision);
    while (true) {
      const access = goal.delegate ? delegateAccess() : pair || reviewName(mode) ? accessNow() : mode === "full" ? "Full access as your computer user, including network access."
        : mode === "read-only" ? "Read files only. Cannot save changes."
        : "Can edit files in " + process.cwd() + (folder ? " and " + folder : "") + ".";
      if (pair) syncAccess(pair, access);
      if (!draft.plan || revision || draft.plannedAccess !== access) {
        if (revision) {
          draft.revisions.push(revision);
          if (goal.delegate) draft.plannedAccess=undefined;
        }
        terminalOutput.log("Reading your request and preparing a plan. No work will start until you approve.");
        const planner = goal.delegate ? undefined : openThread({ ...options, ...pair?.planner, sandboxMode: "read-only" }, thread.id);
        const planning = new Activity(goal.reportRun ??= randomUUID(), () => planner?.id ?? chatId());
        planning.start("Preparing a plan", "Planner");
        const stop = showActivity(planning);
        const controller = new AbortController();
        track(goal,"running",()=>controller.abort());
        const startedAt=Date.now();
        const abort=()=>controller.abort();
        if (goal.delegate) { onPromptPause(abort); process.on("SIGINT",abort); }
        try {
          if (goal.delegate) saveGoal(chatId()!,goal);
          draft.plan = await (planner ? makePlan(planner, goal, access, planning,controller.signal,!folder && options.sandboxMode==="workspace-write")
            : delegateTurn(goal,planning,controller,true));
        } catch (error) {
          if (goal.delegate) {
            track(goal,"paused");
            terminalOutput.log("Planning paused. Use /goal resume to continue.");
            if (controller.signal.aborted) return;
          }
          throw error;
        } finally {
          if (goal.delegate) { onPromptPause(); process.off("SIGINT",abort); }
          if (goal.adaptive) goal.adaptive.planningMs+=Date.now()-startedAt;
          stop();
        }
        if (!draft.plan.permissionGap) planning.report("Plan ready for review", draft.plan.understanding);
        if (planning.warning) terminalOutput.error(planning.warning);
        draft.plannedAccess = access;
        if (planner && !planner.id && draft.plan.schedule?.depth!=="minimal") throw new Error("Could not save this planning session.");
        if (planner?.id) thread = openThread(options, planner.id, folder);
        remember();
        sessionName ??= goal.objective;
        if (chatId()) saveGoal(chatId()!, goal);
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
      if (goal.delegate) terminalOutput.log(describeDelegate(goal.delegate));
      showPlan(goal);
      conversation.add("Relay",documentText(goal),goal.reportRun,!!goal.delegate || backend==="agents");
      const needs = draft.plan.needs;
      if (needs.length) terminalOutput.log("Give a file location or setting name, never a secret key. You can also ask to skip a part or stop at a specific step.");
      const review = goalMode(goal, true);
      let answer;
      do {
        answer = await ask(needs.length ? "Your answer or change (Enter saves for later) › "
          : "Type approve to start, describe a change, or press Enter to save for later › ", review);
        if (answer === "/status") terminalOutput.message("Report", modeReport(review,
          goal.delegate ? status(describe(goal.delegate.director),"Read-only planning") : status(pair ? describe(pair.planner) : options.model ?? defaults.model)));
        if (answer === "/goal accept") terminalOutput.log("This is a plan. Type approve to start implementation.");
      } while (answer === "/status" || answer === "/goal accept");
      if (!answer || answer === "/exit") {
        track(goal,"paused");
        terminalOutput.log("Plan saved. Use /goal resume to review it later.");
        return;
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
        if (pair) pair.accessFixed = true;
        if (chatId()) saveGoal(chatId()!, goal);
        return runGoal(goal);
      }
      if (/^(?:sk-|ghp_|github_pat_|AIza|Bearer |-----BEGIN .*PRIVATE KEY)|^[A-Z_]*(?:KEY|TOKEN|PASSWORD|SECRET)\s*=/i.test(answer)) {
        terminalOutput.log("Please give only a file path or setting name. Never paste the secret.");
        continue;
      }
      conversation.add("You",answer,goal.reportRun,!!goal.delegate || backend==="agents");
      revision = answer;
    }
  }

  async function runGoal(goal: Goal, guidance = "") {
    alignRoles(goal);
    ensureLocal(goal.objective);
    if (goal.delegate) delegateSession(goal.objective);
    if (goal.delegate && goal.autonomous && goal.status==="blocked") {
      delete goal.assessment;
      goal.status="continue";
    }
    if (!goal.reportRun) startGoal(goal);
    if (!goal.delegate || goal.autonomous) conversation.goal = goal;
    const ordinary = Boolean((goal.pair || goal.delegate) && !goal.autonomous);
    if (goal.pair) {
      syncAccess(goal.pair, accessNow());
      if (guidance) {
        goal.pair.lastAssignment = undefined;
        goal.pair.checksOnly = 0;
      }
      terminalOutput.log("Builder access:", accessNow());
    }
    function saveRun(id: string) {
      if (!ordinary) saveGoal(id, goal);
      track(goal,goal.status === "done" || goal.status === "blocked" ? goal.status : "running",pause);
    }
    const controller = new AbortController();
    const pause = () => controller.abort();
    track(goal,"running",pause);
    const feed = new Activity(goal.reportRun ??= randomUUID(), chatId);
    const messages: Messages = {
      share, activity: feed, review:reviewFor(feed,goal.pair?"Builder":goal.adaptive?"Adaptive":"Goal"),
      record: (who,text) => conversation.add(who === "You" ? "You" : "Relay",text,feed.run,!!goal.delegate || backend==="agents"),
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
      if (!chatId()) return; // The thread-start callback saves early messages.
      try { saveRun(chatId()!); }
      catch { messages.notice = "Could not save chat. Keep this window open."; }
    };
    const handleKey: NonNullable<Parameters<typeof onGoalKey>[0]> = (text, key) => {
      if (key.ctrl && key.name === "c") return pause();
      if (messages.statusTop !== undefined) {
        if (key.name === "escape" || key.name === "return" || key.name === "enter") messages.statusTop = undefined;
        else if (key.name) messages.scroll?.(key.name);
        return messages.refresh?.();
      }
      if ((key.name === "return" || key.name === "enter") && messages.draft.trim() === "/status") {
        messages.draft = "";
        messages.statusTop = 0;
        return messages.refresh?.();
      }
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
        if (message === "/goal accept") {
          messages.draft = "";
          messages.notice = "Wait for the goal result before accepting it.";
          return messages.refresh?.();
        }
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
    terminalOutput.log(goal.delegate ? "Delegate · Ctrl+C to pause" : ordinary ? "Paired task · Ctrl+C to stop" : "Running goal · Ctrl+C to pause");
    try {
      if (goal.delegate) {
        messages.status=status(describe(goal.delegate.director),delegateAccess());
        messages.status.remaining="?";
        saveRun(chatId()!);
        await delegateTurn(goal,feed,controller,false,messages);
        controller.signal.throwIfAborted();
        saveRun(chatId()!);
        sessionName ??= goal.objective;
        await saveName();
        return;
      }
      if (thread.id) saveRun(thread.id);
      if (goal.adaptive) {
        const stats=goal.adaptive;
        const choice=goal.autonomous!.plan!.schedule!.strategy==="solo" ? stats.planner : stats.builder;
        messages.status=status(describe(choice));
        messages.roles={Planner:stats.plannerTokens,Builder:stats.builderTokens,Other:0};
        messages.tokens=stats.plannerTokens+stats.builderTokens;
        const save=()=>thread.id ? saveRun(thread.id) : track(goal,"paused");
        try {
          await execute(goal,{turn:executeTurn,cli,home,thread:thread.id,options,folder,signal:controller.signal,messages,
            started(id) {
              thread=openThread(options,id,folder);
              remember();
              conversation.flush();
              saveRun(id);
            },
            save,previousTokens:context?.total ?? stats.plannerTokens});
          await saveName();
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
        if (!controller.signal.aborted) { if (!interactive) showGoal(goal); return; }
      }
      let failures = 0;
      let stalled = 0;
      while (!controller.signal.aborted) {
        const pair = goal.pair;
        const planning = Boolean(pair && !pair.assignment);
        const role = planning ? pair?.planner : pair?.builder;
        const isolated = Boolean(pair?.optimized && !planning);
        const settings = { ...options, ...role };
        if (planning) settings.sandboxMode = "read-only";
        const continuous=solo(goal);
        if (continuous) {
          approvedDocument(goal);
          await refreshEvidence(goal,controller.signal);
          if (messages.pending.length && goal.solo) {
            goal.solo.clarify=false;
            goal.solo.clarified=false;
            goal.solo.confirmed=false;
            if (messages.pending.some(message => message !== recoveryGuide))
              goal.solo.stale=goal.solo.checks.map(c=>c.id);
            goal.autonomous!.recovery=undefined;
            goal.autonomous!.review=false;
          }
        }
        const clarifying=continuous && !!goal.solo?.clarify;
        const guidance = messages.pending.join("\n");
        const input = pair ? pairedInput(goal, guidance, accessNow()) : handoff(goal, guidance);
        if (interactive) input.push({type:"text", text:visualGuide + " Put Visual lines ONLY in commentary, separate from Reply and Plan lines. Keep the final JSON unchanged."});
        if (!pair && goal.autonomous) input.push({ type: "text", text: instructions(goal) });
        if (clarifying) {
          settings.sandboxMode="read-only";
          settings.approvalPolicy="never";
          input.splice(0,input.length,{type:"text",text:clarificationPrompt(goal)});
        } else if (continuous) {
          input.unshift({type:"text",text:executionGuide(goal,accessNow(),!!messages.review && settings.sandboxMode==="workspace-write")});
        }
        if (pair?.assignment && (!interactive || !ordinary)) terminalOutput.log("Instructions for the builder:", pair.assignment);
        if (role) terminalOutput.log(planning ? "Planner:" : "Builder:", describe(role));
        messages.notice = messages.pending.length ? "Including your message in this step." : "";
        messages.tokens = sessionTotal() ?? messages.tokens;
        if (pair) {
          const base = { ...((backend==="agents"?messages.roles:usage?.roles) ?? { Planner: 0, Builder: 0, Other: 0 }) };
          const before = isolated || backend==="agents" ? 0 : context?.total ?? 0;
          const key = planning ? "Planner" : "Builder";
          messages.roles = { ...base };
          messages.updateTokens = total => {
            const added = Math.max(0, total - before);
            messages.roles![key] = base[key] + added;
            messages.tokens = base.Planner + base.Builder + base.Other + added;
          };
        }
        messages.status = status(role ? describe(role) : `${settings.model ?? defaults.model} · ${settings.modelReasoningEffort ?? defaults.effort}`,
          planning || clarifying ? "read-only" : mode);
        if (ordinary && pair?.board && (!sessionName || sessionName === goal.objective)) {
          messages.status.name = pair.board.title;
        }
        if (isolated) messages.status.remaining = "100%";
        const progress = liveProgress(goal, messages);
        let turn;
        try {
          const schema = planning ? plannerSchema(pair!, !!goal.autonomous) : pair ? builderSchema(!!goal.autonomous)
            : clarifying ? clarificationSchema : continuous ? soloWorkSchema : goal.autonomous ? workSchema : undefined;
          turn = await executeTurn(cli, isolated || clarifying ? null : thread.id, settings, planning || clarifying ? undefined : folder, input, controller.signal,
            messages, id => {
              if (clarifying) return;
              if (isolated && backend==="codex") linkBuilder(home, thread.id!, id);
              else if (!thread.id) thread = openThread(options, id, folder);
              remember();
              conversation.flush();
              saveRun(thread.id!);
            }, progress.update, schema, clarifying ? "clarify" : isolated ? "isolated" : pair ? "shared" : undefined).finally(progress.stop);
          if (!thread.id || controller.signal.aborted) break;
          if (continuous) approvedDocument(goal);
          if (planning) {
            const gap = JSON.parse(turn.response).permissionGap?.trim();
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
            const firstAssignment = !pair!.direction;
            plannerResult(goal, turn.response);
            if (firstAssignment && pair!.direction && (!interactive || !ordinary)) terminalOutput.log(formatDirection(pair!.direction));
            if (!interactive || goal.status === "continue") terminalOutput.log("Planner:", pair!.summary);
          } else {
            const next = clarifying ? goal : checkpoint(goal, turn.response);
            if (ordinary) {
              stalled = next.note?.verified === goal.note?.verified && next.note?.current === goal.note?.current ? stalled + 1 : 0;
            }
            if (next.autonomous) {
              if (clarifying) {
                await refreshEvidence(next,controller.signal);
                if (next.solo!.clarify) clarify(next,turn.response);
                else next.status="continue";
              } else if (continuous) {
                await assess(next,turn.response,controller.signal);
                const unchanged=JSON.stringify(next.solo?.outcomes)===JSON.stringify(goal.solo?.outcomes) &&
                  JSON.stringify(next.solo?.remaining_required)===JSON.stringify(goal.solo?.remaining_required);
                stalled=unchanged && next.status==="continue" ? stalled+1 : 0;
              } else {
                const previous = goal.autonomous?.evidence?.filter(Boolean).length ?? 0;
                checkPlan(next, turn.response);
                const checked = next.autonomous.evidence!.filter(Boolean).length;
                const repeating = next.note?.verified === goal.note?.verified || next.autonomous.review;
                stalled = checked === previous && repeating && next.status === "continue" ? stalled + 1 : 0;
              }
              if (stalled >= 2) {
                if (!continuous) next.autonomous.review = true;
                next.autonomous.recovery = "Progress stalled. Inspect what failed, try another approach and identify genuine blockers.";
              }
            }
            goal = next;
            if (pair) {
              builderResult(goal, turn.response);
              if (goal.status === "blocked" && !pair.unavailable) terminalOutput.log("Stopped after two attempts without new results.");
            }
          }
          conversation.goal = goal;
          failures = 0;
        } catch (error) {
          // A denied operation or an identical checkpoint won't improve by replaying the turn.
          if (clarifying) throw error;
          if ((pair || continuous) && error instanceof Error && /permission denied|access denied|operation not permitted|no change since the previous checkpoint/i.test(error.message)) throw error;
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
        const result = planning ? pair?.summary : goal.note?.current;
        if (result && conversation.messages.at(-1)?.text !== result) conversation.add("Relay",result,feed.run,backend==="agents");
        sessionName ??= ordinary ? pair?.board?.title ?? goal.objective : goal.objective;
        await saveName();
        if (messages.pending.length) {
          goal.status = "continue";
          if (pair) pair.ready = false;
        }
        const finalReport = continuous && (goal.status==="done" || goal.status==="blocked") ? outcome(goal) : undefined;
        feed.checkpoint(goal, planning, finalReport);
        saveRun(thread.id);
        if (pair && !planning && (!interactive || (!ordinary && goal.status === "continue"))) {
          terminalOutput.log("Builder report:", goal.note?.current, goal.note?.verified);
          if (pair.unavailable) terminalOutput.log("Could not do:", pair.unavailable);
        }
        if (!ordinary && !interactive && (!pair || goal.status !== "continue")) showGoal(goal);
        await refreshUsage();
        if (!interactive && ordinary && pair?.board && goal.status !== "continue") {
          terminalOutput.log(accent(goal.status === "done" ? "Task complete" : "Needs attention"));
          pair.board.steps.forEach((step, i) => terminalOutput.log(pair.board!.results[i + 1] ? "✓ Done" : "○ Not confirmed", step));
        }
        const roles = backend==="agents" ? messages.roles : usage?.roles;
        if (pair && roles && goal.status !== "continue") terminalOutput.log(splitLabel(roles));
        if (backend==="agents") await compactAgentsIfNeeded(controller.signal);
        if (!interactive && !ordinary && goal.status === "blocked") terminalOutput.log("Use /goal resume [guidance] when ready.");
        if (continuous && goal.status==="paused") break;
        if (goal.status !== "continue") return;
        if (stalled >= 4) {
          terminalOutput.log("Several attempts made no verifiable progress. Pausing to avoid repeating the same work.");
          break;
        }
        if (context && !lowContext()) autoCompactReady = true;
        if (autoCompactReady && lowContext() && !controller.signal.aborted) {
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
      process.off("SIGINT", pause);
      share.refresh = draw;
      onGoalKey();
      const finished = (interactive || !!goal.delegate) && !controller.signal.aborted && (goal.status === "done" || goal.status === "blocked");
      if (!finished && feed.latest) terminalOutput.log("Latest report ·", feed.latest.title, "\n" + feed.latest.text, "\n/reports · Read earlier updates");
      if (feed.warning) terminalOutput.error(feed.warning);
      if (!finished && !goal.delegate && messages.chat.length) {
        terminalOutput.log("Recent chat");
        for (const line of messages.chat.slice(-6)) {
          if (interactive) terminalOutput.message(line.who === "You" ? "You" : "Relay", line.text);
          else if (line.who === "Agent" && parseVisual(line.text)) terminalOutput.log(line.text);
          else terminalOutput.log(line.who + ":", line.text);
        }
      }
      if (finished) terminalOutput.message("Relay", goal.delegate && ordinary ? goal.note!.current : outcome(goal));
      if (messages.draft) terminalOutput.log("Unsent draft:", messages.draft);
    }
    goal.status = "paused";
    track(goal,"paused");
    if (ordinary) {
      await refreshUsage();
      return terminalOutput.log(goal.delegate ? "Delegate paused. Use /recover to continue." : "Paired task stopped. Use /recover to continue.");
    }
    if (!chatId()) {
      terminalOutput.log("No session was saved. Start again with /goal.");
      return;
    }
    await refreshUsage();
    saveGoal(chatId()!, goal);
    terminalOutput.log("Goal paused. Use /goal resume to continue.");
  }

  async function goalCommand(command: string) {
    // A minimal plan can be reviewed and paused before Codex assigns a thread.
    const pending = !thread.id && conversation.goal?.adaptive ? conversation.goal : undefined;
    const saved = loadGoal(chatId()) ?? pending;
    if (/^accept(?:\s|$)/i.test(command)) {
      if (command.toLowerCase() !== "accept") return terminalOutput.log("Use /goal accept without arguments.");
      const id = chatId();
      if (!saved || !id) return terminalOutput.log("No saved goal to accept.");
      const work = workStore.read(id);
      if (work?.kind === "goal" && work.goal?.reportRun === saved.reportRun &&
          work.phase !== "blocked" && saved.status !== "accepted")
        return terminalOutput.log("This goal is not awaiting acceptance. Use /goal status to review it.");
      let accepted:Goal;
      try {
        if (solo(saved) && saved.status==="blocked") {
          approvedDocument(saved);
          await refreshEvidence(saved,new AbortController().signal);
        }
        accepted = acceptGoal(saved);
      }
      catch (error) { return terminalOutput.log((error as Error).message); }
      accepted.reportRun ??= randomUUID();
      saveGoal(id,accepted);
      conversation.goal = accepted;
      track(accepted,"done");
      const text = outcome(accepted);
      const feed = new Activity(accepted.reportRun,chatId);
      feed.report("Goal accepted",text);
      if (feed.warning) terminalOutput.error(feed.warning);
      conversation.add("Relay",text,accepted.reportRun,true);
      terminalOutput.message("Relay",text);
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
      if (interactive && saved) terminalOutput.message("Relay", outcome(saved));
      else if (saved) showGoal(saved);
      else terminalOutput.log("No goal in this session.");
      return;
    }
    if (command === "clear") {
      if (saved?.delegate) {
        await directors.get(saved.delegate.id)?.close();
        directors.delete(saved.delegate.id);
      }
      conversation.clearGoal();
      const id=chatId();
      if (id) clearGoal(id);
      const last = workStore.read(chatId());
      if (last?.kind === "goal" && last.thread === chatId()) workStore.clear(last.goal?.reportRun);
      terminalOutput.log("Goal and saved goal chat cleared.");
      if (saved?.autonomous?.approved) terminalOutput.log("The approved plan is still saved at", saved.autonomous.approved);
      return;
    }
    if (/^resume(?:\s|$)/.test(command)) {
      if (!saved || closed(saved)) return terminalOutput.log("No unfinished goal to resume.");
      if (!saved.delegate && backend==="codex") await prepareNativeHistory();
      const guidance = command.slice(6).trim();
      return saved.autonomous ? reviewGoal(saved, guidance) : runGoal(saved, guidance);
    }
    if (saved && !closed(saved)) {
      showGoal(saved);
      terminalOutput.log("Use /goal resume [guidance] or /goal clear before starting another goal.");
      return;
    }
    let delegated = /^delegate(?:\s|$)/i.test(command);
    let adaptive = /^adaptive(?:\s|$)/i.test(command);
    let optimized = /^lean(?:\s|$)/i.test(command);
    let paired = optimized || /^pair(?:\s|$)/i.test(command);
    let autonomous = /^autonomous(?:\s|$)/i.test(command);
    if (!command) {
      const modeChoice = (await ask("Goal mode › ", "goalModes"))?.toLowerCase();
      if (!modeChoice || !["default","adaptive","single model","autonomous","optimized pair","delegate","planner + builder"].includes(modeChoice)) return;
      delegated = modeChoice==="delegate";
      adaptive = modeChoice === "adaptive";
      optimized = modeChoice === "optimized pair";
      paired = optimized || modeChoice === "planner + builder";
      autonomous = modeChoice === "single model" || modeChoice === "autonomous";
    } else if (delegated) command=command.slice(8).trim();
    else if (autonomous || paired || adaptive) command = command.slice(adaptive ? 8 : paired ? 4 : 10).trim();
    if (!delegated && backend==="codex") await prepareNativeHistory();
    const delegate=delegated ? await chooseDelegate(activeDelegate) : undefined;
    if (delegated && !delegate) return;
    if (adaptive) paired = true;
    const pair = paired ? await choosePair(optimized) : undefined;
    if (paired && !pair) return;
    if (!command) {
      terminalOutput.log("Describe your goal. You can also drop files or images here, or paste with Ctrl+V.");
      terminalOutput.log('Example: Build an HTML page using "my notes.md" and design.png');
    }
    const objective = command || await ask("Goal › ", "goal");
    if (!objective) return;
    const goal: Goal = { ...goalInput(objective), delegate, step: 0, status: "paused" };
    startGoal(goal);
    if (goal.references.length) terminalOutput.log("Attached:", goal.references.join(", "));
    if (!autonomous && !pair && !delegate) return runGoal(goal);
    if (adaptive && pair) goal.adaptive={...pair,planningMs:0,executionMs:0,plannerTokens:0,builderTokens:0,calls:0,overlapMs:0};
    else goal.pair = pair;
    if (autonomous && !pair && !delegate) goal.soloVersion="6k";
    goal.autonomous = { revisions: [] };
    await reviewGoal(goal);
  }

  async function restore(saved: Session, last?: {model?: string; effort?: ThreadOptions["modelReasoningEffort"]; readOnly?: boolean}) {
    if (last?.readOnly) {
      options.sandboxMode = "read-only";
      mode = "read-only";
    }
    await closeDirectors();
    const metadata=sessionData(home,saved.id).read();
    activeDelegate=metadata.delegate;
    ledger=metadata.delegateUsage;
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
    const savedGoal = conversation.goal;
    if (savedGoal && sessionName.startsWith("Goal for review only:")) sessionName = savedGoal.objective;
    restoreHistory(restoredMessages(conversation.messages, savedGoal));
    if (!interactive) {
      terminalOutput.log(transcript(conversation.messages,false));
      terminalOutput.log("Resumed", sessionName);
    }
    if (!conversation.messages.length) terminalOutput.log("No earlier messages were available to display.");
    if (interactive && savedGoal) {
      const finalText = outcome(savedGoal);
      const recorded = savedGoal.reportRun && conversation.messages.some(m => m.run === savedGoal.reportRun &&
        (!savedGoal.assessment || m.text === finalText));
      if (!recorded || (!savedGoal.assessment && !closed(savedGoal))) {
        terminalOutput.message("Relay", finalText);
      }
    } else if (savedGoal && !closed(savedGoal)) {
      showGoal(savedGoal);
      terminalOutput.log("Use /goal resume to continue.");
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
    if (work.goal && !work.goal.delegate && backend==="codex") await prepareNativeHistory();
    if (work.goal) {
      const goal = work.goal;
      if (!goal.delegate || goal.autonomous) conversation.goal = goal;
      if (!work.thread) startGoal(goal);
      if (goal.autonomous && !goal.autonomous.approved) await reviewGoal(goal);
      else await runGoal(goal,recoveryGuide);
      return;
    }
    return work;
  }

  let welcome = true;
  if (!interactive) terminalOutput.log("Relay ·", process.cwd(), "· /backend · /permissions · /model · /compact · /new · /resume · /rename · /goal · /delegate · /pair · /lean · /tokens · /exit");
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
      if (!activeDelegate && backend==="codex" && autoCompactReady && lowContext()) {
        await compactConversation(true);
        continue;
      }
      const activeModel = options.model ?? defaults.model;
      const activeEffort = options.modelReasoningEffort ?? (backend==="agents"?"default":defaults.effort);
      const info = status(`${labels[backend]} · ${activeModel} · ${activeEffort}`);
      if (activeDelegate && backend==="codex") {
        info.model="Delegate · "+describe(activeDelegate.director);
        info.access=delegateAccess();
        info.remaining="?";
      }
      if (backend==="agents" || (ledger && !thread.id)) info.remaining="?";
      const remaining = info.remaining;
      const count = (value?: number) => value?.toLocaleString("en-US") ?? (thread.id ? "?" : "0");
      const total = sessionTotal() ?? (thread.id ? undefined : 0);
      const tokens = sessionLabel(total);
      if (conversation.warning) { terminalOutput.error(conversation.warning); conversation.warning = ""; }
      const currentMode = chatMode(conversation.goal, chatId() ? workStore.read(chatId()) : undefined, backend==="codex" ? activeDelegate : undefined);
      const label = prompt(info, tokens, welcome && !initial, currentMode);
      let task = initial || await ask(label, "commands");
      welcome = false;
      initial = "";
      if (task === undefined || task === "/exit") break;
      if (!task) continue;
      if (/^\/delegate(?:\s|$)/.test(task) || (activeDelegate && backend==="codex" && !task.startsWith("/") && !(/^continue$/i.test(task) && currentMode.resumeOnContinue))) {
        try {
          if (task.startsWith("/")) await delegateCommand(task.slice(9).trim());
          else await delegateTask(activeDelegate!,task);
        } catch (error) { terminalOutput.error("Delegate error.",String(error)); }
        continue;
      }
      if (task === "/status") {
        terminalOutput.message("Report", modeReport(currentMode, info));
        continue;
      }
      if (/^\/backend(?:\s|$)/.test(task)) {
        const choice=task.slice(8).trim() || await ask("Backend › ",[
          ["codex","ChatGPT subscription"],["agents","OpenAI API · Pay-per-use"]
        ],backend);
        if (!choice) continue;
        try {
          const selected=selectBackend(choice,apiKey);
          if(selected!==backend){
            const id=chatId();
            if (reviewName(mode)) {
              mode="workspace";
              terminalOutput.log("Codex approvals disabled. Permissions reset to Workspace.");
            }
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
      if (backend==="codex" && /^\/(pair|lean|compact)(?:\s|$)/.test(task)) {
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
          const reports = reportsForDisplay(readReports(chatId()), loadGoal(chatId())).reverse();
          if (!reports.length) terminalOutput.log("No reports yet in this conversation.");
          else if (!interactive) for (const r of reports) {
            if (r.text.startsWith("## "+r.title+"\n")) terminalOutput.log(r.text);
            else terminalOutput.log(r.title, r.text);
          }
          else {
            const rows = reports.map(reportChoice);
            const choice = await ask("Reports › ", rows, "", true);
            const report = reports[Number(choice)-1];
            if (report) terminalOutput.message("Report", reportDetails(report));
          }
        } catch { terminalOutput.error("Could not read the reports for this conversation."); }
        continue;
      }
      if (/^\/tokens(?:\s|$)/.test(task)) {
        const option = task.slice("/tokens".length).trim();
        if (option && option !== "details") {
          terminalOutput.log("Use /tokens or /tokens details.");
          continue;
        }
        if (interactive || option || (ledger && backend==="codex")) {
          const report = tokenReport({total, remaining, context, usage:backend==="codex" ? withDelegateUsage(usage,ledger) : usage,
            agents: backend === "agents" ? data().read().models ?? {} : undefined}, !!option);
          let history = "";
          if (ledger && backend==="codex" && !option) {
            history="\n## Delegate\n"+Object.entries(ledger).map(([name,row])=>name+" · "+count(row.total)+" tokens").join("\n");
          }
          if (option) {
            const replay = data().history(conversation.messages);
            const size = replay.length ? Math.ceil(Buffer.byteLength(JSON.stringify(replay)) / 1024) : 0;
            history = "\n## Saved history\n" + conversation.messages.length + " saved messages · " +
              replay.length + " replay entries · " + size + " KiB before SDK formatting";
          }
          terminalOutput.message("Report", report + history);
          continue;
        }
        // Keep the existing plain output for scripts.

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
        await closeDirectors(); activeDelegate=undefined; ledger=undefined;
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
          if (activeDelegate && backend==="codex") terminalOutput.log("Normal chat model updated. Use /delegate models to change the Director and Executor.");
          terminalOutput.log("Model:", model.slug, "· Reasoning:", choice.modelReasoningEffort??"default");
        } catch (error) {
          terminalOutput.error(String(error));
        }
        continue;
      }
      if (!/^\/permissions(?:\s|$)/.test(task)) {
        try {
          const paid=backend==="agents";
          ensureLocal(originalTask);
          const reportRun=resumed?.reportRun??randomUUID();
          const feed = new Activity(reportRun, chatId);
          const review=reviewFor(feed,"Chat · "+(options.model ?? defaults.model));
          if (review) thread=reviewedThread(cli,options,thread.id,review);
          const adapter=paid ? apiAdapter() : codexAdapter(thread,localId ? messages=>messages : data().pending);
          feed.start("Reading your request");
          const stop = showActivity(feed);
          if(!resumed || conversation.messages.at(-1)?.text!==originalTask)
            conversation.add("You",originalTask,undefined,paid);
          const controller = new AbortController();
          const pause=()=>controller.abort();
          const record = (phase: Work["phase"]) => workStore.save({kind:"prompt",phase,thread:chatId(),
            request:originalTask,reportRun,readOnly:mode === "read-only"},pause);
          let completed=false;
          onPromptPause(pause);
          process.on("SIGINT",pause);
          try {
            record("running");
            const input=resumed ? recoveryGuide+"\nOriginal request: "+task : task;
            const history=paid || localId ? data().promptHistory(conversation.messages) : conversation.messages.slice(0,-1);
            await runTask(adapter,paid,options,folder,countApi,input,feed,interactive,conversation,history,()=>{
              promote();
              remember(); conversation.flush(); record("running");
            },controller.signal);
            completed=!controller.signal.aborted;
            if(completed)await compactAgentsIfNeeded(controller.signal);
          } catch (error) {
            if (!controller.signal.aborted) throw error;
          } finally {
            process.off("SIGINT",pause);
            onPromptPause();
            stop();
            conversation.flush();remember();
            record(completed?"done":"paused");
            if(!completed)terminalOutput.log("Task paused. Use /recover to continue.");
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
    await closeDirectors();
  }
}

async function runTask(
  adapter: Adapter, paid: boolean, options: ThreadOptions, folder: string | undefined,
  tokens: (n:number)=>void, task: string, feed: Activity, interactive: boolean,
  conversation: Conversation, history: Conversation["messages"], started: () => void, signal: AbortSignal,
) {
  const label = (text: string) => interactive ? accent(text) : text;
  if (!interactive) terminalOutput.log(label("Working…"));
  const instructions = interactive ? visualGuide + "\nFor substantial tasks only, give short plain-language commentary as you work. At major milestones, discoveries, fixes or blockers, send a commentary line starting Report: explaining what changed, why it matters, what you checked and what comes next in up to 60 words. Never include secrets. For longer explanations, separate ideas with blank lines and use short headings, lists for steps, and fenced code where useful. Keep simple replies brief. Do not change the requested final format." : "";
  let preview="";
  const events=adapter.run({prompt:task,instructions,history,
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
      if (item.phase !== "commentary" && feed.recent.length && !feed.latest) {
        feed.report("Task update", feed.recent.slice(-4).map(entry => entry.text).join(" · "));
      }
      if (interactive && item.phase !== "commentary" && feed.latest && feed.latest.title !== "Task update") {
        terminalOutput.log("Latest report ·", feed.latest.title, "\n" + feed.latest.text, "\n/reports · Read earlier updates");
      }
      if (item.phase !== "commentary") conversation.add("Relay",item.text,undefined,paid);
      terminalOutput.message("Relay", item.text);
    }
  }
}

launch(home,main).catch(error => {
  terminalOutput.error(error.message);
  process.exitCode = 1;
});
