import { ReviewValidationError } from "./review-error.ts";
import { lineRange, type Passage, type Structure, type Location } from "./structure.ts";
import type { Specification } from "./specification.ts";

export const classifications = [
  "requirement",
  "definition",
  "example",
  "background",
  "heading",
  "superseded",
  "outside scope",
  "unclear",
] as const;
export type Classification = { ids: string[]; kind: (typeof classifications)[number]; reason: string };
type Unit = { id: string; block: Passage; lines: number[] };

// A heading owns only its title. Nested paragraphs take precedence over their
// containers. Keep any introductory text belonging to an outer list item.
function units(source: string, doc: Structure) {
  const owner = new Map<number, Passage>();
  for (const p of doc.passages) {
    if (["Divider", "Quote", "List", "Table"].includes(p.kind)) continue;
    for (let line = p.first; line <= p.last; line++) owner.set(line, p);
  }
  const entries = new Map<string, Unit>();
  for (const [line, p] of owner) {
    const id = source + ":" + p.id;
    const unit = entries.get(id) ?? { id, block: p, lines: [] as number[] };
    unit.lines.push(line);
    entries.set(id, unit);
  }
  return [...entries.values()];
}

// Keep the full set or leave the schema open for large outlines. Never truncate valid IDs.
export function passageIds(index: Record<string, Structure>) {
  const ids: string[] = [];
  for (const [source, doc] of Object.entries(index)) {
    for (const unit of units(source, doc)) {
      if (ids.length === 180) return [];
      ids.push(unit.id);
    }
  }
  return ids;
}

export function passageGuide(index: Record<string, Structure>, inline = false) {
  const list: string[] = [];
  for (const [source, doc] of Object.entries(index)) {
    for (const unit of units(source, doc)) {
      if (list.length === 180) break;
      const p = unit.block;
      list.push(unit.id + " " + p.first + (p.last === p.first ? "" : "-" + p.last));
    }
    if (list.length === 180) break;
  }
  return `\nIn review.passages account for the original text, including revisions. ${inline ? "Read source P above." : "Read the actual saved sources."} Passage IDs and line numbers (up to 180 shown, see saved outline for more): ${list.join(", ")}.
Check every passage you can, including each table row and list item. S is a heading only, P paragraph, I item, R row.${list.some(id => /:B\d+ /.test(id)) ? " B is a source line. Classify source lines by their role in the request, including definitions and background." : ""} Never count a whole section by reading its title. Restore any overlooked obligations in requirements before planning. A passage fully quoted by uniquely located requirements may be omitted from passages. For other passages provide ids (exact IDs, grouped only for identical roles), kind and a short reason explaining what the passage contributes. For requirement passages quote each relevant rule in requirements and explain any remaining text here. Use heading only for labels, background for nonbinding context or table headers, superseded only for a later revision, unclear for uncertain meaning. Only label text you actually examined. Omit unread passages, and report important limitations or questions. Never infer that every obligation was found.`;
}

