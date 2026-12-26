// A narrow diagnostic for native planning calls. Never evaluate recorded tool
// input or include file names, commands, outputs or user content in reports.
const file = String.raw`/[a-zA-Z0-9._/-]+/terminal-goals/specifications/[0-9a-f-]{36}/F[0-9]+(?:\.[a-zA-Z0-9_-]+)?`;
const mention = new RegExp(file);
const single = new RegExp(
  String.raw`^text\(\(?await tools\.exec_command\(\{\s*cmd\s*:\s*(['"\x60])cat (?:-- )?(` +
    file +
    String.raw`)\1\s*\}\)\)?(?:\.output)?\);?$`,
);

export function scopedWorker(meta: {
  thread_source?: string;
  dynamic_tools?: { name: string }[];
}) {
  return (
    meta.thread_source === "terminal_builder" &&
    meta.dynamic_tools?.length === 1 &&
    meta.dynamic_tools[0].name === "relay_edit_file"
  );
}

export function planningReads(sessions: string[]) {
  let requests = 0,
    tokens = 0,
    mentions = 0,
    only = 0,
    repeated = 0,
    onlyTokens = 0,
    onlyFresh = 0,
    onlyOutput = 0;
  const files = new Set<string>();
  for (const session of sessions) {
    let active = false;
    let scoped = false;
    let tools: string[] = [];
    for (const line of session.trimEnd().split("\n")) {
      const { type, payload: p } = JSON.parse(line);
      if (type === "session_meta") scoped = scopedWorker(p);
      if (type === "turn_context") {
        active =
          !scoped &&
          p.sandbox_policy?.type === "read-only" &&
          p.model !== "gpt-6-luna";
        tools = [];
      }
      if (!active) continue;
      if (
        type === "response_item" &&
        /^(custom_tool_call|function_call|web_search_call|local_shell_call)$/.test(
          p.type,
        )
      ) {
        tools.push(
          p.name === "exec" && typeof p.input === "string"
            ? p.input.trim()
            : "",
        );
      }
      if (type !== "token_usage_record") continue;
      requests++;
      tokens += p.usage.total_tokens;
      if (tools.some((input) => mention.test(input))) mentions++;
      const match = tools.length === 1 && single.exec(tools[0]);
      if (match) {
        only++;
        if (files.has(match[2])) repeated++;
        files.add(match[2]);
        onlyTokens += p.usage.total_tokens;
        onlyFresh += p.usage.input_tokens - p.usage.cached_input_tokens;
        onlyOutput += p.usage.output_tokens;
      }
      tools = [];
    }
  }
  return {
    requests,
    tokens,
    mentions,
    only,
    repeated,
    onlyTokens,
    onlyFresh,
    onlyOutput,
  };
}
