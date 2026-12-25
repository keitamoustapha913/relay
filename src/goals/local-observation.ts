import type { Facts } from "./observed-facts.ts";
import MarkdownIt from "markdown-it";
import { lstatSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { digest, commandResult, type Snapshot } from "./evidence.ts";
import { jsonValue, checkData, csvRows } from "./data-checks.ts";
import { methodForRule, type LocalRule } from "./local-rules.ts";
import type { Reading } from "./transparency.ts";
import { witness } from "./witness.ts";

// Compare all other JSON fields independent of object key order. Preserve
// types, structure and array order. Only the exact named field can differ.
function canonical(value: unknown, exclude: string[], path: string[] = []): unknown {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v, i) => canonical(v, exclude, [...path, String(i)]));
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .flatMap(([key, v]) => {
        const next = [...path, key];
        if (next.length === exclude.length && next.every((name, i) => name === exclude[i])) return [];
        return [[key, canonical(v, exclude, next)]];
      }),
  );
}
export function baseline(rule: LocalRule, project: Snapshot) {
  if (!("path" in rule) || project.limited) return;
  const text = project.files.get(rule.kind === "reference" ? rule.reference : rule.path);
  if (text === undefined) return;
  if (rule.kind === "reference") return digest(text);
  if (rule.kind === "file" && rule.test.op === "unchanged") return digest(text);
  if (rule.kind === "json" && rule.preserve) {
    try {
      return digest(JSON.stringify(canonical(jsonValue(text), rule.data.field.split("."))));
    } catch {
      return;
    }
  }
}

function lineCount(text: string) {
  return text ? text.replace(/(?:\r\n|\r|\n)$/, "").split(/\r\n|\r|\n/).length : 0;
}
function fileResult(
  rule: Extract<LocalRule, { path: string }>,
  project: Snapshot,
  text: string,
  original?: string,
  facts?: Facts,
) {
  if (rule.kind === "directory") return;
  const value = facts?.(text);
  if (rule.kind === "reference") {
    const before = project.files.get(rule.reference);
    if (!original || before === undefined || digest(before) !== original) return;
    if (!rule.uniqueRows) return text === before;
    const source = csvRows(before),
      target = csvRows(text);
    if (JSON.stringify(source.header) !== JSON.stringify(target.header)) return false;
    const unique = new Set(source.records.map((row) => JSON.stringify(row)));
    return (
      target.records.length === unique.size && target.records.every((row) => unique.delete(JSON.stringify(row)))
    );
  }
  if (rule.kind === "file") {
    const t = rule.test;
    switch (t.op) {
      case "exists":
        return true;
      case "nonempty":
        return text.length > 0;
      case "unchanged":
        return original ? digest(text) === original : undefined;
      case "contains":
        return value ? value.compare("contains", t.value) : text.includes(t.value);
      case "excludes":
        return value ? value.compare("excludes",t.value) : !text.includes(t.value);
      case "exact":
        return value ? value.compare("exact", t.value) : text === t.value;
      case "heading": {
        const tokens = new MarkdownIt("commonmark").parse(text, {});
        return tokens.some((token, i) => token.type === "heading_open" && tokens[i + 1]?.content === t.value);
      }
      case "permissions": {
        const path = join(project.root!, rule.path),
          stat = lstatSync(path);
        if (process.platform === "win32" || realpathSync(path) !== path || !stat.isFile()) return;
        return (stat.mode & 0o7777) === t.value;
      }
      case "lines":
      case "bytes": {
        const count = t.op === "bytes" ? value?.bytes ?? Buffer.byteLength(text) : value?.lines ?? lineCount(text);
        return t.comparison === "exactly"
          ? count === t.value
          : t.comparison === "at least"
            ? count >= t.value
            : count <= t.value;
      }
    }
  }
  if (rule.kind === "csv") {
    const { header, records } = value?.csv() ?? csvRows(text);
    if (rule.data.field && !header.includes(rule.data.field)) return rule.data.test.op === "absent";
    if (rule.data.test.op === "ascending" || rule.data.test.op === "descending") {
      if (records.some((r) => /^[+-]?\d/.test(r[rule.data.field]))) return;
    }
    return checkData(records, rule.data);
  }
  if (rule.preserve) {
    const current = baseline(rule, project);
    if (!original || !current) return;
    if (current !== original) return false;
  }
  return checkData(value ? value.json() : jsonValue(text), rule.data);
}

