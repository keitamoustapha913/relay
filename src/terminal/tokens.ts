import type { Usage } from "../codex/usage.ts";

type Context = { used: number; limit: number; input?: number; cached?: number; output?: number };
type TokenInfo = {
  total?: number;
  remaining: string;
  context?: Context;
  usage?: Usage;
  // Agents records totals by model, without the Codex request breakdown.
  agents?: Record<string, number>;
};

const count = (n: number) => n.toLocaleString("en-US");

export function sessionLabel(total?: number) {
  return total === undefined ? "Session usage unavailable" : count(total) + " tokens this session";
}

export function tokenReport({ total, remaining, context, usage, agents }: TokenInfo, details = false) {
  const rows = [...(usage?.rows.entries() ?? [])].sort((a,b) => b[1].total - a[1].total);
  const backend = agents ? "Agents" : "Codex";
  const lines: string[] = [];
  if (details) {
    lines.push("## " + backend + " · Usage by model");
    if (agents) {
      for (const [model, tokens] of Object.entries(agents)) lines.push("- " + model + " · " + count(tokens) + " tokens");
    }
    for (const [label, row] of rows) {
      lines.push("## " + label, count(row.total) + " tokens across " + requests(row.requests),
        "- Input " + count(row.input) + " (includes " + count(row.cached) + " reused)",
        "- Output " + count(row.output));
    }
    if (!rows.length && !Object.keys(agents ?? {}).length) lines.push("No model breakdown recorded yet.");
    return lines.join("\n");
  }

  lines.push("## Current conversation");
  if (agents || remaining === "?") lines.push("Context space is unavailable for this session.");
  else {
    lines.push("**" + remaining + " context left**" + (context
      ? " · Last request used " + count(context.used) + " of " + count(context.limit) + " tokens." : ""));
    lines.push("Context is the space available for one request. Relay can summarize older messages to free up space.");
  }

  const calls = rows.reduce((sum, [, row]) => sum + row.requests, 0);
  lines.push("## " + backend + " · Session total");
  if (total === undefined) lines.push("No usage data available yet.");
  else if (!total) lines.push("No tokens recorded yet.");
  else {
    lines.push("**" + count(total) + " tokens processed**" + (calls ? " across " + requests(calls) : ""));
    lines.push("Each request adds to this total, even when the model reads the same text again.");
    const counts = rows.length ? rows.reduce((sum, [, row]) => ({
      input: sum.input + row.input, cached: sum.cached + row.cached, output: sum.output + row.output,
    }), { input: 0, cached: 0, output: 0 }) : context;
    if (counts?.input !== undefined && counts.output !== undefined) {
      if (counts.cached !== undefined && counts.cached <= counts.input) {
        lines.push("- Uncached input · " + count(counts.input - counts.cached),
          "- Reused input · " + count(counts.cached));
      } else lines.push("- Input · " + count(counts.input));
      lines.push("- Generated output · " + count(counts.output));
    }
  }
  lines.push("\nThis shows session activity. Your account allowance is separate.",
    "\n/tokens details · See model usage and saved history");
  return lines.join("\n");
}

function requests(n: number) {
  return count(n) + (n === 1 ? " model request" : " model requests");
}
