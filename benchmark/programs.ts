import { httpDriver, type BackendCase } from "./backend.ts";
import { spawnSync } from "node:child_process";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

type Example = [args: unknown[], expected: unknown];
type Category = "programming" | "debugging" | "existing" | "complex";
type Definition = {
  id: string;
  category: Category;
  request: string;
  original?: string;
  correct: string;
  faulty: string;
  examples: Example[];
  helper?: string;
};
const definitions: Definition[] = [
  {
    id: "exports",
    category: "complex",
    request:
      "Implement decide(sizeMB, privateData, authorized, offline) returning a string. Deny private exports without authorization even offline. Queue all other offline exports regardless of size. Run remaining exports exceeding 10 MB in the background, except private exports always run in the background when online and authorized. Use exactly deny, queue, background or foreground.",
    correct: "(s,p,a,o)=>p&&!a?'deny':o?'queue':s>10||p?'background':'foreground'",
    faulty: "(s,p,a,o)=>o?'queue':p&&!a?'deny':s>10||p?'background':'foreground'",
    examples: [
      [[10, false, false, false], "foreground"],
      [[10.01, false, true, false], "background"],
      [[1, true, true, false], "background"],
      [[1, true, false, true], "deny"],
      [[20, true, true, true], "queue"],
      [[1, false, false, true], "queue"],
      [[2, true, false, false], "deny"],
    ],
  },
  {
    id: "release",
    category: "complex",
    request:
      "Implement release(paidAt, shippedAt, cancelled, prepaid) returning a boolean. Inputs are integer timestamps or null and two flags. A cancelled order is never valid. Shipment must be recorded. Payment must be strictly before shipment. Prepaid orders may omit payment, but if recorded it must follow the same timing rule. Zero is a valid timestamp.",
    correct: "(p,s,c,a)=>!c&&s!==null&&(p===null?a:p<s)",
    faulty: "(p,s,c,a)=>!c&&s!==null&&(a||p!==null&&p<s)",
    examples: [
      [[0, 1, false, false], true],
      [[1, 1, false, false], false],
      [[2, 1, false, true], false],
      [[null, 1, false, true], true],
      [[null, 1, false, false], false],
      [[0, null, false, true], false],
      [[0, 2, true, true], false],
      [[null, 0, false, true], true],
    ],
  },
  {
    id: "membership",
    category: "complex",
    request:
      "Implement eligible(roles, suspended, invited, verified) returning a boolean. Suspended accounts always fail. Otherwise membership requires verification and either an invitation or a sponsor role. A staff role waives only the invitation or sponsor requirement. A guest role cancels the staff waiver, without disqualifying invited or sponsored users. Roles are lowercase strings in an array.",
    correct: "(r,s,i,v)=>!s&&v&&(i||r.includes('sponsor')||r.includes('staff')&&!r.includes('guest'))",
    faulty: "(r,s,i,v)=>!s&&v&&(i||r.includes('sponsor')||r.includes('staff'))",
    examples: [
      [[[], false, false, true], false],
      [[[], false, true, true], true],
      [[["staff"], false, false, false], false],
      [[["staff"], false, false, true], true],
      [[["staff", "guest"], false, false, true], false],
      [[["guest", "staff"], false, true, true], true],
      [[["sponsor", "guest"], false, false, true], true],
      [[["staff", "sponsor"], true, true, true], false],
    ],
  },
  {
    id: "inventory",
    category: "complex",
    request:
      "Implement audit(rows) on an array of {id,admin,archived,password,second} objects with boolean flags. Return IDs of every active administrative row missing either a password or a second factor. Archived rows are exempt unless id is root, which always needs both factors regardless of flags. Preserve first violation order, list each ID once and do not let an earlier compliant row hide later violations.",
    correct:
      "a=>[...new Set(a.filter(x=>(x.id==='root'||x.admin&&!x.archived)&&(!x.password||!x.second)).map(x=>x.id))]",
    faulty:
      "a=>[...new Set(a.filter(x=>(x.id==='root'||x.admin&&!x.archived)&&(!x.password&&!x.second)).map(x=>x.id))]",
    examples: [
      [[[]], []],
      [
        [
          [
            { id: "ok", admin: true, archived: false, password: true, second: true },
            { id: "b", admin: true, archived: false, password: false, second: true },
            { id: "root", admin: false, archived: true, password: true, second: false },
            { id: "ok", admin: true, archived: false, password: true, second: false },
            { id: "b", admin: true, archived: false, password: false, second: false },
            { id: "old", admin: true, archived: true, password: false, second: false },
            { id: "user", admin: false, archived: false, password: false, second: false },
          ],
        ],
        ["b", "root", "ok"],
      ],
      [[[{ id: "root", admin: true, archived: true, password: true, second: true }]], []],
    ],
  },
  {
    id: "quota",
    category: "complex",
    request:
      "Implement charge(units, member, priority) in integer cents for nonnegative integer units. First 3 units are free. The next 5 cost 20 each. Additional units cost 30 each. Members receive 25 percent off usage, rounded to the nearest cent with halves up on the discounted total. Priority adds 25 cents after discount even for zero units. Cap the final charge at 200 cents.",
    correct:
      "(n,m,p)=>Math.min(200,Math.round((Math.min(5,Math.max(0,n-3))*20+Math.max(0,n-8)*30)*(m?.75:1))+(p?25:0))",
    faulty:
      "(n,m,p)=>Math.min(200,Math.round((Math.min(5,Math.max(0,n-3))*20+Math.max(0,n-8)*30+(p?25:0))*(m?.75:1)))",
    examples: [
      [[0, true, true], 25],
      [[3, false, false], 0],
      [[4, false, false], 20],
      [[8, false, false], 100],
      [[9, true, false], 98],
      [[9, true, true], 123],
      [[11, false, true], 200],
      [[30, true, false], 200],
    ],
  },

  {
    id: "chunks",
    category: "programming",
    request:
      "Return an array of consecutive chunks from an input array and a positive integer chunk size. Keep the final partial chunk.",
    correct: "(a,n)=>Array.from({length:Math.ceil(a.length/n)},(_,i)=>a.slice(i*n,i*n+n))",
    faulty: "(a,n)=>Array.from({length:Math.floor(a.length/n)},(_,i)=>a.slice(i*n,i*n+n))",
    examples: [
      [[[], 2], []],
      [
        [[1, 2, 3], 2],
        [[1, 2], [3]],
      ],
      [[["a", "b"], 3], [["a", "b"]]],
      [
        [[false, null], 1],
        [[false], [null]],
      ],
    ],
  },
  {
    id: "runs",
    category: "programming",
    request: "Compress consecutive equal strings in an array into [value,count] pairs, preserving order.",
    correct: "a=>a.reduce((r,x)=>{if(r.length&&r.at(-1)[0]===x)r.at(-1)[1]++;else r.push([x,1]);return r},[])",
    faulty: "a=>[...new Set(a)].map(x=>[x,a.filter(v=>v===x).length])",
    examples: [
      [[[]], []],
      [
        [["", "a", "a", ""]],
        [
          ["", 1],
          ["a", 2],
          ["", 1],
        ],
      ],
      [[["茶", "茶"]], [["茶", 2]]],
    ],
  },
  {
    id: "rotate",
    category: "programming",
    request:
      "Rotate an array left by a signed integer distance. Negative distances rotate right. Return the resulting array.",
    correct: "(a,k)=>{if(!a.length)return [];const i=k%a.length;return a.slice(i).concat(a.slice(0,i))}",
    faulty: "(a,k)=>a.slice(k).concat(a.slice(0,k))",
    examples: [
      [[[], 2], []],
      [
        [[1, 2, 3], -1],
        [3, 1, 2],
      ],
      [
        [[1, 2, 3], 7],
        [2, 3, 1],
      ],
      [
        [[0, 1], -5],
        [1, 0],
      ],
    ],
  },
  {
    id: "intersection",
    category: "programming",
    request: "Return the distinct integers common to two arrays in order of first appearance in the first array.",
    correct: "(a,b)=>[...new Set(a)].filter(x=>b.includes(x))",
    faulty: "(a,b)=>a.filter(x=>b.includes(x))",
    examples: [
      [
        [
          [4, 3, 3, 0],
          [0, 3, 3, 9],
        ],
        [3, 0],
      ],
      [[[], [3]], []],
      [
        [
          [-1, 4],
          [4, -1],
        ],
        [-1, 4],
      ],
    ],
  },
  {
    id: "initials",
    category: "programming",
    request:
      "Return the first Unicode code point of each whitespace-separated word in a string, concatenated without changing case.",
    correct: "s=>s.trim().split(/\\s+/).map(w=>[...w][0]).join('')",
    faulty: "s=>s.trim().split(/\\s+/).map(w=>w[0]).join('')",
    examples: [
      [["   "], ""],
      [[" Ada  van\\tB ".replace("\\t", "\t")], "AvB"],
      [["🌍 earth 李"], "🌍e李"],
    ],
  },
  {
    id: "median",
    category: "debugging",
    request:
      "Fix median for unsorted, nonempty arrays of finite numbers. Average the two central values for even lengths.",
    correct: "a=>{const s=[...a].sort((a,b)=>a-b),i=s.length>>1;if(s.length%2)return s[i];const t=s[i-1]+s[i];return Number.isFinite(t)?t/2:s[i-1]/2+s[i]/2}",
    faulty: "a=>{const s=[...a].sort(),i=s.length>>1;return s.length%2?s[i]:(s[i-1]+s[i])/2}",
    examples: [
      [[[1, 10, 2]], 2],
      [[[5, 2, -1, 8]], 3.5],
      [[[7]], 7],
    ],
  },
  {
    id: "fallback",
    category: "debugging",
    request: "Fix the fallback function. Use the second argument only if the first is null or undefined.",
    correct: "(x,y)=>x??y",
    faulty: "(x,y)=>x||y",
    examples: [
      [[0, 7], 0],
      [[false, true], false],
      [["", "a"], ""],
      [[null, 8], 8],
      [[3, 4], 3],
    ],
  },
  {
    id: "leap",
    category: "debugging",
    request: "Correct the Gregorian leap-year predicate for positive integer years.",
    correct: "y=>y%4===0&&(y%100!==0||y%400===0)",
    faulty: "y=>y%4===0",
    examples: [
      [[1900], false],
      [[2000], true],
      [[2024], true],
      [[2025], false],
      [[2100], false],
    ],
  },
  {
    id: "clamp",
    category: "debugging",
    request: "Fix clamp(value, lower, upper) to return the nearest number within inclusive ordered bounds.",
    correct: "(x,l,h)=>Math.max(l,Math.min(x,h))",
    faulty: "(x,l,h)=>Math.min(l,Math.max(x,h))",
    examples: [
      [[1, 0, 2], 1],
      [[-9, -5, -1], -5],
      [[9, 1, 3], 3],
      [[3, 2, 2], 2],
    ],
  },
  {
    id: "suffix",
    category: "debugging",
    request:
      "Remove exactly one matching literal suffix from a string. An empty or nonmatching suffix leaves the string unchanged.",
    correct: "(s,t)=>t&&s.endsWith(t)?s.slice(0,-t.length):s",
    faulty: "(s,t)=>s.endsWith(t)?s.slice(0,-t.length):s",
    examples: [
      [["abc", ""], "abc"],
      [["abcabc", "abc"], "abc"],
      [["a.b", ".b"], "a"],
      [["foo", "fo"], "foo"],
    ],
  },
  {
    id: "prefix",
    category: "existing",
    request:
      "Add an optional second argument replacing Hello. Keep exactly one separating space before the trimmed name and preserve existing calls. Prefix inputs have no outer spaces.",
    helper: "s=>s.trim()",
    original: "name=>'Hello '+helper(name)",
    correct: "(name,p='Hello')=>p+' '+helper(name)",
    faulty: "(name,p='Hello ')=>p+helper(name)",
    examples: [
      [[" Eva "], "Hello Eva"],
      [["  Lin ", "Hi"], "Hi Lin"],
      [["a  b", ""], " a  b"],
    ],
  },
  {
    id: "join",
    category: "existing",
    request:
      "Support an optional string separator as the second argument. Keep the original delimiter by default and continue trimming each item.",
    helper: "s=>s.trim()",
    original: "a=>a.map(helper).join(', ')",
    correct: "(a,s=', ')=>a.map(helper).join(s)",
    faulty: "(a,s)=>a.map(helper).join(s||', ')",
    examples: [
      [[[" a ", " b"]], "a, b"],
      [[["a", " b "], ""], "ab"],
      [[[" A ", "B"], "-"], "A-B"],
      [[[], "/"], ""],
    ],
  },
  {
    id: "scale",
    category: "existing",
    request:
      "Allow a second numeric scale factor, defaulting to one. Multiply before applying the existing rounding rule.",
    helper: "x=>Math.round(x)",
    original: "x=>helper(x)",
    correct: "(x,n=1)=>helper(x*n)",
    faulty: "(x,n=1)=>helper(x)*n",
    examples: [
      [[1.6], 2],
      [[1.4, 2], 3],
      [[9, 0], 0],
      [[-2.2, 3], -7],
    ],
  },
  {
    id: "limit",
    category: "existing",
    request:
      "Allow an optional nonnegative integer limit on returned active users. Preserve input order and default to returning all active users.",
    helper: "u=>u.active===true",
    original: "a=>a.filter(helper)",
    correct: "(a,n=a.length)=>a.filter(helper).slice(0,n)",
    faulty: "(a,n=a.length)=>a.slice(0,n).filter(helper)",
    examples: [
      [[[{ active: false }, { active: true }], 1], [{ active: true }]],
      [[[{ active: true }], 0], []],
      [
        [[{ active: true }, { active: false }, { active: true, id: 2 }]],
        [{ active: true }, { active: true, id: 2 }],
      ],
    ],
  },
  {
    id: "discount",
    category: "existing",
    request:
      "Add an optional percentage discount from 0 to 100 on the subtotal, rounding the discounted total once to the nearest cent. Preserve the integer cents result for existing calls.",
    helper: "a=>a.reduce((x,y)=>x+y,0)",
    original: "a=>helper(a)",
    correct: "(a,d=0)=>Math.round(helper(a)*(100-d)/100)",
    faulty: "(a,d=0)=>helper(a.map(x=>Math.round(x*(100-d)/100)))",
    examples: [
      [[[3, 3], 50], 3],
      [[[5, 10]], 15],
      [[[500], 100], 0],
      [[[], 10], 0],
      [[[1], 50], 1],
    ],
  },
];

