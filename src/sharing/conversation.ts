import { assessmentTitle, checked, statusLines } from "../goals/status.ts";
import { appendFileSync, globSync, mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { directory, loadGoal, type Goal } from "../goals/goal.ts";
import { documentText } from "../goals/autonomous.ts";
import { readReports } from "../terminal/activity.ts";
import { parseVisual, renderVisual } from "../terminal/visual.ts";

export type Message = { who: "You" | "Relay" | "Report"; text: string; time: number; run?: string; kind?:"checkpoint"|"discussion"; agents?:boolean; workerSummary?:string };
const path = (id: string) => resolve(directory, id + ".messages.jsonl");
export const plain = (s: string) => stripVTControlCharacters(s).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g,"");

// Codex previews can flatten the extra instructions sent with a Relay prompt.
export function userPrompt(text: string) {
  return text.split(/\s+(?:When a diagram clarifies an explanation, plan or decision, include one standalone line outside code fences|For substantial tasks only, give short plain-language commentary)/,1)[0].trimEnd();
}

// Only read public conversation events from older sessions, never tool calls or developer messages.
function legacy(home: string, id: string) {
  const messages: Message[] = [];
  if (!/^[\w-]+$/.test(id)) return messages;
  const [file] = globSync(`sessions/*/*/*/*-${id}.jsonl`, {cwd:home});
  if (!file) return messages;
  let internal = false;
  for (const line of readFileSync(resolve(home,file),"utf8").split("\n")) {
    if (!line.includes("event_msg")) continue;
    try {
      const {type,payload:p,timestamp} = JSON.parse(line);
      if (type !== "event_msg" || typeof p?.message !== "string") continue;
      const time = Date.parse(timestamp) || 0;
      if (p.type === "user_message") {
        internal = /^(Goal:|Goal for review only:|You are the read-only PLANNER|You are now the BUILDER)/.test(p.message);
        if (!internal) {
          const text = userPrompt(p.message);
          messages.push({who:"You",text,time});
        }
      } else if (!internal && p.type === "agent_message" && p.phase !== "commentary") {
        messages.push({who:"Relay",text:p.message,time});
      }
    } catch { /* An interrupted record should not hide earlier messages. */ }
  }
  return messages;
}

export class Conversation {
  messages: Message[] = [];
  goal?: Goal;
  warning = "";
  private written = 0;
  private id: () => string | null;
  constructor(id: () => string | null) { this.id = id; }

