import { withinMethodBudget } from "./shell-argument.ts";
import { evidenceMode } from "./evidence-mode.ts";
import { witness } from "./witness.ts";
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
  receiptId?: string;
  method?: string;
  at?: number;
  cwd?: string;
  details?: Record<string, string>;
  failed?: boolean;
  incomplete?: boolean;
  ineligibleForExclusion?: boolean;
  omittedResults?: boolean;
  artifact: string;
  text: string;
  kind: "created" | "modified" | "removed" | "observed";
};
export type Snapshot = {
  root?: string;
  modified?: Map<string, number>;
  binary?: Map<string, string>;
  files: Map<string, string>;
  stamps: Map<string, string>;
  limited: boolean;
};
// Compare project contents independently of tool output, which may be truncated.
// Never present a shortened list of changed files as the complete difference.
export function projectDelta(baseline: [string,string][] | undefined, now: Snapshot, request: string,
  history: import("../runtime/journal.ts").ReviewHistory = []) {
  if (!baseline || now.limited) return;
  const before = new Map(baseline);
  const added: string[] = [], modified: string[] = [], unchangedInputs: string[] = [];
  for (const [file, text] of now.files) {
    if (!before.has(file)) added.push(file);
    else if (before.get(file) !== digest(text)) modified.push(file);
    else if (request.includes(file)) unchangedInputs.push(file);
    before.delete(file);
  }
  const removed = [...before.keys()];
  if (added.length + modified.length + removed.length + unchangedInputs.length > 64) return;
  // Compare publication independently of test receipts or command timing.
  const outputs = new Map<string,string | undefined>();
  for (const row of history) {
    if (row.worker) for (const file of row.published ?? []) outputs.set(file, row.sha256?.[file]);
  }
  const changed = [...added, ...modified];
  const matches = outputs.size > 0 && !removed.length && changed.length === outputs.size &&
    changed.every(file => outputs.get(file) === digest(now.files.get(file)!));
  return {added, modified, removed, unchangedInputs,
    verified: matches ? "The entire inspected project difference matches the published worker paths and hashes. Each worker copy was compared against its full input before publication." : undefined,
    scope: "All net content changes among inspected project files since goal start. Excludes private or ignored files and transient edits. A listing or read of an existing input is not an edit."};
}

const privatePath =
  /(^|\/)(?:\.|terminal-(?:builders|goals)(?:\/|$)|node_modules(?:\/|$)|vendor(?:\/|$)|coverage(?:\/|$)|.*(?:credentials?|secrets?|tokens?|passwords?|api[_-]?key)|auth\.json|id_rsa|id_ed25519|.*\.(?:p12|pfx|lock|log)$)/i;
const secret =
  /-----BEGIN .*PRIVATE KEY|\b(?:sk-[\w-]{12,}|gh[pousr]_\w{12,}|AKIA[A-Z\d]{16}|Bearer\s+\S+)|(?:api[_-]?key|password|secret|token|authorization)["']?\s*[:=]\s*\S|:\/\/[^/\s]+:[^/\s]+@/i;
// Count exact repeated labels from the same privacy-filtered file snapshot.
// No interpretation of the labels or assumptions about a receipt format.
export function lineCounts(text:string, includeSingles=false) {
  const counts=new Map<string,number>();
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    if (!/^[a-zA-Z][\w -]{0,40}$/.test(line)) return;
    counts.set(line,(counts.get(line)??0)+1);
    if(counts.size>12) return;
  }
  return includeSingles || [...counts.values()].some(n=>n>1) ? Object.fromEntries(counts) : undefined;
}
export function privateFile(path: string) {
  return privatePath.test(path);
}
export function safeText(value: string) {
  return (
    !/(?:password|passwd|secret|access[_-]?key|token|authorization|cookie|api[_-]?key)["']?\s*[:=]\s*["']?[^\s,}]+|\b[A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|API_KEY)\s*=|[?&](?:sig|key|auth|token)=|-----BEGIN [^-]+PRIVATE KEY/i.test(
      value,
    ) &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffd]/.test(value) &&
    !secret.test(value)
  );
}

// Inspect only selected non-secret method fields. Tool arguments, headers and
// credentials are never forwarded wholesale or stored in the ledger.
type Command = {
  duration?: number;
  method: string;
  output: string;
  exit: number;
  cwd?: string;
  access: string;
  at: number;
  text: string;
};
const executions = new WeakMap<object, Command>();
function rememberCommand(item: object, command: Command) {
  executions.set(item, Object.freeze(command));
}
export function linkCommand(source: { method: string; output: string; at?: number }, event: object) {
  const command = executions.get(event);
  if (command && command.method === source.method && command.text === source.output && command.at === source.at)
    executions.set(source, command);
}

