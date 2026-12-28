import { accent, bold, cells, clean, done, pad, splitLine, userBand, wrap } from "./ui.ts";
import { parseVisual, renderVisual, type Visual } from "./visual.ts";
import type { Message } from "../sharing/conversation.ts";

export type Speaker = Message["who"];
export type TranscriptLine =
  | { kind: "plain" | "prose" | "language" | "heading" | "label" | "code"; text: string }
  | { kind: "user"; text: string; first: boolean }
  | { kind: "list"; text: string; marker: string }
  | { kind: "visual"; visual: Visual };

const gap: TranscriptLine = { kind: "plain", text: "" };

// Keep semantic lines in scrollback so resizing never splits styled strings.
export function messageLines(message: string, who?: Speaker, compact = false): TranscriptLine[] {
  const lines = message.split(/\r?\n/).map(raw => clean(raw.replaceAll("\t", "    ")));
  const rows: TranscriptLine[] = [];
  if (who && !compact) rows.push(gap);
  if (who === "You") {
    lines.forEach((text, i) => rows.push({ kind: "user", text, first: i === 0 }));
    return rows;
  }
  if (who) rows.push({ kind: "label", text: who });

  let fence = "";
  let previous = "";
  let spaced = false;
  for (const text of lines) {
    if (fence) {
      const end = text.trim();
      const closing = end.startsWith(fence) && /^(`+|~+)$/.test(end);
      if (!who || !closing) rows.push({ kind: who ? "code" : "plain", text });
      if (closing) fence = "";
      continue;
    }
    fence = text.match(/^\s*(`{3,}(?!`)(?=[^`]*$)|~{3,})/)?.[1] ?? "";
    const visual = !fence && parseVisual(text);
    if (!who) {
      if (visual) rows.push(gap, { kind: "visual", visual }, gap);
      else rows.push({ kind: "plain", text });
      continue;
    }
    if (!text.trim()) {
      spaced = true;
      continue;
    }
    const heading = text.match(/^#{1,6}\s+(.+)$/) ?? text.match(/^\*\*([^*]+)\*\*\s*$/);
    const list = text.match(/^(\s*(?:[-*+•]|\d+[.)])\s+)(\S.*)$/);
    let row: TranscriptLine;
    if (fence) row = { kind: "language", text: text.trim().slice(fence.length).trim() };
    else if (visual) row = { kind: "visual", visual };
    else if (heading) row = { kind: "heading", text: heading[1] };
    else if (list) row = { kind: "list", marker: list[1], text: list[2] };
    else row = { kind: "prose", text };

    // Keep consecutive list items together and headings with their content.
    if (previous && (spaced || row.kind === "heading" ||
        (previous !== "heading" && previous !== row.kind) ||
        previous === "code" || previous === "visual")) rows.push(gap);
    rows.push(row);
    previous = fence ? "code" : row.kind;
    spaced = false;
  }
  return rows;
}

// Wrap visible text first, then apply styles to each row independently.
// This keeps ANSI escapes out of width calculations and scrollback boundaries.
function prose(source: string, width: number, heading = false) {
  const spans: { start: number; end: number; style: typeof bold }[] = [];
  let text = "", cursor = 0;
  const inline = /(?<![\\`])(`+)([^`]+?)\1(?!`)|(?<!\\)(\*\*|(?<!\w)__)(?=\S)(.+?)(?<!\s)\3(?!_)/g;
  for (const match of source.matchAll(inline)) {
    text += source.slice(cursor, match.index);
    const start = text.length;
    const value = match[2] ?? match[4].replace(/`([^`]+)`/g, "$1");
    text += value;
    spans.push({ start, end: text.length, style: match[1] ? accent : bold });
    cursor = match.index + match[0].length;
  }
  text += source.slice(cursor);
  const rows = /^\s|\s{2}|\s$/.test(text) ? splitLine(text, width, true) : wrap(text, width);
  if (heading) return rows.map(bold);
  if (!spans.length) return rows;

  let offset = 0, index = 0;
  return rows.map(line => {
    const start = text.indexOf(line, offset);
    offset = start + line.length;
    let result = "", pos = start;
    while (index < spans.length && spans[index].start < offset) {
      const span = spans[index];
      result += text.slice(pos, span.start);
      pos = Math.min(offset, span.end);
      result += span.style(text.slice(Math.max(start, span.start), pos));
      if (span.end > offset) break;
      index++;
    }
    return result + text.slice(pos, offset);
  });
}

export function layoutLine(row: TranscriptLine, width: number): string[] {
  switch (row.kind) {
    case "user": {
      const prefix = width >= 10 ? " You › " : width >= 4 ? "› " : "";
      const inset = width >= 10 ? 1 : 0;
      return splitLine(row.text, width - prefix.length - inset).map((text, i) =>
        userBand(pad((row.first && !i ? prefix : " ".repeat(prefix.length)) + text, width)));
    }
    case "label": return wrap(row.text, width).map(accent);
    case "heading": return row.text.startsWith("✓ Task complete") ? wrap(row.text, width).map(done) : prose(row.text, width, true);
    case "prose": return prose(row.text, width);
    case "language": {
      if (!row.text) return [];
      const edge = width >= 4 ? "╭ " : "";
      return wrap(row.text, width - edge.length).map(line => accent(edge + line));
    }
    case "list": {
      const indent = cells(row.marker);
      if (indent > width - 2) return prose(row.marker + row.text, width);
      return prose(row.text, width - indent).map((line, i) =>
        (i ? " ".repeat(indent) : accent(row.marker)) + line);
    }
    case "code": {
      const edge = width >= 4 ? "│ " : "";
      return splitLine(row.text, width - edge.length, true).map(line => accent(edge) + line);
    }
    case "visual": return renderVisual(row.visual, width);
    case "plain": return splitLine(row.text, width);
  }
}
