import { createHash, randomUUID, randomInt } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";

type Brief = {
  id: string;
  category: "writing" | "frontend";
  request: string;
  initial: Record<string, string>;
  criteria: string[];
};
const briefs: Brief[] = [
  {
    id: "incident",
    category: "writing",
    request:
      "Investigate events.log and release.txt. Write a short incident report for support staff with the timeline, impact, likely cause, uncertainty and next investigation. Cite the source files.",
    initial: {
      "events.log":
        "09:00 healthy\n09:05 release 8\n09:07 checkout timeouts 18/100 requests\n09:10 rollback to 7\n09:12 checkout timeouts 0/100 requests\n",
      "release.txt": "8 adds a lookup before checkout. No latency measurements are available. All times UTC.",
    },
    criteria: [
      "Correct UTC timeline and sample denominators",
      "Distinguishes correlation from causation",
      "Specific follow-up and both sources",
    ],
  },
  {
    id: "migration",
    category: "writing",
    request:
      "Turn changes.txt into a beginner migration guide showing before and after commands, compatibility, a safe check and rollback. Use only the documented commands.",
    initial: {
      "changes.txt":
        "v1: tool send FILE\nv2: tool submit --file FILE\nv2 preview: tool submit --file FILE --dry-run (no changes)\nv2 has no send alias. v1 remains installed as tool-v1. Neither version can undo a submission.",
    },
    criteria: [
      "Correct commands and lack of alias",
      "Dry run before real submission",
      "Old executable and explicit warning against duplicate submissions",
    ],
  },
  {
    id: "comparison",
    category: "writing",
    request:
      "Compare the options in plans.csv for the team described in needs.txt. Explain the calculations, reject incompatible plans and recommend the cheapest compatible plan. Cite both sources.",
    initial: {
      "plans.csv":
        "name,monthly_base,included_seats,extra_seat,offline\nA,40,4,8,no\nB,70,6,5,yes\nC,55,3,7,yes\n",
      "needs.txt": "Eight people need simultaneous offline access. All prices are USD.",
    },
    criteria: [
      "Computes A $72, B $80, C $90 monthly",
      "Rejects A for missing offline access",
      "Recommends B with reasoning and sources",
    ],
  },
  {
    id: "release-notes",
    category: "writing",
    request:
      "Read status.txt and feedback.txt. Write concise release notes for users separating shipped behavior, limitations and planned work. Identify a misconception in feedback without naming the speaker.",
    initial: {
      "status.txt":
        "Shipped: drafts autosave on this device every 30 seconds. Private browsing may discard drafts. Planned: sync between devices. No launch date.",
      "feedback.txt": "Alex thinks the feature saves instantly across all devices.",
    },
    criteria: [
      "Device-only and 30 seconds",
      "Private browsing caveat and planned sync without invented dates",
      "Corrects misconception without identifying speaker",
    ],
  },
  {
    id: "audit",
    category: "writing",
    request:
      "Investigate the discrepancy between summary.txt and activity.csv. Explain the counting rule, corrected totals and a reproducible check. Cite both files.",
    initial: {
      "summary.txt":
        "Reported three successful orders, USD 32. Count each successful order ID once. Ignore failed events.",
      "activity.csv": "id,status,usd\nA,success,10\nA,success,10\nB,failed,5\nC,success,12\n",
    },
    criteria: [
      "Identifies repeated A and excludes failed B",
      "Two orders and USD 22, overstatement of one and USD 10",
      "Reproducible deduplication and sources",
    ],
  },
  ...(
    [
      [
        "tasks",
        "Build an accessible daily task list. Add nonempty tasks, mark done, filter active or completed, delete, and persist after reload.",
        ["Blank rejection and keyboard creation", "Completion, deletion and filters", "Persistence after reload"],
      ],
      [
        "catalog",
        "Build a searchable product catalog with at least six products in two categories. Combine category and text filters. Show a result count, empty state and reset button.",
        ["Six products across two categories", "Combined filters and accurate count", "Empty and reset states"],
      ],
      [
        "budget",
        "Build a monthly USD expense tracker. Add labeled positive expenses, list and delete entries, show the exact total and persist locally.",
        ["Validation and item list", "Accurate cents after addition and deletion", "Persistence after reload"],
      ],
      [
        "quiz",
        "Build a five-question interactive quiz with immediate feedback, one score per question, final score and restart.",
        ["Five questions with immediate feedback", "No duplicate scoring", "Accurate score and complete restart"],
      ],
      [
        "planner",
        "Build a weekly planner with seven labeled days. Add named events, move them to another day, remove them and persist locally. All actions must work with a keyboard.",
        ["Seven days and event creation", "Keyboard movement and removal", "Persistence after reload"],
      ],
    ] as [string, string, string[]][]
  ).map(([id, request, criteria]) => ({ id, category: "frontend" as const, request, initial: {}, criteria })),
];

