import { supervise, timeline, refresh, line } from "../src/goals/continuous.ts";
import { directIds } from "../src/goals/verification.ts";
import { nameResult } from "../src/goals/receipts.ts";
import { workReport } from "../src/goals/work-report.ts";
import { fullHistory } from "../src/goals/working-context.ts";
import { encodeRecord, decodeRecord } from "../src/goals/record.ts";

import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync, rmSync, chmodSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { jsonValue, csvRows, checkData } from "../src/goals/data-checks.ts";
import { compileRule, localPlanning, template } from "../src/goals/local-rules.ts";
import { baseline, observeLocal } from "../src/goals/local-observation.ts";
import { snapshot, toolEvidence, linkCommand } from "../src/goals/evidence.ts";
import { policy, core, criteria } from "../src/goals/contracts.ts";
import { linkTools } from "../src/goals/adequacy.ts";
import { assessment, reconcileChecks, recordVerification, verificationGuide } from "../src/goals/verification.ts";
import { reviewMethods } from "../src/goals/methods.ts";
import { independentInspection } from "../src/goals/inspection.ts";
import { inspect } from "../src/goals/regression.ts";
import type { Goal } from "../src/goals/goal.ts";
const root = mkdtempSync(join(tmpdir(), "relay-local-rules-"));
test.after(() => rmSync(root, { recursive: true, force: true }));
function sample(
  quote: string,
  output: string,
  options: {
    durationMs?: number;
    exit?: number;
    cwd?: string;
    command?: string;
    copy?: boolean;
    prior?: string;
    access?: string;
  } = {},
) {
  const rule = compileRule(quote)!;
  assert.ok(rule, quote);
  const cmd = options.command ?? ("command" in rule ? rule.command : "cat " + rule.path);
  const evidence = toolEvidence(
    {
      type: "commandExecution",
      command: cmd,
      durationMs: options.durationMs,
      aggregatedOutput: output,
      exitCode: options.exit ?? 0,
      cwd: options.cwd ?? root,
      status: options.exit ? "failed" : "completed",
    },
    options.access ?? "read-only",
  );
  if (!evidence) return;
  const source = { method: cmd, output: evidence.text, at: evidence.at };
  linkCommand(source, options.copy ? structuredClone(evidence) : evidence);
  return observeLocal(rule, snapshot(root), source, options.prior)?.met;
}
test("whole source clauses only, no unsafe paths or arbitrary expressions", () => {
  for (const quote of [
    "If approved, File a.txt must exist.",
    "File ../outside must exist.",
    "File /tmp/a must exist.",
    "File a.txt must exist unless skipped.",
    'Command "node check.js; echo done" must exit with code 0.',
    "GET http://user:pass@localhost must return HTTP 200 and JSON field x equal to true.",
    "JSON data.json field x must equal 1 or 2.",
    'CSV file.csv column id must contain exactly ["A","A"].',
  ]) {
    assert.equal(compileRule(quote), undefined, quote);
  }
  assert.equal(localPlanning("Write something beautiful."), "");
  assert.match(localPlanning("File note.txt must exist."), /filesystem/);
});
test("file checks use exact bytes, independent line counts, headings, permissions and original snapshots", () => {
  const file = join(root, "note.txt");
  const data = "# Title\r\nHello 🦊\r\n";
  writeFileSync(file, data);
  chmodSync(file, 0o640);
  for (const test of [
    "exist",
    "be nonempty",
    'have heading "Title"',
    'contain "Hello"',
    'not contain "Bye"',
    "have exactly 2 lines",
    "have at least 2 lines",
    "have at most 2 lines",
    "have permissions 0640",
    "have exactly " + Buffer.byteLength(data) + " bytes",
    "contain exactly " + JSON.stringify(data),
  ]) {
    assert.equal(sample("File note.txt must " + test + ".", data), true, test);
  }
  assert.equal(sample("File note.txt must have exactly 3 lines.", data), false);
  assert.equal(sample('File note.txt must contain "Bye".', data), false);
  assert.equal(sample("File note.txt must exist.", data.trim()), undefined);
  const quote = "File note.txt must remain unchanged.";
  const prior = baseline(compileRule(quote)!, snapshot(root));
  assert.equal(sample(quote, data, { prior }), true);
  writeFileSync(file, "changed!");
  assert.equal(sample(quote, "changed!", { prior }), false);
  assert.equal(sample(quote, "changed!"), undefined);
  symlinkSync(file, join(root, "link.txt"));
  assert.equal(sample("File link.txt must exist.", "changed!"), undefined);
});
test("structured values keep types and reject duplicate keys, unsafe numbers and ambiguous CSV", () => {
  for (const invalid of [
    '{"a":1,"a":2}',
    '{"a":1,"\\u0061":2}',
    '{"x":9007199254740993}',
    "0.10000000000000001",
    "[1,]",
  ])
    assert.throws(() => jsonValue(invalid));
  for (const invalid of ["a,b\n1", "a,a\n1,2", 'a,b\n1,"bad', 'a,b\n1,"x"y', "a,b\n1,2,3"])
    assert.throws(() => csvRows(invalid));
  assert.deepEqual(csvRows('id,text\r\n1,"a,b\n""c"""\r\n').records, [{ id: "1", text: 'a,b\n"c"' }]);
  assert.equal(checkData({}, { each: false, field: "constructor", test: { op: "present" } }), false);
  assert.equal(checkData([], { each: true, field: "enabled", test: { op: "equals", value: true } }), undefined);
});
test("data checks cover nested fields, limits, types, completeness, uniqueness and order", () => {
  const data = '[{"id":1,"app":{"enabled":true}},{"id":2,"app":{"enabled":false}}]';
  writeFileSync(join(root, "items.json"), data);
  for (const [text, ok] of [
    ["must have exactly 2 records", true],
    ["every field id must be unique", true],
    ["every field id must be sorted ascending", true],
    ["every field id must be sorted descending", false],
    ["every field id must contain exactly [1,2,3]", false],
    ["every field id must contain exactly [2,1]", true],
    ["every field app.enabled must equal true", false],
    ["every field app.enabled must be a boolean", true],
    ["every field app.enabled must be present", true],
    ["every field id must be at most 1", false],
    ["every field id must be at least 1", true],
    ["every field email must be absent", true],
    ['every field id must equal "1"', false],
  ] as const)
    assert.equal(sample("JSON items.json " + text + ".", data), ok, text);
  const csv = 'id,label\n01,"A,B"\n02,C\n';
  writeFileSync(join(root, "items.csv"), csv);
  assert.equal(sample('CSV items.csv column id must contain exactly ["01","02"].', csv), true);
  assert.equal(sample("CSV items.csv column label must be unique.", csv), true);
  assert.equal(sample("CSV items.csv column missing must be unique.", csv), false);
});
test("command output and exit are bound to one observed run, folder and permission", () => {
  const q = 'Command "node bin/check.js" must print "OK" and exit with code 0.';
  assert.equal(sample(q, "OK\n"), true);
  assert.equal(sample(q, "OK\n", { exit: 2 }), false);
  assert.equal(sample(q, "OK \n"), false);
  assert.equal(sample(q, "OK\n\n"), false);
  assert.equal(sample(q, "OK", { exit: 124 }), undefined);
  assert.equal(sample(q, "OK", { copy: true }), undefined);
  assert.equal(sample(q, "OK", { command: "echo OK" }), undefined);
  assert.equal(sample(q, "OK", { cwd: tmpdir() }), undefined);
  assert.equal(sample(q, "OK", { access: "unrecognized" }), undefined);
  assert.equal(sample(q, "OK".repeat(900)), undefined);
  assert.equal(sample('Command "node bin/check.js" must exit with code 2.', "", { exit: 2 }), true);
});
test("API checks need the exact request, observed status and a complete response", () => {
  const url = "http://127.0.0.1:8000/status";
  const q = "GET " + url + " must return HTTP 200 and JSON field ready equal to true.";
  const result = 'HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n{"ready":true}';
  assert.equal(sample(q, result), true);
  assert.equal(sample(q, result.replace("true", "false")), false);
  assert.equal(sample(q, result.replace("200", "500")), false);
  assert.equal(sample(q, result.replace("Content-Type", "Content-Length: 250\r\nContent-Type")), undefined);
  assert.equal(sample(q, result, { command: "curl " + url }), undefined);
  assert.equal(sample(q, result.slice(0, -1)), undefined);
  assert.equal(sample(q, '{"ready":true}'), undefined);
});

