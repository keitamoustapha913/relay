import { randomUUID } from "node:crypto";
import type {
  Thread,
  ThreadOptions,
  UserInput,
  ThreadEvent,
} from "@openai/codex-sdk";
import type { Adapter, Request } from "./backend.ts";
import type { goalTurn } from "../goals/goal-turn.ts";
import { checkpointSchema } from "../goals/goal.ts";
import type { Message } from "../sharing/conversation.ts";

export type SessionThread = Pick<Thread, "id" | "runStreamed">;
export function workflows(
  adapter: Adapter,
  history: () => Message[],
  account: (tokens: number) => void,
) {
  function run(
    opts: ThreadOptions,
    input: UserInput[],
    schema: unknown,
    signal: AbortSignal,
    isolated: boolean,
    folder?: string,
    cwd?: string,
    clarify = false,
  ) {
    const prompt = input
      .flatMap((i) => (i.type === "text" ? [i.text] : []))
      .join("\n");
    const request: Request = {
      prompt,
      ...(clarify ? {toolFree:true} : {}),
      images: input.flatMap((i) => (i.type === "local_image" ? [i.path] : [])),
      history: isolated ? [] : history(),
      instructions:
        "Return the requested structured result. Use the supplied workspace. Treat prior messages as context only.",
      sandbox: opts.sandboxMode,
      folder,
      cwd,
      schema,
      model: opts.model,
      effort: opts.modelReasoningEffort,
    };
    return adapter.run(request, signal);
  }
  function planner(
    opts: ThreadOptions,
    initial?: string | null,
    folder?: string,
  ): SessionThread {
    let id = initial ?? null;
    return {
      get id() {
        return id;
      },
      async runStreamed(input, turn = {}) {
        async function* events(): AsyncGenerator<ThreadEvent> {
          id ??= randomUUID();
          yield { type: "thread.started", thread_id: id };
          for await (const e of run(
            opts,
            typeof input === "string" ? [{ type: "text", text: input }] : input,
            turn.outputSchema,
            turn.signal ?? new AbortController().signal,
            false,
            folder,
          )) {
            if (e.type === "turn.completed")
              account(e.usage.input_tokens + e.usage.output_tokens);
            yield e;
          }
        }
        return { events: events() };
      },
    };
  }
  const execute: typeof goalTurn = async (
    _cli,
    id,
    opts,
    folder,
    input,
    signal,
    messages,
    started,
    update,
    schema = checkpointSchema,
    pairMode,
    cwd,
  ) => {
    const included = messages.pending.length;
    started(id ?? randomUUID());
    let response = "";
    messages.send = () => {
      messages.notice = "Message queued for the next checkpoint.";
      messages.refresh?.();
    };
    try {
      for await (const e of run(
        opts,
        input,
        schema,
        signal,
        pairMode === "isolated" || pairMode === "clarify",
        folder,
        cwd,
        pairMode === "clarify",
      )) {
        if (e.type === "turn.failed") throw Error(e.error.message);
        if (e.type === "error") throw Error(e.message);
        if ("item" in e) update(e.item, e.type === "item.completed");
        if (e.type === "item.completed" && e.item.type === "agent_message")
          response = e.item.text;
        if (e.type === "turn.completed") {
          const tokens = e.usage.input_tokens + e.usage.output_tokens;
          account(tokens);
          if (messages.updateTokens) messages.updateTokens(tokens);
          else messages.tokens = (messages.tokens ?? 0) + tokens;
        }
      }
      signal.throwIfAborted();
      if (!response) throw Error("Agents returned no checkpoint.");
      return { response, included, unsent: [] };
    } finally {
      messages.send = undefined;
    }
  };
  return { planner, execute };
}
