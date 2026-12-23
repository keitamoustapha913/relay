import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

// On Linux the clipboard owner must remain available until another app takes over.
const gtk = `
import sys, gi
gi.require_version("Gtk","3.0")
from gi.repository import Gtk, Gdk
if not Gtk.init_check()[0]: sys.exit(1)
board = Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD)
value = sys.stdin.buffer.read().decode("utf-8")
board.set_text(value, -1)
if board.wait_for_text() != value: sys.exit(1)
print("ready",flush=True)
# Watch ownership changes without reading any future clipboard contents.
owner = Gdk.selection_owner_get(Gdk.SELECTION_CLIPBOARD)
def changed(board, event):
    if event.owner != owner or not owner:
        Gtk.main_quit()
board.connect("owner-change", changed)
Gtk.main()
`;

function send(command: string, args: string[], text: string, owner = false) {
  return new Promise<boolean>(resolve => {
    const child = spawn(command,args,{stdio:["pipe","pipe","ignore"],detached:owner});
    const timer = setTimeout(() => { child.kill(); resolve(false); },4000);
    function finish(ok: boolean) { clearTimeout(timer); resolve(ok); }
    child.on("error",() => finish(false));
    child.on("close",code => finish(!owner && code === 0));
    if (owner) child.stdout.once("data",chunk => {
      if (chunk.toString().trim() === "ready") {
        child.stdout.destroy();
        child.unref();
        finish(true);
      }
    });
    child.stdin.on("error",() => finish(false));
    child.stdin.end(text);
  });
}

export async function clipboard(text: string) {
  if (!text.trim()) return false;
  if (process.platform === "darwin") return send("pbcopy",[],text);
  if (process.platform === "win32" || process.env.WSL_DISTRO_NAME) return send("clip.exe",[],text);
  if (process.env.WAYLAND_DISPLAY && await send("wl-copy",[],text)) return true;
  if (process.env.DISPLAY && await send("xclip",["-selection","clipboard"],text)) return true;
  return send("python3",["-c",gtk],text,true);
}

export function saveExport(text: string, ext: "md"|"txt", folder = process.cwd()) {
  const name = "relay-" + new Date().toISOString().replace(/[:.]/g,"-") + "." + ext;
  const path = resolve(folder,name);
  writeFileSync(path,text,{flag:"wx",mode:0o600});
  return path;
}
