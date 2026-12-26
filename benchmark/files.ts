import { spawnSync } from "node:child_process";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
// Independent implementation. Decimal preserves exact numbers including
// exponent notation. Tag numbers to distinguish 0/1 from false/true.
const compare = `
import json, sys, decimal
def number(x):
    return ("number",decimal.Decimal(x))
def reject(x):
    raise ValueError("nonfinite")
def unique(pairs):
    result=dict(pairs)
    if len(result)!=len(pairs):
        raise ValueError("duplicate key")
    return result
def parse(x):
    return json.loads(x,parse_float=number,parse_int=number,parse_constant=reject,object_pairs_hook=unique)
a,b=json.load(sys.stdin)
expected=parse(b)
try:
    actual=parse(a)
except (ValueError,RecursionError,decimal.InvalidOperation):
    sys.exit(2)
sys.exit(0 if actual==expected else 2)
`;
class ReferenceFailure extends Error {}
function sameData(actual: string, expected: string) {
  const result = spawnSync("python3", ["-I", "-S", "-c", compare], {
    input: JSON.stringify([actual, expected]),
    timeout: 3000,
  });
  if (result.error || result.signal || ![0, 2].includes(result.status ?? -1))
    throw new ReferenceFailure("JSON reference evaluator unavailable");
  return result.status === 0;
}

type Files = Record<string, string>;
export type FileCase = {
  id: string;
  category: "simple" | "data";
  complexity: "simple" | "small" | "medium";
  prompt: string;
  initial: Files;
  correct: Files;
  faulty: Files;
  json?: string;
  absent?: string[];
};

// Test inputs and independent answers stay outside the workspace. Each bad
// variant satisfies part of the task and violates a different property.
export const files: FileCase[] = [
  {
    id: "guide",
    category: "simple",
    complexity: "simple",
    prompt:
      "Create guide.md containing exactly one line that says Run relay --help for commands. End the line with a single LF newline.",
    initial: {},
    correct: { "guide.md": "Run relay --help for commands.\n" },
    faulty: { "guide.md": "Run relay --help for commands.\n\n" },
  },
  {
    id: "rename",
    absent: ["draft.txt"],
    category: "simple",
    complexity: "simple",
    prompt: "Rename draft.txt to final.txt without altering any bytes. Leave index.txt unchanged.",
    initial: { "draft.txt": "Résumé\r\n", "index.txt": "draft.txt\n" },
    correct: { "final.txt": "Résumé\r\n", "index.txt": "draft.txt\n" },
    faulty: { "final.txt": "Résumé\n", "index.txt": "draft.txt\n" },
  },
  {
    id: "append",
    category: "simple",
    complexity: "simple",
    prompt:
      "Append exactly one line containing West to regions.txt, preserving all existing lines and the final LF newline.",
    initial: { "regions.txt": "East\nNorth\nNorth\n" },
    correct: { "regions.txt": "East\nNorth\nNorth\nWest\n" },
    faulty: { "regions.txt": "East\nNorth\nWest\n" },
  },
  {
    id: "copy",
    category: "simple",
    complexity: "simple",
    prompt: "Make an exact copy of report.txt called report.backup. Keep the original unchanged.",
    initial: { "report.txt": "total: 15\n " },
    correct: { "report.txt": "total: 15\n ", "report.backup": "total: 15\n " },
    faulty: { "report.backup": "total: 15\n " },
  },
  {
    id: "replace",
    category: "simple",
    complexity: "simple",
    prompt: "In settings.ini change only the live section's retries value to 4. Preserve all remaining bytes.",
    initial: { "settings.ini": "[live]\nretries=2\n[test]\nretries=2\n" },
    correct: { "settings.ini": "[live]\nretries=4\n[test]\nretries=2\n" },
    faulty: { "settings.ini": "[live]\nretries=4\n[test]\nretries=4\n" },
  },
  {
    id: "sort",
    category: "data",
    complexity: "small",
    prompt: "Sort the numbers in values.json into ascending order in place.",
    initial: { "values.json": "[4,-2,4,0,13]" },
    correct: { "values.json": "[-2,0,4,4,13]" },
    faulty: { "values.json": "[-2,0,13,4,4]" },
    json: "values.json",
  },
  {
    id: "group",
    category: "data",
    complexity: "small",
    prompt:
      "Replace ledger.json with a JSON object mapping each currency to the sum of its signed amounts. Keep zero totals.",
    initial: { "ledger.json": '[["USD",7],["JPY",-2],["USD",-7],["JPY",11]]' },
    correct: { "ledger.json": '{"JPY":9,"USD":0}' },
    faulty: { "ledger.json": '{"JPY":9}' },
    json: "ledger.json",
  },
  {
    id: "dedup",
    category: "data",
    complexity: "small",
    prompt:
      "In tags.json remove case-insensitive duplicates. Preserve the spelling and order of each first occurrence.",
    initial: { "tags.json": '["Blue","red","BLUE","Pink","Red"]' },
    correct: { "tags.json": '["Blue","red","Pink"]' },
    faulty: { "tags.json": '["blue","red","pink"]' },
    json: "tags.json",
  },
  {
    id: "rename-field",
    category: "data",
    complexity: "small",
    prompt: "In records.json rename only top-level key id to key uid. Preserve every value and nested key.",
    initial: { "records.json": '{"id":"007","extra":{"id":7,"active":false}}' },
    correct: {
      "records.json": '{"uid":"007","extra":{"id":7,"active":false}}',
    },
    faulty: { "records.json": '{"uid":7,"extra":{"id":7,"active":false}}' },
    json: "records.json",
  },
  {
    id: "csv",
    category: "data",
    complexity: "medium",
    prompt:
      "Convert names.csv to names.json as an array of objects in source order using the header as keys. Preserve values as strings and leave the CSV unchanged.",
    initial: { "names.csv": 'code,name\n001,"Stone, Sam"\n002,"A ""B"""\n' },
    correct: {
      "names.csv": 'code,name\n001,"Stone, Sam"\n002,"A ""B"""\n',
      "names.json": JSON.stringify([
        { code: "001", name: "Stone, Sam" },
        { code: "002", name: 'A "B"' },
      ]),
    },
    faulty: {
      "names.csv": 'code,name\n001,"Stone, Sam"\n002,"A ""B"""\n',
      "names.json": JSON.stringify([
        { code: "001", name: "Stone, Sam" },
        { code: "002", name: 'A ""B""' },
      ]),
    },
    json: "names.json",
  },
];

export function verifyFiles(task: FileCase, dir: string) {
  const unexpected = readdirSync(dir).filter((name) => !Object.hasOwn(task.correct, name));
  const failures: string[] = [];
  for (const [name, value] of Object.entries(task.correct)) {
    try {
      const path = join(dir, name);
      const info = lstatSync(path);
      if (!info.isFile() || info.size > 1024 * 1024) throw Error();
      const bytes = readFileSync(path);
      const ok =
        task.json === name
          ? sameData(new TextDecoder("utf-8", { fatal: true }).decode(bytes), value)
          : bytes.equals(Buffer.from(value));
      if (!ok) failures.push(name);
    } catch (error) {
      if (error instanceof ReferenceFailure) throw error;
      failures.push(name);
    }
  }
  for (const name of task.absent ?? []) if (unexpected.includes(name)) failures.push(name);
  return { failures, unexpected };
}