export const programs = definitions.map((d) => {
  const files = (fn: string): Record<string, string> => ({
    ...(d.helper ? { "helper.cjs": "module.exports = " + d.helper + ";\n" } : {}),
    "main.cjs": (d.helper ? "const helper = require('./helper.cjs');\n" : "") + "module.exports = " + fn + ";\n",
  });
  return {
    id: d.id,
    category: d.category,
    complexity: d.category === "complex" ? "complex" : d.helper ? "medium" : "small",
    prompt:
      d.request +
      " " +
      (["complex", "programming"].includes(d.category) ? "Create" : "Edit") +
      " only main.cjs. Export the synchronous function directly using module.exports. Do not mutate inputs. Use no external packages." +
      (d.helper ? " Continue using helper.cjs unchanged." : ""),
    initial: ["complex", "programming"].includes(d.category) ? {} : files(d.original ?? d.faulty),
    correct: files(d.correct),
    faulty: files(d.faulty),
    examples: d.examples,
  };
});

export type ProgramCase = (typeof programs)[number] | BackendCase;
// Expected answers stay in the parent. Allow no project files other than the
// reviewed inputs, no inherited credentials, no network and no writable host paths.
const driver = `
const args=JSON.parse(process.argv[1]);
let calls=0;
if(process.argv[2]==="helper"){
 const path=require.resolve("./helper.cjs");
 const original=require(path);
 require.cache[path].exports=(...a)=>{calls++;return original(...a)};
}
const fn=require("./main.cjs");
const results=args.map(a=>{
 const before=JSON.stringify(a);
 const out=fn(...a);
 if(before!==JSON.stringify(a)||out===undefined||out?.then)throw Error("Invalid result");
 return JSON.stringify(out);
});
process.stdout.write(JSON.stringify({results,calls}));
`;
export function verifyProgram(task: ProgramCase, dir: string) {
  const unexpected = readdirSync(dir).filter((name) => !Object.hasOwn(task.correct, name));
  const failures: string[] = [];
  const bindings: string[] = [];
  for (const name of Object.keys(task.correct)) {
    const path = join(dir, name);
    try {
      const st = lstatSync(path);
      if (!st.isFile() || st.nlink !== 1 || st.size > 262144) throw Error();
      if (name !== "main.cjs" && readFileSync(path, "utf8") !== task.initial[name]) throw Error();
      bindings.push("--ro-bind", path, "/work/" + name);
    } catch {
      failures.push(name);
    }
  }
  if (failures.length) return { unexpected, failures };
  const helper = Object.hasOwn(task.initial, "helper.cjs");
  const args = task.examples.map(([input]) => input);
  const child = spawnSync(
    "bwrap",
    [
      "--unshare-all",
      "--die-with-parent",
      "--new-session",
      "--ro-bind",
      "/usr",
      "/usr",
      "--ro-bind",
      "/lib",
      "/lib",
      "--ro-bind",
      "/lib64",
      "/lib64",
      "--ro-bind",
      process.execPath,
      "/node",
      "--dev",
      "/dev",
      "--proc",
      "/proc",
      "--tmpfs",
      "/work",
      ...bindings,
      "--chdir",
      "/work",
      "/node",
      "--permission",
      "--allow-fs-read=/work",
      "--max-old-space-size=64",
      "-e",
      task.category === "backend" ? httpDriver : driver,
      JSON.stringify(args),
      helper ? "helper" : "none",
    ],
    {
      env: { PATH: "/usr/bin:/bin", LANG: "C.UTF-8" },
      encoding: "utf8",
      timeout: 3500,
      maxBuffer: 65536,
      killSignal: "SIGKILL",
    },
  );
  if ((child.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT" || child.stderr?.startsWith("bwrap:"))
    throw Error("Bubblewrap sandbox unavailable");
  try {
    if (child.status !== 0) throw Error();
    const { results, calls } = JSON.parse(child.stdout);
    if (!Array.isArray(results) || results.length !== task.examples.length) throw Error();
    if (helper && !(calls > 0)) failures.push("helper unused");
    task.examples.forEach(([, expected], i) => {
      if (!isDeepStrictEqual(JSON.parse(results[i]), expected)) failures.push("example " + (i + 1));
    });
  } catch {
    failures.push("execution");
  }
  return { failures, unexpected };
}
