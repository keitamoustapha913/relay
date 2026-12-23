import { createHash, randomUUID } from "node:crypto";
import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { safeFile } from "./schedule.ts";

function snapshot(root: string, targets: string[] = [], preflight = false) {
  const files = new Map<string, string>();
  let size = 0;
  function walk(dir: string) {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      const file = join(dir, entry.name);
      if (!safeFile(file)) {
        if (targets.length || preflight) continue;
        throw new Error("Unexpected output in a builder copy: " + file);
      }
      if (entry.isDirectory()) {
        walk(file);
        continue;
      }
      if (!entry.isFile()) throw new Error("Cannot safely combine a link or special file: " + file);
      const path = join(root, file);
      size += lstatSync(path).size;
      if (size > 64 * 1024 * 1024 || files.size >= 5000) throw new Error("Project too large for parallel copies.");
      for (const target of targets) {
        mkdirSync(dirname(join(target, file)), { recursive: true });
        copyFileSync(target === targets[0] ? path : join(targets[0], file), join(target, file));
      }
      files.set(file, preflight ? "" : digest(join(targets[0] ?? root, file)));
    }
  }
  walk("");
  return files;
}
function digest(path: string) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

// Inspect only names and sizes during planning. No project data is copied before approval.
export function canCopy(root = process.cwd()) {
  root = resolve(root);
  if (root === sep || tmpdir() === root || tmpdir().startsWith(root + sep)) return false;
  try {
    snapshot(root, [], true);
    return true;
  } catch {
    return false;
  }
}

export function projectCopy(root = process.cwd()) {
  return projectCopies(1, root)[0];
}

// Seed isolated folders from the same bytes. Walk and hash the source just once per batch.
export function projectCopies(count: number, root = process.cwd()) {
  root = resolve(root);
  if (root === sep || tmpdir() === root || tmpdir().startsWith(root + sep))
    throw new Error("Cannot safely copy this project for parallel work.");
  const dirs: string[] = [];
  try {
    for (let i = 0; i < count; i++) dirs.push(mkdtempSync(join(tmpdir(), "relay-step-")));
    const before = snapshot(root, dirs);
    return dirs.map((cwd) => {
      const close = () => rmSync(cwd, { recursive: true, force: true });
      function changes(allowed: string[]) {
        const after = snapshot(cwd);
        const edits = new Map<string, Buffer>();
        for (const file of new Set([...before.keys(), ...after.keys()])) {
          if (before.get(file) === after.get(file)) continue;
          if (!after.has(file) || !allowed.includes(file)) throw new Error("Unapproved file change: " + file);
          edits.set(file, readFileSync(join(cwd, file)));
        }
        return { root, before, edits };
      }
      return { cwd, close, changes };
    });
  } catch (error) {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

type Changes = ReturnType<ReturnType<typeof projectCopy>["changes"]>;

// Check every output before publishing any file. Never follow destination links.
export function publish(groups: Changes[]) {
  const targets = new Set<string>();
  for (const { root, before, edits } of groups) {
    for (const file of edits.keys()) {
      if (!safeFile(file) || targets.has(file)) throw new Error("Conflicting output: " + file);
      targets.add(file);
      let path = root;
      for (const part of file.split("/")) {
        path = join(path, part);
        const stat = lstatSync(path, { throwIfNoEntry: false });
        if (stat && (path === join(root, file) ? !stat.isFile() : !stat.isDirectory()))
          throw new Error("Unsafe destination: " + file);
      }
      const current = lstatSync(path, { throwIfNoEntry: false }) ? digest(path) : undefined;
      if (current !== before.get(file)) throw new Error("File changed during this step: " + file);
    }
  }
  for (const { root, edits } of groups) {
    for (const [file, data] of edits) {
      const path = join(root, file);
      mkdirSync(dirname(path), { recursive: true });
      const tmp = path + "." + randomUUID();
      try {
        writeFileSync(tmp, data, { flag: "wx", mode: lstatSync(path, { throwIfNoEntry: false })?.mode ?? 0o644 });
        renameSync(tmp, path);
      } finally {
        rmSync(tmp, { force: true });
      }
    }
  }
}
