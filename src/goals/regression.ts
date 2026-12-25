import { historyIssue } from "./registry.ts";
import { methodFiles } from "./adequacy.ts";
import { runtimeGraph } from "./discovery.ts";
import { createHash } from "node:crypto";
import { constants, openSync, closeSync, readSync, fstatSync, lstatSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { safeFile } from "../adaptive/schedule.ts";
import type { Goal } from "./goal.ts";
import type { Specification } from "./specification.ts";
import { propagate, relationshipIssue } from "./relationships.ts";
import { assessment, reconcileChecks } from "./verification.ts";

type FileState = { stamp: string; digest: string };
type Watch = FileState & { file: string; ids: string[] };
type Pass = {
  key: string;
  ids: string[];
  reports: number;
  measurements?: string;
  files: { file: string; digest: string }[];
};
type Impact = {
  recheck: string[];
  reused: number;
  files: string[];
  direct: string[];
  dependent: string[];
  possible: string[];
};
export type Regression = {
  watches: Watch[];
  baseline?: { id: string; at: string; passes: Pass[] };
  sequence: number;
  impact?: Impact;
  failures: {
    key: string;
    at: string;
    kind: string;
    files?: [string, string][];
    resolved?: string;
    correction?: string;
    finding?: string;
  }[];
  limited?: boolean;
};
function allowed(file: string) {
  return (
    typeof file === "string" &&
    file.length <= 512 &&
    safeFile(file) &&
    !/(^|\/)(?:\.aws|\.gnupg|\.config|.*(?:credentials|secrets?|tokens?|passwords?)|auth\.json|id_rsa|id_ed25519)(\.|\/|$)/i.test(
      file,
    )
  );
}
// Only read small, regular project files. A metadata-only change is cheap
// to distinguish from an actual change and does not invalidate evidence.
function fingerprint(root: string, file: string, prior?: Watch): FileState {
  const path = join(root, file);
  const missing = { stamp: "missing", digest: "missing" };
  try {
    if (realpathSync(path) !== path) return missing;
    const stat = lstatSync(path, { bigint: true });
    if (!stat.isFile()) return missing;
    const stamp = [stat.dev, stat.ino, stat.ctimeNs, stat.mtimeNs, stat.size, stat.mode].join("/");
    // Two same-size writes can share a filesystem clock tick. Only cache
    // a digest when it was sampled after that tick had safely ended.
    const cacheStamp = BigInt(Date.now()) * 1000000n - stat.ctimeNs > 2000000000n ? stamp : "";
    if (cacheStamp && cacheStamp === prior?.stamp) return { stamp, digest: prior.digest };
    if (stat.size > 4194304n) return { stamp, digest: "metadata/" + stamp };
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const actual = fstatSync(fd, { bigint: true });
      if (!actual.isFile() || actual.ino !== stat.ino || actual.dev !== stat.dev) return missing;
      const bytes = Buffer.alloc(Number(stat.size));
      if (bytes.length && readSync(fd, bytes, 0, bytes.length, 0) !== bytes.length) return missing;
      return {
        stamp: cacheStamp,
        digest: createHash("sha256").update(String(stat.mode)).update(bytes).digest("hex"),
      };
    } finally {
      closeSync(fd);
    }
  } catch {
    return missing;
  }
}
export function currentWatch(watch: Watch, root=process.cwd()) {
  return allowed(watch.file) && /^[a-f0-9]{64}$/.test(watch.digest) &&
    fingerprint(root,watch.file).digest===watch.digest;
}
const participants = (c: NonNullable<Specification["verification"]>["checks"][number]) =>
  c.workflow?.map((p) => p.id) ?? [c.requirement];
