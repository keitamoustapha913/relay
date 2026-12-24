import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  constants,
  existsSync,
  fstatSync,
  openSync,
  closeSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  lstatSync,
  realpathSync,
} from "node:fs";
import { homedir } from "node:os";
import { resolve, join } from "node:path";
import { digest } from "./evidence.ts";

// Keep the local trust root out of exported goals, checkpoints and projects.
// This authenticates storage within the trusted Relay account. It is not a
// separate principal from an unrestricted process running under that account.
function locations(slot: string) {
  const dir = resolve(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "relay", "verification");
  return { dir, key: join(dir, "authority"), marker: join(dir, digest(slot)) };
}
export function protectedSlot(slot: string) {
  return existsSync(locations(slot).marker);
}
function privateKey(slot: string, create: boolean) {
  const { dir, key, marker } = locations(slot);
  if (create) mkdirSync(dir, { recursive: true, mode: 0o700 });
  const info = lstatSync(dir);
  if (!info.isDirectory() || realpathSync(dir) !== dir || info.mode & 0o077 || info.uid !== process.getuid?.())
    throw Error("Relay requires a private verification directory.");
  if (create && !existsSync(key)) {
    try {
      writeFileSync(key, randomBytes(32), { flag: "wx", mode: 0o600, flush: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  const fd = openSync(key, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const s = fstatSync(fd);
    if (!s.isFile() || s.size !== 32 || s.mode & 0o077 || s.uid !== info.uid)
      throw Error("Invalid Relay verification authority.");
    if (create && !existsSync(marker)) {
      try {
        writeFileSync(marker, "1", { flag: "wx", mode: 0o600 });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    }
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}
export function signRecord(slot: string, data: string, create = true) {
  return createHmac("sha256", privateKey(slot, create))
    .update(JSON.stringify([slot, data]))
    .digest("hex");
}
export function authentic(slot: string, data: string, tag: unknown) {
  if (typeof tag !== "string" || !/^[a-f0-9]{64}$/.test(tag)) return false;
  return timingSafeEqual(Buffer.from(tag), Buffer.from(signRecord(slot, data, false)));
}