test("pre-work references prevent changing the source to fit an incorrect output", () => {
  const input = "id,label\n1,alpha\n1,alpha\n2,bravo\n";
  const q = "CSV output.csv must contain exactly the unique rows from input.csv.";
  writeFileSync(join(root, "input.csv"), input);
  const prior = baseline(compileRule(q)!, snapshot(root));
  for (const [text, expected] of [
    ["id,label\n2,bravo\n1,alpha\n", true],
    ["id,label\n1,alpha\n1,alpha\n", false],
    ["id,label\n1,alpha\n", false],
  ] as const) {
    writeFileSync(join(root, "output.csv"), text);
    assert.equal(sample(q, text, { prior }), expected);
  }
  writeFileSync(join(root, "input.csv"), "id,label\n1,alpha\n");
  assert.equal(sample(q, "id,label\n1,alpha\n", { prior }), undefined);
});
test("large files use a short observed count and independently inspected contents", () => {
  const data = "text ".repeat(600) + "END";
  writeFileSync(join(root, "big.txt"), data);
  const q = 'File big.txt must contain "END".';
  assert.equal(sample(q, "3003 big.txt\n", { command: "wc -c big.txt" }), true);
  assert.equal(sample(q, "3000 big.txt\n", { command: "wc -c big.txt" }), undefined);
  assert.equal(
    sample('File big.txt must not contain "END".', "3003 big.txt\n", { command: "wc -c big.txt" }),
    false,
  );
});

function prepared(quote: string): Goal {
  const rule = compileRule(quote)!;
  const { method, evidence, fault, surface } = template(rule);
  const strategy = {
    kind: method === "structure" ? "structural" : "functionality",
    depth: 2,
    surfaces: [surface],
    scenarios: [quote],
    evidence: [evidence],
    views: [],
    environments: [],
    rubric: [],
    fault,
  };
  const part = { quote, level: "F2", method, checks: [quote], strategy };
  const goal = {
    objective: quote,
    status: "continue",
    step: 0,
    references: [],
    specification: {
      id: "local",
      files: [],
      protocol: policy(quote),
      requirements: [
        {
          id: "R001",
          source: "P",
          quote,
          text: quote,
          revision: 1,
          match: "exact",
          meaning: {
            kind: "required",
            state: "specified",
            condition: "",
            exception: "",
            links: [],
            governs: [],
            formalization: { parts: [part] },
          },
        },
      ],
      graph: { edges: [], affected: [] },
      review: { questions: [], limitations: [], recheck: [] },
    },
  } as unknown as Goal;
  const s = goal.specification!;
  reconcileChecks(s);
  s.protocol!.criteria = criteria(s);
  s.protocol!.seal = core(s);
  return goal;
}
async function submit(goal: Goal, method: string, output: string, exit = 0, alter = false) {
  const s = goal.specification!;
  const event = toolEvidence(
    {
      type: "commandExecution",
      command: method,
      aggregatedOutput: output,
      exitCode: exit,
      cwd: root,
      status: exit ? "failed" : "completed",
    },
    "workspace-write",
  )!;
  const report = {
    id: "VER-0001",
    version: 1,
    result: "passed",
    implementation: "implemented",
    artifact: method.startsWith("cat ") ? method.slice(4) : "command",
    method,
    receipt: event.text,
    observed: "Captured the complete result for VER-0001.",
    limitation: "",
  };
  linkTools([report], [alter ? structuredClone(event) : event]);
  recordVerification(goal, [report]);
  await reviewMethods(
    s,
    async () => {
      throw Error("No model access in fixture");
    },
    new AbortController().signal,
    snapshot(root),
  );
  return assessment(s).items[0];
}
test("a real check binds the starting JSON, saved goal and current file", async () => {
  const quote = "JSON settings.json field app.port must equal 8080 and preserve all other fields.";
  for (const bad of [false, true]) {
    const goal = prepared(quote);
    const file = join(root, "settings.json");
    writeFileSync(file, '{"app":{"port":80,"log":true}}');
    const scanner = independentInspection(root);
    scanner.start(goal);
    const restored = structuredClone(goal);
    const content = JSON.stringify({ app: { port: 8080, log: !bad } });
    writeFileSync(file, content);
    scanner.start(restored);
    assert.match(verificationGuide(restored), /cat settings.json/);
    const result = await submit(restored, "cat settings.json", content);
    assert.equal(result.status, bad ? "failed" : "passed", result.needed);
    assert.equal(restored.specification!.reviews!.calls, 0);
    assert.equal(result.report!.audit!.run!.contract.length, 64);
    if (!bad) {
      const { capture } = await import("../src/goals/regression.ts");
      capture(restored, undefined, root);
      writeFileSync(file, '{"app":{"port":90}}');
      inspect(restored, root);
      assert.equal(assessment(restored.specification!).items[0].status, "outdated");
    }
  }
});
test("a replay with identical output and changed exit cannot retain an earlier pass", async () => {
  const quote = 'Command "node job.mjs" must print "Completed" and exit with code 0.';
  writeFileSync(join(root, "job.mjs"), 'console.log("Completed")');
  const goal = prepared(quote);
  assert.equal((await submit(goal, "node job.mjs", "Completed\n")).status, "passed");
  assert.equal((await submit(goal, "node job.mjs", "Completed\n", 2)).status, "failed");
  const rejected = await submit(prepared(quote), "node job.mjs", "Completed\n", 0, true);
  assert.notEqual(rejected.status, "passed");
  const changed = prepared(quote);
  changed.specification!.protocol!.request = quote.replace("Completed", "Partial");
  assert.notEqual((await submit(changed, "node job.mjs", "Completed\n")).status, "passed");
  assert.equal((await submit(prepared(quote), "node job.mjs", "Completed\n ", 0)).status, "failed");
});

