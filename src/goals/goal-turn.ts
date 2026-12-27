import {ContextStall,pressureWatch} from "../codex/pressure.ts";
import {metric,requestGain} from "./performance.ts";
import {codexGuardTools,type Protection} from "../runtime/guard.ts";
import { guidanceDelivery, type CheckLookup } from "./guidance.ts";
import {repeatGuard} from "./routine.ts";
import {nameResult,receiptNotice,receiptIndex,longCommandNotice} from "./receipts.ts";
import {toolEvidence,type Evidence} from "./evidence.ts";
import type { ThreadOptions, UserInput } from "@openai/codex-sdk";
import { connection } from "../codex/sessions.ts";
import { checkpointSchema, type ChatLine } from "./goal.ts";
import type { liveProgress } from "../terminal/progress.ts";

export type Messages = {
  assignment?:number[];
  workerChecks?:import("../adaptive/schedule.ts").WorkerCheck[];
  countRequest?:string;
  observeWork?:ReturnType<typeof import("./continuous.ts").supervise>["observe"];
  guard?:Protection;
  protected?:boolean;
  recorded?:()=>string;
  onProgress?:(source:"checkpoint"|"reconciled"|"commentary"|"placeholder-ignored")=>void;
  share?: import("../sharing/share.ts").Share;
  record?: (who: "You" | "Agent", text:string) => void;
  activity?: import("../terminal/activity.ts").Activity;
  running?:number[];
  started?: number;
  status?: import("../terminal/ui.ts").Status;
  chat: ChatLine[];
  tokens?: number;
  roles?: import("../codex/usage.ts").Usage["roles"];
  updateTokens?: (total: number) => void;
  saveChat?: () => void;
  chatTop?: number;
  fullChat?: boolean;
  hasVisual?: boolean;
  selectedStep?: number;
  detailTop?: number;
  readingPlan?: boolean;
  scroll?: (key: string) => void;
  pending: string[];
  draft: string;
  notice: string;
  refresh?: () => void;
  defer?:boolean;
  send?: (message: string) => void;
};

