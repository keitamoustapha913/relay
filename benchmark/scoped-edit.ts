import { batchAdvice } from "../src/goals/performance.ts";
import {
  mkdtempSync,
  writeFileSync,
  rmSync,
  readFileSync,
  readdirSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { goalTurn } from "../src/goals/goal-turn.ts";
import { fileEditor } from "../src/runtime/file-editor.ts";
import { digest } from "../src/goals/evidence.ts";
import { shell } from "../src/execution/tools.ts";
const root = mkdtempSync(join(tmpdir(), "relay-scoped-"));
const file = "guide.txt";
const prior = "Use old version.\n";
const expected = "Use current version.\n";
const signal = AbortSignal.timeout(120000);
const inline = process.argv.includes("--source");
const live = process.argv.includes("--live");
try {
  writeFileSync(join(root, file), prior);
  writeFileSync(join(root, "other.txt"), "untouched");
  const editor = fileEditor(root, file, digest(prior), "workspace-write");
  if (!editor) throw Error("Scoped edit unavailable");
  const denied = await shell(
    "echo unexpected >other.txt",
    { cwd: root, sandbox: "read-only" },
    signal,
  );
  if (!/^Exit [1-9]/.test(denied))
    throw Error("Read-only command wrote a sibling");
  const model = "gpt-6.3-astra";
  const start = performance.now();
  let tokens = 0;
  if (live) {
    const cli = fileURLToPath(
      import.meta.resolve("@openai/codex/bin/codex.js"),
    );
    const result = await goalTurn(
      cli,
      null,
      {
        model,
        modelReasoningEffort: "medium",
        sandboxMode: "read-only",
        approvalPolicy: "never",
      },
      undefined,
      [
        {
          type: "text",
          text:
            "Edit only guide.txt. Replace old with current. Preserve the final newline. Verify the saved file. " +
            batchAdvice +
            " " +
            editor.guide() +
            (inline ? editor.startingText() : ""),
        },
      ],
      signal,
      {
        guard: editor,
        protected: true,
        pending: [],
        notice: "",
        chat: [],
        draft: "",
        updateTokens: (n) => (tokens = n),
      },
      () => {},
      () => {},
      {
        type: "object",
        properties: { summary: { type: "string" } },
        required: ["summary"],
        additionalProperties: false,
      },
      "isolated",
      root,
    );
    console.log(result.response);
  } else await editor.call("relay_edit_file", { text: expected }, signal);
  const correct =
    readFileSync(join(root, file), "utf8") === expected &&
    readFileSync(join(root, "other.txt"), "utf8") === "untouched" &&
    readdirSync(root).length === 2;
  console.log(
    JSON.stringify({
      live,
      inline,
      correct,
      denied: true,
      writes: editor.summary().writes,
      ms: Math.round(performance.now() - start),
      tokens,
    }),
  );
  if (!correct || editor.summary().writes !== 1)
    throw Error("Incorrect scoped update");
} finally {
  rmSync(root, { recursive: true, force: true });
}