export function inspect(goal: Goal, root = process.cwd()) {
  const spec = goal.specification,
    state = spec?.regression;
  if (!spec || !state?.watches.length) return;
  const changed: Watch[] = [];
  for (const w of state.watches) {
    if (!allowed(w.file)) continue;
    const next = fingerprint(root, w.file, w);
    if (next.digest !== w.digest) changed.push(w);
    Object.assign(w, next);
  }
  if (!changed.length) return;
  const direct = new Set(changed.flatMap((w) => w.ids));
  // An exclusion based on an earlier implementation needs fresh support.
  let reconsider = false;
  for (const d of spec.discoveries ?? []) {
    if (!d.absent.length || !direct.has(d.requirement)) continue;
    d.absent = [];
    delete d.observedBy;
    delete d.audit;
    delete d.proposed;
    reconsider = true;
  }
  if (reconsider) reconcileChecks(spec);
  const graph = runtimeGraph(spec);
  const definite = propagate([graph], direct, true);
  const affected = propagate([graph], direct);
  const plan = goal.autonomous?.plan;
  // Scheduling order alone is only a possible dependency.
  const steps = new Set<number>();
  plan?.schedule?.jobs.forEach((job, i) => {
    const ids = plan.stepRoots?.[i] ?? [];
    if (ids.some((id) => affected.has(id)) || job.after.some((n) => steps.has(n))) {
      steps.add(i + 1);
      if (job.after.some((n) => steps.has(n))) for (const id of ids) affected.add(id);
    }
  });
  const all = propagate([graph], affected);
  const passed = assessment(spec).items.filter((i) => i.status === "passed");
  const recheck = passed
    .filter((i) => participants(i.check).some((id) => all.has(id)))
    .map((i) => i.check.id + "@" + i.check.version);

  state.impact = {
    recheck,
    reused: passed.length - recheck.length,
    files: changed.map((w) => w.file),
    direct: [...direct],
    dependent: [...definite].filter((id) => !direct.has(id)),
    possible: [...all].filter((id) => !definite.has(id)),
  };
  for (const o of spec.observations ?? []) if (all.has(o.id)) o.stale = true;
  for (const c of spec.verification?.checks ?? []) {
    if (c.retired || !participants(c).some((id) => all.has(id))) continue;
    // A changed file invalidates evidence, not the retry budget. A new
    // requirement version receives its own budget in invalidateChecks.
    if (c.reports.at(-1)?.result !== "blocked" && (c.reports.length || c.level === "F3")) c.outdated = true;
  }
}

function track(goal: Goal, raw: unknown, root: string) {
  const spec = goal.specification!,
    state = spec.regression!,
    plan = goal.autonomous?.plan;
  const valid = new Set(spec.requirements?.map((r) => r.id));
  const watches = new Map(state.watches.map((w) => [w.file, w]));
  function add(file: string, ids: string[]) {
    if (!allowed(file) || !Array.isArray(ids)) return;
    ids = ids.filter((id) => valid.has(id));
    if (!ids.length) return;
    let w = watches.get(file);
    if (!w) {
      if (watches.size >= 512) {
        state.limited = true;
        return;
      }
      const info = fingerprint(root, file);
      if (info.digest === "missing") return;
      w = { file, ids: [], ...info };
      watches.set(file, w);
      state.watches.push(w);
    }
    w.ids = [...new Set([...w.ids, ...ids])];
  }
  if (Array.isArray(raw)) for (const item of raw) add(item?.file, item?.requirements);
  for (const d of spec.discoveries ?? []) {
    add(d.artifact, [d.requirement]);
    for (const file of methodFiles(d)) add(file, [d.requirement]);
  }
  for (const sample of spec.observations ?? [])
    if (!sample.stale) for (const file of methodFiles(sample)) add(file, [sample.id]);
  plan?.stepRoots?.forEach((ids, i) => {
    for (const file of [...(goal.autonomous?.files?.[i + 1] ?? []), ...(plan.schedule?.jobs[i]?.files ?? [])])
      add(file, ids);
  });
  for (const c of spec.verification!.checks) {
    if (c.retired) continue;
    for (const file of methodFiles(c.reports.at(-1))) add(file, participants(c));
    const artifact = c.reports.at(-1)?.artifact;
    if (artifact && !/\s/.test(artifact)) add(artifact, participants(c));
  }
}

