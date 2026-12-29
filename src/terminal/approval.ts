import type { Key } from "node:readline";
import type { Decision } from "../codex/approvals.ts";
import { stdin, stdout } from "./io.ts";
import { accent, cells, clip, highlight, withScrollbar } from "./ui.ts";

type Prompt={details:string; scope:string; index:number; top:number; finish:(decision:Decision)=>void};
const queue:Prompt[]=[];
export const pendingApprovals=()=>queue.length;

export function askApproval(details:string,scope:string,signal:AbortSignal):Promise<Decision> {
  if (!stdin.isTTY || !stdout.isTTY || signal.aborted) return Promise.resolve("decline");
  return new Promise(resolve=>{
    const cancel=()=>prompt.finish("decline");
    const prompt:Prompt={details,scope,index:2,top:0,finish(decision) {
      signal.removeEventListener("abort",cancel);
      queue.splice(queue.indexOf(prompt),1);
      resolve(decision);
      if (!drawApproval()) stdout.write("\x1b[2J\x1b[H\x1b[?25h");
    }};
    signal.addEventListener("abort",cancel,{once:true});
    queue.push(prompt);
    drawApproval();
  });
}

export function approvalKey(key:Key) {
  const p=queue[0];
  if (!p || (key.ctrl && (key.name==="c" || key.name==="d"))) return false;
  switch(key.name) {
    case "escape": p.finish("decline"); return true;
    case "up": p.index=Math.max(0,p.index-1); break;
    case "down": p.index=Math.min(2,p.index+1); break;
    case "pageup": case "wheelup": p.top-=Math.max(1,stdout.rows-8); break;
    case "pagedown": case "wheeldown": p.top+=Math.max(1,stdout.rows-8); break;
    case "return": case "enter":
      if (stdout.rows>=10 && stdout.columns>=32) p.finish((["once","session","decline"] as const)[p.index]);
      return true;
  }
  drawApproval();
  return true;
}

export function drawApproval() {
  const p=queue[0];
  if (!p) return false;
  const width=stdout.columns-3, height=stdout.rows-7;
  if (width<29 || height<3) {
    stdout.write("\x1b[2J\x1b[HResize or Esc to decline");
    return true;
  }
  // Preserve whitespace in shell arguments, including long commands.
  const lines:string[]=[];
  for(const line of p.details.split("\n")) {
    let row="", size=0;
    for(const ch of line) {
      const n=cells(ch);
      if(size+n>width-2) { lines.push(row); row=""; size=0; }
      row+=ch; size+=n;
    }
    lines.push(row);
  }
  p.top=Math.max(0,Math.min(p.top,lines.length-height));
  const options=[p.scope==="turn"?"Allow for this turn":"Allow once","Allow for this session","Decline"];
  const rows=[accent("Permission requested"),...withScrollbar(lines.slice(p.top,p.top+height),width,p.top,lines.length),
    accent(clip("PgUp/PgDn scroll · ↑↓ choose · Enter confirm · Esc decline",width)),
    ...options.map((s,i)=>i===p.index ? highlight("› "+s) : "  "+s)];
  stdout.write("\x1b[?25l\x1b[2J\x1b[H "+rows.join("\r\n "));
  return true;
}
