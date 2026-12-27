import { constantModules } from "./module-paths.ts";
// Look up references only in the permitted project snapshot. Never run a
// command, import the verifier, expand shell variables or open suggested paths.
import { lstatSync, realpathSync } from "node:fs";
import { dirname, join, relative, isAbsolute, normalize } from "node:path";
import { commandResult, digest, safeText, type Snapshot } from "./evidence.ts";
import { traceArgument } from "./shell-argument.ts";
import { safeFile } from "../adaptive/schedule.ts";

export type Reading = {
  method: string;
  output: string;
  at?: number;
  cwd?: string;
  details?: Record<string, string>;
};
type Part = { path: string; excerpt: string; partial?: boolean };
export type Trace = {
  plainRead?: boolean;
  files: Part[];
  inputs: [string, string][];
  gaps: string[];
  independent: string[];
  conflict?: string;
};
const code = /\.(?:[cm]?[jt]sx?|py|rb|sh|bash|pl|php|ps1|sql|r|lua|go|rs|java|ts|swift)$/i;
const interpreter =
  /^(?:node(?:js)?|tsx|deno|bun|python(?:\d+(?:\.\d+)?)?|ruby|perl|php|bash|sh|zsh|pwsh|Rscript|lua)$/i;
const literalFile = /^[\w .@/+-]+\.[a-z][\w-]{0,12}$/i;
const words = (s: string) =>
  Array.from(s.matchAll(/"([^"\n]*)"|'([^'\n]*)'|([^\s"']+)/g), (m) => m[1] ?? m[2] ?? m[3]);
