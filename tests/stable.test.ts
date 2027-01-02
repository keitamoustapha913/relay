import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { spawn, execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { checkpoints, projectKey } from "../src/runtime/checkpoint.ts";
import { workspace } from "../src/codex/workspace.ts";

test("the same folder and chat cannot resume or overwrite experimental work", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "stable-home-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const root = join(home, "terminal-goals");
  const oldKey = createHash("sha256")
    .update(JSON.stringify([home, home]))
    .digest("hex")
    .slice(0, 32);
  assert.notEqual(projectKey(home, home), oldKey);
  const old = join(root, "recovery", oldKey + ".json");
  mkdirSync(join(root, "recovery"), { recursive: true });
  writeFileSync(old, '{"kind":"goal","phase":"running"}');
  const store = checkpoints(home, home);
  assert.equal(store.read(), undefined);
  store.save({
    kind: "prompt",
    phase: "paused",
    thread: "demo",
    readOnly: true,
    request: "Hi",
  });
  assert.equal(store.read()?.request, "Hi");
  assert.equal(readFileSync(old, "utf8"), '{"kind":"goal","phase":"running"}');
  const legacy = join(root, "earlier.json");
  const plain = JSON.stringify({
    objective: "Old goal",
    references: [],
    status: "paused",
    step: 1,
  });
  writeFileSync(legacy, plain);
  const file = join(root, "demo.json");
  const saved = '{"specification":{},"recordFormat":"relay-auth-1"}';
  writeFileSync(file, saved);
  writeFileSync(
    join(root, "demo.messages.jsonl"),
    '{"who":"You","text":"Earlier conversation"}\n',
  );
  const last = await workspace(home, home).previous(async () => [
    {
      id: "demo",
      cwd: home,
      updatedAt: 1,
      preview: "",
      name: null,
      model: null,
      reasoningEffort: null,
    },
  ]);
  assert.equal(last, undefined);
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import assert from "node:assert/strict";
    import {loadGoal,saveGoal,clearGoal} from "./src/goals/goal.ts";
    import {Conversation} from "./src/sharing/conversation.ts";
    assert.equal(loadGoal("earlier").objective,"Old goal");
    clearGoal("earlier");
    assert.equal(loadGoal("earlier"),undefined);
    const chat=new Conversation(()=>"demo");
    chat.reset(process.env.CODEX_HOME);
    assert.equal(chat.messages[0].text,"Earlier conversation");
    assert.equal(loadGoal("demo"),undefined);
    saveGoal("demo",{objective:"Stable",references:[],status:"paused",step:0});
    assert.equal(loadGoal("demo").objective,"Stable");
    clearGoal("demo");
    assert.equal(loadGoal("demo"),undefined);
  `,
    ],
    { env: { ...process.env, CODEX_HOME: home } },
  );
  assert.equal(readFileSync(file, "utf8"), saved);
  assert.equal(readFileSync(legacy, "utf8"), plain);
});

// Exercise the real Agents SDK and its streaming parser without API charges.
test(
  "Agents chat, default goal, Solo approval, integrated review and backend switching",
  { timeout: 30000 },
  async (t) => {
    const home = mkdtempSync(join(tmpdir(), "stable-agents-"));
    t.after(() => rmSync(home, { recursive: true, force: true }));
    const schemas: string[][] = [];
    const server = createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      const request = JSON.parse(body);
      const fields = Object.keys(
        request.text?.format?.schema?.properties ?? {},
      );
      schemas.push(fields);
      const values: Record<string, unknown> = {
        status: "done",
        current: "Finished",
        verified: "Checked",
        needs: [],
        understanding: "Answer",
        steps: ["Answer"],
        overview: ["Answer"],
        criteria: [{result:"Give a short answer",rule:"pass"}],
        purposes: ["required_success"],
        outcomes: ["passed"], limitations: [], remaining_required: [], blocker:"none",
        checks: [{id:1,expected:"short answer",observed:"short answer",comparison:"exact",
          outcome:"passed",applicability:"applies",basis:"",covered:true,shared_check:"",
          evidence:"One sentence supplied",absent_files:[],files:[],rechecked:true}],
        actions: ["Answered"],
        evidence: ["Checked"],
      };
      const text = fields.length
        ? JSON.stringify(
            Object.fromEntries(fields.map((k) => [k, values[k] ?? ""])),
          )
        : "Local response";
      const msg = {
        id: "msg_1",
        type: "message",
        role: "assistant",
        status: "completed",
        content: [{ type: "output_text", text, annotations: [] }],
      };
      const response = {
        id: "resp_1",
        object: "response",
        created_at: 1,
        status: "completed",
        model: request.model,
        output: [msg],
        usage: {
          input_tokens: 6,
          output_tokens: 4,
          total_tokens: 10,
          input_tokens_details: { cached_tokens: 0 },
          output_tokens_details: { reasoning_tokens: 0 },
        },
      };
      res.writeHead(200, { "content-type": "text/event-stream" });
      function send(event: string, data: object) {
        const type = "response." + event;
        res.write(
          "event: " +
            type +
            "\ndata: " +
            JSON.stringify({ type, ...data }) +
            "\n\n",
        );
      }
      send("created", {
        response: { ...response, status: "in_progress", output: [] },
      });
      send("output_item.added", {
        output_index: 0,
        item: { ...msg, status: "in_progress", content: [] },
      });
      send("output_text.delta", {
        item_id: msg.id,
        output_index: 0,
        content_index: 0,
        delta: text,
      });
      send("output_item.done", { output_index: 0, item: msg });
      send("completed", { response });
      res.end();
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => {
      server.close();
      server.closeAllConnections();
    });
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const child = spawn(process.execPath, [resolve("src/agent.ts")], {
      cwd: home,
      env: {
        PATH: process.env.PATH,
        HOME: home,
        CODEX_HOME: home,
        OPENAI_API_KEY: "local-test-only",
        OPENAI_BASE_URL: "http://127.0.0.1:" + address.port + "/v1",
      },
    });
    t.after(() => {
      if (child.exitCode === null) child.kill();
    });
    let output = "";
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (chunk) => (output += chunk));
    child.stdin.end(
      "/backend agents\nhello\n/goal Say hello\n/goal autonomous Give a short answer\napprove\n/tokens\n/backend codex\n/exit\n",
    );
    const [code] = await once(child, "close");
    assert.equal(code, 0, output);
    assert.match(output, /Local response/);
    assert.equal(output.match(/Goal reached/g)?.length, 2, output);
    assert.match(output, /Agents session tokens: 40/);
    assert.match(output, /Switched to Codex/);
    assert.equal(schemas.length, 4);
    assert.ok(!schemas[1].includes("checks"));
    assert.ok(schemas[2].includes("criteria"));
    assert.ok(schemas[3].includes("checks"));
    assert.match(output,/Completion criteria/);
    assert.ok(schemas[2].includes("steps"));
    assert.ok(
      schemas.every(
        (keys) =>
          !keys.includes("requirements") && !keys.includes("verification"),
      ),
    );
  },
);
