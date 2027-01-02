import { ApprovalHandler, checkReview, reviewSettings, type Review } from "../codex/approvals.ts";
import type { ThreadOptions, UserInput, Usage } from "@openai/codex-sdk";
import { connection } from "../codex/sessions.ts";
import { checkpointSchema, type ChatLine } from "./goal.ts";
import type { liveProgress } from "../terminal/progress.ts";

export type Messages = {
  review?: Review;
  onUsage?: (usage:Usage)=>void;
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
  statusTop?: number;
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
  send?: (message: string) => void;
};

export const clarificationSettings = {
  ephemeral:true, environments:[], isolatedDynamicTools:true, dynamicTools:[],
  baseInstructions:"Assess the supplied checkpoint only. No tools or external actions.",
  developerInstructions:"Use only the supplied record. Never invent evidence.",
};

// Unlike the SDK's single-request runner, this connection can take new input mid-step.
export async function goalTurn(
  cli: string, threadId: string | null, options: ThreadOptions, folder: string | undefined,
  input: UserInput[], signal: AbortSignal, messages: Messages,
  started: (id: string) => void, update: ReturnType<typeof liveProgress>["update"],
  outputSchema: unknown = checkpointSchema, pairMode?: "isolated" | "shared" | "clarify", cwd = process.cwd(),
) {
  const isolatedReview=pairMode==="clarify";
  if (isolatedReview && (threadId || folder || options.sandboxMode!=="read-only"))
    throw Error("Clarification requires a separate read-only thread.");
  const review = options.sandboxMode==="workspace-write" ? messages.review : undefined;
  const approvals = review && new ApprovalHandler(review);
  let response = "";
  let interrupt: (() => void) | undefined;
  const initialTokens=messages.tokens ?? 0;
  let included = messages.pending.length;
  let request = 10;
  const waiting = new Map<number, string>();
  const text = (value: string) => ({ type: "text", text: value, text_elements: [] });
  const notice = (message: string) => {
    messages.notice = message;
    messages.refresh?.();
  };
  try {
    signal.throwIfAborted();
    for await (const { id, method, params, result, error, send, reply } of connection(cli, "goal", isolatedReview)) {
      // Server request IDs are independent of client IDs, including initialization and steering.
      if (method && params?.threadId===threadId && approvals &&
          await approvals.handle(method,params,reply,signal)) continue;
      if (method && id!=null) throw Error("Unsupported Codex request: "+method);
      if (id === 1) {
        send(threadId ? "thread/resume" : "thread/start", 2, {
          ...(threadId ? { threadId, excludeTurns: true } : { threadSource: pairMode === "isolated" ? "terminal_builder" : "terminal_harness" }),
          cwd, model: options.model, sandbox: options.sandboxMode,
          ...reviewSettings(options.sandboxMode,review),
          ...(isolatedReview ? clarificationSettings : {}),
          config: {
            "sandbox_workspace_write.writable_roots": folder ? [folder] : [],
            ...((pairMode || review) && options.sandboxMode === "workspace-write" ? { "sandbox_workspace_write.network_access": false } : {}),
          },
        });
      } else if (id === 2) {
        if (isolatedReview && (result.sandbox?.type!=="readOnly" || result.sandbox.networkAccess!==false ||
            result.approvalPolicy!=="never" || !result.thread?.ephemeral))
          throw Error("Codex did not confirm isolated read-only clarification.");
        if (review) checkReview(result,review);
        threadId = result.thread.id;
        started(result.thread.id);
        if (signal.aborted) break;
        send("turn/start", 3, {
          threadId, effort: options.modelReasoningEffort, outputSchema,
          input: input.map(i => i.type === "text" ? text(i.text) : { type: "localImage", path: i.path }),
        });
      } else if (id === 3) {
        const turnId = result.turn.id;
        interrupt = () => send("turn/interrupt", 4, { threadId, turnId });
        signal.addEventListener("abort", interrupt, { once: true });
        if (signal.aborted) interrupt();
        if (isolatedReview) continue;
        messages.send = message => {
          included++;
          const key = request++;
          waiting.set(key, message);
          send("turn/steer", key, { threadId, expectedTurnId: turnId, input: [text(message)] });
          notice("Sending your message…");
        };
        for (const queued of messages.pending.slice(included)) messages.send(queued);
      } else if (waiting.has(id)) {
        if (!error) waiting.delete(id);
        notice(waiting.size ? "Waiting to send remaining messages…" : "Message received by Relay.");
      } else if (params?.threadId === threadId) {
        if (method === "thread/tokenUsage/updated") {
          const counts=params.tokenUsage.total;
          if (counts) messages.onUsage?.({input_tokens:counts.inputTokens,cached_input_tokens:counts.cachedInputTokens,
            cache_write_input_tokens:counts.cacheWriteInputTokens ?? 0, output_tokens:counts.outputTokens,
            reasoning_output_tokens:counts.reasoningOutputTokens ?? 0});
          const total = counts?.totalTokens;
          const used = params.tokenUsage.last?.totalTokens;
          const limit = params.tokenUsage.modelContextWindow;
          if (!isolatedReview && messages.status && Number.isFinite(used) && limit > 0) {
            messages.status.remaining = Math.round(100 * Math.max(0, 1 - used / limit)) + "%";
          }
          if (isolatedReview && Number.isFinite(total)) messages.tokens=initialTokens+total;
          else if (Number.isFinite(total)) {
            if (messages.updateTokens) messages.updateTokens(total);
            else messages.tokens = total;
          }
          messages.refresh?.();
        } else if (method === "item/started" || method === "item/completed") {
          const item = params.item;
          const complete = method === "item/completed";
          if (complete && item.type === "agentMessage") response = item.text;
          const types: Record<string, string> = {
            agentMessage: "agent_message", commandExecution: "command_execution",
            fileChange: "file_change", webSearch: "web_search", mcpToolCall: "mcp_tool_call", dynamicToolCall: "tool_call",
          };
          if (item.type==="fileChange") item.changes=item.changes.map((c:any)=>({...c,kind:c.kind?.type ?? c.kind}));
          if (types[item.type]) update({ ...item, type: types[item.type] }, complete);
        } else if (method === "turn/plan/updated") {
          update({ type: "todo_list", id: params.turnId, items: params.plan.map(
            (p: {step: string; status: string}) => ({ text: p.step, completed: p.status === "completed" })
          ) }, false);
        } else if (method === "turn/completed") {
          if (params.turn.status !== "completed") throw new Error(params.turn.error?.message ?? "Step interrupted.");
          messages.send = undefined;
          return { response, included, unsent: [...waiting.values()] };
        }
      }
    }
    throw new Error("Goal stopped.");
  } finally {
    approvals?.close();
    if (interrupt) signal.removeEventListener("abort", interrupt);
    messages.send = undefined;
  }
}
