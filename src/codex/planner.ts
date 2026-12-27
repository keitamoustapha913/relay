import type { ThreadEvent, ThreadOptions } from "@openai/codex-sdk";
import type { SessionThread } from "../execution/workflows.ts";
import { connection } from "./sessions.ts";
import { metric, timer, requestGain } from "../goals/performance.ts";

// Scope the live process to a single read-only proposal. Do not retain it
// over approval, a permission change, a worker handoff or a session switch.
export function connectedPlanner(cli: string, options: ThreadOptions, signal: AbortSignal) {
  const server = connection(cli, "goal");
  let id: string | null = null;
  const gain = requestGain();
  let request = 1,
    busy = false,
    closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    const finish = timer("planner.close");
    try {
      await server.return(undefined);
    } finally {
      finish();
    }
  }
  const thread: SessionThread = {
    get id() {
      return id;
    },
    async runStreamed(input, turn = {}) {
      async function* events(): AsyncGenerator<ThreadEvent> {
        if (closed || busy) throw Error("Planner unavailable");
        busy = true;
        const stop = timer("planner.turn");
        let active: string | undefined;
        let since = 0;
        const interrupt = () => {
          if (active) send?.("turn/interrupt", ++request, { threadId: id, turnId: active });
        };
        signal.addEventListener("abort", interrupt, { once: true });
        function start() {
          signal.throwIfAborted();
          since = performance.now();
          send!("turn/start", ++request, {
            threadId: id,
            effort: options.modelReasoningEffort,
            outputSchema: turn.outputSchema,
            input: (typeof input === "string" ? [{ type: "text" as const, text: input }] : input).map((i) =>
              i.type === "text" ? { ...i, text_elements: [] } : { type: "localImage", path: i.path },
            ),
          });
        }
        try {
          signal.throwIfAborted();
          if (id) start();
          while (true) {
            const next = await server.next();
            if (next.done) throw Error("Planning connection closed");
            const msg = next.value;
            send = msg.send;
            const p = msg.params;
            if (msg.error) throw Error(msg.error.message);
            if (msg.id === 1 && !msg.method) {
              metric("planner.connected");
              send!("thread/start", ++request, {
                cwd: process.cwd(),
                threadSource: "terminal_harness",
                model: options.model,
                sandbox: "read-only",
                approvalPolicy: "never",
                config: {
                  // Planning is local and read-only. Keep project instructions,
                  // local tools and the regular model defaults. Only this
                  // proposal server gets the narrower tool catalog.
                  ...(process.env.RELAY_PLANNER_TOOLS === "local" ? {
                    "features.multi_agent": false,
                    "features.multi_agent_v2": false,
                    "features.apps": false,
                    "features.browser_use": false,
                    "features.browser_use_external": false,
                    "features.computer_use": false,
                  } : {}),
                  "sandbox_workspace_write.writable_roots": [],
                  "sandbox_workspace_write.network_access": false,
                },
              });
            } else if (msg.id === 2 && !msg.method) {
              id = msg.result.thread.id;
              yield { type: "thread.started", thread_id: id! };
              start();
            } else if (msg.id === request && !msg.method && msg.result?.turn) {
              active = msg.result.turn.id;
              if (signal.aborted) interrupt();
            } else if (id && p?.threadId === id) {
              if (msg.method === "thread/tokenUsage/updated") {
                const u = p.tokenUsage.last;
                if (u && active) {
                  const now = performance.now();
                  metric("planner.usage", {
                    ...gain.take(),
                    fresh: u.inputTokens - u.cachedInputTokens,
                    intervalMs: Math.round(now - since),
                    input: u.inputTokens,
                    cached: u.cachedInputTokens,
                    output: u.outputTokens,
                  });
                  since = now;
                }
              }
              if (p.turnId && p.turnId !== active) continue;
              if (msg.method === "item/completed" || msg.method === "item/started") {
                const item = p.item;
                // The server echoes input. It is not a tool observation.
                if (item.type === "userMessage") continue;
                if (msg.method === "item/completed" && item.type === "commandExecution")
                  gain.item(item.type, item.command, item.aggregatedOutput);
                const types: Record<string, string> = {
                  agentMessage: "agent_message",
                  commandExecution: "command_execution",
                  webSearch: "web_search",
                  mcpToolCall: "mcp_tool_call",
                  fileChange: "file_change",
                };
                yield {
                  type: msg.method === "item/completed" ? "item.completed" : "item.started",
                  item: { ...item, type: types[item.type] ?? item.type },
                };
              }
              if (msg.method === "turn/completed" && p.turn.id === active) {
                signal.throwIfAborted();
                if (p.turn.status !== "completed") throw Error(p.turn.error?.message ?? "Planning interrupted");
                return;
              }
            }
          }
        } finally {
          signal.removeEventListener("abort", interrupt);
          busy = false;
          stop();
        }
      }
      return { events: events() };
    },
  };
  let send: ((method: string, id?: number, params?: object) => unknown) | undefined;
  return { thread, close };
}