test("directory inventory requires every observed path and count", () => {
  mkdirSync(join(root, "docs"));
  writeFileSync(join(root, "docs/a.txt"), "One");
  writeFileSync(join(root, "docs/b.txt"), "Second");
  const q = 'Directory docs must contain files ["a.txt","b.txt"].';
  assert.equal(
    sample(q, " 3 docs/a.txt\n 6 docs/b.txt\n 9 total\n", { command: "wc -c docs/a.txt docs/b.txt" }),
    true,
  );
  assert.equal(
    sample(q, " 3 docs/a.txt\n 3 docs/b.txt\n 6 total\n", { command: "wc -c docs/a.txt docs/b.txt" }),
    undefined,
  );
  assert.equal(compileRule('Directory docs must contain files ["../secret.txt"].'), undefined);
});
test("timing needs the measured duration from the same execution", () => {
  const q = 'Command "node check.js" must include "ready" and exit with code 0 within 500 ms.';
  assert.equal(sample(q, "Server ready now"), undefined);
  assert.equal(sample(q, "Server ready now", { durationMs: 500 }), true);
  assert.equal(sample(q, "Server ready now", { durationMs: 501 }), false);
  assert.equal(sample(q.replace("include", "exclude"), "Server ready now", { durationMs: 20 }), false);
});
test("relationships compare fields on the same row, including their types", () => {
  const json = '[{"id":1,"ref":1},{"id":2,"ref":"2"}]';
  writeFileSync(join(root, "refs.json"), json);
  assert.equal(sample("JSON refs.json every field id must equal field ref.", json), false);
  const csv = "id,ref\na,a\nb,b\n";
  writeFileSync(join(root, "refs.csv"), csv);
  assert.equal(sample("CSV refs.csv column id must equal column ref.", csv), true);
});

async function edgeFixture(
  opts: {
    text?: string;
    hidden?: string;
    contradictory?: boolean;
    extraTool?: boolean;
    alternative?: boolean;
    revised?: boolean;
    executable?: boolean;
    missing?: boolean;
    duplicate?: boolean;
    reread?: boolean;
    precheck?: boolean;
  } = {},
) {
  const dir = mkdtempSync(join(tmpdir(), "relay-edges-"));
  test.after(() => rmSync(dir, { recursive: true, force: true }));
  const goal = prepared('File notes.txt must contain "Installation".');
  const spec = goal.specification!;
  spec.review!.scenarios = [
    {
      targets: [1],
      focus: "behavior",
      example: 'notes.txt contains only "Setup".',
      original: "forbidden",
      draft: "forbidden",
      final: "forbidden",
      why: "The required word is absent.",
    },
  ];
  if (opts.duplicate)
    spec.review!.scenarios.push({ ...spec.review!.scenarios[0], example: 'notes.txt contains only "install".' });
  if (opts.alternative)
    spec.review!.scenarios.push({
      targets: [1],
      focus: "alternative",
      example: 'notes.txt contains "Installation guide".',
      original: "allowed",
      draft: "allowed",
      final: "allowed",
      why: "Extra words are permitted.",
    });
  reconcileChecks(spec);
  spec.protocol!.criteria = criteria(spec);
  spec.protocol!.seal = core(spec);
  const scanner = independentInspection(dir);
  scanner.start(goal);
  const prior = opts.precheck
    ? toolEvidence(
        {
          type: "commandExecution",
          cwd: dir,
          command:
            "if test -e notes.txt || test -L notes.txt; then ls -ld notes.txt; else echo 'notes.txt is absent'; fi",
          aggregatedOutput: "notes.txt is absent\n",
          exitCode: 0,
          status: "completed",
        },
        "workspace-write",
      )
    : undefined;
  if (prior) await new Promise((resolve) => setTimeout(resolve, 15));
  const text = opts.text ?? "Installation\n";
  const path = join(dir, "notes.txt");
  writeFileSync(path, text);
  if (opts.executable) chmodSync(path, 0o755);
  if (opts.hidden) writeFileSync(join(dir, opts.hidden), "Unreported change");
  const method = "cat notes.txt";
  const event = toolEvidence(
    {
      type: "commandExecution",
      command: method,
      cwd: dir,
      status: "completed",
      exitCode: 0,
      aggregatedOutput: text,
    },
    "workspace-write",
  )!;
  const reports = spec
    .verification!.checks.filter((c) => !c.retired && !(opts.missing && c.challenge))
    .map(({ id, challenge }) => ({
      id,
      version: 1,
      result: "passed",
      implementation: "implemented",
      artifact: "notes.txt",
      method,
      receipt: event.text,
      observed: "Captured the complete result for " + id + ".",
      limitation: "",
      ...(challenge
        ? {
            probe: {
              attempt: "Checked the complete result for " + id + ".",
              finding: "rule held",
              reason: opts.contradictory
                ? "The file lacks the required text."
                : "The full result satisfies the original rule for " + id + ".",
              measurements: [],
            },
          }
        : {}),
    }));
  const reads = [event];
  if (opts.reread)
    reads.push(
      toolEvidence(
        {
          type: "commandExecution",
          command: method,
          cwd: dir,
          status: "completed",
          exitCode: 0,
          aggregatedOutput: text,
        },
        "workspace-write",
      )!,
    );
  linkTools(reports, reads);
  recordVerification(goal, reports);
  if (opts.revised) spec.protocol!.request += " Never alter other files.";
  const tools = prior ? [prior, ...reads] : reads;
  if (opts.extraTool) tools.push({ ...event, method: "other command", text: "Installation", failed: true });
  const prompts: string[] = [];
  const read = async (prompt: string) => {
    prompts.push(prompt);
    return { response: '{"findings":[]}', tokens: 12 };
  };
  const signal = new AbortController().signal;
  await scanner.review(goal, tools, true, read, signal);
  return { goal, spec, prompts, scanner, signal, read, path, items: assessment(spec).items };
}

