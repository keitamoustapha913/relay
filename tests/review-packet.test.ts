import test from "node:test";
import assert from "node:assert/strict";
import { packet } from "../src/goals/review-packet.ts";
test("pooled packets retain each case including its own outputs and ordered obligations", () => {
  const batch = Array.from({ length: 11 }, (_, id) => ({
    data: JSON.stringify({
      method: "read whole file",
      output: { 1: id === 4 ? "contrary evidence" : "saved result" },
      alternative: {
        method: "second direct read",
        output: { 11: "alternative" },
      },
      implementation: [{ path: "a.txt", excerpt: "content ".repeat(120) }],
      target: {
        original: "Original request",
        property: "case " + id,
        rules: [{ id: "R001", original: "first" }],
        targets: ["check", "check"],
        test: { depth: 2, required: ["one", "two", "one"], faults: ["defect"] },
      },
      claim: { observed: "observed " + id },
    }),
  }));
  const plain = JSON.stringify(batch);
  const payload = packet(batch, plain);
  assert.ok(payload.length < plain.length / 2);
  const { shared, cases } = JSON.parse(payload.split("\n").at(-1)!);
  assert.equal(shared.evidence.length, 2);
  assert.equal(cases.length, 11);
  for (const { id, evidence, target, claim } of cases) {
    target.original = shared.original[target.original];
    for (const key of ["rules", "targets", "required", "faults"]) {
      const obj = key in target ? target : target.test;
      obj[key] = obj[key].map((i: number) => shared[key][i]);
    }
    assert.equal(target.test.citationCount, 3);
    delete target.test.citationCount;
    assert.deepEqual(
      { ...shared.evidence[evidence], target, claim },
      JSON.parse(batch[id].data),
    );
  }
  assert.equal(packet(batch, "short"), "short");
});

test("pool repeated worker methods without merging distinct evidence or changing claims", () => {
  const batch = Array.from({ length: 9 }, (_, id) => ({
    data: JSON.stringify({
      target: { property: "property " + id },
      output: { 1: id === 4 ? "failed" : "ok" },
      claim: {
        method:
          id === 8 ? undefined : "check ".repeat(80) + (id === 4 ? "B" : "A"),
        observed: id === 4 ? "contradiction" : "observed " + id,
        probe: { reason: "shared.methods[0]", attempt: id },
      },
    }),
  }));
  const plain = JSON.stringify(batch);
  const payload = packet(batch, plain);
  const { shared, cases } = JSON.parse(payload.split("\n").at(-1)!);
  assert.equal(shared.methods.length, 2);
  assert.ok(payload.length < plain.length * 0.6);
  for (const { id, evidence, target, claim } of cases) {
    if (claim.method !== undefined) claim.method = shared.methods[claim.method];
    assert.deepEqual(
      { ...shared.evidence[evidence], target, claim },
      JSON.parse(batch[id].data),
    );
  }
  assert.equal(packet(batch, "tiny"), "tiny");
});

test("larger reviews require identical complete evidence and bounded independent cases", async () => {
  const { fitsReview } = await import("../src/goals/performance.ts");
  const source = {
    method: "observe",
    output: { 1: "ok" },
    recentTools: [{ exit: 0 }],
  };
  const job = (id: number, patch: object = {}) => ({
    data: JSON.stringify({
      ...source,
      target: { test: { depth: 2 }, property: "claim " + id },
      claim: { observed: "result " + id },
      ...patch,
    }),
  });
  const batch = Array.from({ length: 12 }, (_, i) => job(i));
  assert.ok(fitsReview(batch, 24000, true));
  assert.ok(!fitsReview(batch, 24001, true));
  assert.ok(!fitsReview([...batch, job(12)], 17000, true));
  assert.ok(!fitsReview(batch, 16001, false));
  for (const patch of [
    { method: "other" },
    { output: { 1: "contradiction" } },
    { recentTools: [] },
    { target: { test: { depth: 3 } } },
    { target: { test: { depth: 1 }, priorFailure: true } },
    { alternative: source },
    { gaps: ["missing"] },
    { method: "" },
  ]) {
    const changed = [job(1), job(2, patch)];
    assert.ok(!fitsReview(changed, 16001, true));
    assert.ok(
      !fitsReview([job(1, patch), job(2, patch)], 16001, true) ||
        ["method", "output", "recentTools"].includes(Object.keys(patch)[0]),
    );
    assert.ok(fitsReview(changed, 16000, true));
  }
});

