import { safeFile } from "../adaptive/schedule.ts";
import { digest, privateFile, safeText } from "./evidence.ts";
import { jsonValue, type DataCheck, type Predicate, type Scalar } from "./data-checks.ts";
import type { Specification } from "./specification.ts";
import type { Contract } from "./contracts.ts";

type FileTest =
  | { op: "exists" | "unchanged" | "nonempty" }
  | { op: "contains" | "excludes" | "exact" | "heading"; value: string }
  | { op: "lines" | "bytes" | "permissions"; value: number; comparison: "exactly" | "at least" | "at most" };
export type LocalRule =
  | { kind: "file"; path: string; test: FileTest }
  | { kind: "json" | "csv"; path: string; data: DataCheck; preserve: boolean }
  | { kind: "reference"; path: string; reference: string; uniqueRows: boolean }
  | { kind: "directory"; path: string; files: string[] }
  | {
      kind: "command";
      command: string;
      exit: number;
      output?: string;
      comparison?: "contains" | "excludes";
      within?: number;
    }
  | { kind: "api"; command: string; url: string; status: number; data: DataCheck };

function pathOK(path: string) {
  return (
    !privateFile(path) &&
    safeFile(path) &&
    /^[\w][\w./-]*$/.test(path) &&
    !path.split("/").some((part) => part.startsWith("."))
  );
}
function predicate(text: string): Predicate | undefined {
  const simple: Record<string, "present" | "absent" | "unique" | "ascending" | "descending"> = {
    exist: "present",
    "be present": "present",
    "be absent": "absent",
    "be unique": "unique",
    "be sorted ascending": "ascending",
    "be sorted descending": "descending",
  };
  if (Object.hasOwn(simple, text)) return { op: simple[text] };
  const same = /^equal (?:field|column) ([a-zA-Z_][\w.-]*)$/.exec(text);
  if (same && !same[1].split(".").includes("")) return { op: "same", value: same[1] };
  const type = /^be (?:a |an )?(string|number|boolean|array|object|null)$/.exec(text);
  if (type) return { op: "type", value: type[1] };
  const match = /^(equal|be at least|be at most|contain exactly) (.+)$/.exec(text);
  if (!match) return;
  const value = jsonValue(match[2]);
  if (typeof value === "string" && !safeText(value)) return;
  if (match[1] === "contain exactly") {
    if (
      Array.isArray(value) &&
      value.length &&
      new Set(value).size === value.length &&
      value.every((x) => typeof x === "string" || typeof x === "number")
    )
      return { op: "members", value };
  } else if (match[1] === "equal") {
    if (value === null || typeof value !== "object") return { op: "equals", value: value as Scalar };
  } else if (typeof value === "number") return { op: match[1] === "be at least" ? "minimum" : "maximum", value };
}

function dataRule(text: string, csv: boolean): DataCheck | undefined {
  const count = /^must (?:have|contain) exactly (\d{1,8}) (?:rows?|records?|items?)$/.exec(text);
  if (count) return { field: "", each: false, test: { op: "count", value: Number(count[1]) } };
  const m = /^(?:(every) )?(column|field) ([a-zA-Z_][\w.-]*) must (.+)$/.exec(text);
  if (!m || m[3].split(".").includes("") || (csv && m[3].includes(".")) || (!csv && m[2] === "column")) return;
  const test = predicate(m[4]);
  if (
    csv &&
    test &&
    (["type", "minimum", "maximum"].includes(test.op) ||
      (test.op === "equals" && typeof test.value !== "string") ||
      (test.op === "members" && test.value.some((v) => typeof v !== "string")))
  )
    return;
  if (!test || (test.op === "same" && (test.value === m[3] || (csv && test.value.includes("."))))) return;
  const each = csv || !!m[1];
  if (!each && ["members", "unique", "ascending", "descending"].includes(test.op)) return;
  return { field: m[3], each, test };
}