test("one witnessed read separately proves multiple forbidden examples and a permitted alternative", async () => {
  const { spec, items, prompts } = await edgeFixture({ alternative: true, duplicate: true });
  assert.equal(items.length, 4);
  assert.deepEqual(prompts, []);
  for (const item of items) {
    assert.equal(item.status, "passed", item.needed);
    if (item.check.challenge) assert.equal(item.report?.audit?.verdict.edge, "confirmed");
  }
  assert.equal(new Set(items.map((i) => i.report?.audit?.run?.contract)).size, 4);
  assert.equal(spec.inspection?.coverage?.checks.length, 4);
  assert.equal(spec.inspection?.tokens, 0);
});
test("a misleading pass cannot override a real edge failure or a contradictory explanation", async () => {
  const bad = await edgeFixture({ text: "installation\n" });
  assert.equal(bad.items[1].status, "failed");
  assert.equal(bad.items[1].report?.audit?.verdict.edge, "violation");
  const disputed = await edgeFixture({ contradictory: true });
  assert.notEqual(disputed.items[1].status, "passed");
  assert.equal(disputed.spec.inspection?.coverage, undefined);
});
test("discovery is still required for unexplained changes, missing checks, or an incomplete inventory", async () => {
  for (const opt of [
    { hidden: "setup.sh" },
    { hidden: ".hidden" },
    { text: "Installation\nAdditional content" },
    { executable: true },
    { missing: true },
    { extraTool: true },
    { revised: true },
  ]) {
    const { spec, prompts } = await edgeFixture(opt);
    assert.equal(spec.inspection?.coverage, undefined, JSON.stringify(opt));
    assert.ok(
      prompts.some((p) => p.includes("Observations:")),
      JSON.stringify(opt),
    );
  }
});
test("a coverage record cannot excuse later edits", async () => {
  const { spec, scanner, goal, read, signal, path, prompts } = await edgeFixture();
  assert.ok(spec.inspection?.coverage);
  writeFileSync(path, "Installation\nExtra feature");
  await scanner.review(goal, [], true, read, signal);
  assert.equal(spec.inspection?.coverage, undefined);
  assert.equal(prompts.length, 1);
});

test("runtime edge checks need the same invocation and an incompatible outcome", async () => {
  const { ruleFor } = await import("../src/goals/local-rules.ts");
  const { contract } = await import("../src/goals/contracts.ts");
  function supported(quote: string, example: string) {
    const s = prepared(quote).specification!;
    s.review!.scenarios = [
      {
        targets: [1],
        focus: "behavior",
        example,
        original: "forbidden",
        draft: "forbidden",
        final: "forbidden",
        why: "The response differs.",
      },
    ];
    reconcileChecks(s);
    const edge = s.verification!.checks.find((c) => c.challenge)!;
    return !!ruleFor(s, contract(s, edge));
  }
  const cmd = 'Command "node check.mjs" must print "Complete" and exit with code 0.';
  assert.ok(supported(cmd, 'Command "node check.mjs" exits with code 1.'));
  assert.ok(supported(cmd, 'Command "node check.mjs" exits with code 0 but prints "Partial".'));
  assert.ok(!supported(cmd, 'Command "node check.mjs" exits with code 0 but prints "Complete".'));
  assert.ok(!supported(cmd, 'Command "node check.mjs --other" exits with code 1.'));
  const api = "GET http://localhost/status must return HTTP 200 and JSON field count equal to 3.";
  assert.ok(supported(api, "The same GET returns HTTP 200 with count set to 2."));
  assert.ok(!supported(api, "The same GET returns HTTP 200 with count set to 3.0."));
  assert.ok(!supported(api, "The same GET returns HTTP 200 with total set to 2."));
  assert.ok(!supported(api, "A different request returns HTTP 400."));
});

test("repeat reads retain one authentic result per check and only fresh results shorten final review", async () => {
  const { goal, spec, prompts, items, scanner, path, signal, read } = await edgeFixture({ reread: true });
  assert.equal(prompts.length, 0);
  assert.ok(items.every((i) => i.status === "passed"));
  const summary = verificationGuide(goal);
  assert.match(summary, /Current independently checked results/);
  assert.match(summary, /VER-0002/);
  assert.doesNotMatch(summary, /Direct checks/);
  spec.inspection!.pending = "Needs review";
  assert.doesNotMatch(verificationGuide(goal), /Current independently checked results/);
  delete spec.inspection!.pending;
  writeFileSync(path, "Changed result");
  inspect(goal, join(path, ".."));
  assert.doesNotMatch(verificationGuide(goal), /Current independently checked results/);
  await scanner.review(goal, [], true, read, signal);
  assert.equal(prompts.length, 1);
});

