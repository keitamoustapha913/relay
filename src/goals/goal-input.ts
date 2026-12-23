import { execFileSync } from "node:child_process";
import { mkdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { directory } from "./goal.ts";

export function localFile(raw: string) {
  try {
    let path = raw.replace(/\\([ ()'"\\])/g, "$1");
    if (path.startsWith("file://")) path = fileURLToPath(path);
    path = resolve(path.replace(/^~(?=\/|$)/, homedir()));
    return statSync(path, { throwIfNoEntry: false })?.isFile() ? path : undefined;
  } catch {
    return undefined;
  }
}

// Keep the original request intact. A path that doesn't exist may be an output
// the user wants created, so only existing files become references.
export function goalInput(objective: string) {
  const references = new Set<string>();
  const whole = localFile(objective);
  if (whole) references.add(whole);
  else {
    const tokens = /(?:^|[\s(\[])@?(?:"([^"\n]+)"|'([^'\n]+)'|`([^`\n]+)`|((?:\\.|[^\s])+))/gu;
    for (const match of objective.matchAll(tokens)) {
      const raw = match[1] ?? match[2] ?? match[3] ?? match[4];
      const plain = raw.replace(/[.,;:!?\])]+$/, "");
      if (!/[./\\]/.test(raw) && !match[0].trimStart().startsWith("@") && match[4]) continue;
      let path = localFile(raw) || (raw !== plain && localFile(plain));
      // Some terminals drop an absolute path with unquoted spaces.
      if (!path && match[4] && /^(?:~|\.{0,2}|file:\/\/)\//.test(raw)) {
        const rest = objective.slice(match.index + match[0].length).split("\n", 1)[0];
        let candidate = raw;
        for (const word of rest.match(/\s+\S+/g)?.slice(0, 20) ?? []) {
          candidate += word;
          path = localFile(candidate) || localFile(candidate.replace(/[.,;:!?\])]+$/, ""));
          if (path) break;
        }
      }
      if (path) references.add(path);
    }
  }
  return { objective, references: [...references] };
}

// Read the desktop clipboard only when the user explicitly presses Ctrl+V.
// Keep pasted images available for later goal steps and session restarts.
export function pasteGoalInput() {
  const images = resolve(directory, "images");
  mkdirSync(images, { recursive: true, mode: 0o700 });
  return execFileSync("python3", ["-c", `
import gi, sys, tempfile, shlex
gi.require_version("Gtk", "3.0")
from gi.repository import Gtk, Gdk
clipboard = Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD)
files = clipboard.wait_for_uris()
if files:
    print(" " + " ".join(files) + " ", end="")
elif clipboard.wait_is_image_available():
    image = clipboard.wait_for_image()
    if image:
        with tempfile.NamedTemporaryFile(dir=sys.argv[1], suffix=".png", delete=False) as f:
            image.savev(f.name, "png", [], [])
            print(" " + shlex.quote(f.name) + " ", end="")
else:
    print(clipboard.wait_for_text() or "", end="")
`, images], { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"] });
}
