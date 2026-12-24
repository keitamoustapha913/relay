#!/usr/bin/env node
// Codex SDK 0.180 has no thread option for --no-subagents.
// Preserve the SDK's arguments, stdin, streaming output and cancellation.
process.argv.push("--no-subagents");
await import("@openai/codex/bin/codex.js");
