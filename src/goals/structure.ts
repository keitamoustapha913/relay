import { mentions, type Mention } from "./references.ts";
import MarkdownIt from "markdown-it";

const parser = new MarkdownIt();
const types = {
  heading_open: "Section",
  paragraph_open: "Paragraph",
  blockquote_open: "Quote",
  bullet_list_open: "List",
  ordered_list_open: "List",
  list_item_open: "Item",
  table_open: "Table",
  tr_open: "Row",
  fence: "Code",
  code_block: "Code",
  hr: "Divider",
} as const;
type Kind = (typeof types)[keyof typeof types] | "Text" | "Reference";
const letters: Record<Kind, string> = {
  Section: "S",
  Paragraph: "P",
  Quote: "Q",
  List: "L",
  Item: "I",
  Table: "T",
  Row: "R",
  Code: "C",
  Divider: "D",
  Text: "B",
  Reference: "A",
};
export type Passage = {
  id: string;
  kind: Kind;
  first: number;
  last: number;
  parent?: string;
  title?: string;
  through?: number;
};
export type Structure = { mentions?: Mention[]; lines: number; passages: Passage[]; limit?: string };
export type Location = {
  first: number;
  last: number;
  start: number;
  end: number;
  passages: string[];
  section: string;
};
export type Citation = { locations: Location[]; more?: boolean };
const clean = (text: string) =>
  text
    .replace(/[\x00-\x1f\x7f-\x9f]/g, " ")
    .trim()
    .slice(0, 120);
const normalize = (text: string) => text.replace(/\r\n?/g, "\n");

// Line numbers are one-based, inclusive, and refer to the unmodified snapshot.
// Container ranges overlap their children. Unparsed nonblank lines still get IDs.
export function structure(raw: string, markdown = true): Structure {
  const text = normalize(raw);
  let count = text.endsWith("\n") || !text ? 0 : 1;
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") count++;
  const passages: Passage[] = [];
  if (!markdown || text.length > 2_000_000 || count > 25000)
    return {
      lines: count,
      passages,
      limit: markdown ? "Large document · line locations only" : "Line locations only",
    };
  const lines = text.split("\n");
  const totals = new Map<Kind, number>();
  const headings: { level: number; id: string; block: Passage }[] = [];
  function closeSections(level: number, end: number) {
    while (headings.length && headings.at(-1)!.level >= level) headings.pop()!.block.through = end;
  }
  const containers: { level: number; id: string; kind: Kind }[] = [];
  function add(kind: Kind, first: number, last: number, title?: string) {
    const n = (totals.get(kind) ?? 0) + 1;
    totals.set(kind, n);
    const id = letters[kind] + String(n).padStart(3, "0");
    const parent = containers.at(-1)?.id ?? headings.at(-1)?.id;
    passages.push({ kind, id, first, last, parent, title });
    return id;
  }
  // Some Markdown exports escape numbered markers. Interpret only the marker
  // in the parser input. Quotes and coordinates always come from the original.
  const input = text.replace(/^\uFEFF/, "").replace(/^( {0,3}\d{1,9})\\\.(?=[ \t])/gm, "$1.");
  const tokens = parser.parse(input, {});
  let covered = 0;
  function gaps(end: number) {
    for (let i = covered; i < end; i++)
      if (lines[i].trim()) add(/^\s*\[.+?\]:/.test(lines[i]) ? "Reference" : "Text", i + 1, i + 1);
  }
  for (const [i, t] of tokens.entries()) {
    while (containers.length && containers.at(-1)!.level >= t.level) containers.pop();
    if (!t.map || !Object.hasOwn(types, t.type)) continue;
    const kind = types[t.type as keyof typeof types];
    const [begin, finish] = t.map;
    let last = finish;
    while (last > begin + 1 && !lines[last - 1]?.trim()) last--;
    gaps(begin);
    covered = Math.max(covered, last);
    if (kind === "Section" && !containers.length) {
      const level = Number(t.tag.slice(1));
      closeSections(level, begin);
      const inline = tokens[i + 1];
      const title = clean(inline?.children?.map((c) => c.content).join("") || inline?.content || lines[begin]);
      const id = add(kind, begin + 1, last, title);
      headings.push({ level, id, block: passages.at(-1)! });
      continue;
    }
    const parent = containers.at(-1);
    if (
      kind === "Paragraph" &&
      parent?.kind === "Item" &&
      passages.at(-1)?.id === parent.id &&
      passages.at(-1)?.last === last
    )
      continue;
    const id = add(kind, begin + 1, last);
    if (t.nesting === 1) containers.push({ level: t.level, id, kind });
  }
  gaps(count);
  closeSections(0, count);
  const refs = mentions(lines, passages);
  return { lines: count, passages, ...(refs.length ? { mentions: refs } : {}) };
}