function apiResult(rule: Extract<LocalRule, { kind: "api" }>, output: string, facts?: Facts) {
  const header = /^HTTP\/(?:1\.[01]|2|3) (\d{3})[^\r\n]*\r?\n([\s\S]*?)\r?\n\r?\n/.exec(output);
  if (
    !header ||
    /\nHTTP\//.test(header[2]) ||
    (/^content-length:/im.test(header[2]) &&
      (header[2].match(/^content-length:/gim)?.length !== 1 ||
        !/^content-length:[ \t]*\d+[ \t]*$/im.test(header[2])))
  )
    return;
  if (Number(header[1]) !== rule.status) return false;
  const body = output.slice(header[0].length);
  const length = /^content-length:\s*(\d+)\s*$/im.exec(header[2]);
  if (length && Number(length[1]) !== Buffer.byteLength(body)) return;
  return checkData(facts ? facts(body).json() : jsonValue(body), rule.data);
}

// Require the original untrimmed command event. Never execute a command taken from model output.
export function observeLocal(
  rule: LocalRule,
  project: Snapshot,
  source: Reading & { alternative?: Reading },
  original?: string,
  facts?: Facts,
) {
  const run = commandResult(source);
  if (
    !run ||
    !project.root ||
    project.limited ||
    source.alternative ||
    run.cwd !== project.root ||
    !["workspace-write", "read-only", "danger-full-access"].includes(run.access)
  )
    return;
  const command = run.method.replace(/^\/(?:usr\/)?bin\/(?:ba)?sh -l?c '([^']+)'$/, "$1");
  let met: boolean | undefined,
    file: string | undefined,
    detail = "";
  try {
    if (rule.kind === "directory") {
      if (run.exit !== 0 || command !== methodForRule(rule)) return;
      const lines = run.output.trim().split(/\r?\n/);
      if (lines.length !== rule.files.length + (rule.files.length > 1 ? 1 : 0)) return;
      let total = 0;
      for (const [i, name] of rule.files.entries()) {
        const text = project.files.get(name);
        if (text === undefined || (project.modified?.get(name) ?? Infinity) > run.at + 1) return;
        const bytes = Buffer.byteLength(text);
        if (lines[i].trim().split(/\s+/).join(" ") !== bytes + " " + name) return;
        total += bytes;
      }
      if (lines.length > 1 && lines.at(-1)!.trim().split(/\s+/).join(" ") !== total + " total") return;
      file = rule.path;
      detail = rule.files.length + " files";
      met = true;
    } else if ("path" in rule) {
      file = rule.path;
      const text = project.files.get(file);
      const read = ["cat " + file, "cat -- " + file].includes(command);
      const bytes =
        text !== undefined &&
        command === "wc -c " + file &&
        run.output.trim().split(/\s+/).join(" ") === Buffer.byteLength(text) + " " + file;
      if (
        text === undefined ||
        run.exit !== 0 ||
        !((read && text === run.output) || bytes) ||
        (project.modified?.get(file) ?? Infinity) > run.at + 1
      )
        return;
      met = fileResult(rule, project, text, original, facts);
      detail = Buffer.byteLength(text) + " bytes";
      if (rule.kind === "file" && rule.test.op === "lines") detail += ", " + lineCount(text) + " lines";
      if ("data" in rule && rule.data.field) detail += ", field " + rule.data.field;
    } else {
      if (command !== rule.command) return;
      if (rule.kind === "api") {
        if (run.exit !== 0) return;
        met = apiResult(rule, run.output, facts);
      } else {
        if ([124, 125, 126, 127].includes(run.exit) || run.exit >= 128) return;
        if (rule.within !== undefined && (!Number.isFinite(run.duration) || run.duration! < 0)) return;
        const matches =
          rule.output === undefined
            ? true
            : rule.comparison === "contains"
              ? run.output.includes(rule.output)
              : rule.comparison === "excludes"
                ? !run.output.includes(rule.output)
                : run.output === rule.output ||
                  run.output === rule.output + "\n" ||
                  run.output === rule.output + "\r\n";
        met = run.exit === rule.exit && matches && (rule.within === undefined || run.duration! <= rule.within);
      }
      detail =
        (rule.kind === "api" ? "HTTP " + run.output.split(/\s+/, 2)[1] + ", " : "") +
        "exit " +
        run.exit +
        (rule.kind === "command" && rule.within !== undefined ? ", " + run.duration + " ms" : "");
    }
  } catch {
    return;
  }
  if (met === undefined) return;
  const observation = {
    method: "Relay " + rule.kind + " check of " + run.method,
    output: JSON.stringify({
      result: digest(run.output),
      exit: run.exit,
      duration: run.duration,
      original,
      rule: digest(JSON.stringify(rule)),
      met,
    }),
    at: run.at,
    cwd: run.cwd,
    execution: "succeeded" as const,
    artifact: file,
  };
  // The observer completed even when the program under test returned nonzero.
  witness(
    observation,
    "Relay " + rule.kind + " observation",
    observation.method,
    observation.output,
    run.at,
    undefined,
    run.access,
  );
  return { observation, met, file, detail, method: command };
}