test("a witnessed absence before creation cannot invalidate the checked final file", async () => {
  const { spec, items, prompts } = await edgeFixture({ precheck: true });
  assert.equal(prompts.length, 0);
  assert.equal(spec.inspection?.reconciled, 2);
  assert.ok(items.every((i) => i.status === "passed"));
  const changed = await edgeFixture({ precheck: true, text: "Incorrect\n" });
  assert.ok(changed.items.every((i) => i.status === "failed"));
  assert.equal(changed.spec.inspection?.coverage, undefined);
});

function continuousFixture() {
  const goal = prepared('File notes.txt must contain "Installation".');
  goal.autonomous = {
    plan: { steps: ["Write", "Review"], stepRules: [["R001"], ["R001"]] },
    evidence: ["", ""],
  } as unknown as Goal["autonomous"];
  const t = (goal.continuous = timeline());
  const ids = directIds(goal);
  assert.deepEqual(ids, ["VER-0001"]);
  let saved = "";
  const monitor = supervise(
    goal,
    ids,
    "workspace-write",
    () => {
      saved = encodeRecord("test", t);
    },
    root,
  );
  const receipts: NonNullable<ReturnType<typeof toolEvidence>>[] = [];
  function run(output: string, exitCode = 0, command = "cat notes.txt") {
    const item = {
      type: "commandExecution",
      command,
      cwd: root,
      aggregatedOutput: output,
      exitCode,
      status: exitCode ? "failed" : "completed",
    };
    const tool = toolEvidence(item, "workspace-write")!;
    nameResult(tool, receipts.push(tool));
    monitor.observe(item, tool, receipts.length);
    return tool;
  }
  function finish(extra: object = {}) {
    return JSON.parse(
      monitor.finish(JSON.stringify({ status: "done", updates: [], verification: [], ...extra }), receipts),
    );
  }
  return { goal, t, run, finish, receipts, monitor, ids, load: () => decodeRecord<typeof t>("test", saved).data };
}
test("continuous: one live result per step, actual direct read verified independently without model reporting", async () => {
  const { goal, t, run, finish, receipts, monitor, ids, load } = continuousFixture();
  const path = join(root, "notes.txt");
  run("Unable to read.", 1);
  monitor.observe({ type: "agentMessage", text: "Plan: 1 |" });
  writeFileSync(path, "Installation\n");
  monitor.observe({ type: "fileChange", status: "completed" });
  run("Installation\n");
  assert.deepEqual(
    load().events.map((e) => e.result),
    ["failed", "ok", "ok"],
  );
  assert.ok(t.events[0].generation < t.generation);
  assert.ok(t.rows[0].tested);
  assert.equal(t.rows[0].verified, false);
  monitor.observe({ type: "agentMessage", text: "Plan: 2 | 1\nResult 1: Added notes | Found heading" });
  monitor.observe({ type: "agentMessage", text: "Plan: 0 | 1,2\nResult 2: Reviewed | Checked spelling" });
  const result = finish();
  assert.deepEqual(result.actions, ["Added notes", "Reviewed"]);
  assert.deepEqual(result.evidence, ["Found heading", "Checked spelling"]);
  const spec = goal.specification!;
  const reports = workReport(spec.verification!.checks, ids, true)(result.verification, receipts);
  linkTools(reports, receipts);
  recordVerification(goal, reports);
  await reviewMethods(
    spec,
    async () => {
      throw Error("unexpected model request");
    },
    new AbortController().signal,
    snapshot(root),
  );
  refresh(goal);
  assert.equal(assessment(spec).passed, 1);
  assert.match(line(t), /1\/1 verified/);
  assert.match(fullHistory([], goal), /timeline/);
  writeFileSync(path, "Other text\n");
  monitor.observe({ type: "fileChange", status: "completed" });
  assert.equal(t.rows[0].verified, false);
  assert.deepEqual(finish().verification, []);
});
test("continuous: exit zero, stale, copied, contradicted or failed results cannot produce automatic passes", () => {
  const { t, run, finish, receipts } = continuousFixture();
  const path = join(root, "notes.txt");
  writeFileSync(path, "Other text\n");
  run("Other text\n");
  assert.equal(t.rows[0].failed, true);
  assert.deepEqual(finish().verification, []);
  run("Installation\n", 0, "echo Installation");
  assert.deepEqual(finish().verification, []);
  writeFileSync(path, "Installation\n");
  const tool = run("Installation\n");
  assert.equal(finish().verification.length, 1);
  assert.deepEqual(finish({ conflict: "Scope changed" }).verification, []);
  assert.deepEqual(finish({ verification: [{ id: "VER-0001", result: "failed" }] }).verification, [
    { id: "VER-0001", result: "failed" },
  ]);
  receipts[receipts.length - 1] = structuredClone(tool);
  assert.deepEqual(finish().verification, []);
  receipts[receipts.length - 1] = tool;
  run("Failure reading file", 1);
  assert.deepEqual(finish().verification, []);
  run("Failure reading file", 1);
  assert.ok(t.events.at(-1)?.duplicateOf);
  assert.doesNotMatch(JSON.stringify(t), /Failure reading file|echo Installation/);
});

test("continuous: recovery retains history but cannot replay proof across access or revision changes", () => {
  const { goal, t, run, load, monitor } = continuousFixture();
  const path = join(root, "notes.txt");
  writeFileSync(path, "Installation\n");
  monitor.observe({ type: "agentMessage", text: "Plan: 1 |" });
  run("Installation\n");
  const saved = load();
  const before = saved.generation;
  assert.equal(saved.events.length, 1);
  assert.equal(saved.events[0].access, "workspace-write");
  assert.deepEqual(saved.scopes?.[0].versions[0], ["VER-0001", 1, "R001", 1, 1]);
  goal.continuous = saved;
  goal.autonomous!.evidence = ["Old result", "Old result"];
  const resumed = supervise(goal, ["VER-0001"], "read-only", () => {}, root);
  assert.ok(saved.generation > before);
  assert.match(resumed.recent(), /false/);
  const raw = JSON.stringify({ updates: [], status: "done", verification: [] });
  const result = JSON.parse(resumed.finish(raw, []));
  assert.deepEqual(result.evidence, ["", ""]);
  assert.deepEqual(result.verification, []);
  assert.equal(saved.events[0].generation, t.generation);
  const generation = saved.generation;
  goal.specification!.verification!.checks[0].version++;
  supervise(goal, [], "read-only", () => {}, root);
  assert.ok(saved.generation > generation);
  assert.equal(saved.scopes?.at(-1)?.versions[0][1], 2);
  assert.equal(t.events.length, 1);
});

