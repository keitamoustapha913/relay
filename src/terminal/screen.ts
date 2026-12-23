import { stdout, remote } from "./io.ts";

// A terminal has only one alternate screen. Nested views redraw that screen
// without switching back to the shell between builder and planner turns.
let depth = 0;
const clear = "\x1b[2J\x1b[H";

function restore() {
  if (!depth) return;
  depth = 0;
  process.off("exit", restore);
  process.off("SIGTERM", terminate);
  process.off("SIGHUP", hangup);
  process.off("SIGINT", interrupt);
  if (!remote) stdout.write("\x1b[?1006l\x1b[?1000l\x1b[?2004l\x1b[0m\x1b[?25h\x1b[?1049l");
}
function terminate() { process.exit(143); }
function hangup() { process.exit(129); }
function interrupt() {
  // While a goal is running its own SIGINT handler pauses it.
  if (process.listenerCount("SIGINT") === 1) process.exit(130);
}

export function enterScreen() {
  if (depth++ === 0) {
    process.once("exit", restore);
    process.once("SIGTERM", terminate);
    process.once("SIGHUP", hangup);
    process.on("SIGINT", interrupt);
    if (!remote) stdout.write("\x1b[?1049h\x1b[?1000h\x1b[?1006h");
  }
  stdout.write(clear);
  let open = true;
  return () => {
    if (!open) return;
    open = false;
    if (depth === 1) restore();
    else if (depth > 1) {
      depth--;
      stdout.write(clear);
    }
  };
}
