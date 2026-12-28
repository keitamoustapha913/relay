import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { connection } from "../codex/sessions.ts";
import type { Request } from "./backend.ts";

const cli = fileURLToPath(import.meta.resolve("@openai/codex/bin/codex.js"));
type Access = Pick<Request, "sandbox" | "folder" | "cwd">;

export function policy({ sandbox, folder, cwd }: Access) {
  const isolated = !!cwd && cwd !== process.cwd();
  if (sandbox === "danger-full-access") return { type: "dangerFullAccess" };
  if (sandbox === "workspace-write")
    return {
      type: "workspaceWrite",
      networkAccess: false,
      writableRoots: folder ? [folder] : [],
      excludeTmpdirEnvVar: isolated,
      excludeSlashTmp: isolated,
    };
  return { type: "readOnly", networkAccess: false };
}

// Standalone local RPC. No model turn, Codex thread or API credential.
export async function shell(
  command: string | string[],
  request: Access,
  signal: AbortSignal,
) {
  for await (const output of commandSeries([command], request, signal))
    return output;
  throw Error("Shell closed without a result.");
}

async function* commandSeries(
  commands: (string | string[])[],
  request: Access,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  if (!commands.length) return;
  let stop: (() => void) | undefined;
  let expected = 1;
  try {
    for await (const { id, result, send, method } of connection(
      cli,
      "command",
      false,
      request.cwd,
    )) {
      if (method || id !== expected) continue;
      signal.throwIfAborted();
      if (stop) {
        signal.removeEventListener("abort", stop);
        stop = undefined;
        yield "Exit " + result.exitCode + "\n" + result.stdout + result.stderr;
        if (expected > commands.length) return;
        signal.throwIfAborted();
      }
      const command = commands[expected - 1];
      const processId = randomUUID();
      send("command/exec", ++expected, {
        command: Array.isArray(command) ? command : ["/bin/sh", "-c", command],
        cwd: request.cwd ?? process.cwd(),
        sandboxPolicy: policy(request),
        processId,
        outputBytesCap: 32000,
        disableTimeout: true,
        env: { OPENAI_API_KEY: null, CODEX_API_KEY: null },
      });
      stop = () =>
        send("command/exec/terminate", commands.length + 2, { processId });
      signal.addEventListener("abort", stop, { once: true });
    }
    throw Error("Shell closed without a result.");
  } finally {
    if (stop) signal.removeEventListener("abort", stop);
  }
}

export async function skills(cwd: string) {
  for await (const { id, result, send } of connection(cli)) {
    if (id === 1) send("skills/list", 2, { cwds: [cwd] });
    if (id === 2)
      return result.data
        .flatMap((entry: any) => entry.skills)
        .filter((s: any) => s.enabled)
        .map((s: any) => [s.name, s.shortDescription || s.description, s.path]);
  }
  return [];
}

export async function mcp(
  request: Access,
  signal: AbortSignal,
  server?: string,
  name?: string,
  args?: object,
) {
  const cwd = request.cwd ?? process.cwd();
  const entries: any[] = [];
  let threadId: string;
  for await (const { id, result, send } of connection(cli)) {
    signal.throwIfAborted();
    if (id === 1)
      send("thread/start", 2, {
        cwd,
        ephemeral: true,
        sandbox: request.sandbox,
        approvalPolicy: "never",
      });
    if (id === 2) {
      threadId = result.thread.id;
      send("mcpServerStatus/list", 3, { threadId });
    }
    if (id === 3) {
      for (const entry of result.data) {
        for (const spec of Object.values<any>(entry.tools)) {
          if (
            request.sandbox === "read-only" &&
            !spec.annotations?.readOnlyHint
          )
            continue;
          entries.push({
            server: entry.name,
            name: spec.name,
            description: spec.description,
            inputSchema: spec.inputSchema,
          });
        }
      }
      if (result.nextCursor)
        send("mcpServerStatus/list", 3, {
          threadId: threadId!,
          cursor: result.nextCursor,
        });
      else if (!server) return [...new Set(entries.map((t) => t.server))];
      else if (!name) return entries.filter((t) => t.server === server);
      else {
        if (!entries.some((t) => t.server === server && t.name === name))
          throw Error("MCP tool unavailable for this access.");
        send("mcpServer/tool/call", 4, {
          threadId: threadId!,
          server,
          tool: name,
          arguments: args,
        });
      }
    }
    if (id === 4) return result;
  }
}