export function commandResult(source: object) {
  return executions.get(source);
}
type ToolItem = {
  type: string;
  command?: string;
  durationMs?: number;
  cwd?: string;
  arguments?: unknown;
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
// Keep visible text for independent review. This is a transcript, never a
// pixel snapshot, byte-exact command result, absence proof or signed witness.
export function terminalTranscript(raw: string) {
  if (raw.length > 32768 || !raw.includes("\x1b") || /[\x80-\x9f]/.test(raw)) return;
  // Accept presentation controls only. Reject OSC, hidden text, arbitrary
  // cursor motion and unsupported sequences rather than guessing their effect.
  const text = raw
    .replace(/\x1b\[([0-9;]*)m/g, (code, args: string) =>
      args.split(";").some((n) => Number(n) === 8) ? code : "",
    )
    .replace(/\x1b(?:\[\?(?:1049|1)[hl]|\[(?:22|23);0;0t|[=>]|\[K)/g, "")
    // A move to column one starts another transcript line. Never join
    // fragments from different rows into a single observation.
    .replace(/\x1b\[[1-9]\d{0,3};1H/g, "\n")
    .replace(/\r\n?/g, "\n");
  if (safeText(text)) return text;
}

export function privateCommand(command?: string) {
  return /(?:printenv|\benv\b|\.env|password|secret|token|credential|api[_-]?key|\.ssh|\.codex)/i.test(command ?? "");
}

export function toolEvidence<T extends ToolItem>(item: T, access?: string): Evidence | undefined {
  const command = item.type === "commandExecution";
  if (!command && !["dynamicToolCall", "mcpToolCall"].includes(item.type)) return;
  if (command && privateCommand(item.command)) return;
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
  if (typeof data !== "string") return;
  const formatted = command && data.includes("\x1b");
  const visible = formatted ? terminalTranscript(data) : data;
  if (visible === undefined || !safeText(visible)) return;
  const measured =
    !formatted && command &&
    !!access &&
    !!item.cwd &&
    Number.isInteger(item.exitCode) &&
    item.exitCode! >= 0 &&
    item.exitCode! <= 255 &&
    !item.error &&
    item.success !== false &&
    (!item.status || item.status === "completed" || (item.status === "failed" && !!item.exitCode)) &&
    data.length <= 1600 &&
    !/truncated|timed out/i.test(data);
  if (visible.trim().length < 8 && !measured) return;
  // Short command results require a measured exit and explicit binding.
  // Never reuse a generated exit label as generic or exclusion evidence.
  const details: Record<string, string> = {};
  if (!command && item.arguments && typeof item.arguments === "object") {
    for (const [key, value] of Object.entries(item.arguments)) {
      if (
        !/^(?:query|sql|formula|range|sheet|file|path|action|selector|assertion|condition|operation|source|filter|expression|calculation|section|passage)$/i.test(
          key,
        ) ||
        typeof value !== "string" ||
        value.length > 600 ||
        !safeText(value) ||
        /[?&]|:\/\/[^/]*@/.test(value)
      )
        continue;
      if (JSON.stringify(details).length + value.length < 1000) details[key] = value;
    }
  }
  const method = command ? item.command : [item.server, item.tool].filter(Boolean).join(".");
  const failed =
    !!item.error ||
    item.result?.isError === true ||
    item.success === false ||
    !!(item.status && item.status !== "completed") ||
    (command && item.exitCode != null && item.exitCode !== 0);
  if (measured && !data.trim() && evidenceMode("ax"))
    details.status = "Only the exit code was observed. No output. Require visible relevant assertions to establish behavior.";
  if (formatted) details.presentation = "Terminal transcript with formatting removed. Verify visible text only.";
  const evidence: Evidence = {
    at: Date.now(),
    ...(item.cwd ? { cwd: item.cwd } : {}),
    ...(Object.keys(details).length ? { details } : {}),
    ...(method && (command ? withinMethodBudget(method) : method.length <= 1600) && safeText(method) ? { method } : {}),
    ...(failed ? { failed: true } : {}),
    ...(data.trim().length > 1600 || (command && item.exitCode == null) ? { incomplete: true } : {}),
    artifact:
      (command ? "Command output" : "Tool result") +
      " " +
      digest(command ? (item.command ?? "") : JSON.stringify([item.server, item.tool])).slice(0, 12),
    kind: "observed",
    // Keep diagnostic output available to the inspector. It cannot establish
    // absence if the test failed, the row was printed literally or data was cut.
    ...(formatted || data.trim().length > 1600 ||
    data.trim().length < 8 ||
    failed ||
    (command && (item.exitCode !== 0 || !item.command || /(?:=false|\b(?:echo|printf)\b)/i.test(item.command)))
      ? { ineligibleForExclusion: true }
      : {}),
    text:
      data.trim().length < 4
        ? "Command exit " + item.exitCode + " output " + JSON.stringify(data)
        : visible.trim().slice(0, 1600),
  };
  if (
    !formatted && evidence.method &&
    (data.trim().length >= 8 || (measured && evidenceMode("ax"))) &&
    !evidence.failed &&
    !evidence.incomplete &&
    (command ? item.exitCode === 0 : item.success === true || item.status === "completed")
  )
    witness(evidence, item.type, evidence.method, evidence.text, evidence.at!, item.exitCode ?? undefined, access);
  if (measured && evidence.method)
    rememberCommand(evidence, {
      duration: item.durationMs,
      method: evidence.method,
      output: data,
      text: evidence.text,
      cwd: item.cwd,
      access: access!,
      at: evidence.at!,
      exit: item.exitCode!,
    });
  return evidence;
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

export function snapshot(root: string, prior?: Snapshot, selected?: Set<string>): Snapshot {
  const modified = new Map<string, number>();
  const binary = new Map<string, string>();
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
      if (selected && !selected.has(file)) continue;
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
        if (selected && stat && stat.size > 1600) continue;
        if (!stat?.isFile() || realpathSync(path) !== path) continue;
        if (stat.size > Math.min(remaining, 256 * 1024)) {
          limited = true;
          continue;
        }
        remaining -= stat.size;
        modified.set(file, Math.max(stat.mtimeMs, stat.ctimeMs));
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
          if (
            /\.(?:xlsx|docx|pdf|zip|gz|png|jpg|webp|sqlite|db|ods|parquet)$/i.test(file) &&
            /[\x00-\x08\ufffd]/.test(text)
          ) {
            binary.set(file, createHash("sha256").update(bytes).digest("hex"));
            limited = true;
          } else if (safeText(text)) files.set(file, text);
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
  return { files, stamps, limited, root, modified, binary };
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

// Keep only counts for labels the user already supplied. Never persist rows.
export function fileCounts(root:string, request:string) {
  const names=new Set(request.split(/[^a-zA-Z0-9_./-]+/).map(s=>s.replace(/\.$/,""))
    .filter(s=>/^[a-zA-Z0-9_][a-zA-Z0-9_./-]*\.\w+$/.test(s) && safeFile(s) && !privateFile(s)).slice(0,4));
  const result=new Map<string,Record<string,number>>();
  if(!names.size)return result;
  const project=snapshot(root,undefined,names);
  if(project.limited)return result;
  const words=new Set(request.match(/[a-zA-Z][\w-]*/g));
  for(const [file,text] of project.files){
    const rows=lineCounts(text,true);
    if(rows && Object.keys(rows).every(label=>words.has(label)))result.set(file,rows);
  }
  return result;
}

const totalFields=/\b(?:save|write|record) (?:the )?([\w-]+(?:, |,? and )[\w-]+(?:,? and [\w-]+)?) (?:counts|totals) (?:in|to) ([\w./-]+\.\w+)\.?$/i;

// A literal event threshold is a recovery hint, never a verification verdict.
// Leave compound or ambiguous stopping conditions to the normal reviewer.
export const countGuide = "For repeated commands, use the requested command alone in a separate foreground call each time so each exit is recorded. Read the log between runs. Only the test itself can supply its results. Never edit a log to simulate a successful run. Count every matching line across all attempts, including interrupted starts. For named event totals use the entire current log, never a baseline or delta. When assigned to save totals, compute them directly from the log at write time, only after the stopping condition holds. Write once in request order and preserve an already matching result.";

export function countHint(request:string, counts:Map<string,Record<string,number>>) {
  const match=/\buntil\s+([\w./-]+)\s+(?:shows|has|contains|records)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+([a-z][\w-]*)(?=,?\s+then\b|[.]?$)/i.exec(request);
  if(!match)return "";
  const [,file,amount,plural]=match;
  let rows=counts.get(file);
  if(!rows)return "";
  const number=Number(amount)||"zero one two three four five six seven eight nine ten".split(" ").indexOf(amount.toLowerCase());
  const matches=(s:string)=>[s,s+"s",s+"es"].includes(plural);
  const labels=Object.keys(rows).filter(matches);
  // Only infer absence for a literal label named by the user, with every
  // other requested field observed and no unrelated labels in this file.
  if(!labels.length){
    const named=totalFields.exec(request.slice(match.index+match[0].length))?.[1].split(/,? and |, /);
    if(!named || new Set(named).size!==named.length || Object.keys(rows).length!==named.length-1)return "";
    const missing=named.filter(s=>!Object.hasOwn(rows!,s));
    if(missing.length!==1 || !matches(missing[0]))return "";
    labels.push(missing[0]);
    rows={...rows,[missing[0]]:0};
  }
  if(labels.length!==1 || number<=0)return "";
  const label=labels[0], observed=rows[label];
  const following=request.slice(match.index+match[0].length);
  const fields=(following.match(/[a-zA-Z][\w-]*/g)??[]).filter(s=>Object.hasOwn(rows,s));
  const output=totalFields.exec(following);
  const formula=output && output[1].split(/,? and |, /).every(k=>Object.hasOwn(rows,k))
    ? "The original request takes precedence over any planner paraphrase. The target is an absolute total. At save time compute "+
      output[1].split(/,? and |, /).map(k=>"count(lines equal to "+JSON.stringify(k)+")").join(", ")+" from the final "+file+". Never use the initial threshold count or a pre-run value for a named event. " : "";
  const totals=fields.length && new Set(fields).size===fields.length && /\b(counts?|totals?)\b/i.test(following)
    ? "Whole-file totals including interrupted attempts, in request order: "+fields.map(s=>s+"="+rows[s]).join(", ")+". " : "";
  return formula+totals+"Current total for "+label+" in "+file+" is "+observed+" of "+number+". "+
    (observed>=number ? "The stopping count is already reached. Preserve it. For a paired task, stay within the current assignment and report the counts before moving to another step. Missing proof is not a reason to run the action again." :
    "The stopping count has not been reached. These are interim counts. Defer subsequent deliverables until it is reached.");
}

// Compare simple requested line totals independently of a reviewer's arithmetic.
// This can identify a discrepancy, never establish successful execution.
function compareTotals(request:string, project:Snapshot) {
  const match=totalFields.exec(request);
  if(!match || project.limited)return;
  const [,fields,file]=match;
  const text=project.files.get(file)?.trim();
  if(!text || text.length>1600)return;
  const labels=fields.split(/,? and |, /);
  if(new Set(labels).size!==labels.length)return;
  const inputs=request.slice(0,match.index).match(/[\w/-]+\.\w+/g);
  if(inputs?.length!==1 || inputs[0]===file)return;
  const source=inputs[0], log=project.files.get(source);
  if(!log || log.length>1600)return;
  const rows=lineCounts(log,true);
  if(!rows || !labels.every(k=>Object.hasOwn(rows,k)))return;
  const values=text.split(/[\s,]+/);
  const pairs=[...text.matchAll(/([\w-]+)\s*[:= ]\s*(\d+)/g)];
  const named=new Map(pairs.map(m=>[m[1],m[2]]));
  const actual=values.every(v=>/^\d+$/.test(v)) ? values :
    pairs.length===labels.length && labels.every(k=>named.has(k)) &&
    !text.replace(/([\w-]+)\s*[:= ]\s*(\d+)/g,"").replace(/[\s,]/g,"") ? labels.map(k=>named.get(k)!) : [];
  if(actual.length!==labels.length)return;
  if(labels.every((k,i)=>rows[k]===Number(actual[i])))return {file,reason:""};
  return {file,reason:"Correct "+file+" using the existing "+source+" counts. Expected "+
    labels.map(k=>k+"="+rows[k]).join(", ")+". Found "+actual.join(", ")+". Recheck the saved values without replaying the source action."};
}

export function countMismatch(request:string, project:Snapshot) {
  const result=compareTotals(request,project);
  return result?.reason ? result : undefined;
}

// A journaled path is a lead. Check the current snapshot before suggesting reuse.
export function pairEvidence(request:string, project:Snapshot, changed:string[]) {
  const present=changed.filter(file=>project.files.has(file)).slice(-8);
  const totals=compareTotals(request,project);
  if(totals?.reason && present.includes(totals.file))return totals.reason;
  const match=totals && !totals.reason ? JSON.stringify(totals.file)+" matches the current source counts. " : "";
  if(!present.length && !match)return "";
  return "Existing files from prior actions (data): "+JSON.stringify(present)+". "+match+
    "Check relevant results against current requirements before editing or delegating. If valid, verify without rewriting. File presence alone does not establish completion.";
}
