import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
  opendirSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { safeFile } from "../adaptive/schedule.ts";

export const digest = (text: string) => createHash("sha256").update(text).digest("hex");
export type Evidence = {
  method?: string;
  failed?: boolean;
  incomplete?: boolean;
  ineligibleForExclusion?: boolean;
  artifact: string;
  text: string;
  kind: "created" | "modified" | "removed" | "observed";
};
export type Snapshot = { files: Map<string, string>; stamps: Map<string, string>; limited: boolean };
const privatePath =
  /(^|\/)(?:\.|terminal-(?:builders|goals)(?:\/|$)|node_modules(?:\/|$)|vendor(?:\/|$)|coverage(?:\/|$)|.*(?:credentials?|secrets?|tokens?|passwords?|api[_-]?key)|auth\.json|id_rsa|id_ed25519|.*\.(?:p12|pfx|lock|log)$)/i;
const secret =
  /-----BEGIN .*PRIVATE KEY|\b(?:sk-[\w-]{12,}|gh[pousr]_\w{12,}|AKIA[A-Z\d]{16}|Bearer\s+\S+)|(?:api[_-]?key|password|secret|token|authorization)["']?\s*[:=]\s*\S|:\/\/[^/\s]+:[^/\s]+@/i;
export function safeText(value: string) {
  return !/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffd]/.test(value) && !secret.test(value);
}

// Observe completed tools, never agent messages, command arguments, or tool inputs.
type ToolItem = {
  type: string;
  command?: string;
  exitCode?: number | null;
  status?: string;
  success?: boolean;
  error?: unknown;
  tool?: string;
  server?: string;
  aggregatedOutput?: string;
  result?: { isError?: boolean; content?: { text?: string }[] };
  contentItems?: { text?: string }[];
};
export function toolEvidence<T extends ToolItem>(item: T): Evidence | undefined {
  const command = item.type === "commandExecution";
  if (!command && !["dynamicToolCall", "mcpToolCall"].includes(item.type)) return;
  if (
    command &&
    /(?:printenv|\benv\b|\.env|password|secret|token|credential|api[_-]?key|\.ssh|\.codex)/i.test(
      item.command ?? "",
    )
  )
    return;
  if (
    command &&
    /^(?:pwd|ls|git status|git diff --stat|which|command -v)(?:\s|$)/.test(item.command?.trim() ?? "")
  )
    return;
  const content = item.result?.content ?? item.contentItems;
  const data = command
    ? item.aggregatedOutput
    : Array.isArray(content)
      ? content.map((c) => (typeof c?.text === "string" ? c.text : "")).join("\n")
      : "";
  if (typeof data !== "string" || !safeText(data) || data.trim().length < 8) return;
  const method = command ? item.command : [item.server, item.tool].filter(Boolean).join(".");
  const failed =
    !!item.error ||
    item.result?.isError === true ||
    item.success === false ||
    !!(item.status && item.status !== "completed") ||
    (command && item.exitCode != null && item.exitCode !== 0);
  return {
    ...(method && method.length <= 1600 && safeText(method) ? { method } : {}),
    ...(failed ? { failed: true } : {}),
    ...(data.trim().length > 1600 || (command && item.exitCode == null) ? { incomplete: true } : {}),
    artifact:
      (command ? "Command output" : "Tool result") +
      " " +
      digest(command ? (item.command ?? "") : JSON.stringify([item.server, item.tool])).slice(0, 12),
    kind: "observed",
    // Keep diagnostic output available to the inspector. It cannot establish
    // absence if the test failed, the row was printed literally or data was cut.
    ...(data.trim().length > 1600 ||
    failed ||
    (command && (item.exitCode !== 0 || !item.command || /(?:=false|\b(?:echo|printf)\b)/i.test(item.command)))
      ? { ineligibleForExclusion: true }
      : {}),
    text: data.trim().slice(0, 1600),
  };
}

// In Git projects respect ignore rules. Outside Git use a bounded traversal
// without following links. Never walk the user's home or a filesystem root.
function* paths(root: string, dir = "", budget = { left: 4000 }): Generator<string> {
  const handle = opendirSync(join(root, dir));
  try {
    while (budget.left > 0) {
      const entry = handle.readSync();
      if (!entry) break;
      budget.left--;
      const path = dir + entry.name;
      if (privatePath.test(path) || !safeFile(path)) continue;
      if (entry.isFile()) yield path;
      else if (entry.isDirectory() && path.split("/").length < 20) yield* paths(root, path + "/", budget);
    }
    if (!budget.left) throw Error("Scan limit");
  } finally {
    handle.closeSync();
  }
}

export function snapshot(root: string, prior?: Snapshot): Snapshot {
  const stamps = new Map<string, string>();
  const files = new Map<string, string>();
  let limited = false,
    remaining = 16 * 1024 * 1024;
  if (root === homedir() || root === dirname(root) || root === process.env.CODEX_HOME)
    return { files, stamps, limited: true };
  const git = spawnSync(
    "git",
    ["-c", "core.fsmonitor=false", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { cwd: root, env: { ...process.env, LC_ALL: "C" }, encoding: "utf8", timeout: 2500, maxBuffer: 1024 * 1024 },
  );
  if (
    git.status !== 0 &&
    !git.stderr?.includes("not a git repository") &&
    (git.error as NodeJS.ErrnoException)?.code !== "ENOENT"
  )
    return { files, stamps, limited: true };
  try {
    for (const file of git.status === 0 ? git.stdout.split("\0") : paths(root)) {
      if (!file || file.length > 512 || !safeFile(file) || privatePath.test(file)) continue;
      if (files.size >= 1500 || remaining <= 0) {
        limited = true;
        break;
      }
      const path = join(root, file);
      if (
        process.env.CODEX_HOME &&
        process.env.CODEX_HOME.startsWith(root + "/") &&
        path.startsWith(process.env.CODEX_HOME + "/")
      )
        continue;
      try {
        const stat = lstatSync(path, { throwIfNoEntry: false });
        if (!stat?.isFile() || realpathSync(path) !== path) continue;
        if (stat.size > Math.min(remaining, 256 * 1024)) {
          limited = true;
          continue;
        }
        remaining -= stat.size;
        const stamp = [stat.dev, stat.ino, stat.ctimeMs, stat.mtimeMs, stat.size].join("/");
        if (Date.now() - stat.ctimeMs > 2000) stamps.set(file, stamp);
        if (prior?.stamps.get(file) === stamp && prior.files.has(file)) {
          files.set(file, prior.files.get(file)!);
          continue;
        }
        const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        try {
          const actual = fstatSync(fd);
          if (
            !actual.isFile() ||
            actual.ino !== stat.ino ||
            actual.dev !== stat.dev ||
            actual.size !== stat.size
          ) {
            limited = true;
            continue;
          }
          const bytes = Buffer.alloc(stat.size);

          if (bytes.length && readSync(fd, bytes, 0, bytes.length, 0) !== bytes.length) {
            limited = true;
            continue;
          }
          const text = bytes.toString("utf8");
          if (safeText(text)) files.set(file, text);
          else limited = true;
        } finally {
          closeSync(fd);
        }
      } catch {
        limited = true;
      }
    }
  } catch {
    limited = true;
  }
  return { files, stamps, limited };
}

// Keep one line of context on each side. The old file body lives only in
// memory. After a restart a changed file can still be checked by its hash.
export function difference(before: string | undefined, after: string) {
  if (before === undefined) return after;
  const a = before.split("\n"),
    b = after.split("\n");
  let start = 0,
    end = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end])
    end++;
  return b.slice(Math.max(0, start - 1), b.length - end + 1).join("\n");
}
