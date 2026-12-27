import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readSync,
  lstatSync,
  realpathSync,
} from "node:fs";

// A transient source hint only. Never persist this as a verification
// receipt or use it to authorize an edit. Do not expose changed contents.
export function currentMatch(
  path: string,
  original: string,
  identity?: { dev: bigint; ino: bigint },
) {
  if (!constants.O_NOFOLLOW || !constants.O_NONBLOCK) return false;
  try {
    const expected = Buffer.from(original);
    const before = lstatSync(path, { bigint: true });
    if (
      identity &&
      (before.dev !== identity.dev || before.ino !== identity.ino)
    )
      return false;
    if (
      !before.isFile() ||
      before.nlink !== 1n ||
      before.size !== BigInt(expected.length) ||
      realpathSync(path) !== path
    )
      return false;
    const fd = openSync(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const same = (stat: typeof before) =>
        stat.isFile() &&
        stat.dev === before.dev &&
        stat.ino === before.ino &&
        stat.size === before.size &&
        stat.ctimeNs === before.ctimeNs &&
        stat.mtimeNs === before.mtimeNs &&
        stat.nlink === 1n;
      if (!same(fstatSync(fd, { bigint: true }))) return false;
      const bytes = Buffer.alloc(expected.length + 1);
      return (
        readSync(fd, bytes) === expected.length &&
        bytes.subarray(0, -1).equals(expected) &&
        same(fstatSync(fd, { bigint: true })) &&
        same(lstatSync(path, { bigint: true })) &&
        realpathSync(path) === path
      );
    } finally {
      closeSync(fd);
    }
  } catch {
    return false;
  }
}
