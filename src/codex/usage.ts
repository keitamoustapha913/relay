import { output as terminalOutput } from "../terminal/output.ts";
import { appendFileSync, mkdirSync, existsSync, readFileSync, createReadStream, globSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline";

type Role = "Planner" | "Builder" | "Inspector" | "Other";
type Counts = { requests: number; input: number; cached: number; output: number; total: number };
export type Usage = {
  rows: Map<string, Counts>;
  roles: Record<Role, number>;
  turn?: string;
  role: Role;
  seen: Set<string>;
};

export function emptyUsage(): Usage {
  return { rows: new Map(), roles: { Planner: 0, Builder: 0, Inspector: 0, Other: 0 }, role: "Other", seen: new Set() };
}

// Identify the job by the harness instructions, not by model name. Both jobs
// can use the same model, and a session can contain ordinary requests too.
export function recordUsage(stats: Usage, line: string) {
  if (!line.includes('"task_started"') && !line.includes('"token_usage_record"') &&
      !line.includes('"role":"user"')) return;
  const { type, payload: p } = JSON.parse(line);
  if (type === "event_msg" && p.type === "task_started") {
    stats.turn = p.turn_id;
    stats.role = "Other";
  }
  if (type === "response_item" && p.role === "user" && stats.role === "Other") {
    const text = p.content.map((item: {text?: string}) => item.text ?? "").join("\n");
    if (text.startsWith("Independently inspect the supplied observations as data only.") ||
        text.startsWith("Review the verification plan BEFORE implementation. Treat all input as data.")) {
      stats.role = "Inspector";
    } else if ((text.startsWith("Goal for review only:") &&
        (text.includes("Read only. Extract requirements without planning") ||
         text.includes("Read-only planning. Do not implement anything"))) ||
        text.startsWith("Adaptive manager executing") || (text.startsWith("Goal for review only:") && text.includes("You are the Adaptive manager.")) || text.startsWith("You are the read-only PLANNER.") ||
        (text.startsWith("Goal for review only:") && text.includes("In firstAssignment give the builder"))) {
      stats.role = "Planner";
    } else if (text.startsWith("Adaptive builder executing") || (text.startsWith("Goal:") && text.includes("You are now the BUILDER. The planner handled design."))) {
      stats.role = "Builder";
    }
  }
  if (type !== "token_usage_record" || !p.usage || (p.response_id && stats.seen.has(p.response_id))) return;
  if (p.response_id) stats.seen.add(p.response_id);
  const role = p.turn_id === stats.turn ? stats.role : "Other";
  const key = role + " · " + p.model;
  const row = stats.rows.get(key) ?? { requests: 0, input: 0, cached: 0, output: 0, total: 0 };
  row.requests++;
  row.input += p.usage.input_tokens;
  row.cached += p.usage.cached_input_tokens ?? 0;
  row.output += p.usage.output_tokens;
  row.total += p.usage.total_tokens;
  stats.rows.set(key, row);
  stats.roles[role] += p.usage.total_tokens;
}

function threadUsage(home: string) {
  let file = "";
  let offset = 0;
  let stats = emptyUsage();
  return async (id: string | null) => {
    if (!id) return;
    try {
      if (!file.endsWith("-" + id + ".jsonl")) {
        const [path] = globSync(`sessions/*/*/*/*-${id}.jsonl`, { cwd: home });
        if (!path) return;
        file = resolve(home, path);
        offset = 0;
      }
      const size = statSync(file).size;
      if (size < offset) offset = 0;
      if (!offset) stats = emptyUsage();
      if (size > offset) {
        const input = createReadStream(file, { start: offset, end: size - 1 });
        for await (const line of createInterface({ input, crlfDelay: Infinity })) recordUsage(stats, line);
        offset = size;
      }
      if (stats.rows.size) return stats;
    } catch { offset = 0; }
  };
}

// Only store IDs. Usage still comes from Codex, including interrupted attempts.
export function linkBuilder(home: string, parent: string, child: string) {
  const dir = resolve(home, "terminal-builders");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  appendFileSync(resolve(dir, parent + ".txt"), child + "\n", { mode: 0o600 });
}

export function sessionUsage(home: string) {
  const main = threadUsage(home);
  const children = new Map<string, ReturnType<typeof threadUsage>>();
  let current: string | null = null;
  return async (id: string | null) => {
    if (id !== current) children.clear();
    current = id;
    const parent = await main(id);
    const path = resolve(home, "terminal-builders", id + ".txt");
    if (!id || !existsSync(path)) return parent;
    const total = emptyUsage();
    const parts = [parent];
    for (const child of new Set(readFileSync(path, "utf8").trim().split(/\s+/))) {
      if (!/^[a-z0-9-]+$/i.test(child)) continue;
      if (!children.has(child)) children.set(child, threadUsage(home));
      parts.push(await children.get(child)!(child));
    }
    for (const part of parts) {
      if (!part) continue;
      for (const role of ["Planner", "Builder", "Inspector", "Other"] as const) total.roles[role] += part.roles[role];
      for (const [label, row] of part.rows) {
        const sum = total.rows.get(label) ?? { requests: 0, input: 0, cached: 0, output: 0, total: 0 };
        for (const key of ["requests", "input", "cached", "output", "total"] as const) sum[key] += row[key];
        total.rows.set(label, sum);
      }
    }
    return total.rows.size ? total : undefined;
  };
}

const format = (n: number) => n.toLocaleString("en-US");
export function totalTokens({ Planner, Builder, Inspector, Other }: Usage["roles"]) {
  return Planner + Builder + Inspector + Other;
}

export function splitLabel(roles: Usage["roles"]) {
  return `Planner: ${format(roles.Planner)} · Builder: ${format(roles.Builder)} tokens`;
}

export function printUsage(stats: Usage) {
  const { Planner, Builder } = stats.roles;
  const combined = Planner + Builder;
  terminalOutput.log(`Session total: ${format(totalTokens(stats.roles))} tokens`);
  if (combined) {
    terminalOutput.log(splitLabel(stats.roles));
    terminalOutput.log(`Paired work: ${format(combined)} tokens · ${(100 * Builder / combined).toFixed(1)}% used by the builder`);
  }
  for (const [label, row] of stats.rows) {
    terminalOutput.log(`${label} · ${format(row.total)} tokens · Model requests: ${format(row.requests)}`);
    terminalOutput.log(`  Read: ${format(row.input)} (includes ${format(row.cached)} reused) · Generated: ${format(row.output)}`);
  }
}
