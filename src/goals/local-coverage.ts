import { lstatSync, opendirSync } from "node:fs";
import { join } from "node:path";
import { contract, core } from "./contracts.ts";
import { commandResult, digest, type Snapshot, type Evidence } from "./evidence.ts";
import { ruleFor } from "./local-rules.ts";
import { baseline } from "./local-observation.ts";
import type { Specification } from "./specification.ts";
import type { assessment } from "./verification.ts";

// Independently account for names omitted by the normal bounded content
// scan (ignored files, links, private paths). Never read those contents.
export function inventory(s: Snapshot) {
  if (!s.root || s.limited) return;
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
          if (![...s.files.keys()].some((f) => f.startsWith(path + "/"))) throw Error();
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
    rows.map((r) => r.quote).join("\n") !== p.request.replace(/\r\n/g, "\n") ||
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
  for (const tool of tools) {
    const run = commandResult(tool);
    if (
      !run ||
      run.exit !== 0 ||
      run.cwd !== now.root ||
      tool.incomplete ||
      tool.failed ||
      tool.ineligibleForExclusion
    )
      return;
    const cmd = run.method.replace(/^\/(?:usr\/)?bin\/(?:ba)?sh -l?c '([^']+)'$/, "$1");
    if (
      ![...accounted.keys()].some((path) => {
        const text = now.files.get(path)!;
        if (cmd === "wc -c " + path)
          return run.output.trim().split(/\s+/).join(" ") === Buffer.byteLength(text) + " " + path;
        return (cmd === "cat " + path || cmd === "cat -- " + path) && run.output === text;
      })
    )
      return;
  }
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