export function lineRange(first: number, last: number) {
  return first === last ? "line " + first : "lines " + first + "–" + last;
}

export function locator(raw: string, index: Structure) {
  const text = normalize(raw);
  // Sparse line starts keep memory bounded even for very large, newline-heavy inputs.
  const starts = [0];
  const stride = index.lines > 100000 ? 1024 : 1;
  let n = 0;
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1))
    if (++n % stride === 0) starts.push(i + 1);
  function line(offset: number) {
    let low = 0,
      high = starts.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (starts[mid] <= offset) low = mid + 1;
      else high = mid;
    }
    let number = (low - 1) * stride + 1;
    let pos = starts[low - 1];
    if (stride > 1)
      for (let i = pos; i < offset; i++)
        if (text[i] === "\n") {
          number++;
          pos = i + 1;
        }
    // Count Unicode characters instead of JavaScript's UTF-16 code units.
    let column = 1;
    for (let i = pos; i < offset; i++) {
      if (text.codePointAt(i)! > 0xffff) i++;
      column++;
    }
    return { number, column };
  }
  const byID = new Map(index.passages.map((p) => [p.id, p]));
  return (
    rawQuote: string,
    hint?: number,
    onMatch?: (text: string, quote: string, offset: number) => void,
  ): Citation | undefined => {
    const quote = normalize(rawQuote);
    if (!quote.trim()) return;
    const locations: Location[] = [];
    let from = 0;
    if (hint !== undefined) {
      if (!Number.isSafeInteger(hint) || hint < 1 || hint > index.lines) return;
      from = starts[Math.floor((hint - 1) / stride)];
      for (let i = (hint - 1) % stride; i > 0; i--) from = text.indexOf("\n", from) + 1;
    }
    for (let at = text.indexOf(quote, from); at >= 0; at = text.indexOf(quote, at + 1)) {
      const start = line(at),
        end = line(at + quote.length - 1);
      const first = start.number,
        last = end.number;
      if (hint && first !== hint) break;
      if (locations.length === 3) return { locations, more: true };
      if (!locations.length) onMatch?.(text, quote, at);
      const blocks = index.passages.filter((p) => p.first <= last && p.last >= first);
      const parents = new Set(blocks.map((p) => p.parent));
      const leaves = blocks.filter((p) => !parents.has(p.id));
      const titles: string[] = [];
      for (let p: Passage | undefined = leaves[0]; p; p = p.parent ? byID.get(p.parent) : undefined)
        if (p.title) titles.unshift(p.title);
      locations.push({
        first,
        last,
        start: start.column,
        end: end.column,
        passages: leaves.map((p) => p.id),
        section: titles.join(" › "),
      });
    }
    if (locations.length) return { locations };
  };
}

export function describeCitation(source: string, c: Citation) {
  const places = c.locations.map((p) =>
    [
      p.section,
      p.passages.map((id) => source + ":" + id).join(", "),
      lineRange(p.first, p.last) + (p.first === p.last ? " · columns " + p.start + "–" + p.end : ""),
    ]
      .filter(Boolean)
      .join(" · "),
  );
  return places.length === 1
    ? places[0]
    : "Repeated wording · possible locations\n    " +
        places.join("\n    ") +
        (c.more ? "\n    … more matches" : "");
}

export function outline(name: string, index: Structure, detail = false) {
  if (index.limit) return name + " · " + index.limit + (index.lines ? " · " + index.lines + " lines" : "");
  const totals = new Map<Kind, number>();
  for (const p of index.passages) totals.set(p.kind, (totals.get(p.kind) ?? 0) + 1);
  const rows = [name + " · " + index.lines + " lines · " + [...totals].map(([k, n]) => k + " × " + n).join(" · ")];
  for (const p of index.passages) {
    if (!detail && p.kind !== "Section") continue;
    rows.push(
      "  " +
        p.id +
        "  " +
        (p.title || p.kind) +
        " · " +
        lineRange(p.first, p.through ?? p.last) +
        (p.parent ? " · in " + p.parent : ""),
    );
  }
  return rows.join("\n");
}

// Short non-Markdown attachments can be examined line by line. Keep the
// original coordinates and require explicit classification of each nonblank
// line unless fully cited. Never infer a review from a file being present.
export function textStructure(data: Buffer): Structure {
  const raw=data.toString("utf8");
  const base=structure(raw,false);
  if (process.env.RELAY_TEXT_PASSAGES!=="1" || data.length>4096 ||
      base.lines>64 || !raw.trim() || !data.equals(Buffer.from(raw)) ||
      /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(raw)) return base;
  const passages:Passage[]=[];
  for(const [index,line] of normalize(raw).split("\n").entries()){
    if(!line.trim())continue;
    passages.push({kind:"Text",id:"B"+String(passages.length+1).padStart(3,"0"),first:index+1,last:index+1});
  }
  return {lines:base.lines,passages};
}
