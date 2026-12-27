import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { traceMethod } from "../src/goals/transparency.ts";
import { toolEvidence, snapshot, type Evidence } from "../src/goals/evidence.ts";
import type { Goal } from "../src/goals/goal.ts";
import type { Verdict } from "../src/goals/adequacy.ts";
import type { Inspector } from "../src/goals/inspection.ts";
const home = mkdtempSync(join(tmpdir(), "relay-source-"));
process.env.CODEX_HOME = join(home, ".codex");
test.after(() => rmSync(home, { force: true, recursive: true }));
const { preserve, reviewRequest } = await import("../src/goals/specification.ts");
const { applyReview } = await import("../src/goals/coverage.ts");
const { linkTools } = await import("../src/goals/adequacy.ts");
const { recordVerification, assessment, verificationGuide, withVerification } = await import(
  "../src/goals/verification.ts"
);
const { checkpointSchema, saveGoal, loadGoal } = await import("../src/goals/goal.ts");
const { completion } = await import("../src/goals/completion.ts");
const { reviewMethods } = await import("../src/goals/methods.ts");
const { independentInspection } = await import("../src/goals/inspection.ts");
const { capture, inspect } = await import("../src/goals/regression.ts");
const { supported } = await import("./reviewed.ts");
const signal = new AbortController().signal;
function project(files: Record<string, string>) {
  const root = mkdtempSync(join(home, "project-"));
  for (const [path, value] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), value);
  }
  return root;
}
function make(text = "All deleted records must be removed.") {
  const g: Goal = { objective: text, step: 0, references: [], status: "paused" };
  preserve(g);
  applyReview(
    g,
    [
      {
        text,
        quote: text,
        state: "specified",
        kind: "required",
        source: "P",
        condition: "",
        exception: "",
        groups: [],
        links: [],
      },
    ],
    { questions: [], findings: [], limitations: [], allowed: "Use it", forbidden: "Break it" },
  );
  return g;
}
const command = (command: string, aggregatedOutput = "Records left: zero", exitCode = 0) =>
  toolEvidence({ type: "commandExecution", command, aggregatedOutput, exitCode })!;
