import { emitKeypressEvents, type Key } from "node:readline";
import { PassThrough, type Readable } from "node:stream";

// Remove mouse reports before readline sees them. A report can arrive in pieces,
// or share one read with typed text. Keep UTF-8 bytes intact across reads.
export function readKeys(source: Readable, onKey: (text: string, key: Key) => void) {
  const keys = new PassThrough();
  emitKeypressEvents(keys);
  keys.on("keypress", onKey);
  let pending = "";
  let timer: NodeJS.Timeout | undefined;
  function flush() {
    // A standalone Escape still belongs to readline, never to the mouse.
    if (pending === "\x1b" || pending === "\x1b[") keys.write(pending);
    pending = "";
  }
  function data(chunk: Buffer | string) {
    clearTimeout(timer);
    const raw = pending + Buffer.from(chunk).toString("latin1");
    pending = "";
    let start = 0;
    for (let i = raw.indexOf("\x1b"); i >= 0; i = raw.indexOf("\x1b",i+1)) {
      const tail = raw.slice(i);
      if (/^\x1b(?:\[(?:<[\d;]{0,32}|M[\s\S]{0,2})?)?$/.test(tail)) {
        pending = tail;
        timer = setTimeout(flush, 40);
        break;
      }
      const sgr = /^\x1b\[<(\d+);\d+;\d+([Mm])/.exec(tail);
      const legacy = tail.startsWith("\x1b[M");
      if (!sgr && !legacy) continue;
      if (i > start) keys.write(Buffer.from(raw.slice(start,i),"latin1"));
      const button = sgr ? Number(sgr[1]) : tail.charCodeAt(3)-32;
      const wheel = button & ~28; // Ignore keyboard modifiers.
      if (sgr?.[2] !== "m" && (wheel === 64 || wheel === 65)) {
        onKey("",{name:wheel === 64 ? "wheelup" : "wheeldown"});
      }
      start = i + (sgr ? sgr[0].length : 6);
      i = start-1;
    }
    const end = raw.length-pending.length;
    if (end > start) keys.write(Buffer.from(raw.slice(start,end),"latin1"));
  }
  source.on("data", data);
  return () => {
    source.off("data",data);
    clearTimeout(timer);
    keys.off("keypress",onKey);
    keys.destroy();
  };
}
