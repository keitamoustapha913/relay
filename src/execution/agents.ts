import {
  Agent,
  Runner,
  OpenAIProvider,
  assistant,
  user,
  tool,
  webSearchTool,
  type Model,
} from "@openai/agents";
import { shell, skills, mcp } from "./tools.ts";
import { describeAccess } from "../codex/access.ts";
import { readFileSync } from "node:fs";
export { shell };
import type { Adapter, Request } from "./backend.ts";

export const apiModel = process.env.RELAY_AGENTS_MODEL || "gpt-5.4-mini";

export function agentsAdapter(apiKey: string, model?: Model): Adapter {
  return {
    async *run(request, signal) {
      signal.throwIfAborted();
      const pending = new Set<Promise<unknown>>();
      function track<T>(operation: () => Promise<T>) {
        signal.throwIfAborted();
        const result = operation();
        pending.add(result);
        result.then(
          () => pending.delete(result),
          () => pending.delete(result),
        );
        return result;
      }
      const runner = new Runner({
        tracingDisabled: true,
        modelProvider: new OpenAIProvider({ apiKey }),
      });
      const isolated = request.compact || request.toolFree;
      const catalog =
        model || isolated ? [] : await skills(request.cwd ?? process.cwd());
      const commandResult = (command: string | string[]) =>
        shell(command, request, signal);
      const agent = new Agent({
        ...(request.schema
          ? {
              outputType: {
                type: "json_schema" as const,
                name: "relay",
                strict: true,
                schema: request.schema as any,
              },
            }
          : {}),
        name: "Relay",
        model: model ?? request.model ?? apiModel,
        modelSettings: {
          parallelToolCalls: false,
          store: false,
          ...(request.effort &&
          (request.effort === "low" ||
            request.effort === "medium" ||
            request.effort === "high")
            ? { reasoning: { effort: request.effort } }
            : {}),
        },
        instructions: isolated
          ? request.instructions
          : "You are Relay, a coding assistant. Use foreground for direct launches and shell for shell syntax. Preserve commands explicitly requested by the user, including package scripts. Access: " +
            describeAccess(request.sandbox, request.folder, request.cwd) +
            " Check AGENTS.md before project work. " +
            request.instructions +
            (catalog.length
              ? "\nAvailable skills (name, description, file). Read the relevant SKILL.md using shell and follow it.\n" +
                JSON.stringify(catalog)
              : ""),
        tools: isolated
          ? []
          : [
              ...(request.sandbox === "danger-full-access"
                ? [webSearchTool()]
                : []),
              tool({
                name: "foreground",
                description:
                  'Run one command without shell syntax. Supply executable and arguments as separate strings in argv. Prefer this for required package scripts, for example ["npm","test"], and interpreter commands.',
                parameters: {
                  type: "object",
                  properties: {
                    argv: {
                      type: "array",
                      items: { type: "string" },
                      minItems: 2,
                    },
                  },
                  required: ["argv"],
                  additionalProperties: false,
                },
                execute: ({ argv }: { argv: string[] }) =>
                  track(() => commandResult(argv)),
              }),
              tool({
                name: "shell",
                description:
                  "Execute a shell command in the project directory.",
                parameters: {
                  type: "object",
                  properties: { command: { type: "string" } },
                  required: ["command"],
                  additionalProperties: false,
                },
                execute: ({ command }: { command: string }) =>
                  track(() => commandResult(command)),
              }),
              tool({
                name: "mcp",
                description:
                  "Use empty server and name to list MCP servers, server only to list tools, both to call. Pass args as a JSON object string or {}.",
                parameters: {
                  type: "object",
                  properties: {
                    server: { type: "string" },
                    name: { type: "string" },
                    args: { type: "string" },
                  },
                  required: ["server", "name", "args"],
                  additionalProperties: false,
                },
                execute: ({
                  server,
                  name,
                  args,
                }: {
                  server: string;
                  name: string;
                  args: string;
                }) =>
                  track(() =>
                    mcp(
                      request,
                      signal,
                      server,
                      name,
                      JSON.parse(args || "{}"),
                    ),
                  ),
              }),
            ],
      });
      const input = request.compact
        ? [
            user(
              JSON.stringify(
                request.history.map(({ who, text }) => ({ who, text })),
              ),
            ),
          ]
        : request.history.map((m) =>
            m.who === "You" ? user(m.text) : assistant(m.text),
          );
      input.push(
        user(
          request.images?.length
            ? [
                { type: "input_text", text: request.prompt },
                ...request.images.map((path) => ({
                  type: "input_image" as const,
                  image:
                    "data:image/" +
                    path
                      .split(".")
                      .pop()!
                      .toLowerCase()
                      .replace(/^jpg$/, "jpeg") +
                    ";base64," +
                    readFileSync(path).toString("base64"),
                })),
              ]
            : request.prompt,
        ),
      );
      const schema = request.schema as
        | { properties?: Record<string, unknown> }
        | undefined;
      const limit = schema?.properties?.finalAnswer ? { maxTurns: 32 } : {};
      const stream = await runner.run(agent, input, {
        stream: true,
        signal,
        ...limit,
      });
      const completed = stream.completed;
      completed.catch(() => {});
      const commands = new Map<string, { command: string; argv?: string[] }>();
      const calls = new Map<string, { server: string; tool: string }>();
      try {
        for await (const e of stream) {
          if (
            e.type === "run_item_stream_event" &&
            e.item.type === "tool_call_item" &&
            e.item.rawItem.type === "function_call"
          ) {
            const call = e.item.rawItem;
            if (call.name === "mcp") {
              const args = JSON.parse(call.arguments);
              const meta = {
                server: args.server || "catalog",
                tool: args.name || "list",
              };
              calls.set(call.callId, meta);
              yield {
                type: "item.started",
                item: {
                  type: "mcp_tool_call",
                  id: call.callId,
                  ...meta,
                  arguments: args.args,
                  status: "in_progress",
                },
              };
              continue;
            }
            const args = JSON.parse(call.arguments);
            const direct =
              call.name === "foreground" ? { argv: args.argv as string[] } : {};
            const launch = { ...direct, command: args.command ?? call.name };
            commands.set(call.callId, launch);
            yield {
              type: "item.started",
              item: {
                ...launch,
                type: "command_execution",
                id: call.callId,
                aggregated_output: "",
                status: "in_progress",
              },
            };
          }
          if (
            e.type === "run_item_stream_event" &&
            e.item.type === "tool_call_output_item" &&
            e.item.rawItem.type === "function_call_result"
          ) {
            const meta = calls.get(e.item.rawItem.callId);
            if (meta) {
              yield {
                type: "item.completed",
                item: {
                  type: "mcp_tool_call",
                  id: e.item.rawItem.callId,
                  ...meta,
                  arguments: null,
                  status: (e.item.output as any)?.isError
                    ? "failed"
                    : "completed",
                },
              };
              continue;
            }
            const output = String(e.item.output);
            yield {
              type: "item.completed",
              item: {
                type: "command_execution",
                id: e.item.rawItem.callId,
                ...(commands.get(e.item.rawItem.callId) ?? {
                  command: "shell",
                }),
                aggregated_output: output,
                exit_code: /^Exit [0-9]+/.test(output)
                  ? Number(output.split(/\s+/)[1])
                  : undefined,
                status: output.startsWith("Exit 0\n") ? "completed" : "failed",
              },
            };
          }
          if (
            e.type === "run_item_stream_event" &&
            e.item.type === "tool_call_item" &&
            e.item.rawItem.type === "hosted_tool_call"
          ) {
            yield {
              type: "item.completed",
              item: {
                type: "web_search",
                id: e.item.rawItem.id ?? "web",
                query: e.item.rawItem.arguments ?? "",
              },
            };
          }
          if (
            e.type === "raw_model_stream_event" &&
            e.data.type === "output_text_delta"
          )
            yield {
              type: "item.updated",
              item: { type: "agent_message", id: "answer", text: e.data.delta },
            };
        }
      } finally {
        try {
          await completed;
        } finally {
          await Promise.allSettled(pending);
        }
      }
      signal.throwIfAborted();
      if (!stream.finalOutput) throw new Error("Agents returned no response.");
      yield {
        type: "item.completed",
        item: {
          id: "answer",
          type: "agent_message",
          text:
            typeof stream.finalOutput === "string"
              ? stream.finalOutput
              : JSON.stringify(stream.finalOutput),
        },
      };
      const usage = stream.state.usage;
      yield {
        type: "turn.completed",
        usage: {
          input_tokens: usage.inputTokens,
          output_tokens: usage.outputTokens,
          cached_input_tokens: 0,
          cache_write_input_tokens: 0,
          reasoning_output_tokens: 0,
        },
      };
    },
  };
}
