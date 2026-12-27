import { localList } from "./local-rules.ts";
import { ReviewValidationError } from "./review-error.ts";
import { createPublicKey } from "node:crypto";
import { digest } from "./evidence.ts";
import type { Specification, Requirement } from "./specification.ts";
import type { Check } from "./verification.ts";
import type { Part } from "./formalization.ts";

export const capabilities = [
  "interact",
  "observe",
  "monitor",
  "inspect",
  "snapshot",
  "perturb",
  "measure",
  "reset",
] as const;
type Capability = (typeof capabilities)[number];
export function needsActionEvidence(required: readonly Capability[]) {
  return required.some((c) => ["interact", "monitor", "perturb", "reset"].includes(c));
}
// These are observation profiles. A named profile is never evidence that
// the tool is installed or that any of its capabilities were exercised.
export const profiles = {
  cli: ["interact", "observe", "measure"],
  terminal: ["interact", "observe", "monitor", "snapshot", "measure", "reset"],
  browser: ["interact", "observe", "monitor", "snapshot", "inspect", "measure", "reset"],
  api: ["interact", "observe", "measure", "monitor"],
  filesystem: ["observe", "monitor", "snapshot", "inspect", "measure", "reset", "perturb"],
  database: ["observe", "inspect", "snapshot", "monitor", "interact", "reset", "perturb", "measure"],
  desktop: ["interact", "observe", "monitor", "snapshot", "measure", "reset"],
  mobile: ["interact", "observe", "monitor", "snapshot", "measure", "reset"],
  structure: ["inspect", "observe", "measure"],
  judgment: ["observe", "inspect"],
  experiment: ["interact", "observe", "measure", "perturb", "reset", "monitor", "snapshot", "inspect"],
} satisfies Record<string, Capability[]>;
const kinds = [
  "existence",
  "functionality",
  "negative",
  "structural",
  "state",
  "temporal",
  "integrity",
  "performance",
  "visual",
  "experiential",
  "compatibility",
  "cross-cutting",
] as const;
const views = ["rendered", "semantic", "geometric", "behavioral", "operational", "experiential"] as const;
type Surface = keyof typeof profiles;
type Kind = (typeof kinds)[number];
export type Strategy = {
  kind: Kind;
  depth: number;
  surfaces: Surface[];
  scenarios: string[];
  evidence: string[];
  environments: string[];
  views: (typeof views)[number][];
  rubric: string[];
  fault: string;
};
const string = { type: "string" };
const list = (values?: readonly string[]) => ({
  type: "array",
  items: values ? { ...string, enum: values } : string,
});
const fields = {
  kind: { ...string, enum: kinds },
  depth: { type: "integer", enum: [1, 2, 3, 4] },
  surfaces: list(Object.keys(profiles)),
  scenarios: list(),
  evidence: list(),
  environments: list(),
  views: list(views),
  rubric: list(),
  fault: string,
};
export const strategySchema = {
  type: "object",
  additionalProperties: false,
  properties: fields,
  required: Object.keys(fields),
};
const interactiveSurfaces = Object.entries(profiles)
  .filter(([, capabilities]) => (capabilities as readonly Capability[]).includes("interact"))
  .map(([surface]) => surface);

export const capabilityGuide = "Distinguish a fixed result (kind structural) from a transition (state). Preserve prohibitions even for structural checks. Use structural for a forbidden property fully observable in a fixed artifact. Reserve negative for forbidden behavior needing interaction, even when the main method is logical, because edge cases exercise it. For scenario tests of state, negative, functionality, temporal or performance requirements, including generated edge and joint scenarios, plan a genuine interaction on an applicable surface (" + interactiveSurfaces.join(", ") + "). File inspection alone cannot exercise behavior. Never add unsupported surfaces or weaken a behavioral check.";

export const relevanceGuide = `${capabilityGuide} Use the least costly evidence that detects each real defect. Group compatible observations, keep distinct claims and independent controls. A test tool is not a deliverable. Set views=[] unless the requested outcome involves a user interface. Choose surfaces for the behavior under test (api for a callable function, cli for a command, terminal for terminal interaction). Launching a test from a shell does not itself require a terminal interface. Do not require a separate viewer, environment, tool or workflow without a source or risk basis. Keep written quantities in words in groups, numeric comparisons require literal source digits.`;