test("continuous: missing, withdrawn and disputed results cannot close an unfinished step", () => {
  const { goal, t, monitor, finish } = continuousFixture();
  goal.autonomous!.evidence = ["Previous", ""];
  monitor.observe({ type: "agentMessage", text: "Plan: 2 | 1\nResult 1: Added | Read back" });
  assert.equal(t.rows[0].reported, false);
  monitor.observe({ type: "agentMessage", text: "Plan: 0 | 1,2\nResult 2: Reviewed | Observed" });
  assert.ok(t.rows[0].reported);
  assert.equal(t.rows[0].verified, false);
  monitor.observe({ type: "agentMessage", text: "Plan: 1 |" });
  assert.deepEqual(finish().evidence, ["", ""]);
  assert.throws(() => finish({ updates: [{ step: 3 }] }), /Unknown approved/);
  assert.throws(() => finish({ updates: [{ step: 1 }, { step: 1 }] }), /Duplicate/);
  assert.equal(finish({ conflict: "Unexpected change", updates: [{ step: 0 }] }).conflict, "Unexpected change");
});

test("an explicit line terminator binds the complete file to the original bytes", () => {
  const file = join(root,"result.txt");
  const prefix = "Write result.txt containing exactly one line that says Ready 🦊!";
  for (const [label,ending] of [["LF","\n"],["CRLF","\r\n"]]) {
    const quote = prefix + " End the line with a single " + label + " newline.";
    assert.deepEqual(compileRule(quote),{
      kind:"file",path:"result.txt",test:{op:"exact",value:"Ready 🦊!" + ending}
    });
    for (const actual of ["Ready 🦊!","Ready 🦊!\n","Ready 🦊!\r\n","Ready 🦊!\n\n","Ready 🦊\n","Ready 🦊! \n"]){
      writeFileSync(file,actual);
      assert.equal(sample(quote,actual),actual==="Ready 🦊!"+ending);
    }
  }
  for(const other of [prefix, prefix + " End the line with a single LF newline. Also delete old data.",
    prefix+" End the line with a newline.",prefix.replace("Ready","Ready then stop")+" End the line with a single LF newline.",
    prefix.replace("result.txt","../out.txt")+" End the line with a single LF newline."])
    assert.equal(compileRule(other),undefined);
});

test("the sealed exact rule rejects a stale success for a changed terminator without inspector calls", async () => {
  const request = "Write report.txt containing exactly one line that says Ready. End the line with a single LF newline.";
  for (const [value,status] of [["Ready.\n","passed"],["Ready.","failed"],["Ready.\r\n","failed"],["Ready.\n\n","failed"]]) {
    const goal = prepared(request);
    writeFileSync(join(root,"report.txt"),value);
    const item = await submit(goal,"cat report.txt",value);
    assert.equal(item.status,status,item.needed);
    assert.equal(goal.specification!.reviews!.calls,0);
  }
});

test("exact artifact examples bind the complete value and require the right verdict", async () => {
  const { ruleFor } = await import("../src/goals/local-rules.ts");
  const { contract } = await import("../src/goals/contracts.ts");
  function supported(example: string, allowed = false) {
    const s = prepared('File notes.txt must contain exactly "Alpha".').specification!;
    const verdict = allowed ? "allowed" : "forbidden";
    s.review!.scenarios = [{targets:[1],focus:"alternative",example,original:verdict,draft:verdict,final:verdict,why:"Compare the complete file."}];
    reconcileChecks(s);
    const check = s.verification!.checks.find(c=>c.challenge)!;
    return !!ruleFor(s,contract(s,check));
  }
  for(const candidate of ['"A  B"','null','""','"alpha"','"Alpha\\n"','"Alpha "']){
    assert.ok(supported("notes.txt = "+candidate));
    assert.ok(!supported("notes.txt = "+candidate,true));
  }
  assert.ok(supported('notes.txt = "Alpha"',true));
  for (const other of ['notes.txt = "Alpha"', 'notes.txt = "Alpha" with wrong permissions','other.txt = null','notes.txt = false','notes.txt = "unfinished'])
    assert.ok(!supported(other),other);
});

test("whole sentence rules preserve literal periods, escaped quotes and surrounding conditions", async () => {
  const {ruleClauses} = await import("../src/goals/local-rules.ts");
  const a = 'File sample.txt must contain exactly ' + JSON.stringify('a. File other.txt must exist. "hi. there"') + '.';
  const b = "JSON values.json field cost must equal 1.25.";
  assert.deepEqual(ruleClauses(a+" "+b),[a,b]);
  for (const text of [a+" Only if enabled.", "Unless allowed. "+b, a+' File b.txt must contain "unfinished.',"Example. "+a+" "+b])
    assert.deepEqual(ruleClauses(text),[text]);
  assert.match(localPlanning(a+" "+b),/filesystem/);
});

test("large lists bind each local result to its own complete source sentence", async () => {
  const quotes = Array.from({length:30},(_,i)=>'File session-'+i+'.txt must contain exactly "content '+i+'".');
  const request = quotes.join(" ");
  assert.ok(request.length>1200);
  assert.equal(policy(request).request,request);
  assert.equal(policy(request+" Provided the user agrees.").request,undefined);
  assert.equal(policy(request.repeat(10)).request,undefined);
  assert.equal(policy(request+' File more.txt must contain "secret: tokenvalue".').request,undefined);
  assert.match(localPlanning(request),/Template/);
  assert.ok(localPlanning(request).length<request.length);
  for(const [index,bad] of [[0,false],[14,true],[29,false]] as const) {
    const goal=prepared(quotes[index]);
    const spec=goal.specification!;
    goal.objective=request;
    spec.protocol=policy(request);
    spec.protocol.criteria=criteria(spec);
    spec.protocol.seal=core(spec);
    const path="session-"+index+".txt";
    const value="content "+(bad?index+1:index);
    writeFileSync(join(root,path),value);
    const item=await submit(goal,"cat "+path,value);
    assert.equal(item.status,bad?"failed":"passed",item.needed);
    assert.equal(spec.reviews!.calls,0);
  }
});