// Bind only a complete, unambiguous single-line instruction. A period
// before a second sentence stays in the requested text. Never infer a
// required line ending from the worker or from the platform default.
export function singleLineSource(request: string) {
  if (!safeText(request) || /[\r\n\u2028\u2029]/.test(request)) return;
  const match = /^(?:Create|Write) ([a-z0-9_][a-z0-9_.-]*\.[a-z0-9]+) containing exactly one line that says (.+)$/i.exec(request);
  if (!match || !pathOK(match[1])) return;
  const [, file, body] = match;
  const end = /(?<=[.!?]) (End the line with a single (LF|CRLF) newline\.)$/i.exec(body);
  const line = end ? body.slice(0, end.index) : body;
  if (line.trim() !== line || /["“”`]|^[']|[']$|[;:]|\b(and|also|then|unless|except|without|must|should|or)\b|[.!?]\s/i.test(line)) return;
  const ending = end ? (end[2].toUpperCase() === "LF" ? "\n" : "\r\n") : undefined;
  return { file, line, ending };
}

// Compile a whole source clause, never an arbitrary substring of the planner's paraphrase.
export function compileRule(quote: string): LocalRule | undefined {
  if (quote.length > 300 || !safeText(quote) || /[\r\n]/.test(quote)) return;
  const literal = singleLineSource(quote);
  if (literal?.ending) return {
    kind: "file", path: literal.file, test: { op: "exact", value: literal.line + literal.ending },
  };
  const text = quote.replace(/\.$/, "");
  try {
    const dir = /^Directory (\S+) must contain files (\[.*\])$/.exec(text);
    if (dir && pathOK(dir[1])) {
      const names = jsonValue(dir[2]);
      if (
        Array.isArray(names) &&
        names.length &&
        names.length <= 8 &&
        new Set(names).size === names.length &&
        names.every((n) => typeof n === "string" && pathOK(n))
      )
        return { kind: "directory", path: dir[1], files: names.map((n) => dir[1] + "/" + n) };
    }
    const reference =
      /^(File|CSV) (\S+) must (match the original contents of|contain exactly the unique rows from) (\S+)$/.exec(
        text,
      );
    if (
      reference &&
      pathOK(reference[2]) &&
      pathOK(reference[4]) &&
      reference[2] !== reference[4] &&
      (reference[1] === "CSV") === reference[3].startsWith("contain")
    )
      return {
        kind: "reference",
        path: reference[2],
        reference: reference[4],
        uniqueRows: reference[1] === "CSV",
      };
    const file = /^(?:[Ff]ile )?([^ ]+) must (.+)$/.exec(text);
    if (file && pathOK(file[1])) {
      const path = file[1],
        rest = file[2];
      if (["exist", "be readable", "remain unchanged", "be nonempty"].includes(rest))
        return {
          kind: "file",
          path,
          test: {
            op:
              rest === "exist" || rest === "be readable"
                ? "exists"
                : rest === "be nonempty"
                  ? "nonempty"
                  : "unchanged",
          },
        };
      const literal = /^(contain|not contain|contain exactly|have heading) (".*")$/.exec(rest);
      if (literal) {
        const value = jsonValue(literal[2]);
        if (typeof value === "string" && value.length && safeText(value))
          return {
            kind: "file",
            path,
            test: {
              op:
                literal[1] === "contain"
                  ? "contains"
                  : literal[1] === "not contain"
                    ? "excludes"
                    : literal[1] === "have heading"
                      ? "heading"
                      : "exact",
              value,
            },
          };
      }
      const amount = /^(?:contain|have|be) (exactly|at least|at most) (\d{1,9}) (lines?|bytes?)$/.exec(rest);
      if (amount)
        return {
          kind: "file",
          path,
          test: {
            op: amount[3].startsWith("line") ? "lines" : "bytes",
            value: Number(amount[2]),
            comparison: amount[1] as "exactly" | "at least" | "at most",
          },
        };
      const mode = /^have permissions (0?[0-7]{3})$/.exec(rest);
      if (mode)
        return {
          kind: "file",
          path,
          test: { op: "permissions", value: parseInt(mode[1], 8), comparison: "exactly" },
        };
    }
    const structured = /^(JSON|CSV) ([^ ]+) (.+)$/.exec(text);
    if (structured && pathOK(structured[2])) {
      const csv = structured[1] === "CSV";
      const suffix = " and preserve all other fields";
      const preserve = !csv && structured[3].endsWith(suffix);
      const data = dataRule(preserve ? structured[3].slice(0, -suffix.length) : structured[3], csv);
      if (data && (!preserve || (!data.each && data.field)))
        return { kind: csv ? "csv" : "json", path: structured[2], data, preserve };
    }
    const cmd =
      /^Command "([a-zA-Z0-9_./-]+(?: [a-zA-Z0-9_./=-]+)*)" must (?:(print|include|exclude) (".*") and )?exit with code (\d{1,3})(?: within (\d{1,8}) ms)?$/.exec(
        text,
      );
    if (
      cmd &&
      Number(cmd[4]) < 124 &&
      !/(?:^| )(?:\.\.\/|\/)|(?:^|\s)(?:rm|sudo|su|chmod|chown|dd|shutdown|reboot|mkfs|curl|wget|eval|exec|printenv|env)(?: |$)/.test(
        cmd[1],
      )
    ) {
      const output = cmd[3] ? jsonValue(cmd[3]) : undefined;
      if (output !== undefined && (typeof output !== "string" || !safeText(output) || /[\r\n]/.test(output)))
        return;
      return {
        kind: "command",
        command: cmd[1],
        exit: Number(cmd[4]),
        within: cmd[5] ? Number(cmd[5]) : undefined,
        comparison: cmd[2] === "include" ? "contains" : cmd[2] === "exclude" ? "excludes" : undefined,
        output: typeof output === "string" ? output : undefined,
      };
    }
    const api =
      /^GET (https?:\/\/[\w.-]+(?::\d+)?(?:\/[\w./-]*)?) must return HTTP ([1-5]\d\d) and JSON (.+)$/.exec(text);
    if (api) {
      const data = dataRule(api[3].replace(/ equal to /, " must equal "), false);
      if (data && new URL(api[1]).hostname && !api[1].includes(".."))
        return {
          kind: "api",
          url: api[1],
          command: "curl -q -sS -i --max-time 5 " + api[1],
          status: Number(api[2]),
          data,
        };
    }
  } catch {
    return;
  }
}
export function methodForRule(rule: LocalRule) {
  if (rule.kind === "directory") return "wc -c " + rule.files.join(" ");
  return "path" in rule ? "cat " + rule.path : rule.command;
}
export function template(rule: LocalRule) {
  const command = "command" in rule;
  return {
    surface: command ? (rule.kind === "api" ? "api" : "cli") : "filesystem",
    method: command ? "scenario" : "structure",
    evidence: command
      ? "Complete command result"
      : rule.kind === "directory"
        ? "Requested file inventory"
        : "Complete file contents",
    fault: "The result differs from the quoted requirement",
  };
}
// A forbidden outcome for a fixed artifact is disproved by checking the
// complete predicate on the actual artifact. For a live operation, require
// the very same invocation and a provably incompatible result.
function coversEdge(rule: LocalRule, example: string) {
  if ("path" in rule) return rule.kind !== "directory";
  try {
    if (rule.kind === "command") {
      const m = /^Command "([^"]+)" exits with code (\d{1,3})(?: but prints (".*"))?\.$/.exec(example);
      if (!m || m[1] !== rule.command || Number(m[2]) >= 124) return false;
      if (Number(m[2]) !== rule.exit) return true;
      if (!m[3] || rule.output === undefined) return false;
      const out = jsonValue(m[3]);
      if (typeof out !== "string") return false;
      if (rule.comparison === "excludes") return out.includes(rule.output);
      if (rule.comparison === "contains")
        return ![out, out + "\n", out + "\r\n"].some((s) => s.includes(rule.output!));
      return ![rule.output, rule.output + "\n", rule.output + "\r\n"].includes(out);
    }
    const m = /^The same GET returns HTTP ([1-5]\d\d)(?: with ([\w.-]+) set to (.+))?\.$/.exec(example);
    if (!m) return false;
    if (Number(m[1]) !== rule.status) return true;
    const t = rule.data.test;
    if (!m[3] || rule.data.field !== m[2] || rule.data.each || t.op !== "equals") return false;
    const actual = jsonValue(m[3]);
    return (actual === null || typeof actual !== "object") && t.value !== actual;
  } catch {
    return false;
  }
}
export function localProbe(id: string) {
  return {
    attempt: "Checked the complete result for " + id + ".",
    reason: "The full result satisfies the original rule for " + id + ".",
  };
}
// Only interpret a complete hypothetical artifact. The current file is
// still read independently. The planner's verdict must match the comparison.
function exactExample(rule: LocalRule, example: string) {
  if (rule.kind !== "file" || rule.test.op !== "exact") return;
  const prefix = rule.path + " = ";
  if (!example.startsWith(prefix)) return;
  const literal = example.slice(prefix.length);
  if (literal === "null") return false;
  try {
    const value = JSON.parse(literal);
    if (typeof value === "string" && value.isWellFormed() && JSON.stringify(value) === literal)
      return value === rule.test.value;
  } catch { /* Leave free text to the reviewer. */ }
}

