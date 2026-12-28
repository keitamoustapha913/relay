import { pendingHistory } from "./context.ts";
import { Codex, type Thread, type ThreadOptions } from "@openai/codex-sdk";
import type { Adapter } from "./backend.ts";

export function openThread(
  options: ThreadOptions,
  id?: string | null,
  folder?: string,
) {
  const codex = new Codex({
    config: {
      forced_login_method: "chatgpt",
      sandbox_workspace_write: { writable_roots: folder ? [folder] : [] },
    },
  });
  return id ? codex.resumeThread(id, options) : codex.startThread(options);
}

export function codexAdapter(
  thread: Pick<Thread, "runStreamed">,
  handoff = pendingHistory,
): Adapter {
  return {
    async *run({ prompt, instructions, history }, signal) {
      // Only include Agents exchanges newer than the last native Codex reply.
      const pending = handoff(history);
      if (pending.length)
        prompt =
          "Previous Relay chat for context only. Do not repeat completed actions.\n" +
          JSON.stringify(pending.map(({ who, text }) => ({ who, text }))) +
          "\nCurrent request:\n" +
          prompt;
      const input = [prompt, instructions]
        .filter(Boolean)
        .map((text) => ({ type: "text" as const, text }));
      yield* (await thread.runStreamed(input, { signal })).events;
    },
  };
}