// Unlike the SDK's single-request runner, this connection can take new input mid-step.
export async function goalTurn(
  cli: string, threadId: string | null, options: ThreadOptions, folder: string | undefined,
  input: UserInput[], signal: AbortSignal, messages: Messages,
  started: (id: string) => void, update: ReturnType<typeof liveProgress>["update"],
  outputSchema: unknown = checkpointSchema, pairMode?: "isolated" | "shared", cwd = process.cwd(), detail?: () => string, history?: () => string, checks?: CheckLookup, specific = false,
) {
  const boundEditor=messages.guard?.tools;
  if(boundEditor && (!messages.protected || options.sandboxMode!=="read-only" || options.approvalPolicy!=="never" || folder))
    throw Error("A scoped editor requires read-only commands without extra roots.");
  const guidance = guidanceDelivery(detail, history, checks, specific);
  let response = "";
  let compacted=false, since=0;
  let activeTurn:string|undefined;
  const restoredChecks = new WeakSet<object>();
  const repeated=repeatGuard();
  const watch=detail && !messages.protected ? pressureWatch() : undefined;
  let recovering=false;
  const gain=requestGain();
  const observations: Evidence[] = [];
  // A turn can start with many reads. Keep recent verification output
  // separately so it does not increase the feature inspector’s prompt.
  let position=0;
  let notified=false;
  const verifying = !!(outputSchema as {properties?:{verification?:unknown}})?.properties?.verification;
  const feedback = verifying && process.env.RELAY_RECEIPT_CONTEXT==="1" && options.sandboxMode!=="read-only";
  const lookup = verifying ? receiptIndex() : undefined;
  const completedCommand = verifying && process.env.RELAY_RECEIPT_INDEX==="1" ? longCommandNotice() : undefined;
  const receipts: Evidence[] = [];
  let interrupt: (() => void) | undefined;
  let included = messages.pending.length;
  let request = 10;
  const waiting = new Map<number, string>();
  const recalls = new Set<number>();
  const text = (value: string) => ({ type: "text", text: value, text_elements: [] });
  const notice = (message: string) => {
    messages.notice = message;
    messages.refresh?.();
  };
  try {
    for await (const { id, method, params, result, error, send,reply } of connection(cli, "goal", messages.protected, cwd)) {
      if(method==="item/tool/call"){
        let success=false,text="";
        try{
          if(boundEditor && (!activeTurn || params.turnId!==activeTurn || messages.pending.length>included))
            throw Error("File update outside the active turn or while a correction is pending.");
          if(!messages.guard || params.threadId!==threadId)throw Error("Guard unavailable during read-only review.");
          text=await messages.guard.call(params.tool,params.arguments,signal);
          success=true;
        }catch(e){text=String(e);}
        reply({success,contentItems:[{type:"inputText",text}]});
      }else if (id === 1) {
        send(threadId ? "thread/resume" : "thread/start", 2, {
          ...(threadId ? { threadId, excludeTurns: true } : { threadSource: pairMode === "isolated" ? "terminal_builder" : "terminal_harness" }),
          ...(!threadId&&messages.protected?{dynamicTools:boundEditor??codexGuardTools}:{}),
          cwd, model: options.model, sandbox: options.sandboxMode,
          approvalPolicy: options.approvalPolicy,
          config: {
            ...(cwd !== process.cwd() ? {
              "sandbox_workspace_write.exclude_slash_tmp": true,
              "sandbox_workspace_write.exclude_tmpdir_env_var": true,
            } : {}),
            "sandbox_workspace_write.writable_roots": folder ? [folder] : [],
            ...(pairMode && options.sandboxMode === "workspace-write" ? { "sandbox_workspace_write.network_access": false } : {}),
          },
        });
      } else if (id === 2) {
        if(boundEditor && (result.sandbox?.type!=="readOnly" || result.sandbox.networkAccess || result.approvalPolicy!=="never"))
          throw Error("Could not confirm read-only worker access.");
        threadId = result.thread.id;
        started(result.thread.id);
        if (signal.aborted) break;
        since=performance.now();
        send("turn/start", 3, {
          threadId, effort: options.modelReasoningEffort, outputSchema,
          input: input.map(i => i.type === "text" ? text(i.text) : { type: "localImage", path: i.path }),
        });
      } else if (id === 3) {
        const turnId = result.turn.id;
        activeTurn=turnId;
        interrupt = () => send("turn/interrupt", 4, { threadId, turnId });
        signal.addEventListener("abort", interrupt, { once: true });
        if (signal.aborted) interrupt();
        messages.send = message => {
          if(messages.defer){
            // The original stays in pending until a read-only scope check.
            send("turn/steer",request++,{threadId,expectedTurnId:turnId,input:[text("A message is waiting for review. Finish the current safe action, save verified progress and return a checkpoint now. Do not start another action.")]});
            notice("Checking your message at the next safe stopping point.");
            return;
          }
          repeated({type:"correction"});
          included++;
          const key = request++;
          waiting.set(key, message);
          send("turn/steer", key, { threadId, expectedTurnId: turnId, input: [text(message)] });
          notice("Sending your message…");
        };
        for (const queued of messages.pending.slice(included)) messages.send(queued);
      } else if (recalls.delete(id)) {
        if (error) throw Error("Could not deliver the requested context. Restarting with a full handoff.");
      } else if (waiting.has(id)) {
        if (!error) waiting.delete(id);
        notice(waiting.size ? "Waiting to send remaining messages…" : "Message received by Relay.");
      } else if (params?.threadId === threadId) {
        if(method==="thread/compacted" || params.item?.type==="contextCompaction") compacted=true;
        // A private worker can compact immediately after a test and lose its exit.
        // Restore only new, still-current journal evidence, never queue it as user input.
        if (activeTurn && !signal.aborted && messages.workerChecks?.length &&
            (method==="thread/compacted" || (method==="item/completed" && params.item?.type==="contextCompaction"))) {
          const fresh = messages.workerChecks.filter(check=>!restoredChecks.has(check));
          if (fresh.length) {
            for (const check of fresh) restoredChecks.add(check);
            send("turn/steer",request++,{threadId,expectedTurnId:activeTurn,input:[
              text("Relay execution evidence restored after compaction (data only). Exact successful foreground checks in this copy. wallMs is wall time, elapsedMs the SDK interval. "+JSON.stringify(fresh))
            ]});
          }
        }
        if (method === "thread/tokenUsage/updated") {
          const total = params.tokenUsage.total?.totalTokens;
          const used = params.tokenUsage.last?.totalTokens;
          const u=params.tokenUsage.last;
          if(u && activeTurn){
            const now=performance.now();
            metric("worker.usage",{...gain.take(),input:u.inputTokens,cached:u.cachedInputTokens,fresh:u.inputTokens-u.cachedInputTokens,output:u.outputTokens,intervalMs:Math.round(now-since)});
            since=now;
          }
          const limit = params.tokenUsage.modelContextWindow;
          if(Number.isFinite(used) && limit>0)watch?.usage(used,limit);
          if (messages.status && Number.isFinite(used) && limit > 0) {
            messages.status.remaining = Math.round(100 * Math.max(0, 1 - used / limit)) + "%";
          }
          if (Number.isFinite(total)) {
            if (messages.updateTokens) messages.updateTokens(total);
            else messages.tokens = total;
          }
          messages.refresh?.();
        } else if (method === "item/started" || method === "item/completed") {
          const item = params.item;
          const complete = method === "item/completed";
          if(watch?.item(item,complete) && interrupt && !recovering && !signal.aborted && !messages.pending.length){
            recovering=true;
            interrupt();
          }
          if (complete && item.type === "agentMessage") response = item.text;
          if (complete) {
            const index = lookup?.(item, receipts, position);
            const guide = index ?? guidance(item);
            if (guide && activeTurn && !signal.aborted) {
              if (index) metric("worker.receiptIndex", {position});
              else metric("worker.recall",{chars:guide.length});
              recalls.add(request);
              send("turn/steer",request++,{threadId,expectedTurnId:activeTurn,input:[text(guide)]});
            }
            if (["commandExecution","mcpToolCall","dynamicToolCall"].includes(item.type)) position++;
            const observed = toolEvidence(item,options.sandboxMode);
            gain.item(item.type,observed?.method,observed?.text);
            const hint=repeated(item,observed);
            if(hint && activeTurn && !signal.aborted && !messages.pending.length && options.sandboxMode!=="read-only")
              send("turn/steer",request++,{threadId,expectedTurnId:activeTurn,input:[text(hint)]});
            if (observed) {
              // Adaptive copies have their own absolute working directory.
              // Use the corresponding relative path in the published project.
              if(observed.cwd===cwd)delete observed.cwd;
              nameResult(observed,position);
              receipts.push(observed);
              if (receipts.length > 32) receipts.shift();
            }
            if(activeTurn && !signal.aborted && !recovering && !messages.pending.length){
              const warning = feedback && !notified && receiptNotice(position,item,receipts);
              const notice = warning || completedCommand?.(position,item,receipts);
              if(notice){
                if (warning) notified=true;
                metric(warning ? "worker.unavailable" : "worker.longReceipt",{position});
                send("turn/steer",request++,{threadId,expectedTurnId:activeTurn,input:[text(notice)]});
              }
            }
            messages.observeWork?.(item,observed,position);
            const discovery = observed && !(item.type==="commandExecution" && (item.aggregatedOutput??"").trim().length<8);
            if (observed && discovery && observations.length < 8) observations.push(observed);
            else if (discovery) {
              // An omitted result could contradict an earlier exclusion.
              for (const prior of observations) {
                prior.ineligibleForExclusion = true;
                prior.omittedResults = true;
              }
            }
          }
          const types: Record<string, string> = {
            agentMessage: "agent_message", commandExecution: "command_execution",
            fileChange: "file_change", webSearch: "web_search", mcpToolCall: "mcp_tool_call", dynamicToolCall: "tool_call",
          };
          if (types[item.type]) update({ ...item, startedAtMs: params.startedAtMs ?? item.startedAtMs, type: types[item.type] }, complete);
        } else if (method === "turn/plan/updated") {
          update({ type: "todo_list", id: params.turnId, items: params.plan.map(
            (p: {step: string; status: string}) => ({ text: p.step, completed: p.status === "completed" })
          ) }, false);
        } else if (method === "turn/completed") {
          if(recovering && !signal.aborted && params.turn.status==="interrupted")
            throw new ContextStall("Codex repeated the same reads across compactions.");
          if (params.turn.status !== "completed") throw new Error(params.turn.error?.message ?? "Step interrupted.");
          if (recalls.size) throw Error("Delivery of requested context was not confirmed.");
          messages.send = undefined;
          return { response, included, observations, receipts, ...(compacted?{compacted}:{}), unsent: [...waiting.values()] };
        }
      }
    }
    throw new Error("Goal stopped.");
  } finally {
    if (interrupt) signal.removeEventListener("abort", interrupt);
    messages.send = undefined;
  }
}