type Hit = { id: string; kind: string; loc: Location };
function fullyQuoted(text: string, n: number, hits: Hit[], kind: Passage["kind"]) {
  // Ignore list markers when checking the first quoted words, but never skip
  // an unquoted cell or an unquoted sentence.
  const marker = kind === "Item" ? text.match(/^\s*(?:[-*+]|\d+\\?[.)])\s+/)?.[0] : "";
  let end = marker?.length ?? 0;
  const chars = Array.from(text);
  // Only ignore prose separators outside the quoted spans. Never change a
  // citation, a code/table cell, or text explicitly requested as a literal.
  const prose = (kind === "Paragraph" || kind === "Item") &&
    !/[`]|\b(?:exact(?:ly)?|literal(?:ly)?|verbatim|punctuation|delimiter|separator)\b/i.test(text) &&
    !/^\s*(?:run|execute|echo|printf|output|print|return|reply|say|write)\b/i.test(text);
  for (const { loc } of hits) {
    const start = loc.first === n ? loc.start - 1 : 0;
    if (start > end) {
      const gap = chars.slice(end, start).join("");
      if (gap.trim() && !(prose && end > 0 && /^,\s+$/.test(gap) &&
          /[\p{L}\p{N}]/u.test(chars[end-1]) && /\p{L}/u.test(chars[start]))) return false;
    }
    end = Math.max(end, loc.last === n ? loc.end : chars.length);
  }
  const tail = chars.slice(end).join("").trimEnd();
  return !tail || (prose && end > 0 && tail === "." && /[\p{L}\p{N}]/u.test(chars[end-1]));
}

export function auditPassages(
  spec: Specification,
  index: Record<string, Structure>,
  text: (id: string) => string,
  notes: Classification[],
) {
  if (!Array.isArray(notes)) throw new ReviewValidationError("Missing passage classifications.");
  const labels = new Map<string, Classification>();
  for (const note of notes) {
    if (
      !classifications.includes(note?.kind) ||
      !Array.isArray(note.ids) ||
      !note.ids.length ||
      typeof note.reason !== "string" ||
      !note.reason.trim()
    )
      throw new ReviewValidationError("Incomplete passage classification.");
    for (const id of note.ids) {
      if (typeof id !== "string" || labels.has(id))
        throw new ReviewValidationError("Invalid or repeated passage ID.");
      labels.set(id, note);
    }
  }
  const blocking = new Map<string, string>();
  const classified = new Set<string>();
  let examined = 0;
  const gaps: string[] = [],
    checked: string[] = [],
    limits: string[] = [];
  spec.files.forEach((f, i) => {
    const source = "F" + (i + 1);
    if (!index[source]) limits.push(source + " · " + (f.copy ? "No text outline" : "Path only"));
  });
  for (const [source, doc] of Object.entries(index)) {
    if (doc.limit) {
      limits.push(source + " · " + doc.limit);
      continue;
    }
    const lines = text(source).split(/\r\n?|\n/);
    const hits = new Map<number, Hit[]>();
    for (const r of spec.requirements ?? []) {
      const c = r.citation;
      if (r.source !== source || !c || c.more || c.locations.length !== 1) continue;
      const loc = c.locations[0];
      for (let n = loc.first; n <= loc.last; n++) {
        const a = hits.get(n) ?? [];
        a.push({ id: r.id, kind: r.meaning?.kind ?? "quoted", loc });
        hits.set(n, a);
      }
    }
    for (const a of hits.values()) a.sort((x, y) => x.loc.first - y.loc.first || x.loc.start - y.loc.start);
    for (const { id, block, lines: owned } of units(source, doc)) {
      const note = labels.get(id);
      labels.delete(id);
      const linked = new Map<string, string>();
      for (const n of owned) for (const h of hits.get(n) ?? []) linked.set(h.id, h.kind);
      if (note || linked.size) examined++;
      const full =
        linked.size > 0 && owned.every((n) => fullyQuoted(lines[n - 1] ?? "", n, hits.get(n) ?? [], block.kind));
      const place =
        id +
        " · " +
        block.kind +
        " · " +
        lineRange(owned[0], owned.at(-1)!) +
        (block.parent ? " · in " + source + ":" + block.parent : "");
      const citations = [...linked].map(([key, kind]) => key + " " + kind).join(", ");
      const label = note ? note.kind + " · " + note.reason : "";
      let issue = "";
      if (note?.kind === "unclear") issue = "Unclear";
      else if (note?.kind === "requirement" && !linked.size) issue = "Missing requirement link";
      else if (note?.kind === "heading" && block.kind !== "Section") issue = "Check heading label";
      else if (
        note &&
        ["example", "background", "heading", "superseded", "outside scope"].includes(note.kind) &&
        [...linked.values()].some((k) => ["required", "prohibited", "constraint"].includes(k))
      )
        issue = "Check conflicting labels";
      else if (!note && !full) issue = linked.size ? "Partly quoted" : "No review recorded";
      if (issue === "Missing requirement link" || issue === "Check conflicting labels")
        blocking.set(id, id + " · " + issue);
      if (!issue) classified.add(id);
      const line = [place, issue, label, citations, linked.size && !full && note ? "Partial quote" : ""]
        .filter(Boolean)
        .join(" · ");
      (issue ? gaps : checked).push(line);
    }
  }
  if (labels.size)
    throw new ReviewValidationError("Unknown passage ID " + labels.keys().next().value + ".");
  const summary =
    "Passages · " +
    checked.length +
    " classified · " +
    gaps.length +
    " need review · " +
    limits.length +
    (limits.length === 1 ? " source without passage tracking" : " sources without passage tracking");
  return { summary, gaps, checked, limits, examined, blocking, classified };
}

export function passageReport(a: ReturnType<typeof auditPassages>, source?: string) {
  const all = [...a.gaps, ...a.checked].filter((s) => !source || s.startsWith(source + ":"));
  return [
    a.summary,
    ...a.limits,
    ...all.slice(0, source ? all.length : 60),
    ...(!source && all.length > 60
      ? ["Showing 60 passages. Append a source ID to /goal review for its complete list."]
      : []),
    "Classification records what was checked. It cannot prove every requirement was found.",
  ];
}