  reset(home: string) {
    this.messages = [];
    this.goal = undefined;
    this.warning = "";
    this.written = 0;
    const id = this.id();
    if (!id) return;
    try {
      this.goal = loadGoal(id);
      const data = readFileSync(path(id),"utf8");
      for (const line of data.split("\n")) {
        if (!line) continue;
        try {
          const m = JSON.parse(line);
          if (typeof m.text === "string" && ["You","Relay"].includes(m.who)) this.messages.push(m);
        } catch { this.warning = "Some older messages could not be read."; }
      }
      this.written = this.messages.length;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") {
        this.warning = "Could not read all saved messages.";
        return;
      }
      try {
        this.messages = legacy(home,id);
        if (this.goal) {
          const run = this.goal.reportRun ??= "legacy";
          this.messages.push({who:"You",text:this.goal.objective,run,time:Date.now()});
          for (const c of this.goal.chat ?? []) this.messages.push({who:c.who === "You" ? "You" : "Relay",text:c.text,run,time:Date.now()});
        }
      } catch { this.warning = "Could not recover all older messages."; }
    }
  }
  add(who: "You"|"Relay", text: string, run?: string, agents?:boolean, kind?:Message["kind"], workerSummary?:string) {
    if (text.trim()) this.messages.push({who,text:plain(text),run,...(kind?{kind}:{}),...(workerSummary?{workerSummary:plain(workerSummary)}:{}),agents,time:Date.now()});
    this.flush();
  }
  copyToThread() { this.written = 0; this.flush(); }
  flush() {
    const id = this.id();
    if (!id || this.written === this.messages.length) return;
    try {
      mkdirSync(directory,{recursive:true,mode:0o700});
      appendFileSync(path(id),this.messages.slice(this.written).map(m => JSON.stringify(m)+"\n").join(""),{mode:0o600});
      this.written = this.messages.length;
    } catch { this.warning = "Messages are available here but could not be saved."; }
  }
  clearGoal() {
    const run = this.goal?.reportRun;
    const id = this.id();
    if (run && id) {
      const kept = this.messages.filter(m => m.run !== run);
      const temp = path(id) + "." + process.pid;
      writeFileSync(temp, kept.map(m => JSON.stringify(m)+"\n").join(""),{mode:0o600});
      renameSync(temp,path(id));
      this.messages = kept;
      this.written = kept.length;
    }
    this.goal = undefined;
  }
  reports(): Message[] {
    return readReports(this.id()).map(r => ({who:"Report",text:r.title+"\n"+r.text,time:r.time,run:r.run}));
  }
  plan() {
    return this.goal?.autonomous?.plan ? documentText(this.goal) : "";
  }
  handoff() {
    const g = this.goal;
    const sections: string[] = [];
    function add(label: string, value?: string) {
      if (value?.trim()) sections.push("## "+label+"\n"+value);
    }
    if (g) {
      add("Original request",g.objective);
      add("Reference files",g.references.join("\n"));
      add("Status",[assessmentTitle(g) ?? g.status,...statusLines(g)].join("\n"));
      const steps = g.autonomous?.plan?.steps ?? g.pair?.board?.steps;
      add(g.autonomous?.approved ? "Approved plan" : "Plan",steps?.map((s,i) => {
        const check = g.autonomous?.evidence?.[i] || g.pair?.board?.results[i+1]?.check;
        return "- [" + (check && (g.assessment ? g.assessment.required_checks==="passed" : checked(check)) ? "x" : " ") + "] " + s + (check ? "\n  Check · "+check : "");
      }).join("\n"));
      add("Current progress",g.note?.current);
      add("Checks and limitations",g.note?.verified);
      add("Decisions",g.note?.decisions);
      add("Remaining",g.note?.remaining);
      if (g.status!=="accepted") add("Next action",g.note?.next || g.pair?.unavailable);
      add("Latest guidance",g.chat?.findLast(c => c.who === "You")?.text);
    }
    const last = this.messages.at(-1);
    if (!g || (last && last.run !== g.reportRun)) {
      add("Latest request",this.messages.findLast(m => m.who === "You")?.text);
      add("Latest response",this.messages.findLast(m => m.who === "Relay")?.text);
    }
    add("Latest report",this.reports().at(-1)?.text);
    return sections.length ? "# Relay handoff\n\n"+sections.join("\n\n") : "";
  }
}

// Keep code verbatim. Convert Relay's visual instructions to portable text diagrams.
export function parts(text: string, markdown = false) {
  const code: string[] = [], visuals: string[] = [];
  let fence = "", block: string[] = [];
  const lines = plain(text).split("\n").map(line => {
    if (fence) {
      if (line.trim().startsWith(fence) && !line.trim().slice(fence.length).replaceAll(fence[0],"")) {
        code.push(block.join("\n")); block = []; fence = "";
      } else block.push(line);
      return line;
    }
    const start = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (start) { fence=start[1]; return line; }
    const v = parseVisual(line);
    if (!v) return line;
    const diagram = renderVisual(v,90).map(row => plain(row).trimEnd()).join("\n");
    visuals.push(diagram);
    return markdown ? "```text\n"+diagram+"\n```" : diagram;
  });
  return {text:lines.join("\n"),code,visuals};
}

export function transcript(messages: Message[], markdown = true) {
  return messages.map(m => (markdown ? "## " : "") + m.who + "\n\n" + parts(m.text,markdown).text).join("\n\n");
}
