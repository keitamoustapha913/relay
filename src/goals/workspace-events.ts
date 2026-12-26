import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { statSync } from "node:fs";

export function workspaceEvents(root: string) {
  if (process.platform !== "linux") return;
  const identity = () => {
    const s = statSync(root, { bigint: true });
    return [s.dev, s.ino].join(":");
  };
  let id: string;
  try {
    id = identity();
  } catch {
    return;
  }
  const script = fileURLToPath(
    new URL("./workspace-events.py", import.meta.url),
  );
  const proc = spawn("/usr/bin/python3", ["-I", "-S", script], {
    cwd: root,
    env: {},
    stdio: ["pipe", "pipe", "ignore"],
  });
  const lines = createInterface({ input: proc.stdout });
  let stopped = false;
  let waiting: ((line?: string) => void) | undefined;
  function close() {
    if (stopped) return;
    stopped = true;
    waiting?.();
    lines.close();
    proc.stdin.destroy();
    proc.kill();
  }
  proc.once("error", close);
  proc.once("exit", close);
  proc.stdin.on("error", close);
  proc.stdout.on("error", close);
  lines.on("line", (line) => (waiting ? waiting(line) : close()));
  function receive() {
    return new Promise<string | undefined>((resolve) => {
      if (stopped || waiting) {
        close();
        resolve(undefined);
        return;
      }
      const timer = setTimeout(close, 1500);
      waiting = (line) => {
        clearTimeout(timer);
        waiting = undefined;
        resolve(line);
      };
    });
  }
  const ready = receive().then((line) => {
    if (line !== "ready") close();
  });
  async function sample(names: string[]) {
    await ready;
    if (stopped) return;
    try {
      if (identity() !== id) return close();
      const response = receive();
      proc.stdin.write(JSON.stringify(names) + "\n");
      const line = await response;
      if (!line || stopped || identity() !== id) return close();
      const [indices, otherFileNames, directoryNames, metadataCycles] =
        JSON.parse(line);
      if (
        !Array.isArray(indices) ||
        !indices.every(
          (i) => Number.isSafeInteger(i) && i >= 0 && i < names.length,
        ) ||
        ![otherFileNames, directoryNames, metadataCycles].every(
          (n) => Number.isSafeInteger(n) && n >= 0,
        )
      )
        return close();
      return {
        scope:
          "Linux top-level directory events from before execution to sampling, no queue overflow. File events include writes, metadata, creation, deletion and moves, even if later restored. No nested contents, memory-mapped writes or actor attribution.",
        fileNames: indices.map((i) => names[i]),
        otherFileNames,
        directoryNames,
        ...(metadataCycles
          ? {
              matchingCyclesPerMetadataDirectory: metadataCycles,
              pattern:
                "Four protected directory names each had only paired create/delete events matching sandbox setup. Included in directory count. Origin unknown.",
            }
          : {}),
      };
    } catch {
      close();
    }
  }
  return { ready, sample, close };
}
export type EventSummary = Awaited<
  ReturnType<NonNullable<ReturnType<typeof workspaceEvents>>["sample"]>
>;
