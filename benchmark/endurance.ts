// Standalone detached prompt test. This is separate from scored autonomous goals.
import { execFileSync } from "node:child_process";
import { randomInt } from "node:crypto";
import {
  constants,
  lstatSync,
  openSync,
  closeSync,
  fstatSync,
  mkdtempSync,
  writeFileSync,
  readdirSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import { streams, expected, readStreamFile, feed } from "./streams.ts";

const smoke = process.argv[2] === "--smoke";
assert(smoke || process.argv[2] === "--day", "Choose --smoke or --day");
const count = smoke ? 3 : 1441;
const period = smoke ? 10000 : 60000;
const deadline = period - (smoke ? 2000 : 5000);
const root = mkdtempSync(join(tmpdir(), "relay-endurance-"));
const cwd = mkdtempSync(join(root, "project-"));
console.log(cwd);
const entry = fileURLToPath(new URL("../src/agent.ts", import.meta.url));
function relay(...args: string[]) {
  return execFileSync(
    process.execPath,
    [entry, args[0], "endurance", ...args.slice(1)],
    { cwd, encoding: "utf8", timeout: 15000 },
  );
}
const file = join(cwd, "feed.csv");
const rows: number[] = [];
writeFileSync(file, feed(rows), { flag: "wx" });
const prompt = `Process feed.csv here using a foreground Python monitor. Skip the first line (the CSV header). You may correct errors and retry within the time limit without asking. A producer appends sequence,reading integer pairs starting at sequence 1 every ${period / 1000}s after an initial 45s delay. For each new reading append and flush a line to results.csv: sequence, cumulative sum of all signed readings so far, separated by one comma with no spaces or header and LF ending, within ${deadline / 1000}s. Never edit feed.csv or create other files. Check locally every second. Stop at row ${count}, verify results then finish. Set a hard timeout of ${Math.ceil((count * period) / 1000) + 180}s inside the script. Stay in foreground, use long waits for tool completion (up to 1 hour per wait if available), avoid repeated status checks. If using a tool loop, keep waiting inside it until the process exits. No external services.`;
relay("start", prompt);
const start = performance.now();
const samples: number[] = [];
async function until(t: number) {
  while (performance.now() - start < t)
    await sleep(Math.max(1, t + start - performance.now()));
  assert(performance.now() - start < t + 1500, "producer or observer delayed");
}
function check() {
  assert.equal(readStreamFile(file), feed(rows));
  assert.equal(
    readStreamFile(join(cwd, "results.csv")),
    expected(streams[0], rows),
  );
  // Codex mounts empty protection directories while a command runs.
  const files = readdirSync(cwd).filter((name) => {
    if (![".agents", ".aws", ".codex", ".git"].includes(name)) return true;
    const path = join(cwd, name);
    return !lstatSync(path).isDirectory() || readdirSync(path).length !== 0;
  });
  assert.deepEqual(files.sort(), ["feed.csv", "results.csv"]);
}
let finished = false;
try {
  for (let i = 0; i < count; i++) {
    const release = 45000 + i * period;
    if (i % 5 === 0) assert.match(relay("status"), /^Detached · Running/);
    await until(release);
    assert.equal(readStreamFile(file), feed(rows));
    const fd = openSync(
      file,
      constants.O_WRONLY |
        constants.O_APPEND |
        constants.O_NOFOLLOW |
        constants.O_NONBLOCK,
    );
    try {
      const st = fstatSync(fd);
      assert(st.isFile() && st.nlink === 1);
      rows.push(randomInt(-50, 51));
      writeFileSync(fd, rows.length + "," + rows.at(-1) + "\n");
    } finally {
      closeSync(fd);
    }
    await until(release + deadline);
    check();
    samples.push(Math.floor(performance.now() - start));
    const report = { smoke, count, rows, samples };
    writeFileSync(join(root, "progress.json"), JSON.stringify(report), {
      mode: 0o600,
    });
    if (i % 60 === 0 || smoke) console.log(rows.length, samples.at(-1));
  }
  for (let i = 0; i < 30; i++) {
    if (/^Finished/.test(relay("status"))) {
      finished = true;
      break;
    }
    await sleep(5000);
  }
  assert(finished, "worker did not finish");
  check();
  const elapsedMs = Math.floor(performance.now() - start);
  writeFileSync(
    join(root, "finished.json"),
    JSON.stringify({ smoke, count, rows, samples, elapsedMs }),
    { flag: "wx", mode: 0o600 },
  );
  console.log("Finished", rows.length, elapsedMs);
} finally {
  if (!finished) relay("stop");
}