// Resolve contradictory method metadata only on new, direct, static proposals.
// Never edit an approved contract or remove any source clause, check or risk floor.
export function alignStrategy(part: Part, source: string) {
  const plan = part.strategy;
  if (
    !plan?.views.length ||
    part.level === "F1" ||
    plan.depth > 2 ||
    !["existence", "structural"].includes(plan.kind) ||
    !plan.surfaces.every((s) => s === "structure" || s === "filesystem") ||
    !plan.views.every((v) => v === "operational" || v === "semantic") ||
    plan.environments.length ||
    plan.rubric.length ||
    floor(source, plan.kind) > 2
  )
    return;
  const context = [source, ...(part.checks ?? []), ...plan.scenarios, ...plan.evidence, plan.fault].join(" ");
  if (
    /\b(?:ui|ux|gui|tui|interfaces?|view(?:er|s)?|screens?|terminal|cli|browser|display\w*|render\w*|visual\w*|interact\w*|accessibility|keyboard|click\w*|layout|preview|visible|web\w*|desktop|mobile|apps?|pages?|windows?|buttons?|menus?)\b/i.test(
      context,
    )
  )
    return;
  part.strategy = { ...plan, views: [] };
  return true;
}

export const strategyGuide = `For each part define its verification strategy BEFORE building. Split checks into single claims, separate parts for different methods. E.g. authorized private logged CSV export: export succeeds, unauthorized denial when required, sensitive fields absent, every export logged. Keep alternatives, conditions and exceptions. Use original rules as authority, never the implementation. kind=primary property. depth 1 simple inspection, 2 behavior and applicable negative/boundary/integration cases, 3 data integrity or significant effects (two independent methods and isolated fault controls), 4 critical access/sensitive data/safety (independent isolated expert review and formal analysis where feasible). For one fixed artifact group closely linked attributes in one source row, with a separate check per property, unless the source defines distinct rules. For a fixed document or static artifact prefer structure, depth 1 or 2 and a direct read. Integrity means corruption under failure, not matching fixed text. Avoid redundant combined checks. Name surfaces and short concrete scenarios (include distinct access paths, invalid input, interruption, recovery where applicable), required direct evidence, special environments only, relevant UI views (include actual effects of interaction), rubric questions for judgment, fault=a specific wrong result to catch. No invented obligations. Check the exact event in the source. Distinguish attempts from actual effects, including brief effects. Compare changes against an observed baseline. Always supply nonempty surfaces, scenarios, evidence and fault. Use [] only for irrelevant environments, views or rubric. Include user-only prerequisites in questions. Preserve unchanged strategies.`;
export function strategy(raw?: Strategy) {
  if (raw === undefined) return;
  if (
    !raw ||
    !kinds.includes(raw.kind) ||
    ![1, 2, 3, 4].includes(raw.depth) ||
    !["surfaces", "scenarios", "evidence", "environments", "views", "rubric"].every((k) => {
      const a = raw[k as keyof Strategy];
      return (
        Array.isArray(a) && a.length <= 24 && a.every((x) => typeof x === "string" && x.trim() && x.length <= 300)
      );
    }) ||
    !raw.surfaces.length ||
    !raw.surfaces.every((x) => Object.hasOwn(profiles, x)) ||
    !raw.views.every((x) => views.includes(x)) ||
    !raw.scenarios.length ||
    !raw.evidence.length ||
    typeof raw.fault !== "string" ||
    !raw.fault.trim() ||
    raw.fault.length > 400
  )
    throw new ReviewValidationError("Incomplete verification strategy. Review the scenarios, observation methods and example defect.");
  return raw;
}
export const fingerprint = (v: unknown) => digest(JSON.stringify(v));
export const environment = () => [process.platform, process.arch, process.version, process.cwd()];
export type Policy = {
  terminalBehavior?: true;
  literalLabels?: true;
  seal?: string;
  request?: string;
  reviews?: string[];
  calls?: number;
  tokens?: number;
  version: 1;
  source: string;
  criteria: string[];
  authority?: string;
};
export function expertKey() {
  const key = process.env.RELAY_VERIFIER_PUBLIC_KEY;
  if (!key) return;
  try {
    if (
      createPublicKey({ key: Buffer.from(key, "base64"), format: "der", type: "spki" }).asymmetricKeyType ===
      "ed25519"
    )
      return key;
  } catch {}
  throw Error("RELAY_VERIFIER_PUBLIC_KEY must contain a base64 Ed25519 public key (SPKI).");
}
export function policy(request: string): Policy {
  return {
    version: 1,
    request: request.length <= 1200 || localList(request) ? request : undefined,
    source: digest(request),
    terminalBehavior: true,
    literalLabels: true,
    criteria: [],
    authority: expertKey(),
  };
}
// A closed list of labels in a static deliverable is data. Only remove
// standalone operation names from the risk scan, never the underlying rule.
// Ambiguous text, compound tasks and security-sensitive wording retain the
// normal floor. Existing policies keep their original approved contracts.
function labelRiskText(text: string) {
  const match = /^([^.:;!?\r\n]+):([^.:!?\r\n]+)\.?$/u.exec(text);
  if (!match) return text;
  const [, heading, body] = match;
  if (!/\b(?:report|table|document|glossary|list|catalog|dictionary)\s+(?:must|shall)\s+(?:contain|include|list|show)\b/i.test(heading) ||
      !/\blabels?\b/i.test(heading) || !/\b(?:exact|literal)\b/i.test(heading)) return text;
  const entries = body.split(";");
  if (entries.length < 2) return text;
  const labels = new Set<string>();
  const values: string[] = [];
  for (const entry of entries) {
    const pair = /^\s*([\p{L}\p{N}_-]+)\s*=\s*([\p{L}\p{N}_-]+)\s*$/u.exec(entry);
    if (!pair || labels.has(pair[1].toLowerCase())) return text;
    labels.add(pair[1].toLowerCase());
    values.push(pair[2]);
  }
  return heading + ": " + values.join("; ");
}

