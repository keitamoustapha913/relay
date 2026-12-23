import { accent, bold, cells, clean, done, pad, wrap } from "./ui.ts";

export const visualGuide = `When a diagram clarifies an explanation, plan or decision, include one standalone line outside code fences:
Visual: flow | How a task is saved | Type a task ~ Give it a name | Save ~ Keep it on this device | Reopen ~ See the task again
Use flow for a sequence, compare for alternatives, tree for parts of a whole, or bars for known nonnegative quantities (label ~ number, same unit in title). Use 2–5 short entries, optional ~ detail, plain beginner language. Explain the takeaway in a sentence. Never invent measurements or include secrets. Respect exact output formats.`;

type Entry = { label: string; detail: string };
export type Visual = { kind: string; title: string; entries: Entry[] };

export function parseVisual(line: string): Visual | undefined {
  if (line.length > 1200 || !/^Visual:/i.test(line.trimStart())) return;
  const [kind, title, ...parts] = clean(line).trim().slice(7).split("|").map(s => s.trim());
  if (!["flow","compare","tree","bars"].includes(kind) || !title || parts.length < 2 || parts.length > 6) return;
  const entries = parts.map(part => {
    const [label, ...rest] = part.split("~");
    return { label: label.trim(), detail: rest.join("~").trim() };
  });
  if (entries.some(e => !e.label || (kind === "bars" &&
    (!/^\d+(\.\d+)?$/.test(e.detail) || !Number.isFinite(Number(e.detail)))))) return;
  return { kind, title, entries };
}

function center(text: string, width: number) {
  return pad(" ".repeat(Math.max(0, Math.floor((width - cells(text))/2))) + text, width);
}

export function renderVisual({kind, title, entries}: Visual, width: number): string[] {
  const rows = wrap(title, width).map(accent);
  const labelWidth = Math.max(...entries.map(e => cells(e.label)));
  const valueWidth = Math.max(...entries.map(e => cells(e.detail)));
  if (kind === "bars" && width >= labelWidth + valueWidth + 10) {
    const size = Math.min(48, width - labelWidth - valueWidth - 4);
    const max = Math.max(...entries.map(e => Number(e.detail)));
    for (const {label,detail} of entries) {
      const n = max ? Math.round(Number(detail) / max * size) : 0;
      rows.push(pad(label,labelWidth) + "  " + done("█".repeat(n)) + "░".repeat(size-n) + "  " + bold(detail));
    }
    return rows;
  }
  const gap = kind === "flow" ? " ──▶ " : "  ";
  const box = Math.floor((width - (entries.length - 1)*cells(gap))/entries.length);
  if ((kind === "flow" || kind === "compare") && box >= 16) {
    const labels = entries.map(e => wrap(e.label,box-4));
    const details = entries.map(e => e.detail ? wrap(e.detail,box-4) : []);
    const edge = (a: string,b: string) => accent(a + "─".repeat(box-2) + b);
    const space = " ".repeat(cells(gap));
    rows.push(entries.map(() => edge("╭","╮")).join(space));
    for (const group of [labels,details]) {
      const height = Math.max(...group.map(lines => lines.length));
      for (let i=0; i<height; i++) {
        const connector = group === labels && i === 0 ? accent(gap) : space;
        rows.push(group.map(lines => {
          const content = center(lines[i] ?? "",box-2);
          return accent("│") + (group === labels ? bold(content) : content) + accent("│");
        }).join(connector));
      }
    }
    rows.push(entries.map(() => edge("╰","╯")).join(space));
    return rows;
  }
  // Narrow panes keep all labels and values, including exact numbers.
  entries.forEach(({label, detail}, i) => {
    const last = i === entries.length-1;
    if (kind === "flow" && width >= 12) {
      wrap(label, width-4).forEach((line,j) => rows.push(accent(j ? "    " : " " + (i+1) + "  ") + bold(line)));
      if (detail) wrap(detail, width-4).forEach(line => rows.push((last ? "    " : accent(" │  ")) + line));
      if (!last) rows.push(accent(" ↓"));
      return;
    }
    const prefix = kind === "tree" ? last ? "└─ " : "├─ " : kind === "flow" ? (i+1) + "  " : "•  ";
    const indent = kind === "tree" && !last ? "│  " : kind === "flow" && !last ? "│  " : "   ";
    const text = label + (detail ? " — " + detail : "");
    wrap(text, width < 5 ? width : width-3).forEach((line,j) =>
      rows.push((width < 5 ? "" : accent(j ? indent : prefix)) + line));
  });
  return rows;
}