export function capture(goal: Goal, raw?: unknown, root = process.cwd()) {
  const spec = goal.specification;
  if (!spec?.verification) return;
  const state: Regression = (spec.regression ??= { watches: [], sequence: 0, failures: [] });
  track(goal, raw, root);
  const passes: Pass[] = [];
  const previous = new Map(state.baseline?.passes.map((p) => [p.key, p]));
  const currentFiles = new Map<string, { file: string; digest: string }[]>();
  for (const { file, ids, digest } of state.watches) {
    for (const id of ids) {
      if (!currentFiles.has(id)) currentFiles.set(id, []);
      currentFiles.get(id)!.push({ file, digest });
    }
  }
  const now = new Date().toISOString();
  for (const { check: c, status, built } of assessment(spec).items) {
    const key = c.id + "@" + c.version;
    const old = previous.get(key);
    const open = state.failures.findLast((f) => f.key === key && !f.resolved);
    if (
      (status === "failed" || (spec.protocol && c.reports.at(-1)?.audit?.verdict.outcome === "conflict")) &&
      !open
    ) {
      state.failures.push({
        key,
        at: now,
        finding:
          c.reports.at(-1)?.audit?.verdict.observed ||
          c.reports.at(-1)?.observed ||
          spec.observations?.findLast((o) => o.id === c.requirement && !o.stale)?.evidence,
        files: state.watches
          .filter((w) => w.ids.some((id) => participants(c).includes(id)))
          .map((w) => [w.file, w.digest]),
        kind:
          status !== "failed"
            ? "Conflicting observations"
            : old
              ? "Regression"
              : c.version > 1
                ? "Failed revised check"
                : "First observed failure",
      });
    }
    if (status !== "passed" || built !== "implemented") continue;
    if (open) {
      open.resolved = now;
      open.correction = c.reports.at(-1)?.method ?? "New measurements";
    }
    if (!spec.protocol) delete c.retried;
    delete c.outdated;
    const files = [
      ...new Map(
        participants(c)
          .flatMap((id) => currentFiles.get(id) ?? [])
          .map((f) => [f.file, f]),
      ).values(),
    ];
    passes.push({
      key,
      files,
      ids: (c.workflow ?? [{ id: c.requirement, revision: c.revision, effective: c.effective }]).map(
        (p) => p.id + "@" + p.revision + "/" + p.effective,
      ),
      reports: c.reports.length,
      measurements:
        c.level === "F3"
          ? JSON.stringify(
              spec.observations?.filter((o) => !o.stale && o.id === c.requirement).map((o) => [o.sample, o.facts]),
            )
          : undefined,
    });
  }
  // Retain the last known pass for a failing check until a replacement is verified.
  const current = new Set(passes.map((p) => p.key));
  const prior = state.baseline;
  if (!passes.length || (!passes.some((p) => JSON.stringify(p) !== JSON.stringify(previous.get(p.key))) && prior))
    return;

  state.baseline = {
    id: "BSL-" + String(++state.sequence).padStart(4, "0"),
    at: now,
    passes: [...passes, ...(prior?.passes.filter((p) => !current.has(p.key)) ?? [])],
  };
}