// A period inside quoted data never ends a rule. Only accept a new
// segmentation if every sentence is a complete, independently parsed rule.
// Keep existing line boundaries for prose, ambiguous text and large inputs.
export function ruleClauses(request: string) {
  return request.split(/\r?\n/).flatMap(raw => {
    const line = raw.trim();
    if (line.length > 8192 || !/\.\s/.test(line) || compileRule(line)) return [line];
    const clauses: string[] = [];
    let quoted = false, start = 0;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (quoted && c === "\\") { i++; continue; }
      if (c === '"') quoted = !quoted;
      if (!quoted && c === "." && /[ \t]/.test(line[i + 1])) {
        clauses.push(line.slice(start, i + 1).trim());
        start = i + 1;
      }
    }
    if (quoted || !clauses.length) return [line];
    clauses.push(line.slice(start).trim());
    return clauses.every(clause => compileRule(clause)) ? clauses : [line];
  });
}

// Keep long prose out of per-check requests. A bounded list of fully
// recognized statements can retain the original binding for local evaluation.
export function localList(request: string) {
  if (request.length > 8192 || !safeText(request)) return false;
  const clauses = ruleClauses(request);
  return clauses.length > 1 && clauses.every(quote => !!compileRule(quote));
}

export function ruleFor(spec: Specification, v?: Contract) {
  const p = spec.protocol;
  if (
    !p?.request ||
    !v ||
    p.source !== digest(p.request) ||
    v.oracle.request !== p.source ||
    v.depth > 2 ||
    v.version !== 1 ||
    v.oracle.source.length !== 1 ||
    spec.files?.length ||
    spec.clarifications?.length ||
    spec.changes?.length ||
    spec.integrityIssue ||
    spec.discoveries?.length
  )
    return;
  const source = v.oracle.source[0];
  const row = spec.requirements?.find((r) => r.id === source.id);
  const m = row?.meaning;
  const check = spec.verification?.checks.find((c) => !c.retired && c.id === v.claim.replace("CLM", "VER"));
  const edge = check?.challenge;
  if (
    check?.workflow ||
    check?.discovery ||
    check?.uncertainScope ||
    row?.quote !== source.quote ||
    row?.revision !== source.revision
  )
    return;
  const rule = compileRule(source.quote);
  if (!rule) return;
  const exact = !!edge && rule.kind === "file" && rule.test.op === "exact";
  const matches = exact ? exactExample(rule, edge.example) : undefined;
  if (exact && (matches === undefined ||
      !["below", "equal", "above", "alternative", "behavior"].includes(edge.focus) ||
      !spec.review?.scenarios?.some(s => s.example === edge.example && s.focus === edge.focus &&
        s.targets.length === 1 && spec.requirements?.[s.targets[0]-1]?.id === source.id &&
        s.original === (matches ? "allowed" : "forbidden") && s.final === s.original))) return;
  const alternative = !exact && edge?.focus === "alternative";
  const aim = alternative || matches
    ? "Check for an unjustified restriction without requiring optional behavior"
    : "Check that this violation cannot occur";
  if (
    edge &&
    ((!exact && !alternative && edge.focus !== "behavior") ||
      edge.limits.length ||
      v.method !== "scenario" ||
      v.expected !== "Edge case (" + edge.focus + ", " + source.id + ") · " + aim + " · " + edge.example ||
      m?.formalization?.parts.length !== 1 ||
      m.formalization.parts[0].quote !== source.quote ||
      !v.obligations.includes("Case: " + source.quote))
  )
    return;
  if (
    !row ||
    row.match !== "exact" ||
    source.source !== "P" ||
    source.revision !== 1 ||
    !m ||
    !["required", "constraint", "prohibited"].includes(m.kind) ||
    m.state !== "specified" ||
    m.condition ||
    m.exception ||
    m.governs?.length ||
    m.scope?.allOf.length ||
    m.links.length ||
    !ruleClauses(p.request).includes(source.quote) ||
    (!edge && v.expected !== source.quote)
  )
    return;
  if (edge && !coversEdge(rule, edge.example)) return;
  if (alternative) {
    const m = /^([^ ]+) contains ("[^"\\]*")\.?$/.exec(edge.example);
    if (
      !m ||
      rule.kind !== "file" ||
      rule.path !== m[1] ||
      rule.test.op !== "contains" ||
      !m[2].slice(1, -1).includes(rule.test.value)
    )
      return;
  }
  const t = template(rule);
  if (
    !v.obligations.includes("Observe: " + t.evidence) ||
    (edge ? m.formalization?.parts[0]?.method !== t.method : v.method !== t.method) ||
    v.surfaces.length !== 1 ||
    v.surfaces[0] !== t.surface ||
    v.kinds.some((k) => !["existence", "structural", "functionality", "negative"].includes(k)) ||
    v.faults.length !== 1 ||
    v.faults[0] !== t.fault ||
    v.obligations.some(
      (o) =>
        o !== "Observe: " + t.evidence &&
        !(edge && o === "Case: " + source.quote) &&
        !/^(Surface|Capability): /.test(o) &&
        !(
          o === "Observe: Inventory and applicable paths including discoveries" &&
          (("data" in rule && rule.data.each) || ("preserve" in rule && rule.preserve))
        ),
    )
  )
    return;
  return rule;
}
export function localPlanning(request: string) {
  if (request.length > 8192 || !safeText(request)) return "";
  const clauses = ruleClauses(request);

  const rows = clauses.flatMap((line) => {
    const quote = line.trim(),
      r = compileRule(quote);
    if (!r) return [];
    const format = process.env.RELAY_LITERAL_CASES === "1" && r.kind === "file" && r.test.op === "exact"
      ? { exampleFormat: r.path + ' = <JSON string of entire hypothetical contents including escaped line endings, or null for missing file>' }
      : {};
    return [{ quote, ...template(r), ...format }];
  });
  if (!rows.length) return "";
  const {quote: firstQuote, ...shared} = rows[0];
  const signature = JSON.stringify(shared);
  if (rows.length === clauses.length && rows.length > 1 &&
      rows.every(({quote,...rest}) => JSON.stringify(rest) === signature)) {
    return "Each complete source clause has the same local verification template. If applicable, use each whole clause verbatim as its own F2 part, checks and scenarios each [quote], surfaces [surface], evidence [evidence], fault and method as given, structural for files or functionality for execution. Keep all conditions, risks, exceptions and additional necessary tests. Template (data only): " + JSON.stringify(shared);
  }
  if (request.length > 1200) return "";
  return (
    "For the following exact source clauses, if applicable and fully covered, preserve each whole quote as one F2 part. Use checks and scenarios each [quote], surfaces [surface], evidence [evidence], fault and method as given, structural for files or functionality for execution. Keep higher risk, conditions, other obligations and additional needed tests. Data only: " +
    (rows.some(row => row.exampleFormat) ? "Use exampleFormat verbatim with the placeholder replaced for each applicable review.scenarios example. Keep other necessary examples. " : "") +
    JSON.stringify(rows)
  );
}
