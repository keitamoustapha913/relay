import type { Key } from "node:readline";
import { stdout } from "../terminal/io.ts";
import { clipboard, saveExport } from "./clipboard.ts";
import { Conversation, parts, transcript } from "./conversation.ts";
import { accent, clip, highlight, pad, rule, splitLine, withScrollbar } from "../terminal/ui.ts";

type Choice = { label: string; text?: string; file?: "md"|"txt"; open?: () => void };
type Menu = {title:string; items:Choice[]; index:number; selected:Set<number>; multi:boolean; offset:number};

export class Share {
  private menu?: Menu;
  private stack: Menu[] = [];
  private busy = false;
  private message = "";
  private until = 0;
  private chat: Conversation;
  private copy: typeof clipboard;
  refresh = () => {};
  constructor(chat: Conversation, copy = clipboard) { this.chat = chat; this.copy = copy; }
  get active() { return !!this.menu; }
  get notice() { return Date.now() < this.until ? this.message : ""; }
  private alert(message: string) {
    this.message = message;
    this.until = Date.now()+6000;
    this.refresh();
  }
  private show(title:string, items:Choice[], multi = false) {
    if (this.menu) this.stack.push(this.menu);
    this.menu = {title,items:items.length ? items : [{label:"Nothing available yet"}],index:0,selected:new Set(),multi,offset:0};
  }
  private close() { this.menu = undefined; this.stack = []; }
  private latest() {
    const message = this.chat.messages.findLast(m => m.who === "Relay");
    return message ? parts(message.text).text : this.chat.reports().at(-1)?.text;
  }
  private async deliver(text: string, file?: "md"|"txt") {
    if (this.busy) return;
    if (!text.trim()) return this.alert("Nothing to copy yet.");
    this.close();
    this.busy = true;
    this.message = file ? "Saving…" : "Copying…";
    this.until = Date.now()+6000;
    this.refresh();
    try {
      if (file) this.alert("Saved " + saveExport(text,file));
      else if (await this.copy(text)) this.alert("✓ Copied to clipboard");
      else this.show("Clipboard unavailable · Enter to save here",[{label:"Save to a text file",text,file:"txt"}]);
    } catch (e) { this.alert("Could not save or copy · " + String(e)); }
    finally { this.busy = false; this.refresh(); }
  }
  open(command:string) {
    if (this.busy) return;
    this.until = 0;
    try {
      if (command === "quick") { void this.deliver(this.latest() ?? ""); return; }
      this.close();
      const chat = this.chat;
      const messages = chat.messages.slice();
      const reports = chat.reports().reverse();
      const all = [...messages,...reports].sort((a,b) => a.time-b.time);
      const handoff = parts(chat.handoff(),true).text;
      const plan = chat.plan();
      const goal = chat.goal;
      const exportMenu = () => {
        const full = transcript(all);
        this.show("Export conversation",[
          {label:"Copy conversation and reports",text:full},
          {label:"Save Markdown (.md)",text:full,file:"md"},
          {label:"Save plain text (.txt)",text:transcript(all,false),file:"txt"},
          {label:"Copy messages only",text:transcript(messages)},
        ]);
      };
      const handoffMenu = () => this.show("Handoff · Review before sharing",[
        {label:"Copy project handoff",text:handoff},
        {label:"Save handoff (.md)",text:handoff,file:"md"},
        {label:"Copy goal and plan",text:plan || goal?.objective},
      ]);
      if (command === "/export") exportMenu();
      else if (command === "/handoff") handoffMenu();
      else {
        const blocks = (key:"code"|"visuals") => messages.filter(m => m.who === "Relay")
          .flatMap(m => parts(m.text)[key]).reverse().map(text => ({label:text.split("\n")[0],text}));
        this.show("Copy",[
          {label:"Latest response",text:this.latest()},
          {label:"Latest report",text:reports[0]?.text},
          {label:"Choose messages",open:() => this.show("Messages · newest first",messages.slice().reverse().map(m => ({
            label:m.who+" · "+m.text,text:parts(m.text).text
          })),true)},
          {label:"Choose a report",open:() => this.show("Reports",reports.map(r => ({label:r.text,text:r.text})))},
          {label:"Choose a code block",open:() => this.show("Code blocks",blocks("code"))},
          {label:"Choose an illustration",open:() => this.show("Illustrations",blocks("visuals"))},
          {label:goal?.autonomous?.approved ? "Approved plan" : "Proposed plan",text:plan},
          {label:"Current goal",text:goal?.objective},
          {label:"Entire conversation",open:exportMenu},
          {label:"Project handoff",open:handoffMenu},
        ]);
      }
      this.refresh();
    } catch { this.alert("Could not open saved messages or reports."); }
  }
  key(key: Key) {
    const m = this.menu;
    if (!m) return false;
    const name = key.name;
    if (name === "escape" || (key.ctrl && name === "c")) this.menu = this.stack.pop();
    else if (name === "wheelup" || name === "wheeldown" || (key.shift && (name === "up" || name === "down"))) {
      const amount = name.startsWith("wheel") ? 3 : 1;
      m.offset = Math.max(0,m.offset+(name.endsWith("up") ? -amount : amount));
    } else if (name === "end") m.offset = Number.MAX_SAFE_INTEGER;
    else if (name === "up" || name === "down") {
      m.index = (m.index + (name === "up" ? -1 : 1) + m.items.length) % m.items.length;
      m.offset = 0;
    } else if (name === "space" && m.multi) {
      if (m.selected.has(m.index)) m.selected.delete(m.index);
      else if (m.items[m.index].text) m.selected.add(m.index);
    } else if (name === "pageup" || name === "pagedown") {
      m.offset = Math.max(0,m.offset+(name === "pageup" ? -1 : 1)*this.page);
    } else if (name === "return" || name === "enter") {
      const row = m.items[m.index];
      if (row.open) row.open();
      else if (m.selected.size) {
        const text = [...m.selected].sort((a,b)=>b-a).map(i => {
          const item = m.items[i];
          return item.label.split(" · ")[0]+"\n"+item.text;
        }).join("\n\n");
        void this.deliver(text);
      } else if (row.text) void this.deliver(row.text,row.file);
    }
    this.refresh();
    return true;
  }
  private page = 1;
  draw() {
    const m = this.menu;
    if (!m) return false;
    const w = Math.max(2,stdout.columns-3), h = stdout.rows;
    const count = Math.max(1,Math.min(m.items.length,Math.floor((h-5)/2)+1));
    const first = Math.max(0, Math.min(m.index-Math.floor(count/2),m.items.length-count));
    const rows = [accent(clip(m.title+" · "+(m.index+1)+"/"+m.items.length,w)),rule(w)];
    m.items.slice(first,first+count).forEach((item,i) => {
      const n = first+i;
      const mark = m.multi ? m.selected.has(n) ? "[✓] " : "[ ] " : "";
      const line = clip((n === m.index ? "› " : "  ")+mark+item.label+(item.open ? "  →" : ""),w);
      rows.push(n === m.index ? highlight(pad(line,w)) : line);
    });
    this.page = Math.max(1,h-rows.length-3);
    const item = m.items[m.index];
    const preview = (item.text || (item.open ? "Press Enter to browse." : "Nothing available yet."))
      .split("\n").flatMap(s => splitLine(s.replaceAll("\t","    "),w));
    m.offset = Math.min(m.offset,Math.max(0,preview.length-this.page));
    rows.push(rule(w),...withScrollbar(preview.slice(m.offset,m.offset+this.page),w,m.offset,preview.length));
    while(rows.length < h-2) rows.push("");
    rows.push(accent(clip((m.multi ? "Space Select ("+m.selected.size+")   " : "")+(preview.length>this.page ? "PgUp/PgDn Preview" : ""),w)),
      clip("↑↓ Move   Enter "+(item.open ? "Open" : item.file ? "Save" : "Copy")+"   Esc Back",w));
    stdout.write("\x1b[H"+rows.slice(0,h).map(s=>" "+s+"\x1b[K").join("\r\n"));
    return true;
  }
}