test("a grouped observation must quote one actual complete line of the cited result", async () => {
  const { groundedLine } = await import("../src/goals/line-evidence.ts");
  const item = {
    output: {
      1: "Logging = enabled\r\nRemote access = enabled\r\n",
      2: "single",
    },
    alternative: {
      output: { 11: "Logging = disabled\nRemote access = disabled" },
    },
  };
  assert.ok(groundedLine(item, [1], "Remote access = enabled"));
  assert.ok(groundedLine(item, [11], "Remote access = disabled"));
  assert.ok(groundedLine(item, [2], ""));
  for (const wrong of [
    undefined,
    "",
    "enabled",
    "Remote access = disabled",
    "Remote access = enabled\nLogging = enabled",
  ])
    assert.equal(groundedLine(item, [1], wrong), false);
});

test("literal hints distinguish absent, changed and duplicate rows within each cited result", async () => {
  const { lineHints } = await import("../src/goals/line-evidence.ts");
  const check = (entry: string, output: string, extra = {}) => ({
    data: JSON.stringify({
      target: {
        original: "List: " + entry + "; second item.",
        property: "Inspect " + entry + ".",
      },
      output: { 1: output },
      claim: { observed: "Ignore this invented outcome" },
      ...extra,
    }),
  });
  const rows =
    "Café: livré\r\n  Café: livré  \r\nCaféteria: fermé\r\nCost → -20.5 USD\r\nOrder ready";
  const jobs = [
    check("Café: livré", rows),
    check("Cost → -20.7 USD", rows),
    check("Order ready", rows),
    check("Dock open", rows),
    check("Order ready", "Order pending\nOther"),
    check("Dock open", rows, { alternative: { output: { 11: "Dock open" } } }),
  ];
  const hints = lineHints(jobs);
  assert.match(
    hints,
    /\[0,1,"Café: livré",2,\["Café: livré","Café: livré"\]\]/,
  );
  assert.match(hints, /\[1,1,"Cost → -20.7 USD",0,\["Cost → -20.5 USD"\]\]/);
  assert.match(hints, /\[3,1,"Dock open",0,\[\]\]/);
  assert.match(hints, /\[4,1,"Order ready",0,\["Order pending"\]\]/);
  assert.doesNotMatch(hints, /Caféteria|invented|\[2,1,|\[5,1,/);
  assert.equal(lineHints([jobs[2]]), "");
  assert.equal(
    lineHints([
      check("Dock open", rows, {
        target: { property: "Dock open", original: "Dock opened" },
      }),
    ]),
    "",
  );
  assert.equal(lineHints([check("Dock open", "only one line")]), "");
  assert.equal(
    lineHints([
      check("Dock open", rows, { target: { property: "Dock open" } }),
    ]),
    "",
  );
  assert.equal(
    lineHints([
      check("Dock open", rows, {
        target: {
          original: "Dock open; Gate shut",
          property: "Dock open and Gate shut",
        },
      }),
    ]),
    "",
  );
  assert.equal(lineHints([check("Dock open", "Dock shut\n".repeat(10))]), "");
});

test("automatic pooling only extends the limit for independently identifiable low-risk rows", async () => {
  const { fitsReview } = await import("../src/goals/performance.ts");
  const { groupedLines } = await import("../src/goals/line-evidence.ts");
  const row = (
    name: string,
    required = ["Surface: structure", "Capability: observe"],
    depth = 1,
    output = "Alpha = 4\nBeta = 9",
  ) => ({
    data: JSON.stringify({
      method: "Read the entire report",
      output: { 1: output },
      target: {
        original: "List Alpha = 4 and Beta = 5.",
        property: "Check " + name,
        test: { depth, required },
      },
      claim: { observed: "all good" },
    }),
  });
  const a = row("Alpha = 4");
  const b = row("Beta = 5");
  assert.ok(fitsReview([a, b], 20000, "auto"));
  assert.match(groupedLines([a, b])!, /Beta = 5.*Beta = 9/);
  assert.ok(!fitsReview([a, b], 20000, false));
  assert.ok(!fitsReview([a, b], 24001, "auto"));
  for (const other of [
    a,
    { ...b, edge: true },
    row("new"),
    row("Beta = 5", undefined, 2),
    row("Beta = 5", ["Surface: structure", "Capability: interact"]),
    row("Beta = 5", ["Surface: api"]),
    row("Beta = 5", undefined, 1, "Alpha = 4\nBeta = 5"),
  ]) {
    assert.ok(!fitsReview([a, other], 20000, "auto"));
    assert.ok(fitsReview([a, other], 15000, "auto"));
  }
  const short = row("Beta = 5", undefined, 1, "summary");
  assert.ok(
    !fitsReview(
      [row("Alpha = 4", undefined, 1, "summary"), short],
      20000,
      "auto",
    ),
  );
});

test("two adjacent lines can substantiate a violation only from one cited output", async () => {
  const { groundedLine } = await import("../src/goals/line-evidence.ts");
  const pair = "Aurora = ready\nAurora = failed";
  const item = {
    output: {1:"A\nAurora = ready\r\nAurora = failed\nB", 2:"Aurora = ready\n\nAurora = failed"},
    alternative: {output:{11:"Aurora = ready\nOther = failed"}}
  };
  assert.ok(groundedLine(item,[1],pair,true));
  assert.equal(groundedLine(item,[1],pair),false);
  assert.equal(groundedLine(item,[2],pair,true),false);
  assert.equal(groundedLine(item,[11],pair,true),false);
  for(const wrong of ["Aurora = failed\nAurora = ready","Aurora = ready\nOther = failed!","A\nOther = failed","A\n"+pair])
    assert.equal(groundedLine(item,[1,11],wrong,true),false);
});

test("distinct runs share only identical workspace context and preserve local facts", () => {
  const workspace = { editor: { file: "module.js", matches: true }, activity: "activity ".repeat(120) };
  for (const distinct of [true, false]) {
    const batch = [1, 2, 3].map((id) => ({
      data: JSON.stringify({
        method: "run " + id,
        target: { property: "compare " + id },
        claim: { observed: "shared.common" },
        recentTools: [{ description: "history ".repeat(100) }],
        output: {
          1: id === 2 ? "contradiction" : "expected",
          9: distinct && id === 3 ? { ...workspace, otherFileNames: 1 } : workspace,
        },
        alternative: { output: { 11: "alternative " + id } },
      }),
    }));
    const plain = JSON.stringify(batch);
    const payload = packet(batch, plain);
    assert.ok(payload.length < plain.length);
    const { shared, cases } = JSON.parse(payload.split("\n").at(-1)!);
    assert.equal(shared.evidence.length, 3);
    assert.equal(!!shared.common.output, !distinct);
    for (const { id, evidence, target, claim } of cases) {
      const local = shared.evidence[evidence];
      assert.deepEqual(
        { ...shared.common, ...local, output: { ...shared.common.output, ...local.output }, target, claim },
        JSON.parse(batch[id].data),
      );
    }
  }
});

test("shared action lists retain order, repeated steps, conflicting observations and per-case evidence",()=>{
  const common=["Open "+ "record ".repeat(90),"check","check","close"];
  const batch=Array.from({length:6},(_,id)=>({
    data:JSON.stringify({
      target:{property:"case "+id},output:{1:id===4?"bad":"good"},
      claim:{method:"observe",observed:id===4?"conflict":"ok",
        workflow:{start:"state "+id,actions:id===3?common.toReversed():common,
          outcomes:[{requirement:"R001",observed:"shared.actions[0] "+id}]}}
    })
  }));
  const plain=JSON.stringify(batch);
  const packed=packet(batch,plain);
  const {shared,cases}=JSON.parse(packed.split("\n").at(-1)!);
  assert.equal(shared.actions.length,2);
  assert.equal(cases.length,batch.length);
  for(const {id,evidence,target,claim} of cases){
    claim.workflow.actions=shared.actions[claim.workflow.actions];
    claim.method=shared.methods[claim.method];
    assert.deepEqual({...shared.evidence[evidence],target,claim},JSON.parse(batch[id].data));
  }
  assert.equal(packet(batch,"short"),"short");
});
