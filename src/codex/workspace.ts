import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ThreadOptions } from "@openai/codex-sdk";
import type { Session } from "./sessions.ts";

type Last = {
  id: string | null;
  model?: string;
  effort?: ThreadOptions["modelReasoningEffort"];
  readOnly?: boolean;
};

// The Codex session remains the source of truth. This file only remembers the
// last choice, including an explicit new session with no messages yet.
export function workspace(home: string, cwd = process.cwd()) {
  const folder = realpathSync(cwd);
  const records = join(home, "terminal-goals");
  const dir = join(records, "workspaces");
  const path = join(dir, createHash("sha256").update(folder).digest("hex") + ".json");
  function save(id: string | null, options: ThreadOptions) {
    const last: Last = { id, model: options.model, effort: options.modelReasoningEffort,
      readOnly: options.sandboxMode === "read-only" };
    mkdirSync(dir, {recursive:true, mode:0o700});
    const tmp = path + "." + randomUUID();
    writeFileSync(tmp, JSON.stringify(last), {mode:0o600});
    renameSync(tmp, path);
  }
  async function previous(list: () => Promise<Session[]>) {
    const last: Last | undefined = existsSync(path) ? JSON.parse(readFileSync(path,"utf8")) : undefined;
    if (last?.id === null) return;
    // Only resume a session still listed for this account and working directory.
    const sessions = (await list()).filter(s => !s.cwd || s.cwd === folder);
    if (last) {
      const session = sessions.find(s => s.id === last.id);
      if (!session) throw new Error("The previous session is unavailable. Use /resume to choose another.");
      return {session, last};
    }
    // Before workspace tracking, Relay saved messages, goals and reports by thread ID.
    const session = sessions.filter(s => [".messages.jsonl",".json",".reports.jsonl"]
      .some(ext => existsSync(join(records,s.id+ext)))).sort((a,b) => b.updatedAt-a.updatedAt)[0];
    if (session) return {session};
  }
  return {save,previous};
}
