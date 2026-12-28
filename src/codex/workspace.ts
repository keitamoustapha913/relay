import { createHash, randomUUID } from "node:crypto";
import { readdirSync, rmSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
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
export function workspace(home: string, cwd = process.cwd(), name = "default") {
  const folder = realpathSync(cwd);
  const records = join(home, "terminal-goals");
  const dir = join(records, "stable-workspaces");
  const named = name !== "default";
  const hash = (key:string)=>createHash("sha256").update(key).digest("hex");
  const path = join(dir,hash(named ? JSON.stringify([folder,name]) : folder)+".json");
  // Keep old conversations with their agent, even after /new.
  const ownerFile = (id:string)=>join(dir,hash(JSON.stringify([folder,id]))+".owner");
  function owns(id:string) {
    const file = ownerFile(id);
    return existsSync(file) ? readFileSync(file,"utf8") === name : !named;
  }
  function save(id: string | null, options: ThreadOptions) {
    const last: Last = { id, model: options.model, effort: options.modelReasoningEffort,
      readOnly: options.sandboxMode === "read-only" };
    mkdirSync(dir, {recursive:true, mode:0o700});
    if (named && id) writeFileSync(ownerFile(id),name,{mode:0o600});
    const tmp = path + "." + randomUUID();
    writeFileSync(tmp, JSON.stringify(last), {mode:0o600});
    renameSync(tmp, path);
  }
  async function previous(list: () => Promise<Session[]>) {
    const last: Last | undefined = existsSync(path) ? JSON.parse(readFileSync(path,"utf8")) : undefined;
    if (last?.id === null || (named && !last)) return;
    // Only resume a session still listed for this account and working directory.
    const sessions = (await list()).filter(s => (!s.cwd || s.cwd === folder) && owns(s.id));
    if (last) {
      const session = sessions.find(s => s.id === last.id);
      if (!session) throw new Error("The previous session is unavailable. Use /resume to choose another.");
      return {session, last};
    }
    // Before workspace tracking, Relay saved messages, goals and reports by thread ID.
    const session = sessions.filter(s => !existsSync(join(records,s.id+".json")) && [".messages.jsonl",".reports.jsonl"]
      .some(ext => existsSync(join(records,s.id+ext)))).sort((a,b) => b.updatedAt-a.updatedAt)[0];
    if (session) return {session};
  }
  return {save,previous,owns};
}

// Agents-first chats have no Codex thread until the first native prompt.
export function localChats(home:string) {
  const dir=join(home,"terminal-goals","local");
  const cwd=realpathSync(process.cwd());
  return {
    create(preview:string) {
      const id="local-"+randomUUID();
      mkdirSync(dir,{recursive:true,mode:0o700});
      writeFileSync(join(dir,id),JSON.stringify({id,cwd,preview:preview.slice(0,160),
        name:null,updatedAt:Math.floor(Date.now()/1000),model:null,reasoningEffort:null}),{mode:0o600});
      return id;
    },
    list():Session[] {
      if(!existsSync(dir)) return [];
      return readdirSync(dir).filter(id=>/^local-[a-f0-9-]+$/.test(id)).flatMap(id=>{
        try {
          const chat=JSON.parse(readFileSync(join(dir,id),"utf8"));
          if(chat.id===id && chat.cwd===cwd) return [chat];
        } catch { /* Skip incomplete records. */ }
        return [];
      });
    },
    retire(id:string,threadId?:string) {
      if(threadId) {
        const records=join(home,"terminal-goals");
        const reports=join(records,id+".reports.jsonl");
        if(existsSync(reports)) renameSync(reports,join(records,threadId+".reports.jsonl"));
        rmSync(join(records,id+".messages.jsonl"),{force:true});
      }
      rmSync(join(dir,id),{force:true});
    }
  };
}
