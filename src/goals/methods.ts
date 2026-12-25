import type {ReviewHistory} from "../runtime/journal.ts";
import { failureFor } from "./witness.ts";
import { safeText } from "./evidence.ts";
import { compactContract, contract } from "./contracts.ts";
import type { Snapshot } from "./evidence.ts";
import { repeated, accepted, evaluateMethods, exclusionBinding, hash, type Request } from "./adequacy.ts";
import { discoveredScopes, eligibleRows, identity } from "./discovery.ts";
import { collect } from "./governing.ts";
import { assessment, candidatesForReview, reconcileChecks, type Check, type Evidence } from "./verification.ts";
import type { Observation } from "./observations.ts";
import type { Specification } from "./specification.ts";
import type { Inspector } from "./inspection.ts";

export function proofs(spec: Specification, c: Check): (Observation | Evidence)[] {
  if (c.level === "F3")
    return (spec.observations ?? []).filter(
      (o) => !o.stale && o.id === c.requirement && o.revision === c.revision,
    );
  return c.reports.slice(-1);
}
function claim(p: Observation | Evidence) {
  if ("facts" in p) return { sample: p.sample, facts: p.facts, measurement: p.evidence };
  return {
    artifact: p.artifact,
    limitation: p.limitation || undefined,
    method: p.method,
    observed: p.observed,
    workflow: p.workflow,
    probe: p.probe,
  };
}
export function binding(c: Check, p: Observation | Evidence) {
  return hash([
    c.id,
    c.version,
    c.level,
    c.method,
    c.quote,
    c.uncertainScope,
    "result" in p ? [p.result, p.implementation] : [p.id, p.revision, p.reusedFrom],
    c.requirement,
    c.revision,
    c.effective,
    c.expected,
    c.workflow,
    c.challenge,
    c.discovery,
    claim(p),
  ]);
}

function context(spec: Specification, roots: string[]) {
  return collect(spec, roots)
    .entries.filter((e) => e.state !== "excluded")
    .map(({ row: r }) => ({
      id: r.id,
      original: r.quote,
      interpretation: r.text !== r.quote ? r.text : undefined,
      when: r.meaning?.condition || undefined,
      except: r.meaning?.exception || undefined,
    }));
}
export function expectation(spec: Specification, c: Check) {
  const ids = c.workflow?.map((p) => p.id) ?? [c.requirement];
  const property = c.expected;
  const rules = context(spec, ids);
  const targets = [
    c.level === "F3"
      ? "Measure the stated facts directly."
      : c.method === "human"
        ? "Obtain the user's explicit assessment."
        : "Show the actual outcome and how a violation would be detected.",
  ];
  if (c.workflow) targets.push("Establish every named outcome in one integrated case.");
  if (c.challenge)
    targets.push(
      "Check whether the counterexample occurs. For a fixed artifact inspect the actual result directly. Do not require creating a bad copy unless the profile requires fault controls.",
    );
  // Keep the focus separate from definitions and other governing context.
  // A population in a related rule need not be the subject of this check.
  if (
    !c.discovery &&
    rules.some((r) => ids.includes(r.id) && /\b(?:all|every|each|none|never|entire)\b/i.test(r.original))
  )
    targets.push("Cover the full set where required, respecting conditions and exceptions.");
  return {
    ...(spec.protocol
      ? {
          test: compactContract(contract(spec, c)),
          original: spec.protocol.request && safeText(spec.protocol.request) ? spec.protocol.request : undefined,
          priorFailure:
            failureFor(spec, c)?.finding ||
            (failureFor(spec, c) ? "Investigate the last failed observation." : undefined),
        }
      : {}),
    property,
    focus: ids,
    rules,
    targets,
    challenge: c.challenge,
  };
}

// Do not consume a repeat flag on a planner-only turn, or while another
// independent check still needs real work.
export function exhaustedMethods(spec: Specification) {
  const gaps = assessment(spec).gaps;
  const attempts = gaps
    .filter((i) => i.status !== "blocked")
    .map(({ check }) => {
      if (check.uncertainScope)
        return repeated(spec.discoveries?.find((d) => identity(d) === check.discovery)?.audit);
      return proofs(spec, check).some((p) => repeated(p.audit));
    });
  return attempts.length > 0 && attempts.every(Boolean);
}

export async function reviewMethods(
  spec: Specification,
  read: Inspector,
  signal: AbortSignal,
  project?: Snapshot,
  history?:ReviewHistory,
) {
  if (!spec.verification || !spec.requirements?.length) return;
  const requests: Request[] = [];
  function changes(ids: string[]) {
    return (
      spec.regression?.watches
        .filter((w) => w.ids.some((id) => ids.includes(id)))
        .map((w) => [w.file, w.digest]) ?? []
    );
  }
  const pending = spec.discoveries?.filter((d) => d.proposed?.length) ?? [];
  if (pending.length) {
    const scopes = discoveredScopes(spec, eligibleRows(spec));
    for (const d of pending) {
      const rules = scopes.filter((s) => s.feature === d && s.state === "unknown").map((s) => s.rule);
      if (!rules.length) continue;
      const ids = [d.requirement, ...rules];
      requests.push({
        target: d,
        binding: exclusionBinding(spec, d, d.proposed!),
        revision: ids.map((id) => spec.requirements?.find((r) => r.id === id)?.revision),
        changed: changes(ids),
        scope: {
          exclude: d.proposed,
          feature: d.feature,
          artifact: d.artifact,
          rules: context(spec, ids),
          target:
            "Require a performed check of the defining criterion. Attached source alone cannot substitute. If supported use concern none, rule empty. Otherwise give a concrete counterexample.",
        },
        claim: d.evidence,
      });
    }
  }
  // A later deliverable can invalidate an earlier successful check. Re-read
  // its evidence before asking the worker to perform any more actions.
  const stale=spec.brief && history?.length && project ? assessment(spec).gaps.filter(i=>
    i.check.outdated && i.report?.result==="passed" && accepted(i.report.audit) &&
    !i.check.challenge && !i.check.workflow && !failureFor(spec,i.check)) : [];
  const previous=new Map(stale.map(i=>[i.check,i.report!.audit]));
  for (const { check: c } of [...candidatesForReview(spec),...stale]) {
    for (const p of proofs(spec, c)) {
      const stamp = binding(c, p);
      if (p.audit?.binding === stamp && !previous.has(c)) continue;
      const scope = expectation(spec, c);
      const failure=failureFor(spec,c);
      const changed=changes(scope.rules.map((r) => r.id));
      requests.push({
        target: p,
        contract: spec.protocol ? contract(spec, c) : undefined,
        binding: stamp,
        scope,
        claim: claim(p),
        revision: [c.version, c.revision, c.effective, c.workflow],
        changed,
        correctedFiles:failure?.files?.flatMap(([file,prior])=>
          changed.some(([name,now])=>name===file && now!=="missing" && now!==prior) ? [file] : []),
      });
    }
  }
  await evaluateMethods(spec, requests, read, signal, project, history);
  for(const {check,report} of stale){
    if(report?.audit!==previous.get(check) && accepted(report?.audit))delete check.outdated;
  }
  let changed = false;
  for (const d of pending) {
    const labels = d.proposed!;
    if (accepted(d.audit) && d.audit?.binding === exclusionBinding(spec, d, labels)) {
      d.absent = labels;
      d.rejectedAbsences = d.rejectedAbsences?.filter((label) => !labels.includes(label));
      changed = true;
    }
    delete d.proposed;
  }
  if (changed) reconcileChecks(spec);
}