export function consistency(spec: Specification) {
  const rows = new Map(spec.requirements?.map((r) => [r.id, r]));
  if (rows.size !== spec.requirements?.length) return "Duplicate requirement IDs";
  const integrity = relationshipIssue(spec) ?? historyIssue(spec);
  if (integrity) return integrity;
  if (spec.verification) {
    const rebuilt = { ...spec, verification: undefined } as Specification;
    reconcileChecks(rebuilt);
    const signature = (s: Specification) =>
      JSON.stringify(
        s.verification?.checks
          .filter((c) => !c.retired)
          .map((c) =>
            JSON.stringify([
              c.requirement,
              c.revision,
              c.effective,
              c.level,
              c.method,
              c.expected,
              c.workflow,
              c.challenge,
              c.discovery,
              c.uncertainScope,
            ]),
          )
          .sort(),
      );
    if (signature(spec) !== signature(rebuilt))
      return "The current checks do not match the reviewed requirements.";
  }
  const seen = new Set<string>();
  const versions = new Set<string>();
  for (const c of spec.verification?.checks ?? []) {
    const key = c.id + "@" + c.version;
    if (
      !c.id ||
      !Number.isSafeInteger(c.version) ||
      c.version < 1 ||
      versions.has(key) ||
      !Array.isArray(c.reports)
    )
      return "Invalid verification history for " + key;
    versions.add(key);
    if (c.retired) continue;
    if (seen.has(c.id) || !rows.has(c.requirement)) return "Check the evidence links for " + c.id;
    seen.add(c.id);
    for (const p of c.workflow ?? []) {
      const r = rows.get(p.id);
      if (
        !r ||
        p.revision !== r.revision ||
        p.effective !== (spec.changes?.findLast((x) => x.effective[p.id])?.effective[p.id] ?? r.revision)
      )
        return "Review the combined check " + c.id;
    }
  }
}
export function regressionLines(spec: Specification, id?: string) {
  const state = spec.regression;
  if (!state) return [];
  const lines: string[] = [];
  const a = assessment(spec);
  const relevant = a.items.filter((i) => !id || participants(i.check).includes(id));
  const active = new Set(relevant.map((i) => i.check.id + "@" + i.check.version));
  const failures = state.failures.filter((f) => active.has(f.key));
  const count = relevant.filter((i) => i.status === "outdated").length;
  const baseline = state.baseline;
  const tracked = state.watches.filter((w) => !id || w.ids.includes(id)).length;
  if (baseline)
    lines.push(
      "Baseline " +
        baseline.id +
        " · " +
        tracked +
        (tracked === 1 ? " tracked file · " : " tracked files · ") +
        count +
        (count === 1 ? " check needs updating" : " checks need updating"),
    );
  const impact = state.impact;
  if (!id) {
    const regressions = state.failures.filter((f) => f.kind === "Regression");
    lines.push(
      "Regressions · " +
        regressions.length +
        " detected · " +
        regressions.filter((f) => f.resolved).length +
        " fixed and checked",
    );
    if (impact) {
      const keys = new Set(impact.recheck.filter((k) => active.has(k)));
      const verified = relevant.filter(
        (i) => i.status === "passed" && keys.has(i.check.id + "@" + i.check.version),
      ).length;
      lines.push(
        "Last change · " +
          verified +
          "/" +
          keys.size +
          " rechecked successfully · " +
          impact.reused +
          " previous passes kept",
      );
    }
  }
  if (impact && (!id || [...impact.direct, ...impact.dependent, ...impact.possible].includes(id)))
    lines.push(
      "Last change · " +
        impact.files.join(", ") +
        " · Direct " +
        impact.direct.join(", ") +
        (impact.dependent.length ? " · Linked " + impact.dependent.join(", ") : "") +
        (impact.possible.length ? " · Possibly affected " + impact.possible.join(", ") : ""),
    );
  for (const f of failures.slice(-6))
    lines.push(f.kind + " · " + f.key + (f.resolved ? " · Fixed and checked" : " · Needs attention"));
  if (state.watches.some((w) => w.digest === "missing"))
    lines.push("A tracked file is missing or unreadable. Confirm the current result.");
  if (state.limited) lines.push("File tracking limit reached. Check additional dependencies manually.");
  return lines;
}
export function regressionGuide(goal: Goal) {
  const spec = goal.specification;
  if (!spec?.verification) return "";
  return [
    ...regressionLines(spec)
      .filter((s) => !s.includes("Fixed and checked"))
      .map((s) => s.slice(0, 400)),
    "In trackedFiles list actual project-relative files and the requirement IDs in requirements that rely on each, including shared code, tests, inputs and configuration. Omit secrets and use [] for non-file work. Report only checks made on the final state after edits. Recheck affected behavior including interactions. Preserve valid evidence. Investigate regressions against the original request, repair narrowly within granted access, protect unrelated work and never weaken tests. Do not retry unchanged failures or blocked checks without new information. Continue independent work.",
  ].join("\n");
}