test("grouped pending checks reconstruct every original row, including differing proof and earlier findings",async()=>{
  const {groupedChecks}=await import("../src/goals/work-context.ts");
  const rows=Array.from({length:30},(_,i)=>["VER-"+i,1,"R001","required","F2","scenario",
    'Case '+i+' "ID" [untrusted]',"pending",["proof".repeat(60),i<15?"first":"second"],i===20?"prior failure":null]);
  const packet=groupedChecks(rows)!;
  const groups=JSON.parse(packet.data);
  assert.equal(groups.length,4);
  assert.deepEqual(groups.flatMap(({common,cases}:{common:unknown[],cases:unknown[][]})=>
    cases.map(([id,expected])=>[id,...common.slice(0,5),expected,...common.slice(5)])),rows);
  assert.equal(groupedChecks([rows[0].slice(0,9)]),undefined);
});

test("generated direct labels need independently bound evidence for each distinct predicate",async()=>{
  for (const mode of ["valid","wrong","missing","repeated"]) {
    const first='File alpha.txt must contain exactly "violet".';
    const second=mode==="repeated"?first:'File beta.txt must contain exactly "amber".';
    const g=prepared(first),s=g.specification!;
    g.objective=first+" "+second;
    s.protocol=policy(g.objective);
    s.requirements!.push({...prepared(second).specification!.requirements![0],id:"R002"});
    reconcileChecks(s);
    s.protocol.criteria=criteria(s);
    s.protocol.seal=core(s);
    const tools=[];const reports=[];
    for(const [index,c] of s.verification!.checks.entries()){
      const artifact=index&&mode!=="repeated"?"beta.txt":"alpha.txt";
      const output=artifact==="alpha.txt"?"violet":mode==="wrong"?"green":"amber";
      writeFileSync(join(root,artifact),output);
      const method="cat "+artifact;
      const event=toolEvidence({type:"commandExecution",command:method,aggregatedOutput:output,exitCode:0,cwd:root,status:"completed"},"workspace-write")!;
      if(!index||mode!=="missing")tools.push(event);
      reports.push({id:c.id,version:c.version,result:"passed",implementation:"implemented",artifact,method,receipt:event.text,observed:"Captured the complete result for "+c.id+".",limitation:""});
    }
    linkTools(reports,tools);
    recordVerification(g,reports);
    assert.equal(assessment(s).passed,0);
    await reviewMethods(s,async()=>{throw Error("No model access in fixture")},new AbortController().signal,snapshot(root));
    const results=assessment(s);
    assert.equal(results.items.length,2);
    assert.equal(results.passed,mode==="valid"?2:mode==="repeated"?0:1,mode);
    if(mode==="wrong") assert.equal(results.items[1].status,"failed");
  }
});

test("continuous collection leaves explicitly grouped checks to the independent report decoder", async()=>{
  const {continuousGuide}=await import("../src/goals/continuous.ts");
  assert.match(continuousGuide,/including successful edge and combined tests/);
  for(const key of ["verified","combined"]){
    const {run,finish}=continuousFixture();
    writeFileSync(join(root,"notes.txt"),"Installation\n");
    run("Installation\n");
    assert.equal(finish().verification.length,1);
    const verification=[{[key]:[{id:"VER-0001"}]}];
    assert.deepEqual(finish({verification}).verification,verification);
    assert.equal(finish({verification:[{[key]:[{id:"VER-0002"}]}]}).verification.length,2);
  }
});

test("continuous: interruption before another tool saves progress without promoting reported results", async()=>{
  const {checkPlan}=await import("../src/goals/autonomous.ts");
  const {goal,monitor,load}=continuousFixture();
  goal.autonomous!.evidence=["Old","Older"];
  monitor.observe({type:"agentMessage",text:"Plan: 2 | 1\nResult 1: New action | New check"});
  const saved=load();
  assert.equal(saved.events.length,0);
  assert.deepEqual(saved.pendingSteps?.reported,[1]);
  assert.doesNotMatch(JSON.stringify(saved),/New action|New check/);
  goal.continuous=saved;
  const resumed=supervise(goal,[],"workspace-write",()=>{},root);
  assert.match(resumed.recent(),/Active step .*2\. Reported steps: \[1\]/);
  const response=resumed.finish(JSON.stringify({status:"done",updates:[],verification:[]}),[]);
  assert.deepEqual(JSON.parse(response).evidence,["",""]);
  checkPlan(goal,response);
  assert.deepEqual(goal.autonomous!.evidence,["",""]);
  assert.equal(goal.status,"continue");
  assert.equal(goal.continuous.pendingSteps,undefined);
});

test("continuous: changed plans or access invalidate interrupted step hints",()=>{
  for(const changed of ["access","plan"]){
    const {goal,monitor,load}=continuousFixture();
    monitor.observe({type:"agentMessage",text:"Plan: 2 | 1\nResult 1: Wrote | Read"});
    goal.continuous=load();
    if(changed==="plan")goal.autonomous!.plan!.steps[0]="Different step";
    const resumed=supervise(goal,[],changed==="access"?"read-only":"workspace-write",()=>{},root);
    assert.doesNotMatch(resumed.recent(),/Reported steps: \[1\]/);
    assert.deepEqual(goal.continuous.pendingSteps?.invalid,[1,2]);
  }
});

test("empty starting inventory is bound to the approved workspace and never inferred on recovery",async()=>{
  const {startingInventory}=await import("../src/goals/workspace-context.ts");
  function inspectStart(dir:string,fresh:boolean){
    const goal=prepared('File notes.txt must contain "Installation".');
    goal.autonomous={approved:"plan"} as Goal["autonomous"];
    const scanner=independentInspection(dir);
    scanner.start(goal,fresh);
    scanner.close();
    return goal.specification!;
  }
  const dir=mkdtempSync(join(root,"inventory-"));
  assert.equal(startingInventory(inspectStart(dir,false),dir),undefined);
  const original=inspectStart(dir,true);
  assert.match(startingInventory(original,dir)??"",/zero entries/);
  const saved=JSON.parse(JSON.stringify(original));
  writeFileSync(join(dir,".hidden"),"private");
  assert.equal(startingInventory(inspectStart(dir,true),dir),undefined);
  assert.equal(startingInventory(saved,dir),startingInventory(original,dir));
  assert.equal(startingInventory(saved,root),undefined);
  assert.equal(startingInventory({...saved,id:"another"},dir),undefined);
  rmSync(dir,{recursive:true});
  mkdirSync(dir);
  assert.equal(startingInventory(saved,dir),undefined);
});