export function floor(text: string, kind: Kind, literalLabels = false) {
  if (
    /\b(?:unauthori[sz]ed|authori[sz]ation|authentication|mfa|passwords?|confidential|sensitive data|access control|patient safety|private keys?|credentials?|personal data)\b/i.test(
      text,
    )
  )
    return 4;
  if (
    /\b(?:dry[- ]run|delet(?:e|ion)|corrupt|rollback|data loss|overwrite|transactions?|destructive)\b/i.test(literalLabels ? labelRiskText(text) : text)
  )
    return 3;
  return ["existence", "structural"].includes(kind) ? 1 : 2;
}
const unique = <T>(a: T[]) => [...new Set(a)];
function defaults(c: Check, r: Requirement): Strategy {
  const judgment = c.level === "F1",
    staticCheck = c.method === "structure";
  const kind = staticCheck
    ? "structural"
    : c.method === "visual"
      ? "visual"
      : judgment
        ? "experiential"
        : c.method === "time"
          ? "temporal"
          : r.meaning?.kind === "prohibited"
            ? "negative"
            : "functionality";
  return {
    kind,
    depth: 1,
    surfaces: [staticCheck ? "structure" : judgment ? "judgment" : "experiment"],
    scenarios: [c.expected],
    evidence: [
      staticCheck
        ? "Inspect actual contents"
        : judgment
          ? "Direct assessment against the quoted criteria"
          : "Observe the actual outcome",
    ],
    views: c.method === "visual" ? ["rendered"] : [],
    environments: [],
    rubric: [],
    fault: "The requested outcome is missing or reversed",
  };
}
export function contract(spec: Specification, c: Check) {
  const ids = c.workflow?.map((p) => p.id) ?? [c.requirement];
  const rows = ids.map((id) => spec.requirements!.find((r) => r.id === id)!);
  const plans = rows.flatMap((r) =>
    (r.meaning?.formalization?.parts ?? [])
      .filter(
        (p: Part) => c.workflow || c.challenge || c.discovery || (p.quote === c.quote && p.method === c.method),
      )
      .flatMap((p) => (p.strategy ? [p.strategy] : [])),
  );
  if (!plans.length) plans.push(defaults(c, rows[0]));
  const source = rows.map((r) => ({
    id: r.id,
    revision: r.revision,
    source: r.source,
    quote: r.quote,
    condition: r.meaning?.condition,
    exception: r.meaning?.exception,
  }));
  const wording = source.map((s) => s.quote).join(" ");
  const literalLabels = spec.protocol?.literalLabels === true && !spec.files.length && rows[0]?.source === "P" &&
    spec.protocol.request === wording &&
    rows.length === 1 && !c.workflow && !c.discovery && c.method === "structure" &&
    plans.every(p => p.kind === "structural" && p.surfaces.length &&
      p.surfaces.every(s => s === "structure" || s === "filesystem"));
  const depth = Math.max(
    ...plans.map((p) =>
      Math.max(
        p.depth,
        floor(wording, p.kind, literalLabels),
        p.kind === "integrity" && p.surfaces.some((s) => !["structure", "filesystem", "judgment"].includes(s))
          ? 3
          : 1,
      ),
    ),
    c.workflow || c.challenge ? 2 : 1,
  );
  const surfaces = unique(plans.flatMap((p) => p.surfaces));
  const scenarios = unique([
    ...(c.workflow || c.discovery || c.challenge ? [c.expected] : []),
    ...plans.flatMap((p) => p.scenarios),
  ]);
  const criteria = unique(plans.flatMap((p) => p.rubric));
  if (c.level === "F1" && !criteria.length)
    criteria.push("What in the actual work demonstrates “" + c.quote + "”? What detracts from it?");
  const representations = unique(plans.flatMap((p) => p.views));
  if (c.method === "visual" && !representations.includes("rendered")) representations.push("rendered");
  // A terminal can host a test without being the product under test.
  // Keep the behavioral obligation, including any requested UI interaction.
  // Older sealed plans retain their original wording and identity.
  const terminalScenario = spec.protocol?.terminalBehavior && c.method === "scenario" &&
    surfaces.includes("terminal") && !representations.length &&
    !surfaces.some(s => ["desktop", "mobile", "browser"].includes(s));
  if (
    !terminalScenario && surfaces.some((s) => ["terminal", "desktop", "mobile", "browser"].includes(s)) &&
    c.method === "scenario" &&
    !representations.includes("behavioral")
  )
    representations.push("behavioral");
  const evidence = unique(plans.flatMap((p) => p.evidence));
  const capabilities: Capability[] = ["observe"];
  if (c.method === "structure") capabilities.push("inspect");
  const fixed = plans.every(
    (p) =>
      p.surfaces.every((s) => ["structure", "filesystem", "judgment"].includes(s)) &&
      !["negative", "state", "performance", "temporal", "functionality"].includes(p.kind),
  );
  if (c.method === "scenario" && !fixed && !plans.every((p) => ["structural", "existence"].includes(p.kind)))
    capabilities.push("interact");
  if (["time", "numeric"].includes(c.method)) capabilities.push("measure");
  if (depth >= 3) {
    capabilities.push("perturb", "reset");
    if (!surfaces.includes("experiment")) surfaces.push("experiment");
  }
  if (/\bdry[- ]run\b/i.test(wording) && /\b(?:files?|disk|director(?:y|ies)|filesystem)\b/i.test(wording)) {
    for (const s of ["cli", "filesystem"] as const) if (!surfaces.includes(s)) surfaces.push(s);
    capabilities.push("snapshot", "monitor");
    evidence.push(
      "Command output and exit status",
      "Before and after target snapshots",
      "Uninterrupted target event trace, including temporary writes",
    );
  }
  // An expert signs the independent assessment after collection. A
  // builder-provided output line cannot stand in for that signature.
  if (c.workflow)
    evidence.push(
      fixed
        ? "Inspect all linked properties in the same artifact"
        : "One ordered run from the initial state through all linked outcomes",
    );
  if (/\b(?:every|all|never|each)\b/i.test(wording))
    evidence.push("Inventory and applicable paths including discoveries");
  const faults = unique(plans.map((p) => p.fault));
  const obligations = unique([
    ...scenarios.filter((x) => x !== c.expected).map((x) => "Case: " + x),
    ...surfaces.map((x) => "Surface: " + x),
    ...capabilities.map((x) => "Capability: " + x),
    ...evidence.map((x) => "Observe: " + x),
    ...plans.flatMap((p) => p.environments).map((x) => "Environment: " + x),
    ...(terminalScenario ? ["Behavior: exercise the declared scenario through the terminal and observe its actual outcome. Test any requested user interface directly."] : []),
    ...representations.map((x) => "UI: " + x),
    ...criteria.map((x) => "Review: " + x),
    ...(depth >= 3
      ? ["Isolated known-good control accepted", ...faults.map((x) => "Isolated fault detected: " + x)]
      : []),
  ]);
  const claim = {
    claim: c.id.replace("VER", "CLM"),
    version: c.version,
    effective: c.effective,
    expected: c.expected,
    oracle: { authority: "reviewed source", request: spec.protocol!.source, source },
    method: c.method,
    kinds: unique(plans.map((p) => p.kind)),
    depth,
    surfaces,
    capabilities,
    obligations,
    faults,
    acceptance: "All applicable observations current, independently supported and unopposed",
    maxRecovery: 1,
    expertReview:
      depth >= 4
        ? "Review isolation, fault analysis and formal verification or its feasibility limits"
        : undefined,
    expert: depth >= 4 ? spec.protocol?.authority : undefined,
  };
  return { ...claim, identity: fingerprint(claim) };
}
export type Contract = ReturnType<typeof contract>;
export function compactContract(v: Contract) {
  return { depth: v.depth, required: v.obligations, faults: v.faults };
}
export function readiness(v: Contract) {
  if (v.depth >= 4 && !v.expert)
    return "An independent expert verifier is required. Configure its public key before approving.";
  const absent = v.capabilities.filter(
    (cap) => !v.surfaces.some((s) => (profiles[s] as readonly string[]).includes(cap)),
  );
  if (absent.length) return "No selected adapter can " + absent.join(", ") + ".";
}
function rowsLabel(spec: Specification, c: Check) {
  if (spec.requirements?.some((r) => r.id === c.requirement && r.meaning?.state === "not_applicable"))
    return "Review exclusion";
  return (c.workflow?.map((p) => p.id) ?? [c.requirement]).every((id) =>
    ["required", "prohibited", "constraint"].includes(
      spec.requirements?.find((r) => r.id === id)?.meaning?.kind ?? "",
    ),
  )
    ? "Required"
    : "Advisory";
}
export function criteria(spec: Specification) {
  return (spec.verification?.checks ?? [])
    .filter((c) => !c.retired && !c.discovery)
    .map((c) => {
      const v = contract(spec, c);
      return [
        v.claim,
        c.requirement,
        rowsLabel(spec, c),
        "A" + v.depth,
        v.expected,
        c.method,
        ...v.obligations.filter((x) => !x.startsWith("Capability: ") && !x.startsWith("Isolated ")),
        "Detect " + v.faults.join(" / "),
        v.expertReview,
        v.expert ? "Expert key " + fingerprint(v.expert).slice(0, 16) : "",
        readiness(v),
      ]
        .filter(Boolean)
        .join(" · ");
    });
}
export function core(spec: Specification) {
  return fingerprint(
    (spec.verification?.checks ?? [])
      .filter((c) => !c.retired && !c.discovery)
      .map((c) => {
        const { identity, version, ...v } = contract(spec, c);
        return fingerprint(v);
      })
      .sort(),
  );
}
export function planLines(spec?: Specification, includeCriteria = true) {
  return spec?.protocol?.criteria.length
    ? [
        "## How I will check the work",
        "Every required check needs current independent evidence. One focused retry is allowed. New paths inherit these rules. A1 checks the artifact, A2 exercises relevant cases, A3 adds two methods and isolated fault controls, A4 adds independent expert review.",
        ...(includeCriteria ? spec.protocol.criteria : []),
      ]
    : [];
}
