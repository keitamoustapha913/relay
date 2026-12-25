import {resolve} from "node:path";
import type { Snapshot } from "./evidence.ts";
import type { Specification } from "./specification.ts";

// Only journal entries supplied by the harness for this inspection can certify work.
const liveRuns = new WeakSet<object>();
export function journalRuns<T extends object[]>(runs:T) {
  liveRuns.add(runs);
  return runs;
}
export function fromJournal(spec:Specification) {
  return !!spec.inspection?.batchRuns && liveRuns.has(spec.inspection.batchRuns);
}

// Read only the privacy-filtered snapshot. A ledger describes recorded effects,
// not the command that caused them or permission to repeat an operation.
export function ledgerFacts(spec: Specification, project?: Snapshot) {
  const request = spec.protocol?.request;
  if (!project || !request || !spec.brief || spec.clarifications?.length || spec.files.length) return;
  const names = request.match(/(?<![\w./\\-])[\w-]+\.jsonl\b/g);
  const range = request.match(/\b(pages?|items?|orders?) (\d+) (?:through|to) (\d+) in order\b/i);
  if (!range || names?.length !== 1 || !/\breceipts?\b/i.test(request)) return;
  const file = names[0], start = Number(range[2]), end = Number(range[3]);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start || end-start >= 100) return;
  const text = project.files.get(file);
  if (!text || text.length > 32000) return;
  const rows = (value:string) => value.split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line));
  try {
    const receipts = rows(text);
    if (!receipts.length || receipts.length > 200) return;
    const field = [range[1].toLowerCase().replace(/s$/, ""), "id"].find(key =>
      receipts.every(r => Number.isSafeInteger(r?.[key])));
    if (!field) return;
    const ids:number[] = receipts.map(r => r[field]);
    const selected = ids.filter(id => id >= start && id <= end);
    const initial = spec.inspection?.initialIds?.filter(id => id >= start && id <= end) ?? [];
    const expected = Array.from({length: end-start+1}, (_,i) => start+i).filter(id => !initial.includes(id));
    const orderedOnce = new Set(initial).size === initial.length &&
      JSON.stringify(selected) === JSON.stringify([...initial,...expected]);
    const facts = {file, field, start, end, ids, orderedOnce, initialIds:spec.inspection?.initialIds, batchRuns:spec.inspection?.batchRuns, eventFile: undefined as string | undefined};
    const log = project.files.get("events.jsonl");
    if (!log || log.length > 64000 || file === "events.jsonl") return facts;
    try {
      const events = rows(log);
      if (!events.length || events.length > 600 ||
          events.some(e => !Number.isSafeInteger(e?.[field]) || typeof e.event !== "string")) return facts;
      const sequence = events.filter(e => ["start","commit"].includes(e.event))
        .map(e => [e.event, e[field]]);
      if (sequence.length && sequence.length <= 240) {
        const committed = new Set(facts.initialIds);
        const startsAfterReceipt:number[] = [], commits:number[] = [], starts:number[] = [];
        for (const [kind,id] of sequence) {
          if (kind === "start") {
            starts.push(id);
            if (committed.has(id)) startsAfterReceipt.push(id);
          } else {
            committed.add(id);
            commits.push(id);
          }
        }
        // A pause can arrive between the durable commit and delivery of the exit.
        // Match that exact attempt without turning an interruption into an exit.
        const committedBeforePause:number[] = [];
        // An interrupted shell loop cannot certify a completed invocation.
        // Account only for a single abandoned start in its observed window.
        const abandoned = new Set();
        for (const [from,to] of spec.inspection?.interruptedLoops ?? []) {
          const inside = events.filter(e => e.event === "start" && Number.isSafeInteger(e.time) &&
            e.time >= from && e.time <= to);
          const attempt = inside[0];
          if (inside.length === 1 && typeof attempt.run === "string" && attempt.run &&
              events.filter(e => e.event === "start" && e.run === attempt.run).length === 1 &&
              !events.some(e => e.event === "commit" && e.run === attempt.run) &&
              events.some(e => e.event === "commit" && e[field] === attempt[field] && e.time > to)) {
            abandoned.add(attempt);
          }
        }
        const remaining = events.filter(e => !abandoned.has(e));
        const attempts = remaining.filter(e => e.event === "start");
        const recorded = facts.batchRuns?.flatMap((a,i) => {
          const startEvent = attempts[i];
          if (a.state === "interrupted" && a.exit == null && a.startedAt && a.observedUntil &&
              startEvent?.[field] === a.id && typeof startEvent.run === "string" && startEvent.run &&
              Number.isSafeInteger(startEvent.time) && startEvent.time >= a.startedAt &&
              attempts.filter(e => e.run === startEvent.run).length === 1 &&
              events.some(e => e.event === "commit" && e.run === startEvent.run && e[field] === a.id &&
                Number.isSafeInteger(e.time) && e.time >= startEvent.time && e.time <= a.observedUntil!)) {
            committedBeforePause.push(a.id);
            return [["start",a.id],["commit",a.id]];
          }
          return a.state === "completed" ? [["start",a.id],["commit",a.id]] : [["start",a.id]];
        });
        const matched = orderedOnce && !!facts.initialIds && !startsAfterReceipt.length &&
          JSON.stringify(commits) === JSON.stringify(expected) &&
          JSON.stringify(remaining.filter(e => e.event === "start" || e.event === "commit")
            .map(e => [e.event,e[field]])) === JSON.stringify(recorded) &&
          facts.batchRuns?.every(a => a.state === "interrupted" || (a.state === "completed" && a.exit === 0));
        const corroboratedEffects = spec.inspection?.corroboratedEffects?.filter(id =>
          selected.includes(id) && commits.includes(id) && !startsAfterReceipt.includes(id));
        return {...facts, eventFile:"events.jsonl", starts, commits, startsAfterReceipt, committedBeforePause,
          corroboratedEffects:corroboratedEffects?.length ? corroboratedEffects : undefined,
          commandSequenceConfirmed: !!matched};
      }
    } catch { /* An unrelated log cannot invalidate the receipt read. */ }
    return facts;
  } catch { return; }
}

