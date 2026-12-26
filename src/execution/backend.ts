import type { ThreadEvent, ThreadOptions } from "@openai/codex-sdk";
import type { Message } from "../sharing/conversation.ts";

export type Backend = "codex" | "agents";
export const labels = {codex:"Codex · ChatGPT", agents:"Agents · OpenAI API · Pay-per-use"};
export type Request = {
  guard?:import("../runtime/guard.ts").Protection;
  countRequest?:string;
  prompt: string;
  instructions: string;
  history: Message[];
  sandbox: ThreadOptions["sandboxMode"];
  folder?: string;
  cwd?:string;
  model?:string;
  effort?:ThreadOptions["modelReasoningEffort"];
  schema?:unknown;
  images?:string[];
  compact?:boolean;
  inspection?:boolean;
};
export interface Adapter {
  run(request: Request, signal: AbortSignal): AsyncIterable<ThreadEvent>;
}

export function selectBackend(choice:string, key?:string): Backend {
  if (choice !== "codex" && choice !== "agents") throw new Error("Use /backend codex or /backend agents.");
  if (choice === "agents" && !key?.trim()) throw new Error("Agents SDK requires OPENAI_API_KEY. Backend unchanged.");
  return choice;
}
