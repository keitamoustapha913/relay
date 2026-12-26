import { lstatSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { commandResult, digest, type Evidence, type Snapshot } from "./evidence.ts";

// Recognize a single shell-wrapped command as data. Never evaluate shell text.
export function commandText(raw: string) {
  const match = /^\/(?:usr\/)?bin\/(?:ba)?sh -l?c '(.*)'$/s.exec(raw);
  if (!match) {
    // Codex uses double quotes when the command itself contains single quotes.
    // Accept one literal argument only. Reject expansions and trailing shell syntax.
    const literal = /^\/(?:usr\/)?bin\/(?:ba)?sh -l?c "((?:[^"\\$`]|\\["\\$`])*)"$/.exec(raw);
    return literal ? literal[1].replace(/\\(["\\$`])/g, "$1") : raw;
  }
  return match[1].replaceAll(`'"'"'`, "'").replaceAll("'\\''", "'");
}
const direct = /^(?:cat|wc -[cl]+|stat -c %[as]) (?:-- )?[\w][\w./-]*$/;

// Repeated identical reads are one receipt, never independent methods. Keep
// the most recent event so an edit after the first read is still checked.
export function identicalReads(hits: Evidence[]) {
  if (!hits.length) return false;
  const last = commandResult(hits.at(-1)!);
  if (!last || !last.cwd || !direct.test(commandText(last.method))) return false;
  return hits.every((h) => {
    const run = commandResult(h);
    return (
      run &&
      !h.failed &&
      !h.incomplete &&
      !h.omittedResults &&
      run.exit === 0 &&
      run.cwd === last.cwd &&
      run.access === last.access &&
      run.method === last.method &&
      run.output === last.output &&
      run.text === h.text &&
      run.at === h.at &&
      run.method === h.method
    );
  });
}

// Check metadata directly. Only completeChanges can reconcile creation messages after all checks pass.
// An informational message can be accounted for, never used as proof.
export function routine(tool: Evidence, path: string, before: Snapshot | undefined, now: Snapshot) {
  const run = commandResult(tool);
  if (
    !run ||
    !now.root ||
    run.cwd !== now.root ||
    tool.incomplete ||
    now.limited ||
    tool.omittedResults ||
    tool.method !== run.method ||
    tool.at !== run.at ||
    tool.text !== run.text ||
    !["workspace-write", "read-only", "danger-full-access"].includes(run.access) ||
    !/^[\w][\w./-]*$/.test(path) ||
    path.split("/").some((part) => !part || part.startsWith("."))
  )
    return false;
  const text = now.files.get(path);
  if (text === undefined) return false;
  const cmd = commandText(run.method);
  const bytes = Buffer.byteLength(text);
  const lines = text.split("\n").length - 1; // wc counts LF bytes, including the final one.
  const out = run.output.replace(/\r?\n$/, "");
  const created = before && !before.limited && !before.files.has(path);
  // A prior ENOENT is consistent with creating a new file. Never count
  // a failed command as a passing verification or as evidence of absence.
  if (run.exit !== 0 || tool.failed)
    return (
      !!created &&
      run.exit === 2 &&
      !!tool.failed &&
      run.at <= (now.modified?.get(path) ?? 0) + 1 &&
      ["ls -ld " + path, "ls -l " + path].includes(cmd) &&
      out === "ls: cannot access '" + path + "': No such file or directory"
    );
  if (
    created &&
    out.startsWith(path) &&
    /^(?: is (?:missing|absent)| does not exist| not found)[.!]?$/.test(out.slice(path.length)) &&
    run.at <= (now.modified?.get(path) ?? 0) + 1 &&
    [
      `if test -e ${path} || test -L ${path}; then ls -ld ${path}; else echo '${out}'; fi`,
      `test -e ${path} || echo '${out}'`,
    ].includes(cmd)
  )
    return true;
  if ((now.modified?.get(path) ?? Infinity) > run.at + 1) return false;
  if (cmd === "cat " + path || cmd === "cat -- " + path) return run.output === text;
  if (cmd === "pwd") return out === now.root;
  // Allow a tightly scoped, non-overwriting write followed by a
  // diagnostic. Validate the literal against the complete observed bytes.
  let diagnostic = cmd;
  if (created && before && !before.limited && /^[\w .,-]+\n$/.test(text)) {
    const guard = `if [ ! -e ${path} ] && [ ! -L ${path} ]; then `;
    const otherwise = "; else echo 'Already exists'; fi";
    const write = `set -C; printf '${text.slice(0, -1)}\\n' > ${path} && `;
    if (diagnostic.startsWith(guard) && diagnostic.endsWith(otherwise))
      diagnostic = diagnostic.slice(guard.length, -otherwise.length);
    if (diagnostic.startsWith(write)) {
      diagnostic = diagnostic.slice(write.length);
      if (diagnostic === `test -s ${path} && echo 'Saved ${path}'`) return out === "Saved " + path;
    }
  }
  if (cmd === "sha256sum " + path) return out === digest(text) + "  " + path;
  const wc = /^wc -(c|l|cl|lc) (?:-- )?(\S+)$/.exec(cmd);
  if (wc && wc[2] === path) {
    const fields = [...(wc[1].includes("l") ? [lines] : []), ...(wc[1].includes("c") ? [bytes] : []), path];
    return (
      out
        .trim()
        .split(/[ \t]+/)
        .join(" ") === fields.join(" ")
    );
  }
  const format = /^stat -c (?:'([%a-zA-Z :,-]+)'|(%[a-zA-Z])) (?:-- )?(\S+)$/.exec(diagnostic);
  if (format && format[3] === path) {
    try {
      const file = join(now.root, path),
        stat = lstatSync(file);
      if (
        !stat.isFile() ||
        realpathSync(file) !== file ||
        Math.max(stat.mtimeMs, stat.ctimeMs) !== now.modified?.get(path)
      )
        return false;
      const fields: Record<string, string> = {
        n: path,
        s: String(bytes),
        a: (stat.mode & 0o7777).toString(8),
        F: bytes ? "regular file" : "regular empty file",
        Y: String(Math.floor(stat.mtimeMs / 1000)),
        u: String(stat.uid),
        g: String(stat.gid),
      };
      const template = format[1] ?? format[2];
      if (!/^(?:%[nsaFYug]|[ :,\-]|bytes)+$/.test(template) || !template.includes("%")) return false;
      return out === template.replace(/%(.)/g, (_, key) => fields[key]);
    } catch {
      return false;
    }
  }
  return false;
}

// These commands describe only file metadata. Omit a diagnostic from
// discovery only when its full answer follows from the actual snapshot.
// Never remove file changes, command/API payloads or verification receipts.
export function metadataOnly(tool: Evidence, now: Snapshot) {
  const run = commandResult(tool);
  if (!run || now.limited) return false;
  const path = /^(?:wc -(?:c|l|cl|lc)|sha256sum|stat -c (?:%[a-zA-Z]|'[a-zA-Z% :,\-]+')) (?:-- )?(\S+)$/.exec(
    commandText(run.method),
  )?.[1];
  return !!path && routine(tool, path, undefined, now);
}

// A hint only. No command gets intercepted and no result is manufactured.
// Do not carry hints across turns, edits, changed output or user corrections.
export function repeatGuard() {
  const reads = new Map<string, string>();
  let warned = false;
  return (item: { type: string }, evidence?: Evidence) => {
    if (item.type === "agentMessage" || item.type === "reasoning") return;
    const run = evidence && commandResult(evidence);
    if (!run || !run.cwd || evidence?.incomplete || (!run.exit && !direct.test(commandText(run.method)))) {
      reads.clear();
      return;
    }
    const key = digest(JSON.stringify([run.cwd, run.access, run.method]));
    const value = digest(JSON.stringify([run.exit, run.output]));
    const repeated = reads.get(key) === value;
    if (run.exit || reads.size >= 32 || (reads.has(key) && !repeated)) reads.clear();
    reads.set(key, value);
    if (!repeated || warned) return;
    warned = true;
    return run.exit
      ? "The same command failed twice with the same result. Diagnose the cause or use another permitted method. Retry only after a change, a transient failure or a required repeat. Keep unresolved checks open."
      : "The same read returned identical evidence twice. Reuse the latest result for compatible checks unless something changed or a distinct observation is required. Continue with the remaining work.";
  };
}