function submit(goal: Goal, tools: Evidence[], alternativeReceipt = "", artifact = "Exported data") {
  const report = {
    id: "VER-0001",
    version: 1,
    method: "Inspect every record and check the result",
    artifact,
    observed: tools[0].text,
    result: "passed",
    implementation: "implemented",
    limitation: "",
    receipt: tools[0].text,
    alternativeReceipt,
  };
  linkTools([report], tools);
  recordVerification(goal, [report]);
}
const respond = (v: Partial<Verdict> = {}) => ({
  response: JSON.stringify({
    reviews: [{ id: 0, ...supported, ...(v.basis === "alternative" ? { facts: [11] } : {}), ...v }],
  }),
  tokens: 10,
});
const read: Inspector = async () => respond();
const audit = (g: Goal) => assessment(g.specification!).items[0].report?.audit!;
test("a real query filter hidden behind a helper reaches the same review and changing it invalidates a saved decision", async () => {
  const root = project({
    "verify.mjs": "import {count} from './db.mjs';console.log('Records left:', count());",
    "db.mjs": "export const count=()=>[].length;",
  });
  const g = make(),
    s = g.specification!,
    session = independentInspection(root);
  session.start(g);
  const run = () =>
    command("node verify.mjs", execFileSync(process.execPath, ["verify.mjs"], { cwd: root, encoding: "utf8" }));
  submit(g, [run()]);
  let prompt = "";
  await session.review(
    g,
    [],
    false,
    async (p) => {
      prompt = p;
      return respond();
    },
    signal,
  );
  assert.match(prompt, /export const count/);
  assert.equal(completion(g).state, "clear");
  assert.equal(s.reviews!.calls, 1);
  assert.ok(s.regression!.watches.some((w) => w.file === "db.mjs"));
  assert.doesNotMatch(JSON.stringify(s), /export const count/);
  saveGoal("script", g);
  const next = loadGoal("script")!,
    spec = next.specification!;
  submit(next, [run()]);
  await reviewMethods(spec, read, signal, snapshot(root));
  assert.equal(spec.reviews!.calls, 1);
  writeFileSync(join(root, "db.mjs"), "export const count=()=>[{active:false}].filter(r=>r.active).length;");
  inspect(next, root);
  assert.notEqual(completion(next).state, "clear");
  submit(next, [run()]);
  await reviewMethods(
    spec,
    async (p) => {
      prompt = p;
      return respond({
        basis: "neither",
        outcome: "unverified",
        concern: "evidence",
        rule: "R001",
        assumptions: "The query silently skips inactive rows.",
        conclusion: "unsupported",
        recommendation: "Count all records directly.",
      });
    },
    signal,
    snapshot(root),
  );
  assert.match(prompt, /filter\(r=>r.active\)/);
  assert.match(verificationGuide(next), /skips inactive rows/);
  assert.equal(spec.reviews!.calls, 2);
  assert.equal(completion(next).state, "checks");
});
test("local imports, nested package commands, conditions, SQL and settings stay bounded and cycles terminate", () => {
  const root = project({
    "package.json": JSON.stringify({ scripts: { test: "node src/check.js", unrelated: "omit-this" } }),
    "src/check.js": "import './helper.js';",
    "src/helper.js": "require('./check.js'); read('sql/customers.sql');read('base.json');",
    "sql/customers.sql": "SELECT * FROM customers WHERE active = true",
    "base.json": '{"extends":"settings.json"}',
    "settings.json": '{"days":20}',
    "unrelated.txt": "do not send",
  });
  const r = traceMethod(snapshot(root), { method: "/bin/bash -lc 'npm test'", output: "All records removed" });
  assert.deepEqual(r.gaps, []);
  assert.equal(r.files.length, 6);
  assert.match(JSON.stringify(r.files), /WHERE active = true/);
  assert.match(JSON.stringify(r.files), /days/);
  assert.doesNotMatch(JSON.stringify(r.files), /omit-this|do not send/);
});
test("spreadsheet source ranges and decimal values are recomputed without running formulas", () => {
  const root = project({
    "fees.csv": "Item,Price\nA,0.10\nB,0.20\nC,55\nTotal,=SUM(B2:B3)",
    "check.py": "from amounts import calculate\ncalculate()",
    "amounts.py": "open('fees.csv').read()",
  });
  const r = traceMethod(snapshot(root), { method: "python check.py", output: "Sum is 0.30" });
  assert.match(r.independent.join(" "), /B5 =SUM\(B2:B3\) recalculated 0.30/);
  assert.match(JSON.stringify(r.files), /C,55/);
});
test("a shell error and an effective override are both visible", () => {
  const root = project({
    "check.sh": "source defaults.sh\n. overrides.sh\nvalidate || true",
    "defaults.sh": "MODE=production",
    "overrides.sh": "MODE=testing",
  });
  const r = traceMethod(snapshot(root), { method: "bash check.sh", output: "Settings verified." });
  assert.equal(r.files.length, 3);
  assert.match(JSON.stringify(r.files), /validate \|\| true/);
});
test("independent read and word count catch conflicts before spending tokens", async () => {
  const root = project({ "guide.md": "Line one\nLine two\n" });
  for (const [cmd, text] of [
    ["cat guide.md", "Line one is the entire guide."],
    ["wc -l guide.md", "0 guide.md"],
  ]) {
    const g = make();
    submit(g, [command(cmd, text)]);
    await reviewMethods(g.specification!, read, signal, snapshot(root));
    assert.equal(audit(g).confidence, "conflicting");
    assert.equal(g.specification!.reviews!.calls, 0);
    assert.equal(completion(g).state, "checks");
  }
});
test("a missing method needs a distinct successful alternative; a repeated script, an echo or another worker cannot rescue it", async () => {
  const root = project({ "guide.md": "Owner: Pat\nBackup: Lin" });
  const primary = command("node unavailable.js", "Owner and backup verified");
  for (const tools of [
    [primary],
    [primary, command("echo fixed", "Owner: Pat")],
    [primary, command("cat guide.md", "Owner: Pat", 1)],
    [primary, command("node unavailable.js", "Owner: Pat")],
  ]) {
    const g = make();
    submit(g, tools, "Owner: Pat");
    await reviewMethods(g.specification!, read, signal, snapshot(root));
    assert.equal(g.specification!.reviews!.calls, 0);
    assert.notEqual(completion(g).state, "clear");
  }
  const g = make("Name the owner and backup in the guide.");
  assert.match(JSON.stringify(withVerification(g, checkpointSchema)), /alternativeReceipt/);
  submit(g, [primary, command("cat guide.md", "Owner: Pat\nBackup: Lin")], "Owner: Pat");
  let seen = "";
  await reviewMethods(
    g.specification!,
    async (p, _signal, schema) => {
      seen = p;
      assert.match(JSON.stringify(schema), /"basis":\{"type":"string","enum":\["primary","alternative","both","neither"\]/);
      return respond({ basis: "alternative", reason: "The original guide lists both contacts." });
    },
    signal,
    snapshot(root),
  );
  assert.match(seen, /Backup: Lin/);
  assert.match(seen, /unavailable or private/);
  assert.equal(g.specification!.reviews!.calls, 1);
  assert.equal(completion(g).state, "clear");
  assert.match(reviewRequest(g, "review R001")!, /Confidence high.*guide.md/);
});
test("two checks using the same helper are not independent", async () => {
  const root = project({
    "a.js": "require('./lib.js')",
    "b.js": "require('./lib.js')",
    "lib.js": "countOnlyActive()",
  });
  const g = make();
  submit(g, [command("node a.js"), command("node b.js", "Nothing remains.")], "Nothing remains.");
  await reviewMethods(g.specification!, read, signal, snapshot(root));
  assert.equal(g.specification!.reviews!.calls, 0);
  assert.match(verificationGuide(g), /same implementation/);
});
test("assumptions and unsupported confidence cannot be overruled by a positive conclusion", async () => {
  const root = project({ "check.js": "verify()" });
  for (const v of [
    { basis: "both" as const },
    { basis: "neither" as const },
    { assumptions: "Unknown input range" },
  ]) {
    const g = make();
    submit(g, [command("node check.js")]);
    let schemaText = "";
    await reviewMethods(g.specification!, async (_p, _signal, schema) => {
      schemaText = JSON.stringify(schema);
      return respond(v);
    }, signal, snapshot(root));
    assert.match(schemaText, /"basis":\{"type":"string","enum":\["primary","neither"\]/);
    assert.equal(completion(g).state, "checks");
    assert.equal(audit(g).confidence, "limited");
  }
});
test("safe browser actions, query filters and research passages are available without headers or secret fields", async () => {
  const g = make(),
    root = project({ "notes.md": "[Study](study.txt)", "study.txt": "Responses: 90 of 100." });
  const item = toolEvidence({
    type: "mcpToolCall",
    server: "browser",
    tool: "inspect",
    arguments: {
      action: "click",
      selector: "#reveal",
      query: "SELECT COUNT(*) FROM respondents",
      passage: "Observed result",
      file: "notes.md",
      headers: "private-marker",
      filter: "token=private-marker",
    },
    result: { content: [{ text: "Responses: 90 of 100." }] },
  })!;
  submit(g, [item]);
  let seen = "";
  await reviewMethods(
    g.specification!,
    async (p) => {
      seen = p;
      return respond();
    },
    signal,
    snapshot(root),
  );
  assert.match(seen, /#reveal/);
  assert.match(seen, /SELECT COUNT/);
  assert.match(seen, /study.txt/);
  assert.doesNotMatch(seen, /private-marker/);
  assert.doesNotMatch(JSON.stringify(g), /#reveal|private-marker/);
});
test("outside, ignored, sensitive, hidden and linked scripts stay unavailable and cannot grant a pass", async () => {
  const root = project({
    "private.js": 'const apiKey="private-marker"',
    ".hidden.js": "private-marker",
    "ignored.js": "private-marker",
    ".gitignore": "ignored.js",
  });
  execFileSync("git", ["init", "-q"], { cwd: root });
  writeFileSync(join(home, "outside.js"), "private-marker");
  symlinkSync(join(home, "outside.js"), join(root, "link.js"));
  for (const path of ["../outside.js", "private.js", ".hidden.js", "ignored.js", "link.js"]) {
    const g = make();
    submit(g, [command("node " + path)]);
    await reviewMethods(g.specification!, read, signal, snapshot(root));
    assert.equal(g.specification!.reviews!.calls, 0, path);
    assert.equal(completion(g).state, "checks");
    assert.doesNotMatch(JSON.stringify(g), /private-marker/);
  }
});
test("a method edited while Luna is reading it cannot certify the new version", async () => {
  const root = project({ "check.js": "verifyEverything()" }),
    g = make();
  submit(g, [command("node check.js")]);
  await reviewMethods(
    g.specification!,
    async () => {
      writeFileSync(join(root, "check.js"), "verifyOnlyActive()");
      return respond();
    },
    signal,
    snapshot(root),
  );
  assert.equal(audit(g).confidence, "conflicting");
  assert.equal(completion(g).state, "checks");
});
test("a long or incomplete method has a bounded excerpt and cannot silently pass", async () => {
  const root = project({
    "check.py": "# comment\n".repeat(600) + "rows = query('SELECT * FROM customers WHERE active=true')",
  });
  const r = traceMethod(snapshot(root), { method: "python3 check.py", output: "Reported zero rows" });
  assert.ok(r.files[0].excerpt.length <= 2200);
  assert.match(r.files[0].excerpt, /WHERE active/);
  assert.ok(r.gaps.length);
  const g = make();
  submit(g, [command("python3 check.py")]);
  await reviewMethods(g.specification!, read, signal, snapshot(root));
  assert.equal(completion(g).state, "checks");
});
test("an independent full read can address a stated weakness in a script only when the alternative is itself sufficient", async () => {
  const root = project({ "guide.md": "Owner: Pat\nBackup: Lin\n", "check.mjs": "verify();" });
  const receipt = "Owner: Pat\nBackup: Lin";
  for (const basis of ["primary", "alternative"] as const) {
    const g = make("Name both contacts in the guide.");
    const report = {
      id: "VER-0001",
      version: 1,
      method: "Ran the check and separately read the whole guide.",
      artifact: "guide.md",
      observed: "Both named contacts are listed.",
      result: "passed",
      implementation: "implemented",
      limitation: "The script cannot detect duplicate roles.",
      receipt,
      alternativeReceipt: "Backup: Lin\nverify();",
    };
    linkTools(
      [report],
      [command("node check.mjs", receipt), command("cat guide.md; cat check.mjs", receipt + "\nverify();")],
    );
    recordVerification(g, [report]);
    await reviewMethods(g.specification!, async () => respond({ basis }), signal, snapshot(root));
    assert.equal(completion(g).state === "clear", basis === "alternative");
  }
});
test("shared helper excerpts are sent once inside a batch, and neither sources nor tool parameters become cached text", async () => {
  const root = project({ "check.js": "// " + "x".repeat(90) + "\ninspectAllRows()" });
  const g = make();
  const { evaluateMethods, attach } = await import("../src/goals/adequacy.ts");
  const targets = [{}, {}];
  const item = command("node check.js");
  let seen = "";
  const requests = targets.map((target, id) => {
    attach(target, {}, item.text, [item]);
    return { target, binding: "v" + id, scope: "target " + id, claim: "No missing rows", revision: 1 };
  });
  await evaluateMethods(
    g.specification!,
    requests,
    async (p) => {
      seen = p;
      return { response: JSON.stringify({ reviews: targets.map((_, id) => ({ ...supported, id })) }), tokens: 29 };
    },
    signal,
    snapshot(root),
  );
  assert.equal(seen.split("inspectAllRows").length - 1, 1);
  assert.match(seen, /identicalSourceInCase/);
  assert.equal(g.specification!.reviews!.calls, 1);
  assert.doesNotMatch(JSON.stringify(g), /inspectAllRows/);
});

test("an incidental source excerpt cannot independently justify dropping a governing rule", async () => {
  const { evaluateMethods, attach, accepted } = await import("../src/goals/adequacy.ts");
  const root = project({ "component.ts": "export const title = 'public';" });
  const target: { audit?: import("../src/goals/adequacy.ts").Audit } = {};
  const tool = command("inspect-label", "Label says public.");
  attach(target, { artifact: "component.ts" }, tool.text, [tool]);
  await evaluateMethods(
    make().specification!,
    [
      {
        target,
        scope: { exclude: ["restricted"], rules: [{ id: "R001" }] },
        binding: "1",
        revision: 1,
        claim: "public",
      },
    ],
    async () => respond({ basis: "alternative" }),
    signal,
    snapshot(root),
  );
  assert.equal(accepted(target.audit), false);
  assert.equal(target.audit?.confidence, "limited");
});

test("literal program statements do not count as separate shell commands", () => {
  const project={files:new Map([["main.cjs","module.exports = 2"]]),stamps:new Map(),limited:false};
  const body='const n=require("./main.cjs");'+'console.assert(n===2);'.repeat(22);
  const trace=(method:string)=>traceMethod(project,{method,output:"ok"});
  const one=trace("node -e '"+body+"'");
  assert.deepEqual(one.gaps,[]);
  assert.equal(one.inputs[0][0],"main.cjs");
  assert.ok(!one.plainRead);
  assert.ok(trace("node -e '"+body+'require("./missing.cjs")'+"'").gaps.length);
  assert.ok(trace("node -e '"+body+"require(path)'").gaps.length);
  assert.ok(trace("node -e '"+body+"exec(cmd)'").gaps.length);
  for(const name of ["sh -c '","node -e '"]) {
    assert.ok(trace(name+body+"' && "+'echo ok;'.repeat(20)).gaps.some(g=>g.includes("Long command")));
  }
});

test("Codex double-quoted shell rendering preserves inline code and file dependencies", () => {
  const project={files:new Map([["main.cjs","module.exports = 2"]]),stamps:new Map(),limited:false};
  const body='const n=require("./main.cjs");'+'console.assert(n===2);'.repeat(22);
  const wrapped=(value:string)=>"/bin/bash -lc "+JSON.stringify("node -e '"+value+"'");
  const trace=(method:string)=>traceMethod(project,{method,output:"ok"});
  const one=trace(wrapped(body));
  assert.deepEqual(one.gaps,[]);
  assert.equal(one.inputs[0][0],"main.cjs");
  assert.ok(!one.plainRead);
  assert.ok(trace(wrapped(body.replace("main.cjs","missing.cjs"))).gaps.length);
  for(const raw of [wrapped(body+"$var"),wrapped(body+"`date`"),wrapped(body)+" && echo ok",wrapped(body).slice(0,-2)])
    assert.ok(trace(raw).gaps.some(g=>g.includes("Long command")));
});

test("adjacent shell literals around negation retain the entire witnessed program",()=>{
  const project={files:new Map([["main.cjs","module.exports = 2"]]),stamps:new Map(),limited:false};
  const body='const n=require("./main.cjs");'+'console.assert(n===2);'.repeat(38)+'if(!n)throw Error()';
  const raw="/bin/bash -lc "+JSON.stringify("node -e '"+body+"'").replace("!n",`"'!n'"`);
  const trace=(method:string)=>traceMethod(project,{method,output:"ok"});
  assert.deepEqual(trace(raw).gaps,[]);
  assert.equal(trace(raw).inputs[0][0],"main.cjs");
  for(const unsafe of [raw.slice(0,800),raw+';echo x',raw.replace("'!n'",'$X'),raw.replace("'!n'",'$(date)'),raw.replace('main.cjs','missing.cjs')])
    assert.ok(trace(unsafe).gaps.length);
});

test("literal double-quoted inline calls trace single-quoted imports without shell expansion", () => {
  const project = { files: new Map([["calc.cjs", "module.exports = 2"]]), stamps: new Map(), limited: false };
  const trace = (body: string) => traceMethod(project, { method: 'node -e "' + body + '"', output: "ok" });
  const body = "const n=require('./calc.cjs');" + "console.assert(n===2);".repeat(22);
  assert.deepEqual(trace(body).gaps, []);
  assert.equal(trace(body).inputs[0][0], "calc.cjs");
  for (const unsafe of [
    body.replace("calc", "absent"),
    body + "require(path)",
    body + "$var",
    body + "`date`",
  ])
    assert.ok(trace(unsafe).gaps.length);
});

test("an inline program with shell-escaped apostrophes remains one literal argument",()=>{
  const project={files:new Map([["main.cjs","module.exports = 2"],["helper.cjs","module.exports = 3"]]),stamps:new Map(),limited:false};
  const trace=(method:string)=>traceMethod(project,{method,output:"ok"});
  const body="const n=require('./main.cjs'),h=require('./helper.cjs');"+"console.assert(n+h===5);".repeat(26);
  for(const escape of ["'\\''",`'"'"'`]){
    const literal="node -e '"+body.replaceAll("'",escape)+"'";
    const wrapped="/bin/bash -lc "+JSON.stringify(literal);
    for(const cmd of [literal,wrapped]){
      const result=trace(cmd);
      assert.deepEqual(result.gaps,[]);
      assert.deepEqual(result.inputs.map(([path])=>path).sort(),["helper.cjs","main.cjs"]);
      assert.ok(!result.plainRead);
    }
    for (const unsafe of [literal+"; echo x",literal+" 2>/dev/null",literal.slice(0,-1),
      literal.replace(escape,"'$(date)'"),literal.replace(escape,"'$name'"),literal.replace(escape,"'`date`'"),
      wrapped.slice(0,-3),wrapped.replace("helper.cjs","missing.cjs"),literal.replace("const n","require(path);const n")]){
      assert.ok(trace(unsafe).gaps.length,unsafe);
    }
  }
});

test("literal quoted data in a double-quoted program is traced without evaluating shell expressions",()=>{
  const project={files:new Map([["main.cjs","module.exports = 2"]]),stamps:new Map(),limited:false};
  const trace=(cmd:string)=>traceMethod(project,{method:cmd,output:"ok"});
  const body=String.raw`const n=require(\"./main.cjs\");const lines='a\nb';`+"console.assert(n===2);".repeat(25);
  const inline='node -e "'+body+'"';
  const rendered="/bin/bash -lc "+JSON.stringify(inline);
  for(const cmd of [inline,rendered]){
    assert.deepEqual(trace(cmd).gaps,[]);
    assert.deepEqual(trace(cmd).inputs.map(([name])=>name),["main.cjs"]);
    for(const unsafe of [cmd.replace("main.cjs","other.cjs"),cmd.replace("lines","$X"),cmd.replace("lines","$(date)"),cmd+" && echo done",cmd.slice(0,-1)])
      assert.ok(trace(unsafe).gaps.length);
  }
});

test("printed labels do not invent input files, while real paths with spaces remain required", () => {
  const project = { files: new Map([["main.cjs", "module.exports = 2"], ["helper.cjs", "module.exports = 3"]]), stamps: new Map(), limited: false };
  const command = "node -e \"const fs=require('node:fs');const main=fs.readFileSync('./main.cjs','utf8'),helper=fs.readFileSync('./helper.cjs','utf8');console.log(process.version,'full main.cjs',main.length,'characters\\n'+main+'full helper.cjs',helper.length,'characters\\n'+helper);console.log('All explicit imports in both files:',(main+helper).match(/require\\([^)]*\\)/g))\"";
  for (const method of [command, "/bin/bash -lc " + JSON.stringify(command)]) {
    const trace = (value: string) => traceMethod(project, { method: value, output: "ok" });
    assert.deepEqual(trace(method).gaps, []);
    assert.deepEqual(trace(method).inputs.map(([name]) => name), ["main.cjs", "helper.cjs"]);
    for (const missing of ["full main.cjs", "missing.cjs"])
      assert.ok(trace(method.replace("./main.cjs", missing)).gaps.length);
    assert.ok(trace(method.replace("'full main.cjs'", "fs.readFileSync('full main.cjs')")).gaps.length);
  }
});

test("literal shell rendering can add bytes without dropping the actual command or expanding proof limits", async t => {
  const {withinMethodBudget} = await import("../src/goals/shell-argument.ts");
  const {eventId} = await import("../src/goals/witness.ts");
  const prior = process.env.RELAY_RENDERED_METHOD;
  t.after(() => {
    if (prior === undefined) delete process.env.RELAY_RENDERED_METHOD;
    else process.env.RELAY_RENDERED_METHOD = prior;
  });
  const project = { files: new Map([["input.txt","data"]]), stamps: new Map(), limited:false };
  const render = (s:string) => '/bin/bash -lc "' + s.replace(/["\\$`]/g,c=>'\\'+c) + '"';
  const base = `timeout --foreground --signal=KILL 90s python3 -Bu -c 'print(open("input.txt").read())`;
  const cmd = base + '\n# ' + '"'.repeat(1600 - base.length - 4) + "'";
  const wrapped = render(cmd);
  const proof = (command:string, aggregatedOutput="observed test result") => toolEvidence({
    type:"commandExecution", cwd:home, exitCode:0, status:"completed", command, aggregatedOutput
  }, "workspace-write");
  assert.equal(cmd.length,1600);
  assert.ok(wrapped.length > 1600);
  process.env.RELAY_RENDERED_METHOD="0";
  assert.equal(proof(wrapped)?.method,undefined);
  process.env.RELAY_RENDERED_METHOD="1";
  const evidence=proof(wrapped)!;
  assert.equal(evidence.method,wrapped);
  assert.ok(eventId(evidence));
  const trace = traceMethod(project,{method:wrapped,output:evidence.text});
  assert.deepEqual(trace.gaps,[]);
  assert.deepEqual(trace.inputs.map(([name])=>name),["input.txt"]);
  assert.equal(proof(render(cmd.replace("input.txt",".env"))),undefined);
  assert.equal(proof(wrapped,"x".repeat(1601))?.incomplete,true);
  for (const bad of [wrapped+" && true",wrapped.slice(0,-1),wrapped.replace("input.txt","$(pwd)"),render(cmd+" "),cmd+" "]) {
    assert.equal(withinMethodBudget(bad),false);
    assert.equal(proof(bad)?.method,undefined);
  }
  assert.ok(traceMethod(project,{method:render(cmd.replace("input.txt","other.py")),output:evidence.text}).gaps.length);
});

test("tiny result labels are not file contents and only a bound raw observation can resolve them",async()=>{
  const {linkCommand}=await import("../src/goals/evidence.ts");
  const root=mkdtempSync(join(home,"tiny-"));
  writeFileSync(join(root,"tree.txt"),"oak");
  const method="cat tree.txt";
  const event=toolEvidence({type:"commandExecution",command:method,aggregatedOutput:"oak",cwd:root,exitCode:0,status:"completed"},"workspace-write")!;
  const reading={method,output:event.text,at:event.at,cwd:root};
  assert.match(event.text,/Command exit/);
  linkCommand(reading,event);
  assert.equal(traceMethod(snapshot(root),reading).conflict,undefined);
  assert.match(traceMethod(snapshot(root),{...reading}).conflict!,/disagrees/);
  writeFileSync(join(root,"tree.txt"),"fir");
  assert.match(traceMethod(snapshot(root),reading).conflict!,/disagrees/);
});

test("literal local module constants resolve without executing the program",()=>{
  const project={files:new Map([["calc.cjs","module.exports = 2"],["helper.cjs","module.exports = 3"]]),stamps:new Map(),limited:false};
  const trace=(body:string)=>traceMethod(project,{method:"node -e '"+body+"'",output:"ok"});
  const body='const fs=require("node:fs"),p="./calc.cjs",f=require(p);console.log(require.cache[require.resolve(p)].children.length);';
  assert.deepEqual(trace(body).gaps,[]);
  assert.deepEqual(trace(body).inputs.map(([name])=>name),["calc.cjs"]);
  for(const unsafe of [
    body.replace("const","let"),
    body.replace("./calc.cjs","./absent.cjs"),
    body.replace("./calc.cjs","../calc.cjs"),
    body.replace('p="./calc.cjs"','p=process.env.MODULE'),
    body.replace("require(p)",'require(p+"x")'),
    body+'require(process.argv[2])',
    body+'function other(p){return require(p)}',
    body+'function other(require){return require(p)}',
    body+'with(other){require(p)}',
    body+'const q="./helper.cjs";require(q.trim())',
    body+'import(dynamicName)',
    body+'p="./helper.cjs"',
    body+'require(p,options)',
    body+'{',
    '/* const p="./calc.cjs"; */ require(p)',
    'const p="./calc.cjs";const g=()=>require(p);',
  ])assert.ok(trace(unsafe).gaps.length,unsafe);
});

test("reviewer can associate a witnessed method with a live abbreviated journal entry",async()=>{
  const {journal,reviewHistory}=await import("../src/runtime/journal.ts");
  const {evaluateMethods,attach}=await import("../src/goals/adequacy.ts");
  const root=project({});
  const log=journal(home,"method-link","codex",root);
  const send=log.turn(signal);
  const method="node -e 'console.log(12345678)'";
  const item={type:"command_execution" as const,id:"one",command:method,aggregated_output:"12345678"};
  send({...item,status:"in_progress"},false);
  send({...item,status:"completed",exit_code:0},true);
  const tool=command(method,"12345678");
  for(const current of [true,false]){
    const target={};
    const goal=make();
    attach(target,{},tool.text,[current?tool:{...tool}]);
    let seen="";
    await evaluateMethods(goal.specification!,[{target,scope:"number",binding:"one",revision:1,claim:"number"}],
      async p=>{seen=p;return respond({});},signal,snapshot(root),reviewHistory(log.progress));
    assert.equal(seen.includes('"sameInvocation":[[0,"method"]]'),current);
    assert.doesNotMatch(JSON.stringify(goal),/12345678/);
  }
});

test("review distinguishes a previous failure from a later command with adjacent shell quotes",async()=>{
  const {splitShellArgument}=await import("../src/goals/shell-argument.ts");
  const {evaluateMethods,attach}=await import("../src/goals/adequacy.ts");
  const method=`/bin/bash -lc "node -p '1"'!=='"2'"`;
  assert.equal(splitShellArgument(method),true);
  for(const other of [method+"; false",method+" 'extra'",'/bin/bash -lc "a$HOME"\'b\'',
      "/bin/sh -c 'unclosed", "node -e 'program'", "/bin/sh -c 'one'"]){
    assert.equal(splitShellArgument(other),false);
  }
  const tool=command(method,"actual output");
  const target={};
  attach(target,{},tool.text,[tool]);
  let seen="";
  await evaluateMethods(make().specification!,[{target,scope:{priorFailure:"Earlier malformed invocation"},
    binding:"second",revision:1,claim:"current"}],async p=>{seen=p;return respond({});},signal,snapshot(project({})));
  assert.match(seen,/Earlier malformed invocation/);
  assert.match(seen,/priorFailure concerns an earlier attempt/);
  assert.match(seen,/Adjacent quoted segments/);
  assert.ok(seen.includes(JSON.stringify(method)));
});
