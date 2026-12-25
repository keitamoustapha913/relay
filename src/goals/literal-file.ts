import { core } from "./contracts.ts";
import { digest, safeText, type Snapshot } from "./evidence.ts";
import type { Request, Verdict } from "./adequacy.ts";
import type { Specification } from "./specification.ts";

// Deliberately small grammar. The approved original supplies BOTH the name
// and expected bytes. Never extract either from worker reports or examples.
export function literalFile(spec: Specification, project?: Snapshot) {
  const p = spec.protocol,
    request = p?.request;
  if (
    !project?.root ||
    !project.modified ||
    project.limited ||
    !request ||
    !safeText(request) ||
    digest(request) !== p.source ||
    !spec.verification ||
    !spec.requirements?.length ||
    spec.files?.length ||
    spec.clarifications?.length ||
    spec.changes?.length ||
    spec.discoveries?.length ||
    spec.integrityIssue ||
    !p.seal ||
    p.seal !== core(spec)
  )
    return;
  const match =
    /^(?:Create|Write) ([a-z0-9_][a-z0-9_.-]*\.[a-z0-9]+) containing exactly one line that says ([^\r\n\u2028\u2029]+)$/i.exec(
      request,
    );
  if (!match) return;
  const [, file, line] = match;
  if (
    line.trim() !== line ||
    /["“”`]|^[']|[']$|[;:]|\b(and|also|then|unless|except|without|must|should|or)\b|[.!?]\s/i.test(line)
  )
    return;
  if (
    spec.requirements.some(
      (r) =>
        r.revision !== 1 ||
        r.source !== "P" ||
        r.match !== "exact" ||
        !r.quote ||
        !request.includes(r.quote) ||
        !r.meaning ||
        !["required", "constraint"].includes(r.meaning.kind) ||
        (r.meaning.state && r.meaning.state !== "specified") ||
        r.meaning.condition ||
        r.meaning.exception ||
        r.meaning.governs?.length ||
        r.meaning.scope?.allOf.length,
    )
  )
    return;
  if (
    !spec.requirements.some((r) => r.quote.includes(file)) ||
    !spec.requirements.some((r) => r.quote.includes(line)) ||
    !spec.requirements.some((r) => /exactly one line/i.test(r.quote))
  )
    return;
  const root = project.root;
  const actual = project.files.get(file);
  const bytes = Buffer.byteLength(actual ?? "");
  const matches = (value?: string) => value === line || value === line + "\n" || value === line + "\r\n";
  const valid = matches(actual);
  // Only accept redundant diagnostics we can independently reconcile.
  const agrees = (output: string) => {
    const path = root + "/" + file;
    return output.split("\n").every((s) => {
      if (
        s === line ||
        s === root ||
        s === path ||
        s === path + " regular file" ||
        s === file + " regular file " + bytes + " bytes" ||
        (actual === line + "\n" &&
          (s === file + " matches the full sentence and line ending" || s.replace(/^ *1\t/, "") === line + "$")) ||
        s === "Files - and " + file + " are identical"
      )
        return true;
      if (/^(?:Python|(?:stat|cat) \(GNU coreutils\)|(?:diff|cmp) \(GNU diffutils\)) [\d.]+$/.test(s)) return true;
      if (s.endsWith(" " + file) && /^-[rwx-]{9} \d+ \S+ \S+ \d+ \w+ +\d+ [\d:]+ [\w.-]+$/.test(s))
        return Number(s.split(/ +/)[4]) === bytes;
      if (s.startsWith(path + " file= True ")) {
        const absent = /^([\w.-]+) exists= False$/.exec(s.slice((path + " file= True ").length));
        return !!absent && !project!.files.has(absent[1]);
      }
      const description = (value: string) =>
        "b'" + value.replaceAll("\r", "\\r").replaceAll("\n", "\\n") + "' lines= 1 blank= 0 exact= True";
      return (
        s === "saved " + description(actual ?? "") || s === "in memory without line ending " + description(line)
      );
    });
  };
  return { file, line, actual, valid, agrees, bytes, absent: (name: string) => !project.files.has(name) };
}

// Only simple descriptions of file properties are eligible. Unknown terms,
// quantities, identifiers or methods go through the ordinary independent review.
const staticWords = new Set(
  `
  a an and all are as at by for from in into is it its of on or that the this to with which
  file files filename named name exists existence location type regular workspace requested
  complete entire full saved correct correctly contents content text sentence line lines single one
  exactly exact character characters compare compares match matches matching read inspect open
  locate count including blank spaces punctuation capitalization words wording final period hyphen
  hyphens two command same linked properties artifact supplied first ending has contains contain
  additional missing extra different only wrong empty omits uses before after slash trailing
  filesystem structure capability surface case observe measure check
`
    .toLowerCase()
    .trim()
    .split(/\s+/),
);

function staticProperty(value: string, file: string, line: string) {
  const words = value
    .replaceAll(file, "file")
    .replaceAll(line, "sentence")
    .toLowerCase()
    .replace(/\b[\w-]+\.\w+\b/g, "filename")
    .split(/[\s.,:;()\-]+/)
    .filter(Boolean);
  return words.every(
    (w) =>
      staticWords.has(w) ||
      line
        .toLowerCase()
        .split(/[^a-z]+/)
        .includes(w),
  );
}

// A receipt is never trusted as the oracle. Unrecognized prose gets the
// semantic reviewer, even when the file itself appears correct.
const reportWords = new Set(
  `
  a an all every uses alone also and are as at before both by for from in including into is it its of on only
  that the this there to with was were has have contains containing
  file filename named name exists location type regular workspace requested opened read saved
  complete entire full correct correctly contents content text sentence line lines single one
  exactly exact character characters compared comparison match matches matched matching appears
  count counted counting spaces punctuation capitalization words wording final period hyphens
  command same supplied first ending endings includes found present nonempty populated
  standard normal produced leaves follows appear appeared allowed accepts either valid
  successfully stands closing preserves last immediately precede resolved numbered displayed
  required chosen form starts ends confirmed shows showed contains belongs satisfies break creates
  still remained copy temporary unchanged checked reading had identical at path visible
`
    .toLowerCase()
    .trim()
    .split(/\s+/),
);

function consistent(statement: string, f: NonNullable<ReturnType<typeof literalFile>>) {
  if (/\bperiod\b/i.test(statement) && !f.line.endsWith(".")) return false;
  if (/\bhyphens\b/i.test(statement) && !f.line.includes("--")) return false;
  const normalized = statement
    .replaceAll(f.line, "sentence")
    .replaceAll(f.file, "file")
    .replaceAll("." + f.file.split(".").at(-1) + " ending", "file ending")
    .replace(/\b(?:Python|GNU \w+) [\d.]+/g, "")
    .replaceAll(f.bytes + " bytes", "")
    .replace(/\b(?:line 1|1 line)\b/g, "line")
    .replace(/([\w-]+\.\w+) is absent/g, (phrase, name) => (f.absent(name) ? "" : phrase))
    .replace(
      /\bno (?:second line or trailing blank line|second line appeared|blank lines|additional line|heading line)\b/gi,
      "",
    )
    .replace(/\bwithout (?:a heading or extra (?:text|explanation)|a heading|a final line ending)\b/gi, "")
    .replace(/\b(?:zero blank lines|blank-line count was zero|a second version was unnecessary)\b/gi, "")
    .replace(/\bneither the period nor a hyphen was missing\b/gi, (phrase) =>
      f.line.includes("--") ? "" : phrase,
    )
    .replace(/\b(?:both|two) hyphens\b/gi, "hyphens")
    .toLowerCase();
  const words = normalized.split(/[ ,.\-]+/).filter(Boolean);
  const literalWords = [f.file.split(".")[0], ...f.line.split(/[^a-z]+/i)].map((w) => w.toLowerCase());
  if (
    /\b(?:not|no|wrong|incorrect|missing|false|blank|extra|empty|absent|never|different|failure|failed|two|three|zero)\b/.test(
      normalized,
    )
  )
    return false;
  return words.every((w) => reportWords.has(w) || (literalWords.includes(w) && /^[a-z]+$/.test(w)));
}

export function literalVerdict(
  f: NonNullable<ReturnType<typeof literalFile>>,
  r: Request,
  output: string,
  other?: string,
): Verdict | undefined {
  const v = r.contract;
  const scope = r.scope as { priorFailure?: string; challenge?: { limits?: unknown[] } };
  const c = r.claim as {
    artifact?: string;
    limitation?: string;
    observed?: string;
    facts?: string;
    measurement?: string;
    probe?: { finding: string; reason: string; measurements?: unknown[] };
    workflow?: { outcomes: { observed: string }[] };
  };
  if (
    !v ||
    ("result" in r.target && r.target.result !== "passed") ||
    !f.valid ||
    scope.priorFailure ||
    c.limitation ||
    (c.artifact && c.artifact !== f.file) ||
    !f.agrees(output) ||
    (other && !f.agrees(other)) ||
    scope.challenge?.limits?.length ||
    (scope.challenge && (c.probe?.finding !== "rule held" || c.probe.measurements?.length)) ||
    !v.kinds.every((k) => k === "structural" || k === "existence") ||
    v.obligations.some((o) => !/^(Case|Observe|Surface|Capability): /.test(o))
  )
    return;
  if (c.facts) {
    let facts;
    try {
      facts = JSON.parse(c.facts);
    } catch {
      return;
    }
    if (
      !facts ||
      !v.expected.startsWith(f.file.split(".")[0].replaceAll("-", "_") + "_") ||
      Object.keys(facts).length !== 1 ||
      facts[v.expected] !== true ||
      !/^(?:has_exactly_one_line|line_matches_requested_(?:sentence|text)_exactly|exists|matches_exact_text)$/i.test(
        v.expected.slice(f.file.split(".")[0].length + 1),
      )
    )
      return;
  }
  // An unfamiliar property, measurement or contradictory report needs a reader.
  const requirements = [...v.obligations, ...v.faults];
  if (!c.facts && !scope.challenge) requirements.push(v.expected);
  if (!requirements.every((value) => staticProperty(value, f.file, f.line))) return;
  if (
    /\b(?:encrypted|signed|permissions?|owner|runtime|network|timestamp|executable|encoding|run script|exposed|leaked|deleted|replaced|removed|chmod|unauthorized|malware)\b/i.test(
      v.expected.replaceAll(f.line, ""),
    )
  )
    return;
  if (
    scope.challenge &&
    !v.expected.includes(f.file) &&
    !/\b(?:file|line|text|sentence|name|contents?|hyphens?|wording|period)\b/i.test(v.expected)
  )
    return;
  const statements = [
    c.observed,
    c.measurement,
    c.probe?.reason,
    ...(c.workflow?.outcomes ?? []).map((x) => x.observed),
  ].filter(Boolean) as string[];
  if (!statements.length || !statements.every((s) => consistent(s, f))) return;
  return {
    outcome: "met",
    conclusion: "supported",
    facts: [1],
    citations: v.obligations.map(() => 1),
    observed:
      "The requested regular file contains one matching line (" +
      f.bytes +
      " bytes, " +
      (f.actual === f.line
        ? "no final line break"
        : f.actual?.endsWith("\r\n")
          ? "Windows line break"
          : "standard line break") +
      ").",
    reason: "Relay compared the full saved file and its name with the original request.",
    concern: "none",
    rule: "",
    basis: "primary",
    assumptions: "",
    relevance: "yes",
    adequacy: "adequate",
    coverage: "complete",
    counterexample: "",
    missing: "",
    recommendation: "",
    ...(scope.challenge ? { edge: "confirmed" as const } : {}),
  };
}
