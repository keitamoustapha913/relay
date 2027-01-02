import { shell } from "../../execution/tools.ts";

export type Snapshot = Record<string, string>;
export type Capture = (paths: string[], signal: AbortSignal) => Promise<Snapshot>;

// Run only fixed code in the read-only Codex sandbox. Paths are data, never shell text.
// Pin each parent directory on Linux so a concurrent symlink swap cannot redirect a read.
const worker = String.raw`
const fs = require("node:fs"), {createHash} = require("node:crypto");
const {O_RDONLY,O_DIRECTORY,O_NOFOLLOW,O_NONBLOCK} = fs.constants;
function stamp(file) {
  const fds = [];
  try {
    let dir = ".";
    const parts = file.split("/");
    for (const [i,name] of parts.entries()) {
      const last = i === parts.length-1;
      const path = dir+"/"+name;
      const fd = fs.openSync(path, O_RDONLY | O_NONBLOCK | O_NOFOLLOW | (last ? 0 : O_DIRECTORY));
      fds.push(fd);
      if (!last) {
        dir = "/proc/self/fd/"+fd;
        if (process.platform !== "linux") {
          if (fs.realpathSync(path) !== process.cwd()+"/"+parts.slice(0,i+1).join("/")) return null;
          dir = path;
        }
        continue;
      }
      const before = fs.fstatSync(fd,{bigint:true});
      if (!before.isFile() || before.nlink !== 1n) return null;
      const hash = createHash("sha256"), buf = Buffer.alloc(65536);
      let count;
      while ((count = fs.readSync(fd,buf)) > 0) hash.update(buf.subarray(0,count));
      const after = fs.lstatSync(file,{bigint:true});
      if (before.ino !== after.ino || before.dev !== after.dev || before.ctimeNs !== after.ctimeNs) return null;
      return hash.digest("hex");
    }
  } catch (error) { return error.code==="ENOENT" ? "absent" : null; }
  finally { for (const fd of fds) fs.closeSync(fd); }
}
console.log(JSON.stringify(JSON.parse(process.argv[1]).map(stamp)));
`;

export function validPath(path: string) {
  return (
    typeof path === "string" &&
    !/[\\:\x00-\x1f]/.test(path) &&
    path.split("/").every((p) => p && p !== "." && p !== ".." && p !== ".git")
  );
}

export const capture: Capture = async (paths, signal) => {
  const files = [...new Set(paths)];
  if (!files.length) return {};
  if (!files.every(validPath)) throw Error("Expected workspace-relative evidence files.");
  const result: [string, string][] = [];
  for (let i = 0; i < files.length; i += 100) {
    const batch = files.slice(i, i + 100);
    const output = await shell(
      [process.execPath, "-e", worker, JSON.stringify(batch)],
      { sandbox: "read-only", cwd: process.cwd() },
      AbortSignal.any([signal, AbortSignal.timeout(30000)]),
    );
    if (!output.startsWith("Exit 0\n")) throw Error("Could not verify files within the read-only sandbox.");
    const hashes = JSON.parse(output.slice(7));
    if (!Array.isArray(hashes) || hashes.length !== batch.length)
      throw Error("Incomplete evidence snapshot.");
    batch.forEach((file, j) => {
      if (typeof hashes[j] === "string" && /^(absent|[0-9a-f]{64})$/.test(hashes[j]))
        result.push([file, hashes[j]]);
    });
  }
  return Object.fromEntries(result);
};

export function changed(files: string[], before: Snapshot, after: Snapshot) {
  return files.some((f) => !Object.hasOwn(after, f) || before[f] !== after[f]);
}