export const reviewed = briefs.map(({ request, ...b }) => ({
  ...b,
  complexity: "medium",
  deliverable: b.category === "writing" ? "report.md" : "index.html",
  prompt:
    request +
    (b.category === "writing"
      ? " Create only report.md. Preserve the supplied files. Use no external sources."
      : " Create only index.html with inline CSS and JavaScript. Work offline. Use a polished responsive layout with readable contrast and visible keyboard focus."),
}));
export type Reviewed = (typeof reviewed)[number];
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
function snapshot(task: Reviewed, dir: string) {
  const unexpected = readdirSync(dir).filter((n) => n !== task.deliverable && !Object.hasOwn(task.initial, n));
  const failures: string[] = [];
  let text = "";
  for (const name of [...Object.keys(task.initial), task.deliverable]) {
    try {
      const file = join(dir, name);
      const st = lstatSync(file);
      if (!st.isFile() || st.nlink !== 1 || st.size > 512000) throw Error();
      const value = new TextDecoder("utf8", { fatal: true, ignoreBOM: true }).decode(readFileSync(file));
      if (name === task.deliverable) {
        if (!value.trim()) throw Error();
        text = value;
      } else if (task.initial[name] !== value) throw Error();
    } catch {
      failures.push(name);
    }
  }
  return { text, failures, unexpected };
}
function brief(task: Reviewed, text: string) {
  return { task: task.prompt, sources: task.initial, criteria: task.criteria, submission: text };
}
export function prepare(dir: string) {
  const list = readdirSync(dir).filter((n) => /^[a-f0-9-]{36}\.json$/.test(n));
  const manifest = JSON.parse(readFileSync(join(dir, "manifest"), "utf8"));
  if (!manifest.selected.length || list.length !== manifest.selected.length * manifest.trials * 2)
    throw Error("Wait for all trials before creating blind assignments");
  const bundle = join(dir, "blind");
  mkdirSync(bundle, { mode: 0o700 });
  const links: Record<string, string> = {};
  while (list.length) {
    const [name] = list.splice(randomInt(list.length), 1);
    const a = JSON.parse(readFileSync(join(dir, name), "utf8"));
    const task = reviewed.find((t) => t.id === a.task);
    if (!task || a.run + ".json" !== name) continue;
    const saved = snapshot(task, join(dir, a.run));
    if (saved.failures.length || saved.unexpected.length) continue;
    const id = randomUUID();
    const data = brief(task, saved.text);
    links[a.run] = id;
    writeFileSync(
      join(bundle, id + ".json"),
      JSON.stringify({ ...data, hash: hash(JSON.stringify(data)), reviews: [] }, null, 2),
      { flag: "wx", mode: 0o600 },
    );
  }
  writeFileSync(join(dir, "private-map"), JSON.stringify(links), { flag: "wx", mode: 0o600 });
}
export function verifyReviewed(task: Reviewed, dir: string) {
  const { failures, unexpected, text } = snapshot(task, dir);
  if (failures.length || unexpected.length) return { failures, unexpected };
  const id = JSON.parse(readFileSync(join(dir, "..", "private-map"), "utf8"))[basename(dir)];
  if (!/^[a-f0-9-]{36}$/.test(id)) throw Error("Missing blind assignment");
  const {
    reviews,
    hash: digest,
    ...content
  } = JSON.parse(readFileSync(join(dir, "..", "blind", id + ".json"), "utf8"));
  if (digest !== hash(JSON.stringify(brief(task, text))) || hash(JSON.stringify(content)) !== digest)
    throw Error("Review content changed");
  if (!Array.isArray(reviews) || reviews.length < 2) throw Error("Two independent reviews required");
  const reviewers = new Set<string>();
  for (const r of reviews) {
    if (
      typeof r?.reviewer !== "string" ||
      !r.reviewer.trim() ||
      reviewers.has(r.reviewer.trim()) ||
      !Array.isArray(r.criteria) ||
      r.criteria.length !== task.criteria.length ||
      !r.criteria.every((v: unknown) => typeof v === "boolean") ||
      !Number.isInteger(r.score) ||
      r.score < 0 ||
      r.score > 100 ||
      typeof r.evidence !== "string" ||
      !r.evidence.trim()
    )
      throw Error("Incomplete independent review");
    reviewers.add(r.reviewer.trim());
    if (!r.criteria.every(Boolean) || r.score < 90) failures.push("Independent review");
  }
  return { failures, unexpected };
}
if (import.meta.main) prepare(resolve(process.argv[2]));
