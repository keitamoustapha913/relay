import { stripVTControlCharacters } from "node:util";
import cells from "string-width";

export { cells };
const segments = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const plain = process.env.TERM === "dumb";
function style(code: string, value: string) {
  if (process.env.NO_COLOR && code.startsWith("1;3")) code = "1";
  if (process.env.NO_COLOR && code === "36") return value;
  return plain ? value : `\x1b[${code}m${value}\x1b[0m`;
}
export const bold = (s: string) => style("1", s);
export const accent = (s: string) => style("1;36", s);
export const done = (s: string) => style("1;32", s);
export const highlight = (s: string) => style("1;7", s);
export const userBand = (s: string) => process.env.NO_COLOR ? bold(s) : style("38;5;255;48;5;24", s);
export const rule = (width: number) => style("36", "─".repeat(Math.max(0, width)));
export const clean = (s: string) => stripVTControlCharacters(s).replace(/[\x00-\x1f\x7f-\x9f]/g, " ");
export const pad = (s: string, width: number) => s + " ".repeat(Math.max(0, width - cells(s)));

export function clip(text: string, width: number, tail = false) {
  const s = clean(text);
  if (width <= 0) return "";
  if (cells(s) <= width) return s;
  const chars = Array.from(segments.segment(s), part => part.segment);
  let result = "";
  let room = width - 1;
  for (const char of tail ? chars.reverse() : chars) {
    room -= cells(char);
    if (room < 0) break;
    result = tail ? char + result : result + char;
  }
  return tail ? "…" + result : result + "…";
}

export function wrap(text: string, width: number, limit = Infinity) {
  const lines: string[] = [];
  let line = "";
  width = Math.max(2, width);
  for (const word of clean(text).trim().split(/\s+/)) {
    if (line && cells(line) + 1 + cells(word) > width) {
      lines.push(line);
      line = "";
    }
    if (line) line += " ";
    if (cells(word) <= width) line += word;
    else for (const { segment } of segments.segment(word)) {
      if (cells(line) + cells(segment) > width) {
        lines.push(line);
        line = "";
      }
      line += segment;
      if (lines.length >= limit) break;
    }
    if (lines.length >= limit) {
      lines[limit - 1] = clip(lines[limit - 1] + "…", width);
      return lines;
    }
  }
  return [...lines, line];
}

export type Status = { permissions?:()=>string; agent?: string; name: string; access: string; model: string; remaining: string };
export function header(status: Status, width: number) {
  const access = clip(status.access.charAt(0).toUpperCase() + status.access.slice(1), Math.max(10, Math.floor(width / 2)));
  const left = status.remaining + (width < 45 ? " left" : " context left");
  const name = clip("◇ Relay  " + (status.agent && status.agent !== "default" ? "["+status.agent+"] " : "") + status.name, width - cells(access) - 1);
  const model = clip(status.model, width - cells(left) - 1);
  return [
    accent(pad(name, width - cells(access))) + bold(access),
    pad(model, width - cells(left)) + left,
  ];
}

// Preserve indentation and wide characters in code and command output.
export function splitLine(line: string, width: number, literal = false) {
  if (cells(line) <= width) return [line];
  if (!literal && /^[\p{L}›]/u.test(line) && !line.includes("  ")) return wrap(line, width);
  const rows: string[] = [];
  let row = "", used = 0;
  for (const {segment} of segments.segment(line)) {
    const size = cells(segment);
    if (used + size > width) {
      rows.push(row);
      row = "";
      used = 0;
    }
    row += segment;
    used += size;
  }
  return [...rows, row];
}


// Reserve the terminal's last unused column so text never wraps under the thumb.
export function withScrollbar(rows: string[], width: number, first: number, total: number) {
  const height = rows.length;
  if (!height || total <= height) return rows;
  const thumb = Math.max(1, Math.min(height - 1, Math.round(height * height / total)));
  const travel = height - thumb;
  const top = Math.round(travel * first / (total - height));
  return rows.map((row,i) => pad(row,width) + (i >= top && i < top+thumb ? accent("█") : "│"));
}
