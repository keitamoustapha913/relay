import { randomUUID, verify, createPublicKey } from "node:crypto";
import { contract, fingerprint, environment, readiness, type Contract } from "./contracts.ts";
import type { Audit, Verdict } from "./adequacy.ts";
import type { Specification } from "./specification.ts";
import type { Check } from "./verification.ts";
import type { Snapshot } from "./evidence.ts";

// Receipts are capabilities held only in this process. JSON from a builder
// cannot create one. Don't persist raw tool arguments or command output.
type Event = {
  lines: string[];
  id: string;
  channel: string;
  at: number;
  output: string;
  method: string;
  exit?: number;
  access?: string;
};
const events = new WeakMap<object, Event>();
export function witness(
  item: object,
  channel: string,
  method: string,
  output: string,
  at: number,
  exit?: number,
  access?: string,
) {
  const lines = output.split(/\r?\n/);
  events.set(item, {
    lines: (lines.length <= 8 && lines.every((line) => line.trim()) ? lines : [output]).map(fingerprint),
    id: randomUUID(),
    channel,
    at,
    method: fingerprint(method),
    output: fingerprint(output),
    exit,
    access,
  });
}
export function witnessed(source: { output: string; method: string }) {
  const event = events.get(source);
  return !!event && event.method === fingerprint(source.method) && event.output === fingerprint(source.output);
}
export function transfer(target: object, source: object) {
  const event = events.get(source);
  if (event) events.set(target, event);
}
export type Run = {
  monitor?: Awaited<ReturnType<typeof import("./probes.ts").probeSuite>>;
  id: string;
  contract: string;
  specification: string;
  environment: string[];
  implementation: string;
  changeSet: string[][];
  events: Event[];
  qualification: string;
  inputs: [string, string][];
  limits: string[];
};
type Reading = { output: string; method: string; alternative?: Reading };
export function execution(
  spec: Specification,
  v: Contract,
  source: Reading,
  inputs: [string, string][],
  project: Snapshot,
  changed: string[][] = [],
): Run | undefined {
  const receipts: Event[] = [];
  for (const item of source.alternative ? [source, source.alternative] : [source]) {
    const event = events.get(item);
    if (
      !event ||
      event.output !== fingerprint(item.output) ||
      event.method !== fingerprint(item.method) ||
      (event.exit !== undefined && event.exit !== 0)
    )
      return;
    if (event.channel === "human" && v.method !== "human") return;
    receipts.push(event);
  }
  if (new Set(receipts.map((r) => r.id)).size !== receipts.length) return;
  const env = environment();
  return {
    id: randomUUID(),
    contract: v.identity,
    specification: spec.id,
    environment: env,
    implementation: fingerprint([inputs, changed, receipts.map((e) => e.output)]),
    changeSet: changed,
    events: receipts,
    qualification: qualification(v, receipts, env),
    inputs,
    limits: [
      ...(project.limited ? ["Project scan limited to readable, safe files."] : []),
      "Only the observed surfaces, inputs and environment were evaluated.",
    ],
  };
}
export const matrixField = { type: "array", items: { type: "integer" } };
export const matrixGuide = `For targets with test.required, independently check the strategy against the original source. Reject missing properties, circular expectations, unjustified converse, skipped paths, opaque tools, environment mismatch, reported-only capability or unsupported rubric. In citations return one decisive output line number per required entry IN ORDER, 0 if missing. The length MUST equal citationCount. Use actual output keys, never checklist indexes. Include each cited key in facts. For whitespace-sensitive inspection use exactFileContents when present. Surface and capability entries describe how the evidence was collected and may cite the same result. For a fixed file use the real file contents to disprove wrong variants; do not require trying to change it. Lines may repeat for related properties. Use [] without test. Inspect actual tool scope and how the stated fault would be detected. Require direct evidence of each UI representation, never infer an interaction or usability from a screenshot or score. Depth >=3 requires complementary observations and actual isolated control and defect runs using the same check, with distinct outputs. A surviving mutant leaves evidence unverified. A prior failure needs cause, relevant correction and a direct retest. Reject unchanged behavior and unrelated edits.\n`;
export function matrixIssue(test: { required: string[]; depth: number }, v: Verdict) {
  const refs = v.citations;
  if (!refs || refs.length !== test.required.length)
    return "The independent review did not cover every observation.";
  const controls = new Set<number>();
  for (const [i, target] of test.required.entries()) {
    const line = refs[i];
    if (!Number.isInteger(line) || !v.facts?.includes(line)) return "Missing evidence · " + target;
    if (/^Isolated (?:known-good|fault)/.test(target)) {
      if (controls.has(line)) return "Show distinct control and fault observations.";
      controls.add(line);
    }
  }
  if (test.depth >= 3 && (!refs.some((x) => x >= 11) || !refs.some((x) => x < 11)))
    return "Use two independent observation methods.";
}
function qualification(v: Contract, events: Event[], env: string[]) {
  // Exercise the same admission rule on known controls. This qualifies the
  // citation checker only. External methods also need independent review.
  const test = { required: v.obligations, depth: v.depth };
  const good = v.obligations.map(() => 1);
  let n = 2;
  for (const [i, target] of v.obligations.entries())
    if (/^Isolated (?:known-good|fault)/.test(target)) good[i] = n++;
  if (v.depth >= 3) good[0] = 11;
  const fixture = { facts: good, citations: good } as Verdict;
  if (
    matrixIssue(test, fixture) ||
    !matrixIssue(test, { ...fixture, citations: [] }) ||
    !matrixIssue(test, { ...fixture, facts: [] }) ||
    !matrixIssue(test, { ...fixture, citations: good.map(() => 0) })
  )
    return "";
  return fingerprint(["relay-observation-1", env, v.identity, events.map((e) => [e.channel, e.method, e.access])]);
}
export function expertRequest(run: Run, audit: Audit) {
  return fingerprint(["relay-expert-v1", run, audit.binding, audit.verdict]);
}
export function expertValid(v: Contract, a: Audit) {
  if (!v.expert || !a.run || !a.expert) return false;
  try {
    const key = createPublicKey({ key: Buffer.from(v.expert, "base64"), format: "der", type: "spki" });
    return (
      key.asymmetricKeyType === "ed25519" &&
      verify(null, Buffer.from(expertRequest(a.run, a)), key, Buffer.from(a.expert, "base64"))
    );
  } catch {
    return false;
  }
}
export function authorize(spec: Specification, chat: { who: string; text: string }[]) {
  let added = 0;
  for (const check of spec.verification?.checks ?? []) {
    if (check.retired || !spec.protocol) continue;
    const records =
      check.level === "F3" ? (spec.observations?.filter((o) => o.id === check.requirement) ?? []) : check.reports;
    for (const { audit: a } of records) {
      if (!a?.run) continue;
      const tag = "expert " + expertRequest(a.run, a) + " ";
      const signature = chat
        .findLast((m) => m.who === "You" && m.text.startsWith(tag))
        ?.text.slice(tag.length)
        .trim();
      if (
        signature &&
        signature.length <= 128 &&
        expertValid(contract(spec, check), { ...a, expert: signature })
      ) {
        a.expert = signature;
        added++;
      }
    }
  }
  return added;
}
export function runGap(spec: Specification, v: Contract, a: Audit) {
  const r = a.run;
  if (
    !r ||
    !r.events.length ||
    r.specification !== spec.id ||
    r.contract !== v.identity ||
    r.implementation !== fingerprint([r.inputs, r.changeSet, r.events.map((e) => e.output)]) ||
    !r.qualification ||
    r.qualification !== qualification(v, r.events, r.environment)
  )
    return "Missing qualified observation for this version.";
  if (r.changeSet.some(([file, hash]) => spec.regression?.watches.find((w) => w.file === file)?.digest !== hash))
    return "The verification environment changed.";
  if (r.inputs.some(([file]) => spec.regression?.watches.some((w) => w.file === file && w.digest === "missing")))
    return "The verification environment changed.";
  if (fingerprint(r.environment) !== fingerprint(environment())) return "The verification environment changed.";
  if (
    v.capabilities.includes("monitor") &&
    (!r.monitor?.qualified ||
      r.monitor.counts.join() !== "2,3,4" ||
      fingerprint(r.monitor.environment) !== fingerprint(r.environment))
  )
    return "Missing qualification of directory monitoring.";
  const unavailable = readiness(v);
  if (unavailable) return unavailable;
  if (v.depth >= 3 && (r.events.length !== 2 || r.events[0].method === r.events[1].method))
    return "Missing independent second method.";
  if (a.verdict.facts?.some((n) => !r.events[n >= 11 ? 1 : 0]?.lines[n >= 11 ? n - 11 : n - 1]))
    return "No observation supports this citation.";
  const missing = matrixIssue({ required: v.obligations, depth: v.depth }, a.verdict);
  if (missing) return missing;
  if (v.depth >= 3) {
    const controls = new Set<string>();
    for (const [index, obligation] of v.obligations.entries()) {
      if (!/^Isolated (?:known-good|fault)/.test(obligation)) continue;
      const line = a.verdict.citations![index];
      const hash = r.events[line >= 11 ? 1 : 0].lines[line >= 11 ? line - 11 : line - 1];
      if (controls.has(hash)) return "The controls did not distinguish the correct and faulty examples.";
      controls.add(hash);
    }
  }
  if (v.depth === 4 && !expertValid(v, a))
    return "Independent expert signature required · expert " + expertRequest(r, a) + " <signature>";
}
export function failureFor(spec: Specification, c: Check) {
  return spec.regression?.failures.findLast((f) => f.key === c.id + "@" + c.version && !f.resolved);
}