test("recovery compares authenticated original files without rebasing on changed contents",async()=>{
  const {recoveredComparison,workspaceComparison}=await import("../src/goals/workspace-comparison.ts");
  const dir=mkdtempSync(join(root,"restore-"));
  const file=join(dir,"notes.txt");
  writeFileSync(file,"Original private content");
  writeFileSync(join(dir,"other.txt"),"untouched");
  chmodSync(join(dir,"other.txt"),0o644);
  writeFileSync(join(dir,"removed.txt"),"removed");
  const goal=prepared('File notes.txt must contain "Installation".');
  goal.autonomous={approved:"plan"} as Goal["autonomous"];
  const initial=independentInspection(dir);
  initial.start(goal,true);
  initial.close();
  assert.ok(goal.specification!.inspection!.startingFiles);
  const record=encodeRecord("inventory-test",goal);
  assert.doesNotMatch(record,/Original private content/);
  const reload=()=>decodeRecord<Goal>("inventory-test",record).data;
  writeFileSync(file,"Installation");
  rmSync(join(dir,"removed.txt"));
  writeFileSync(join(dir,"added.txt"),"added");
  chmodSync(join(dir,"other.txt"),0o600);
  const saved=reload();
  const scanner=independentInspection(dir);
  scanner.start(saved);
  const hints=scanner.recoveryContext(saved)!;
  assert.match(hints,/Net changes only/);
  assert.doesNotMatch(hints,/Original private content/);
  const now=snapshot(dir);
  const spec=saved.specification!;
  assert.deepEqual(recoveredComparison(spec,now,"plan")?.changed,["added.txt","notes.txt","other.txt","removed.txt"]);
  assert.equal(workspaceComparison(now)?.editor,undefined);
  assert.equal(workspaceComparison(now)?.kernelEvents,undefined);
  assert.equal(recoveredComparison(spec,now,"changed plan"),undefined);
  assert.equal(workspaceComparison(now),undefined);
  assert.equal(recoveredComparison({...spec,id:"different"},snapshot(dir),"plan"),undefined);
  assert.equal(recoveredComparison(spec,snapshot(root),"plan"),undefined);
  assert.equal(assessment(spec).passed,0);
  scanner.close();
  writeFileSync(join(dir,".private"),"private");
  assert.equal(recoveredComparison(spec,snapshot(dir),"plan"),undefined);
  const next=reload();
  const again=independentInspection(dir);
  again.start(next);
  assert.equal(again.recoveryContext(next),undefined);
  again.close();
  assert.throws(()=>decodeRecord("inventory-test",record.replace("other.txt","extra.txt")));
});

test("large recovery retains nested file changes and refuses incomplete or oversized baselines",async()=>{
  const {startingFiles,recoveredComparison,compareWorkspace}=await import("../src/goals/workspace-comparison.ts");
  const dir=mkdtempSync(join(root,"nested-"));
  const goal=prepared('File notes.txt must contain "Installation".');
  const spec=goal.specification!;
  goal.autonomous={approved:"plan"} as Goal["autonomous"];
  const path=join(dir,"docs","guides");
  mkdirSync(path,{recursive:true});
  for(let i=0;i<100;i++)writeFileSync(join(path,i+".txt"),"initial");
  const before=snapshot(dir);
  assert.equal(compareWorkspace(before),undefined);
  assert.equal(startingFiles(spec,{...before,limited:true},"plan"),undefined);
  const scanner=independentInspection(dir);
  scanner.start(goal,true);
  scanner.close();
  assert.equal(spec.inspection!.startingFiles!.entries.length,102);
  writeFileSync(join(path,"23.txt"),"after");
  const changed=recoveredComparison(spec,snapshot(dir),"plan");
  assert.deepEqual(changed?.changed,["docs/guides/23.txt"]);
  assert.deepEqual(changed?.breakdown?.start,{files:100,directories:2});
  assert.deepEqual(changed?.breakdown?.current,{files:100,directories:2});
  rmSync(join(path,"50.txt"));
  assert.deepEqual(recoveredComparison(spec,snapshot(dir),"plan")?.breakdown?.current,{files:99,directories:2});
  writeFileSync(join(path,"50.txt"),"initial");
  mkdirSync(join(dir,"doc"));
  assert.equal(recoveredComparison(spec,snapshot(dir),"plan"),undefined);
  rmSync(join(dir,"doc"),{recursive:true});
  for(let i=0;i<920;i++)writeFileSync(join(path,"b".repeat(220)+i+".txt"),"initial");
  const large=snapshot(dir);
  assert.equal(large.limited,false);
  assert.equal(large.files.size,1020);
  assert.equal(startingFiles(prepared(goal.objective).specification!,large,"plan"),undefined);
});

test("recovery distinguishes identical replacement files from unchanged contents",async()=>{
  const {recoveredComparison}=await import("../src/goals/workspace-comparison.ts");
  const {renameSync}=await import("node:fs");
  const dir=mkdtempSync(join(root,"restored-"));
  const file=join(dir,"notes.txt");
  writeFileSync(file,"Installation");
  const goal=prepared('File notes.txt must contain "Installation".');
  goal.autonomous={approved:"plan"} as Goal["autonomous"];
  const scanner=independentInspection(dir);
  scanner.start(goal,true);
  scanner.close();
  const spec=goal.specification!;
  assert.equal(recoveredComparison(spec,snapshot(dir),"plan")?.fileHistory?.stable,1);
  writeFileSync(join(dir,"replacement.txt"),"Installation");
  renameSync(join(dir,"replacement.txt"),file);
  const comparison=recoveredComparison(spec,snapshot(dir),"plan");
  assert.deepEqual(comparison?.changed,[]);
  assert.deepEqual(comparison?.fileHistory?.changed,["notes.txt"]);
  assert.equal(comparison?.fileHistory?.stable,0);
  delete spec.inspection!.startingFiles!.identities;
  assert.equal(recoveredComparison(spec,snapshot(dir),"plan"),undefined);
});
