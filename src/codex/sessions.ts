import { openSync, readSync, closeSync } from "node:fs";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { ThreadOptions } from "@openai/codex-sdk";

// Share the SDK's bundled Codex app server for history and compaction.
export async function* connection(cli: string, mode:"rpc"|"goal"|"command"="rpc", dynamic=false, cwd?: string, signal?: AbortSignal) {
  const server = spawn(process.execPath, [cli, "app-server", "-c", 'forced_login_method="chatgpt"'], { cwd, stdio: ["pipe", "pipe", "ignore"] });
  const exited = new Promise<void>(resolve => server.once("close", () => resolve()));
  const abort = () => { server.kill(); };
  signal?.addEventListener("abort", abort, {once:true});
  if (signal?.aborted) abort();
  const lines = createInterface({ input: server.stdout });
  const timeout = mode==="goal" ? undefined : setTimeout(() => server.kill(), 180_000);
  const send = (method: string, id?: number, params?: object) => {
    // Keep the startup watchdog, but let foreground work run until cancelled.
    if(mode==="command" && method==="command/exec")clearTimeout(timeout);
    return server.stdin.write(JSON.stringify({ method, id, params }) + "\n");
  };

  try {
    send("initialize", 1, { ...(dynamic?{capabilities:{experimentalApi:true}}:{}), clientInfo: { name: "terminal_harness", version: "1.0" } });
    for await (const line of lines) {
      const message = JSON.parse(line);
      if (message.error && !(mode==="goal" && message.id >= 10)) throw new Error(message.error.message);
      if (!message.method && message.id === 1) send("initialized");
      yield { ...message, send, reply:(result:object)=>server.stdin.write(JSON.stringify({id:message.id,result})+"\n") };
    }
    throw new Error("Codex stopped before completing the request.");
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
    lines.close();
    server.stdin.end();
    // Wait for Codex to release its thread writer before the next SDK turn.
    const stop = setTimeout(() => server.kill(), 5000);
    await exited;
    clearTimeout(stop);
  }
}

export type Session = {
  cwd?: string;
  id: string;
  name: string | null;
  preview: string;
  updatedAt: number;
  model: string | null;
  reasoningEffort: ThreadOptions["modelReasoningEffort"] | null;
};

export async function renameSession(cli: string, threadId: string, name: string) {
  for await (const { id, send } of connection(cli)) {
    if (id === 1) send("thread/name/set", 2, { threadId, name });
    if (id === 2) return;
  }
}

// Some Codex versions omit threadSource from list results for exec and app-server sessions.
function isHarnessSession(session: Session & { source: string; threadSource: string; path?: string }) {
  if (session.threadSource === "relay_independent_reader") return false;
  const ordinary = session.source === "exec" || session.source === "cli";
  if (session.threadSource === "terminal_harness") return true;
  if (!session.path || session.threadSource) return ordinary;
  try {
    const fd = openSync(session.path, "r");
    try {
      const header = Buffer.alloc(4096);
      readSync(fd, header);
      const meta = header.toString().split("\n", 1)[0];
      if (meta.includes('"thread_source":"relay_independent_reader"')) return false;
      return ordinary || meta.includes('"thread_source":"terminal_harness"');
    } finally { closeSync(fd); }
  } catch { return ordinary; }
}

export async function listSessions(cli: string, current: string | null) {
  const sessions: Session[] = [];
  for await (const { id, result, send } of connection(cli)) {
    if (id !== 1 && id !== 2) continue;
    if (id === 2) {
      sessions.push(...result.data.filter(isHarnessSession));
      if (!result.nextCursor) break;
    }
    send("thread/list", 2, {
      cwd: process.cwd(), sourceKinds: ["exec", "cli", "appServer", "vscode"], currentAccountOnly: true,
      excludedThreadIds: current ? [current] : [], sortKey: "updated_at",
      cursor: result?.nextCursor, limit: 100,
    });
  }
  return sessions;
}

export async function compact(cli: string, threadId: string, options: ThreadOptions, folder?: string) {
  let usage;
  let compacted = false;
  for await (const { id, method, params, send } of connection(cli)) {
    if (id === 1) {
      send("thread/resume", 2, {
        threadId, excludeTurns: true, cwd: process.cwd(), model: options.model,
        sandbox: options.sandboxMode, approvalPolicy: options.approvalPolicy,
        config: {
          model_reasoning_effort: options.modelReasoningEffort,
          "sandbox_workspace_write.writable_roots": folder ? [folder] : [],
        },
      });
    } else if (id === 2) {
      send("thread/compact/start", 3, { threadId });
    } else if (params?.threadId === threadId) {
      if (method === "thread/compacted" ||
          (method === "item/completed" && params.item.type === "contextCompaction")) {
        compacted = true;
      }
      if (method === "thread/tokenUsage/updated") {
        const { last, total, modelContextWindow } = params.tokenUsage;
        if (modelContextWindow > 0) usage = {
          used: last.totalTokens, limit: modelContextWindow, total: total?.totalTokens,
          input: total?.inputTokens, output: total?.outputTokens, cached: total?.cachedInputTokens,
        };
      }
      if (method === "turn/completed") {
        if (params.turn.status !== "completed" || !compacted) {
          throw new Error(params.turn.error?.message ?? "Codex did not confirm compaction.");
        }
        return usage;
      }
    }
  }
}

// Import only missing Relay history into the parent thread without a model turn.
export async function seedThread(cli:string,options:ThreadOptions,history:{who:string;text:string}[],dynamicTools?:object[],existing?:string|null){
  let threadId="";
  for await(const {id,result,send} of connection(cli,"rpc",!!dynamicTools)){
    if(id===1)send(existing?"thread/resume":"thread/start",2,{...(existing?{threadId:existing,excludeTurns:true}:{dynamicTools,threadSource:"terminal_harness"}),cwd:process.cwd(),
      sandbox:options.sandboxMode,approvalPolicy:"never",model:options.model});
    if(id===2){
      threadId=result.thread.id;
      send("thread/inject_items",3,{threadId,items:history.map(m=>({type:"message",
        role:m.who==="You"?"user":"assistant",content:[{type:m.who==="You"?"input_text":"output_text",text:m.text}]}))});
    }
    if(id===3)return threadId;
  }
  throw Error("Could not initialize the Codex thread.");
}
