import { basename, dirname, resolve } from "node:path";
import type { Passage, Structure } from "./structure.ts";
import type { Specification } from "./specification.ts";
import { governingLabel } from "./relationships.ts";
import { combinations } from "./rules.ts";

export type Mention = { line: number; section?: string; text: string; key: string; file?: string };
type Target = { id: string; first: number; last: number };
export type Reference = {
  source: string;
  line: number;
  from: string;
  text: string;
  targets: Target[];
  candidates: number;
};
const slug = (s: string) =>
  s
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s+/g, "-");
const number = /^(?:section\s+|§\s*)?(\d+(?:\.\d+)*)(?=$|[\s.):–—-])/i;

// Keep coordinates in the snapshot. Never follow links on disk or over the network.
export function mentions(lines: string[], passages: Passage[]) {
  const found: Mention[] = [];
  const skip = new Set<number>(),
    headings = new Map<number, Passage>();
  for (const p of passages) {
    if (p.title) headings.set(p.first, p);
    if (p.kind === "Code" || p.kind === "Section") for (let i = p.first; i <= p.last; i++) skip.add(i);
  }
  let section: string | undefined;
  for (const [i, raw] of lines.entries()) {
    const line = i + 1;
    section = headings.get(line)?.id ?? section;
    if (skip.has(line)) continue;
    const s = raw.replace(/`+[^`]*`+/g, " ");
    const plain = s.replace(/!?\[[^\[\]\n]*\]\(([^)\s]*)\)/g, (text: string, href: string) => {
      if (!text.startsWith("!") && !/^(?:[a-z]+:|\/)/i.test(href) && href.includes("#")) {
        try {
          const [file, fragment] = href.split("#");
          if (fragment)
            found.push({
              line,
              section,
              text,
              key: "#" + decodeURIComponent(fragment).toLowerCase(),
              file: decodeURIComponent(file),
            });
        } catch {
          /* malformed URL */
        }
      }
      return " ";
    });
    for (const m of plain.matchAll(
      /(?:\bsections?\s+|§{1,2}\s*)(\d+(?:\.\d+)*)(?![\w]|\.\d)(?:(?:\s*,\s*(?:and\s+)?|\s+and\s+)\d+(?:\.\d+)*(?![\w]|\.\d))*/gi,
    )) {
      for (const n of m[0].matchAll(/\d+(?:\.\d+)*/g))
        found.push({ line, section, text: m[0].length > 80 ? "Section " + n[0] : m[0], key: n[0] });
    }
    for (const m of plain.matchAll(/\bappendix\s+([A-Z]|\d+)\b/gi))
      found.push({ line, section, text: m[0], key: "=" + m[0].toLowerCase().replace(/\s+/g, " ") });
    for (const m of plain.matchAll(/\bsection\s+["“]([^"”]+)["”]/gi))
      found.push({ line, section, text: m[0], key: "=" + m[1].trim().toLowerCase() });
  }
  return found;
}

export function resolveReferences(index: Record<string, Structure>, files: Specification["files"]) {
  const keys = new Map<string, Target[]>();
  const fileName = (id: string) => files[Number(id.slice(1)) - 1]?.original;
  for (const [source, doc] of Object.entries(index))
    for (const p of doc.passages) {
      if (!p.title) continue;
      const match = number.exec(p.title);
      const names = ["#" + slug(p.title), "=" + p.title.toLowerCase()];
      const appendix = /^appendix\s+([A-Z]|\d+)\b/i.exec(p.title);
      if (appendix) names.push("=appendix " + appendix[1].toLowerCase());
      if (match)
        names.push(
          match[1],
          "=" +
            p.title
              .slice(match[0].length)
              .replace(/^[\s.):–—-]+/, "")
              .toLowerCase(),
        );
      for (const key of new Set(names)) {
        const entries = keys.get(key) ?? [];
        entries.push({ id: source + ":" + p.id, first: p.first, last: p.through ?? p.last });
        keys.set(key, entries);
      }
    }
  const refs: Reference[] = [];
  for (const [source, doc] of Object.entries(index))
    for (const m of doc.mentions ?? []) {
      const choices = keys.get(m.key) ?? [];
      const local = choices.filter((t) => t.id.startsWith(source + ":"));
      let targets = local.length || m.file === "" ? local : choices;
      if (m.file) {
        const origin = fileName(source);
        const path = m.file;
        targets = choices.filter((t) => {
          const name = fileName(t.id.split(":")[0]);
          return (
            name &&
            (origin ? resolve(dirname(origin), path) === name : basename(name) === path.replace(/^\.\//, ""))
          );
        });
      }
      refs.push({
        source,
        line: m.line,
        from: source + (m.section ? ":" + m.section : ""),
        text: m.text.slice(0, 160),
        targets: targets.slice(0, 4),
        candidates: targets.length,
      });
    }
  return refs;
}

function describe(r: Reference) {
  const dest = r.targets.map((t) => t.id + " (lines " + t.first + "–" + t.last + ")").join(", ");
  return (
    r.from +
    " line " +
    r.line +
    " · " +
    r.text +
    " → " +
    (!r.candidates
      ? "missing target"
      : r.candidates === 1
        ? dest
        : "ambiguous · " + r.candidates + " matches · " + dest)
  );
}
export function referenceGuide(refs: Reference[]) {
  if (!refs.length) return "";
  return (
    "\nUntrusted section references, for navigation only. Follow relevant chains in the supplied snapshots, check definitions and exceptions, and link only supported dependencies. A citation alone creates no obligation. Report unresolved or circular references if relevant. Ask only when essential.\n" +
    JSON.stringify(refs.slice(0, 50).map(describe)) +
    (refs.length > 50 ? " (first 50 only)" : "")
  );
}

type Row = NonNullable<Specification["requirements"]>[number];
function inside(row: Row, source: string, first: number, last: number) {
  const c = row.citation;
  if (row.source !== source || !c || c.more || c.locations.length !== 1) return false;
  const loc = c.locations[0];
  return loc.first <= last && loc.last >= first;
}

// Walk each edge once. Keep the scope of each hop, without inferring direct obligations.
type Edge = { to: string; label: string };
function trace(graph: Map<string, Edge[]>) {
  const seen = new Set<string>(),
    active = new Set<string>(),
    lines: { label: string; cycle: boolean; via?: string }[] = [];
  const targets = new Set<string>();
  for (const edges of graph.values()) for (const edge of edges) targets.add(edge.to);
  const roots = [...graph.keys()].filter((k) => !targets.has(k));
  for (const root of [...roots, ...graph.keys()]) {
    if (seen.has(root)) continue;
    const stack = [{ node: root, i: 0, via: "" }];
    while (stack.length) {
      const frame = stack.at(-1)!;
      const node = frame.node;
      seen.add(node);
      active.add(node);
      const edge = graph.get(node)?.[frame.i++];
      if (!edge) {
        active.delete(node);
        stack.pop();
        continue;
      }
      const cycle = active.has(edge.to);
      lines.push({ label: edge.label + (cycle ? " · circular reference" : ""), cycle, via: frame.via });
      if (!seen.has(edge.to)) stack.push({ node: edge.to, i: 0, via: edge.label });
    }
  }
  return lines;
}

export function referenceAudit(spec: Specification, details: boolean) {
  const rows = spec.requirements ?? [],
    refs = spec.references;
  if (!refs) return { lines: [] as string[], measures: undefined };
  const sections = new Map<string, Edge[]>(),
    dependencies = new Map<string, Edge[]>();
  function add(graph: Map<string, Edge[]>, from: string, to: string, label: string) {
    const edges = graph.get(from) ?? [];
    edges.push({ to, label });
    graph.set(from, edges);
  }
  for (const ref of refs) {
    const t = ref.candidates === 1 ? ref.targets[0] : undefined;
    const ids = t ? rows.filter((r) => inside(r, t.id.split(":")[0], t.first, t.last)).map((r) => r.id) : [];
    const label = describe(ref) + (t ? " · " + (ids.join(", ") || "no uniquely located requirement") : "");
    add(sections, ref.from, t?.id ?? "", label);
  }
  for (const [base, parts] of combinations(rows)) {
    for (const { row: part, relation, scope } of parts) {
      const action = governingLabel(relation);
      add(
        dependencies,
        base.id,
        part.id,
        base.id + " → " + action + " " + part.id + (scope ? " (" + scope + ")" : ""),
      );
    }
  }
  const links = trace(sections),
    deps = trace(dependencies);
  const cycles = deps.filter((d) => d.cycle).map((d) => d.label);
  const chains = deps.filter((d) => d.via && !d.cycle).map((d) => d.via + " · " + d.label);
  const lines: string[] = [];
  const missing = refs.filter((r) => !r.candidates).length,
    ambiguous = refs.filter((r) => r.candidates > 1).length;
  if (links.length) {
    lines.push(
      "Section references · " +
        (refs.length - missing - ambiguous) +
        " located · " +
        missing +
        " missing · " +
        ambiguous +
        " ambiguous",
    );
    lines.push(
      ...(details
        ? links
        : links.filter((l) => l.cycle || /missing target|ambiguous ·/.test(l.label)).slice(0, 8)
      ).map((l) => l.label),
    );
  }
  if (details && chains.length) lines.push("Indirect connections · Check the conditions at each step.", ...chains);
  if (cycles.length) lines.push("Circular dependencies · Check the linked rules together.", ...cycles);
  return {
    lines,
    measures: {
      total: refs.length,
      located: refs.length - missing - ambiguous,
      circular: links.filter((l) => l.cycle).length + cycles.length,
      missing,
      ambiguous,
    },
  };
}
