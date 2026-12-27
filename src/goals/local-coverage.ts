import { lstatSync, opendirSync } from "node:fs";
import { join } from "node:path";
import { contract, core } from "./contracts.ts";
import { routine } from "./routine.ts";
import { digest, type Snapshot, type Evidence } from "./evidence.ts";
import { ruleClauses, ruleFor } from "./local-rules.ts";
import { baseline } from "./local-observation.ts";
import type { Specification } from "./specification.ts";
import type { assessment } from "./verification.ts";

// Independently account for names omitted by the normal bounded content
// scan (ignored files, links, private paths). Never read those contents.
export function inventory(s: Snapshot, identities?:Map<string,string>) {
  if (!s.root || s.limited) return;
  // Index directories once instead of rescanning all filenames per folder.
  const directories = new Set<string>();
  for (const file of s.files.keys()) {
    for (let i=file.lastIndexOf("/"); i>0; i=file.lastIndexOf("/",i-1)) {
      const dir=file.slice(0,i);
      if (directories.has(dir)) break;
      directories.add(dir);
    }
  }
  const modes = new Map<string, number>();
  let left = 4000;
  function walk(dir: string, depth: number) {
    if (depth > 20) throw Error();
    const d = opendirSync(join(s.root!, dir));
    try {
      for (let entry; (entry = d.readSync()); ) {
        const path = dir + entry.name;
        if (!depth && path === ".git" && entry.isDirectory()) continue;
        if (--left < 0 || entry.name.startsWith(".")) throw Error();
        const stat = lstatSync(join(s.root!, path));
        if (stat.isDirectory()) {
          if (!directories.has(path)) throw Error();
          modes.set(path + "/", stat.mode);
          walk(path + "/", depth + 1);
        } else {
          if (
            !stat.isFile() ||
            stat.nlink !== 1 ||
            !s.files.has(path) ||
            s.modified?.get(path) !== Math.max(stat.mtimeMs, stat.ctimeMs)
          )
            throw Error();
          if (identities) identities.set(path,digest(JSON.stringify([stat.dev,stat.ino,stat.ctimeMs,stat.mtimeMs,stat.size])));
          modes.set(path, stat.mode);
        }
      }
    } finally {
      d.closeSync();
    }
  }
  try {
    walk("", 0);
    if ([...s.files.keys()].every((f) => modes.has(f))) return modes;
  } catch {
    return;
  }
}

// Require ordered, verbatim coverage. The same parser used for planning
// distinguishes sentence separators from punctuation inside quoted data.
export function coversClauses(request: string, quotes: string[]) {
  if (quotes.join("\n") === request.replace(/\r\n/g, "\n")) return true;
  if (quotes.length < 2 || request.length > 8192) return false;
  const clauses = ruleClauses(request);
  return clauses.length === quotes.length && clauses.every((text,i) => text === quotes[i]);
}

export function completeChanges(
  spec: Specification,
  before: Snapshot,
  modes: Map<string, number>,
  now: Snapshot,
  changes: Evidence[],
  tools: Evidence[],
  result: ReturnType<typeof assessment>,
) {
  const p = spec.protocol,
    rows = spec.requirements!;
  if (
    !p?.request ||
    !p.seal ||
    p.seal !== core(spec) ||
    !changes.length ||
    result.gaps.length ||
    !result.items.length ||
    !coversClauses(p.request, rows.map((r) => r.quote)) ||
    result.items.some((i) => i.status !== "passed") ||
    spec.review?.limitations?.length ||
    spec.review?.questions?.length
  )
    return;
  const current = inventory(now);
  if (!current || [...modes].some(([name, mode]) => current.get(name) !== mode)) return;
  const accounted = new Map<string, string>();
  for (const row of rows) {
    const checks = result.items.filter((i) => i.check.requirement === row.id);
    if (!checks.some((i) => !i.check.challenge)) return;
    for (const { check, report } of checks) {
      const rule = ruleFor(spec, contract(spec, check));
      if (!rule || !("path" in rule)) return;
      const path = rule.path,
        text = now.files.get(path);
      if (
        text === undefined ||
        !report?.audit?.localDigest ||
        report.audit.localDigest !== digest(text) ||
        current.get(path)! & 0o7111
      )
        return;
      // A substring match alone cannot account for other text or deletions.
      if (rule.kind === "file" && /\.(txt|md|csv|json|tsv)$/i.test(path)) {
        const t = rule.test;
        const exact = t.op === "exact" && text === t.value;
        const created =
          t.op === "contains" &&
          !before.files.has(path) &&
          /\.(txt|md)$/i.test(path) &&
          [t.value, t.value + "\n", t.value + "\r\n"].includes(text);
        if (!exact && !created) return;
      } else if (
        rule.kind === "json" &&
        rule.preserve &&
        rule.data.test.op === "equals" &&
        /\.json$/i.test(path)
      ) {
        const hash = baseline(rule, before);
        if (
          !hash ||
          hash !== baseline(rule, now) ||
          hash !== spec.inspection?.originals?.find(([id]) => id === row.id)?.[1]
        )
          return;
      } else if (rule.kind === "reference" && /\.(txt|md|csv|json|tsv)$/i.test(path)) {
        const hash = baseline(rule, before);
        if (!hash || hash !== baseline(rule, now)) return;
      } else return;
      accounted.set(path, report.audit.localDigest);
    }
  }
  if (changes.some((e) => e.kind === "removed" || !accounted.has(e.artifact))) return;
  const paths = [...accounted.keys()];
  if (!tools.every((tool) => paths.some((path) => routine(tool, path, before, now)))) return;
  return {
    seal: p.seal,
    files: [...accounted],
    changes: changes.map((e) => ({
      path: e.artifact,
      kind: e.kind,
      prior: before.files.has(e.artifact) ? digest(before.files.get(e.artifact)!) : null,
    })),
    checks: result.items.map((i) => i.check.id),
  };
}

// A content snapshot alone misses hidden entries, links, executability and
// changes made earlier in the run. Only skip discovery on a complete inventory.
export function isolatedFileChange(before: Snapshot, modes: Map<string, number>, now: Snapshot, path: string) {
  if (before.root !== now.root || before.limited || !now.files.has(path)) return false;
  const current = inventory(now);
  if (!current || (current.get(path)! & 0o7111)) return false;
  for (const [name, mode] of modes) {
    if (current.get(name) !== mode) return false;
    if (name !== path && before.files.get(name) !== now.files.get(name)) return false;
  }
  return [...current.keys()].every(name => name === path || modes.has(name));
}
