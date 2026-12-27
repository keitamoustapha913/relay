import { Codex, type CodexOptions, type ThreadOptions } from "@openai/codex-sdk";
import { fileURLToPath } from "node:url";

// Restricted clients for independent reviews only. Never change global settings.
export function inspectorOptions(): CodexOptions {
  return {
    codexPathOverride: fileURLToPath(new URL("../../scripts/inspect-codex.mjs", import.meta.url)),
    config: {
      model_instructions_file: fileURLToPath(new URL("./inspector.md", import.meta.url)),
      sandbox_workspace_write: { writable_roots: [] },
      skills: { include_instructions: false },
      features: {
        multi_agent: false,
        multi_agent_v2: false,
        shell_tool: false,
        apps: false,
        browser_use: false,
        browser_use_external: false,
        computer_use: false,
        plugins: false,
      },
    },
  };
}

export function openInspector(options: ThreadOptions) {
  return new Codex(inspectorOptions()).startThread(options);
}

// Keep the planner's authentication and model. This fresh thread only
// extracts obligations from a complete, already supplied set of originals.
export function openSourceReader(options: ThreadOptions) {
  const client = inspectorOptions();
  return new Codex({
    ...client,
    config: {
      ...client.config,
      forced_login_method: "chatgpt",
      model_instructions_file: fileURLToPath(new URL("./source-reader.md", import.meta.url)),
    },
  }).startThread(options);
}
