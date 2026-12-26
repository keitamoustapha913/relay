import { statSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { safeFile } from "../adaptive/schedule.ts";
import { digest, privateFile, safeText } from "../goals/evidence.ts";
import { shell } from "../execution/tools.ts";

// Run inside Codex workspace permissions. No user text is executable here.
// Check the open descriptor before writing and refuse to follow a replacement.
const update = `import os,sys,stat,hashlib,base64
name,device,inode,expected,encoded=sys.argv[1:]
data=base64.b64decode(encoded,validate=True)
fd=os.open(name,os.O_RDWR|os.O_NOFOLLOW|os.O_NONBLOCK)
with os.fdopen(fd,"r+b",buffering=0) as f:
 s=os.fstat(fd)
 if not stat.S_ISREG(s.st_mode) or s.st_nlink!=1 or str(s.st_dev)!=device or str(s.st_ino)!=inode or s.st_size>32768:
  sys.exit(1)
 prior=f.read(32769)
 if hashlib.sha256(prior).hexdigest()!=expected: sys.exit(1)
 def save(value):
  f.seek(0)
  if f.write(value)!=len(value): raise IOError()
  f.truncate(len(value))
  os.fsync(fd)
  f.seek(0)
  if f.read(32769)!=value: raise IOError()
 try: save(data)
 except Exception:
  save(prior)
  raise
 print(hashlib.sha256(data).hexdigest())`;

export function fileEditor(
  root: string,
  file: string,
  original: string,
  access: string,
) {
  if (
    process.platform !== "linux" ||
    access !== "workspace-write" ||
    !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(file) ||
    !safeFile(file) ||
    privateFile(file) ||
    !safeText(file)
  )
    return;
  const path = join(root, file);
  try {
    if (realpathSync(root) !== root || realpathSync(path) !== path) return;
    const initial = lstatSync(path, { bigint: true });
    if (
      !initial.isFile() ||
      initial.nlink !== 1n ||
      initial.size > 32768n ||
      !statSync("/usr/bin/python3").isFile()
    )
      return;
    const text = readFileSync(path, "utf8");
    if (!safeText(text) || digest(text) !== original) return;
    let expected = original,
      busy = false,
      writes = 0;
    const name = "relay_edit_file";
    return {
      key: original,
      tools: [
        {
          type: "function",
          name,
          description:
            "Replace the complete text of " +
            file +
            " only. Check the result using a read-only command.",
          inputSchema: {
            type: "object",
            properties: {
              text: { type: "string", minLength: 1, maxLength: 32768 },
            },
            required: ["text"],
            additionalProperties: false,
          },
        },
      ],
      guide: () =>
        "Only " +
        file +
        " can be updated. Call relay_edit_file with its complete replacement text. Commands are read-only. Check the saved result directly.",
      summary: () => ({ file, writes, expected }),
      async call(tool: string, args: unknown, signal: AbortSignal) {
        signal.throwIfAborted();
        if (
          busy ||
          tool !== name ||
          !args ||
          typeof args !== "object" ||
          Object.keys(args).length !== 1 ||
          !("text" in args) ||
          typeof args.text !== "string" ||
          !args.text.trim() ||
          Buffer.byteLength(args.text) > 32768 ||
          !safeText(args.text)
        )
          throw Error("Invalid file update.");
        const next = digest(args.text);
        if (next === expected)
          throw Error("No change requested. Inspect the saved file.");
        busy = true;
        try {
          const result = await shell(
            [
              "/usr/bin/python3",
              "-I",
              "-S",
              "-c",
              update,
              file,
              String(initial.dev),
              String(initial.ino),
              expected,
              Buffer.from(args.text).toString("base64"),
            ],
            { cwd: root, sandbox: "workspace-write" },
            signal,
          );
          if (result.trim() !== "Exit 0\n" + next)
            throw Error(
              "File update unconfirmed. Inspect the current file before continuing.",
            );
          expected = next;
          writes++;
          return "Updated " + file + ". Inspect and test the saved result.";
        } finally {
          busy = false;
        }
      },
    };
  } catch {
    return;
  }
}