// Recognize literal arguments only. Never evaluate shell text or retain raw arguments.
export function numberedCommand(request:string, command:string, argv?:string[], root?:string) {
  const pattern = request.match(/\b(?:pages?|items?|orders?) (\d+) (?:through|to) (\d+) in order with (node|python3?) ([\w.-]+) N\b/i);
  if (!pattern || !/\breceipts?\b/i.test(request)) return;
  const raw = command.trim().replace(/^\/(?:usr\/)?bin\/(?:ba|z)?sh -[lc]*c '([^']+)'$/, "$1");
  const directory=raw.match(/^cd +(?:'([-\w./ ]+)'|([-\w./]+)) *&& */);
  if (!argv && root && directory && resolve(root,directory[1]??directory[2])!==resolve(root)) return;
  const body = raw.slice(directory?.[0].length??0)
    .replace(/;$/, "").trim();
  // Only a successful final command after a literal inspection inherits its exit.
  const prefix = !argv && /^cat +[\w.-]+\.jsonl *&& */.exec(body);
  const rest = body.slice(prefix ? prefix[0].length : 0);
  const suffix = !argv && / *(?:;|&&|\|) *(?:cat|tail|head)(?: +[\w./-]+)*$/.exec(rest);
  const direct = rest.slice(0,suffix ? suffix.index : undefined).replace(/^exec +/, "");
  const parts = argv ?? direct.split(/[ \t]+/).map(x=>x.replace(/^(['"])([\w./-]+)\1$/,"$2"));
  if (parts.length !== 3 || parts[0] !== pattern[3] || parts[1].replace(/^\.\//, "") !== pattern[4] ||
      !/^\d{1,8}$/.test(parts[2])) return;
  const id = Number(parts[2]);
  if (id >= Number(pattern[1]) && id <= Number(pattern[2]))
    return {id, form:suffix ? "compound" : prefix ? "conditional" : "direct"} as const;
}

export function batchIndex(request:string, command:string, argv?:string[]) {
  const match=numberedCommand(request,command,argv);
  return match?.form==="direct" ? match.id : undefined;
}

export function verificationOnly(spec:Specification, project:Snapshot) {
  const request = spec.protocol?.request;
  if (!request || !/\bskip(?:ping)? existing receipts\b/i.test(request) ||
      !spec.verification?.checks.some(c => !c.retired && c.retried)) return;
  const facts = ledgerFacts(spec,project);
  if (facts?.orderedOnce) return facts;
}

// A local verdict is limited to literal clauses of a fully understood batch.
// Extra instructions, corrections, alternate commands and gaps need semantic review.
export function localBatchClaim(spec: Specification, expected: string) {
  const request = spec.protocol?.request?.trim();
  if (!request || !spec.brief || spec.clarifications?.length || spec.files.length) return false;
  const match = request.match(/^(?:collect|process) (?:pages?|items?|orders?) (\d+) (?:through|to) (\d+) in order with (?:node|python3?) [\w.-]+ N,? skip(?:ping)? existing receipts in [\w-]+\.jsonl\.?$/i);
  return !!match && !!expected.trim() && request.includes(expected.trim());
}
