import { lstatSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Goal } from "./goal.ts";
import { sourcePath } from "./specification.ts";

// Only infer a contract for a single saved list and an explicitly named
// local ledger. Never run commands or infer success from a model summary.
export function checkReceipts(goal: Goal, cwd = process.cwd()) {
  const spec = goal.specification;
  if (goal.status !== "done" || !spec?.brief || spec.files.length !== 1 || !goal.note) return;
  const input = spec.files[0];
  const files = [...new Set(goal.objective.match(/(?<![\w./\\-])[\w-]+\.jsonl\b/gi))];
  if (!input.copy || files.length !== 1 || !/\b(each|every|all)\b/i.test(goal.objective) ||
      !/\b(receipts?|committed|ledger)\b/i.test(goal.objective)) return;
  const key = basename(input.original,".txt").toLowerCase().replace(/s$/, "");
  const values = readFileSync(sourcePath(spec,input),"utf8").trim().split(/\s+/).map(Number);
  if (!key || !values.every(Number.isSafeInteger) || new Set(values).size !== values.length) return;
  const path = join(cwd,files[0]);
  let reason = "", retry = false;
  try {
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.size > 4*1024*1024) throw Error();
    const rows = readFileSync(path,"utf8").split(/\r?\n/).filter(s=>s.trim()).map(s=>JSON.parse(s));
    const field = [key,"id"].find(k=>rows.every(r=>Number.isSafeInteger(r?.[k])));
    if (!field) throw Error();
    const ids = rows.map(r=>r[field]);
    const seen = new Set(ids);
    const missing = values.filter(v=>!seen.has(v));
    if (ids.length !== seen.size && /\b(duplicates?|exactly once|exactly one)\b/i.test(goal.objective))
      reason = "Duplicate identifiers in "+files[0]+".";
    else if (missing.length) {
      reason = "Missing "+field+" identifiers in "+files[0]+": "+missing.slice(0,30).join(", ");
      retry = !goal.receiptRetry;
    } else return;
  } catch {
    reason = "Could not verify the saved list against "+files[0]+".";
  }
  goal.status = retry ? "continue" : "blocked";
  goal.receiptRetry = true;
  delete goal.finalAnswer;
  goal.note.current = "The saved receipts did not confirm completion.";
  goal.note.verified = "";
  goal.note.remaining = reason;
  goal.note.next = "Reconcile the ledger with the saved list. Preserve committed work and verify the full result.";
}

// Only inspect a small local ledger already observed changing during this goal.
// An entry is evidence of recorded work, not permission to replay any action.
export function receiptEvidence(goal:Goal, changed:string[]) {
  const file=changed.find(f=>/^[\w-]*receipts?\.jsonl$/i.test(f) && goal.objective.includes(f));
  if(!file)return;
  try {
    const stat=lstatSync(file);
    if(!stat.isFile() || stat.size>4*1024*1024)return;
    const rows=readFileSync(file,"utf8").split(/\r?\n/).filter(s=>s.trim()).map(s=>JSON.parse(s));
    const key=["page","id"].find(k=>rows.length && rows.every(r=>Number.isSafeInteger(r?.[k])));
    return {file,entries:rows.length,...(key?{key,lastIds:rows.slice(-32).map(r=>r[key])}:{})};
  } catch {return;}
}