function shell(command: string) {
  const wrapped = command.match(/^(?:\S*\/)?(?:bash|sh|zsh)\s+-[lc]+\s+(['"])([\s\S]*)\1$/);
  return wrapped ? wrapped[2].replaceAll("'\\''", "'") : command;
}

// Keep filters, branches, assertions, calculations and their immediate context.
// Explicitly mark omissions; a fragment cannot establish complete coverage.
function excerpt(text: string, focus: string, budget: number) {
  if (text.length <= budget) return text;
  const terms = new Set(
    focus
      .toLowerCase()
      .match(/[\p{L}\p{N}_-]{4,}/gu)
      ?.slice(0, 32),
  );
  const lines = text.split("\n"),
    picked = new Set([0, lines.length - 1]);
  const important =
    /\b(?:where|having|select|join|exclude|filter|limit|assert|expect|except|catch|throw|return|exit|if|else|override|include|source|import|require|skip|test|match|range|click|fill|goto)\b|[=<>]/i;
  for (let i = 0; i < lines.length && picked.size < 80; i++) {
    const line = lines[i];
    if (
      important.test(line) ||
      line
        .toLowerCase()
        .match(/[\p{L}\p{N}_-]{4,}/gu)
        ?.some((w) => terms.has(w))
    ) {
      for (const n of [i - 1, i, i + 1]) if (n >= 0 && n < lines.length) picked.add(n);
    }
  }
  return [...picked]
    .sort((a, b) => a - b)
    .map((i) => String(i + 1) + " " + lines[i].slice(0, 320))
    .join("\n")
    .slice(0, budget);
}

// Independent, exact check for simple spreadsheet totals in text exports.
// Deliberately decline ambiguous CSV, functions, non-numeric cells and rounding.
function totals(text: string, path: string) {
  if (!/\.(csv|tsv)$/i.test(path) || text.includes('"')) return [];
  const rows = text.split(/\r?\n/).map((line) => line.split(/\.csv$/i.test(path) ? "," : "\t"));
  const result: string[] = [];
  for (const [i, row] of rows.entries())
    for (const [j, cell] of row.entries()) {
      const m = cell.trim().match(/^=SUM\(\$?([A-Z])\$?(\d+):\$?\1\$?(\d+)\)$/i);
      if (!m || j > 25) continue;
      const col = m[1].toUpperCase().charCodeAt(0) - 65,
        first = Number(m[2]),
        last = Number(m[3]);
      if (first < 1 || first > last || last > rows.length || last - first > 1000) continue;
      const values = rows.slice(first - 1, last).map((r) => r[col]?.trim());
      if (!values.every((v) => v && /^-?\d{1,20}(?:\.\d{1,10})?$/.test(v))) continue;
      const scale = Math.max(...values.map((v) => v.split(".")[1]?.length ?? 0));
      const sum = values.reduce((n, value) => {
        const [whole, fraction = ""] = value.split(".");
        return n + BigInt(whole + fraction.padEnd(scale, "0"));
      }, 0n);
      const number = String(sum < 0n ? -sum : sum).padStart(scale + 1, "0");
      result.push(
        path +
          " " +
          String.fromCharCode(65 + j) +
          (i + 1) +
          " " +
          cell +
          " recalculated " +
          (sum < 0n ? "-" : "") +
          (scale ? number.slice(0, -scale) + "." + number.slice(-scale) : number),
      );
      if (result.length >= 4) return result;
    }
  return result;
}

export function traceMethod(project: Snapshot, reading: Reading, artifact = "", focus = ""): Trace {
  const trace: Trace = { files: [], inputs: [], gaps: [], independent: [] };
  const command = shell(reading.method);
  const queue: string[] = [],
    seen = new Set<string>(),
    scripts = new Map<string, Record<string, string>>();
  const gap = (s: string) => {
    if (!trace.gaps.includes(s)) trace.gaps.push(s);
  };
  let base = ".",
    budget = 4200;
  function local(path: string, dir = base) {
    const key = isAbsolute(path) ? relative(project.root ?? process.cwd(), path) : normalize(join(dir, path));
    return safeFile(key) && (project.files.has(key) || project.binary?.has(key)) ? key : undefined;
  }
  if (reading.cwd) {
    const dir = isAbsolute(reading.cwd) ? relative(project.root ?? process.cwd(), reading.cwd) : reading.cwd;
    if (dir && dir !== "." && !safeFile(dir)) gap("Working directory outside the reviewed project");
    else base = dir || ".";
  }
  function add(path: string, required = false, dir = base, extensions = [""]) {
    const key = extensions.map((ext) => local(path + ext, dir)).find(Boolean);
    if (!key) {
      if (required) gap("A referenced method or input is unavailable or private");
      return;
    }
    if (!seen.has(key)) {
      seen.add(key);
      if (queue.length >= 8) gap("Dependency limit reached");
      else queue.push(key);
    }
    return key;
  }
  function commands(line: string, depth = 0) {
    if (depth > 2) {
      gap("Nested commands require a direct check");
      return;
    }
    // A single literal program argument is not a chain of shell commands.
    // Keep the entire method for semantic review. Decline shell interpreters,
    // substitution, appended commands and ambiguous quoting.
    // Codex may render a single literal argument in double quotes, with
    // escaped inner quotes. Only decode literal segments accepted by the tracing
    // parser. Do not treat arbitrary double-quoted shell input as literal.
    const decoded = /^\/(?:usr\/)?bin\/(?:ba)?sh -l?c "/.test(reading.method)
      ? traceArgument(reading.method) : reading.method;
    const literalShell = decoded !== reading.method || reading.method === command ||
      /^(?:\S*\/)?(?:bash|sh|zsh)\s+-[lc]+\s+'(?:[^']|'\\'')*'$/.test(reading.method);
    const literal = decoded !== reading.method ? decoded : line;
    // Trace an inline interpreter inside a literal timeout invocation without
    // removing its options from the authenticated method seen by the reviewer.
    const program = process.env.RELAY_RENDERED_METHOD === "1" && literal.length <= 1600
      ? literal.replace(/^timeout[ \t]+(?:(?:--foreground|--signal=[A-Za-z0-9]+|-s[ \t]+[A-Za-z0-9]+)[ \t]+)*\d+(?:\.\d+)?[smhd]?[ \t]+/, "")
      : literal;
    const traced = process.env.RELAY_RENDERED_METHOD === "1"
      ? program.replace(/^(python(?:\d+(?:\.\d+)?)?)[ \t]+-[Bu]+[ \t]+-c[ \t]+/, "$1 -c ")
      : program;
    const inline = literalShell && depth===0 && program.length <= 1600 && traced.match(
      /^(?:node(?:js)?[ \t]+(?:-e|-p|--eval)|python(?:\d+(?:\.\d+)?)?[ \t]+-c|(?:ruby|perl)[ \t]+-e)[ \t]+(?:'((?:[^']|'\\''|'"'"')+)'|"((?:[^"\\$`]|\\["\\nrt()])+)")[ \t]*$/,
    );
    if (inline) {
      // Decode only the two literal apostrophe spellings within one
      // single-quoted argument. Never evaluate shell expansions.
      const body=inline[1]?.replace(/'\\''|'"'"'/g,"'") ?? inline[2].replace(/\\(["\\])/g,"$1");
      for (const match of body.matchAll(/(["'])([\w./ -]+\.[\w-]{1,10})\1/g)) {
        // A literal printed directly alongside a value is a label, not a read.
        // Keep any matching snapshot file and the complete command for review.
        const prefix = body.slice(0, match.index);
        const label = /^node(?:js)?\s/.test(program) && match[2].includes(" ") &&
          /(?:^|;)\s*console\.log\(\s*(?:(?:[\w.]+|'[^'\n]*'|"[^"\n]*")\s*[+,]\s*)*$/.test(prefix) &&
          /^\s*,/.test(body.slice(match.index + match[0].length));
        add(match[2], !label && code.test(match[2]));
      }
      for(const match of body.matchAll(/\b(?:require(?:\.resolve)?|import)\(\s*(["'])(\.[^"'\n]+)\1/g))
        add(match[2],true,base,["",".js",".cjs",".mjs",".json","/index.js"]);
      if (/\b(?:require(?:\.resolve)?|import)\(\s*[^"'\s]/.test(body)) {
        const resolved = /^node(?:js)?\s/.test(program) && constantModules(body);
        if (resolved) for (const path of resolved) add(path,true,base);
        else gap("Dynamic dependency not resolved");
      }
      if (/\b(?:exec|execSync|spawn|spawnSync|system|subprocess|eval)\b/.test(body))
        gap("Nested commands require a direct check");
      return;
    }
    if (depth===0 && reading.method.length > 1600)
      gap("A longer rendered method needs a traceable literal program");
    const segments = line.split(/\s*(?:&&|;|\|\|?|\n)\s*/);
    if (segments.length > 16) gap("Long command chain needs a focused check");
    for (const segment of segments.slice(0, 16)) {
      const args = words(segment);
      while (args[0]?.includes("=")) args.shift();
      if (!args.length) continue;
      const name = args[0].split("/").at(-1)!;
      if (name === "cd" && args[1]) {
        base = isAbsolute(args[1]) ? relative(project.root ?? process.cwd(), args[1]) : join(base, args[1]);
        if (base && base !== "." && !safeFile(base)) gap("Working directory outside the reviewed project");
        continue;
      }
      if (["npm", "pnpm", "yarn"].includes(name) && args[1]) {
        const task = args[1] === "run" ? args[2] : args[1];
        const pkg = add("package.json", true);
        if (pkg)
          try {
            const entries = JSON.parse(project.files.get(pkg)!).scripts;
            if (typeof entries?.[task] !== "string") gap("Unresolved package command");
            else {
              const used = scripts.get(pkg) ?? {};
              scripts.set(pkg, used);
              for (const key of ["pre" + task, task, "post" + task])
                if (typeof entries[key] === "string") {
                  used[key] = entries[key];
                  commands(entries[key], depth + 1);
                }
            }
          } catch {
            gap("Unreadable package command");
          }
      }
      if (/^python/.test(name) && args[1] === "-m" && args[2]) {
        add(args[2].replaceAll(".", "/"), false, base, [".py", "/__main__.py"]);
      }
      if (
        interpreter.test(name) &&
        args[1] &&
        !args.some((a) => ["-c", "-e", "--eval", "-p", "-m", "-"].includes(a))
      ) {
        const script = args.slice(1).find((a) => !a.startsWith("-") && a !== "run");
        if (script) add(script, true);
      } else if (args[0].startsWith("./") || code.test(args[0])) add(args[0], true);
      for (const arg of args.slice(1)) {
        if (literalFile.test(arg)) add(arg, code.test(arg));
      }
    }
  }
  commands(command);
  const reads = command
    .split(/\s*(?:&&|;|\n)\s*/)
    .filter(Boolean)
    .map(words);
  const allCat = reads.length > 0 && reads.every((args) => args[0] === "cat" && args.length > 1);
  const plain = allCat ? ["cat", ...reads.flatMap((args) => args.slice(1))] : words(command);
  const count = plain[0] === "wc" && ["-c", "-l"].includes(plain[1]);
  const operands = plain.slice(count ? 2 : 1).filter((v) => v !== "--" && v !== "<");
  const simple =
    (plain[0] === "cat" || (count && operands.length === 1)) &&
    operands.length > 0 &&
    operands.length <= 8 &&
    operands.every((v) => /^[\w./ -]+$/.test(v) && !v.startsWith("-")) &&
    (allCat || !/[|;&>]/.test(command));
  const paths = simple ? operands.map((file) => add(file, true)) : [];
  for (const [field, value] of Object.entries(reading.details ?? {}))
    if (/^(?:file|path|source)$/i.test(field) && literalFile.test(value)) add(value);
  if (artifact && artifact.length <= 512) add(artifact, false, ".");
  for (const file of queue) {
    if (reading.at && (project.modified?.get(file) ?? 0) > reading.at + 1)
      trace.conflict = "A cited file changed after the check. Check the current version.";
    const binary = project.binary?.get(file);
    if (binary) {
      trace.inputs.push([file, binary]);
      continue;
    }
    const raw = project.files.get(file)!;
    const text = scripts.has(file) ? JSON.stringify({ scripts: scripts.get(file) }) : raw;
    if (!safeText(text)) {
      gap("Sensitive source withheld");
      continue;
    }
    trace.inputs.push([file, digest(raw)]);
    const dir = dirname(file);
    if (!scripts.has(file) && (code.test(file) || /\.(?:json|ya?ml|toml|ini|conf|html|md)$/i.test(file))) {
      for (const m of text.matchAll(/(?:\bfrom\s+|\bimport\s*(?:\(\s*)?|\brequire\(\s*)['"](\.[^'"\n]+)['"]/g))
        add(m[1], true, dir, ["", ".ts", ".js", ".mjs", ".cjs", ".tsx", ".json", "/index.ts", "/index.js"]);
      if (/\.(?:sh|bash)$/i.test(file))
        for (const m of text.matchAll(/(?:^|\s)([\w./-]+\.[\w-]{1,10})(?=$|[\s;|])/gm))
          add(m[1], code.test(m[1]), base);
      if (/\.py$/i.test(file))
        for (const m of text.matchAll(/^\s*(?:from|import)\s+([.\w]+)/gm))
          add(m[1].replace(/^\./, "").replaceAll(".", "/"), m[1].startsWith("."), dir, [".py", "/__init__.py"]);
      for (const m of text.matchAll(
        /(?:^|\s)(?:source|\.|\\i|include|extends|override)\s*[:=]?\s*["']?([\w./-]+\.[\w-]+)/gim,
      ))
        add(m[1], true, local(m[1], dir) ? dir : base);
      for (const m of text.matchAll(/["']([\w./ -]+\.[\w-]{1,10})["']|\]\(([^)#\n]+)(?:#[^)]*)?\)/g)) {
        const path = m[1] ?? m[2];
        if (!path.includes("://")) {
          const nested = local(path, dir),
            rooted = local(path, base);
          if (nested && rooted && nested !== rooted) gap("Ambiguous relative file reference");
          add(path, code.test(path) || /\.(?:ini|conf|yaml|yml|json|toml)$/i.test(path), nested ? dir : base);
        }
      }
      if (/\b(?:require|import)\(\s*[^'"\s]/.test(text)) gap("Dynamic dependency not resolved");
    }
    if (!budget) {
      gap("Source budget reached");
      continue;
    }
    const excerptText = excerpt(text, focus + " " + reading.output, Math.min(2200, budget));
    budget -= excerptText.length;
    trace.files.push({ path: file, excerpt: excerptText, ...(excerptText !== text ? { partial: true } : {}) });
    trace.independent.push(...totals(text, file));
  }
  // Verify plain reads and counts directly from stored bytes, without running
  // builder scripts. Only compare simple commands with unambiguous semantics.
  if (paths.length && paths.every((p): p is string => !!p && project.files.has(p))) {
    const value = paths.map((p) => project.files.get(p)!).join("");
    const expected = !count
      ? value.trim()
      : String(plain[1] === "-c" ? Buffer.byteLength(value) : value.split("\n").length - 1);
    // Tiny results are displayed with an exit-code label. Only recover
    // raw output from the bound execution, never parse a claimed label.
    const event = commandResult(reading);
    const output = event && event.exit === 0 && event.output.trim().length < 4 &&
      event.method === reading.method && event.at === reading.at && event.text === reading.output
      ? event.output : reading.output;
    const actual = !count ? output.trim() : output.trim().split(/\s/)[0];
    const label = paths.join(", ");
    if (expected !== actual)
      trace.conflict =
        "The captured result disagrees with a separate read of " + label + ". Check the current file.";
    else
      trace.independent.push(
        "Relay independently confirmed " + (count ? "wc " + plain[1] : "cat") + " for " + label,
      );
    if (!count) {
      trace.plainRead = true;
      trace.files = trace.files.filter((f) => !paths.includes(f.path));
    }
  }
  if (trace.files.some((f) => f.partial)) gap("Only selected lines are visible");
  return trace;
}

// A model request can outlive an edit. Never attach a verdict to a file
// that has changed while its old contents were under review.
export function currentInputs(project: Snapshot, files: string[]) {
  if (!project.root || !project.modified) return true;
  for (const file of files) {
    try {
      const path = join(project.root, file);
      const stat = lstatSync(path);
      if (
        !stat.isFile() ||
        realpathSync(path) !== path ||
        Math.max(stat.mtimeMs, stat.ctimeMs) !== project.modified.get(file)
      )
        return false;
    } catch {
      return false;
    }
  }
  return true;
}
