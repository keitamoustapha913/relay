import type { ThreadItem } from "@openai/codex-sdk";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { directory, type Goal } from "../goals/goal.ts";
import { clean, accent, clip, done, wrap } from "./ui.ts";

export type Report = { time: number; title: string; text: string; run: string; step?: number };
function file(id: string) {
  return resolve(directory, id + ".reports.jsonl");
}
export function readReports(id: string | null) {
  const reports: Report[] = [];
  if (!id) return reports;
  try {
    for (const line of readFileSync(file(id), "utf8").split("\n")) {
      if (!line) continue;
      try {
        const r = JSON.parse(line);
        if (typeof r.title === "string" && typeof r.text === "string" && Number.isFinite(r.time)) reports.push(r);
      } catch { /* Skip an interrupted write. */ }
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  return reports;
}

function describe(item: ThreadItem): [string, string] | undefined {
  switch (item.type) {
    case "command_execution": {
      const cmd = item.command.replace(/^.*?\s-[lc]*c\s+['"]?/, "").trim();
      if (/^(ls|tree|find|pwd)\b/.test(cmd)) return ["Looking through files", "Looked through files"];
      if (/^(rg|grep|ag)\b/.test(cmd)) return ["Searching the project", "Searched the project"];
      if (/^(cat|head|tail|less|sed -n)\b/.test(cmd)) return ["Reading a file", "Read file contents"];
      if (/^git (diff|status)\b/.test(cmd)) return ["Reviewing changes", "Reviewed changes"];
      if (/^(npm|pnpm|yarn) (i|install|add)\b/.test(cmd)) return ["Installing tools", "Finished installing tools"];
      if (/^(npm (run )?test|pytest|cargo test|go test|node --test|python -m pytest)\b/.test(cmd)) return ["Running tests", "Finished running tests"];
      return ["Running a command", "Finished a command"];
    }
    case "file_change": return ["Editing files", "Updated files"];
    case "web_search": return ["Searching the web", "Finished a web search"];
    case "mcp_tool_call": case "tool_call": return ["Using a tool", "Finished a tool request"];
  }
}

export class Activity {
  latest?: Report;
  expanded = false;
  offset = 0;
  key(name?: string, ctrl?: boolean) {
    if (ctrl && name === "g") {
      this.expanded = !this.expanded;
      this.offset = 0;
      return true;
    }
    if (!this.expanded) return false;
    if (name === "escape") { this.expanded = false; this.offset = 0; }
    else if (name === "up" || name === "down") this.offset = Math.max(0, this.offset + (name === "up" ? 1 : -1));
    else return false;
    return true;
  }
  warning = "";
  role = "";
  current = "";
  changed = Date.now();
  recent: {text: string; count: number; problem: boolean}[] = [];
  private running = new Map<string,string>();
  private seen = new Map<string,string>();
  readonly byStep = new Map<number,Report>();
  readonly run: string;
  private id: () => string | null;
  constructor(run: string, id: () => string | null) {
    this.run = run;
    this.id = id;
    try {
      for (const r of readReports(id())) if (r.run === run) {
        this.latest = r;
        if (r.step) this.byStep.set(r.step, r);
        this.seen.set(r.title, r.text);
      }
    } catch { this.warning = "Could not read previous reports."; }
  }
  start(text: string, role = "") {
    this.role = role;
    this.current = text;
    this.changed = Date.now();
    this.running.clear();
  }
  report(title: string, text: string, step?: number) {
    if (typeof text !== "string") return;
    text = text.replaceAll("\t", "    ").split(/\r?\n/).map(clean).join("\n").trim();
    title = clean(title).trim();
    if (!text || (!title.startsWith("Permission · ") && this.seen.get(title) === text)) return;
    this.seen.set(title, text);
    this.latest = { title, text, step, time: Date.now(), run: this.run };
    if (step) this.byStep.set(step, this.latest);
    const id = this.id();
    if (!id) return;
    try {
      mkdirSync(directory, { recursive:true, mode:0o700 });
      appendFileSync(file(id), JSON.stringify(this.latest) + "\n", {mode:0o600});
    } catch { this.warning = "Could not save this report."; }
  }
  stepReport(n: number, label: string, action: string | undefined, check: string) {
    if (typeof check !== "string" || !check.trim()) return;
    const work = typeof action === "string" ? action.trim() : "";
    if (/^(?:ready (?:for|to)|not (?:yet )?(?:checked|tested)|pending|still to (?:check|test))\b/i.test(check.trim())) {
      this.report("Step " + n + " · Check pending", [work,check].filter(Boolean).join(" · "), n);
      return;
    }
    const prefix = work ? work + (/[.!?…]$/.test(work) ? " " : ". ") : "";
    this.report("Step " + n + " · " + label, prefix + "Check · " + check, n);
  }
  checkpoint(goal: Goal, planning: boolean, finalReport?: string) {
    const plan = goal.autonomous, board = goal.pair?.board;
    const steps = plan?.plan?.steps ?? board?.steps ?? [];
    steps.forEach((label, i) => {
      const check = plan?.evidence?.[i] || board?.results[i+1]?.check;
      const action = plan?.actions?.[i] || board?.results[i+1]?.action;
      if (check) this.stepReport(i+1, label, action, check);
    });
    if (finalReport) return this.report(goal.status==="done" ? "Task complete" : "Needs attention", finalReport);
    const note = goal.note;
    if (goal.status === "blocked") this.report("Needs attention", goal.pair?.unavailable || note?.next || goal.pair?.summary || "Work stopped.");
    else if (goal.status === "done" && goal.pair?.summary) this.report("Goal complete", goal.pair.summary);
    else if (planning && !board) this.report("Planner update", goal.pair?.summary || "");
    else if (note && (!steps.length || goal.status === "done" || !this.latest)) {
      this.report(goal.status === "done" ? "Goal complete" : "Step " + goal.step,
        [note.current, note.verified && "Checks\n" + note.verified, note.next && "Next step\n" + note.next].filter(Boolean).join("\n\n"), steps.length ? undefined : goal.step);
    }
  }
  update(item: ThreadItem, complete: boolean) {
    if (item.type === "agent_message" && item.phase === "commentary" && item.text.trim()) {
      const text = item.text.match(/^Now: *(.+)/im)?.[1] ?? item.text.split("\n")[0];
      const report = item.text.match(/^Report:[ \t]*(.+)/im);
      if (complete && report) this.report("Progress", report[1]);
      if (!/^(Report|Plan|Reply|Result \d+|Left|Finished):/i.test(text)) {
        this.current = clip(text, 160);
        this.changed = Date.now();
      }
      return;
    }
    if (item.type === "todo_list") {
      this.current = item.items.find(t => !t.completed)?.text || "";
      this.changed = Date.now();
      return;
    }
    const labels = describe(item);
    if (!labels) return;
    this.changed = Date.now();
    if (!complete) {
      this.running.set(item.id, labels[0]);
      return;
    }
    this.running.delete(item.id);
    this.current = "";
    const code = item.type === "command_execution" ? item.exit_code ?? ("exitCode" in item ? item.exitCode : undefined) : undefined;
    const problem = ("status" in item && ["failed","declined","denied"].includes(String(item.status))) || (typeof code === "number" && code !== 0);
    const text = (this.role ? this.role + " · " : "") + (problem ? labels[0] + " — unsuccessful" : labels[1]);
    const last = this.recent.at(-1);
    if (last?.text === text) last.count++;
    else {
      this.recent.push({text, count:1, problem});
      if (this.offset) this.offset++;
    }
    if (this.recent.length > 50) this.recent.shift();
  }
  rows(width: number, space: number, inGoal = false) {
    if (space < 1) return [];
    const rows: string[] = [];
    if (this.warning && space >= 2) rows.push(clip(this.warning,width));
    if (!this.expanded && this.latest && space - rows.length >= 3) {
      rows.push(accent(clip(this.latest.step ? "Latest report · Step " + this.latest.step : this.latest.title === "Progress" ? "Latest report" : "Latest report · " + this.latest.title,width)));
      rows.push(...wrap(this.latest.text,width,Math.max(1,Math.min(3,space - rows.length - 2))));
    }
    if (space - rows.length >= 2) rows.push(accent(clip(this.expanded ? "Activity · ↑↓ Scroll · Esc Back" : "Live activity · Ctrl+G More", width)));
    const count = Math.min(this.expanded ? 50 : 4, space - rows.length - 1);
    this.offset = Math.min(this.offset, Math.max(0, this.recent.length - count));
    const end = this.recent.length - this.offset;
    if (count > 0) for (const entry of this.recent.slice(Math.max(0,end-count),end)) {
      rows.push((entry.problem ? "! " : done("✓ ")) + clip(entry.text + (entry.count > 1 ? " ×" + entry.count : ""),width-2));
    }
    const seconds = Math.floor((Date.now() - this.changed)/1000);
    const working = [...this.running.values()].at(-1);
    const what = working || (seconds >= 12 ? "Waiting for an update" :
      inGoal ? "Waiting for the next update" : this.current || "Waiting for the next update");
    const elapsed = seconds >= 5 ? " · " + seconds + "s" : "";
    const spin = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"[Math.floor(Date.now()/250)%10];
    rows.push(accent(spin) + " " + clip((this.role ? this.role + " · " : "") + what, width-2-elapsed.length) + elapsed);
    return rows;
  }
}
