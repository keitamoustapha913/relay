// JSON.parse alone discards duplicate keys and rounds numbers. Refuse ambiguous
// inputs so an apparent equality can't hide a different original value.
export function jsonValue(text: string): unknown {
  if (text.length > 262144) throw Error("Data exceeds the local review limit");
  const frames: Set<string>[] = [];
  for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}[\]]/g)) {
    const token = match[0];
    if (token === "{" || token === "[") {
      if (frames.length >= 64) throw Error("Deep nesting");
      frames.push(new Set());
    } else if (token === "}" || token === "]") frames.pop();
    else if (token.endsWith(":")) {
      const name = JSON.parse(token.slice(0, -1));
      const names = frames.at(-1);
      if (!names || names.has(name)) throw Error("Duplicate key");
      names.add(name);
    }
  }
  return JSON.parse(text, (_key: string, v: unknown, context?: { source?: string }) => {
    if (
      typeof v === "number" &&
      (!Number.isFinite(v) ||
        Math.abs(v) > Number.MAX_SAFE_INTEGER ||
        String(v) !== context?.source?.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, ""))
    )
      throw Error("Unsupported precision");
    return v;
  });
}

// Preserve quoted commas, embedded newlines, doubled quotes and significant spaces.
export function csvRows(text: string) {
  const rows: string[][] = [];
  let row: string[] = [],
    value = "",
    quoted = false,
    closed = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') value += c;
      else if (text[i + 1] === '"') {
        value += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (c === "," || c === "\n" || c === "\r") {
      row.push(value);
      value = "";
      closed = false;
      if (c !== ",") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        rows.push(row);
        row = [];
      }
    } else if (closed) throw Error("Unexpected text after quote");
    else if (c === '"' && !value) quoted = true;
    else if (c === '"') throw Error("Unexpected quote");
    else value += c;
  }
  if (quoted) throw Error("Unclosed quote");
  if (row.length || value || closed) rows.push([...row, value]);
  const header = rows.shift();
  if (
    !header?.length ||
    header.some((h) => !h.trim()) ||
    new Set(header).size !== header.length ||
    rows.some((r) => r.length !== header.length)
  )
    throw Error("Ambiguous table");
  return { header, records: rows.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]]))) };
}

export type Scalar = string | number | boolean | null;
export type Predicate =
  | { op: "equals" | "minimum" | "maximum"; value: Scalar }
  | { op: "type" | "same"; value: string }
  | { op: "present" | "absent" | "unique" | "ascending" | "descending" }
  | { op: "count"; value: number }
  | { op: "members"; value: Scalar[] };
export type DataCheck = { field: string; each: boolean; test: Predicate };
export function getField(obj: unknown, path: string) {
  if (!path) return obj;
  let v = obj;
  const parts = path.split(".");
  for (const [index, name] of parts.entries()) {
    if (index < parts.length - 1 && v && typeof v === "object" && Object.hasOwn(v, parts.slice(index).join(".")))
      throw Error("Ambiguous field path");
    if (!v || typeof v !== "object" || !Object.hasOwn(v, name) || (Array.isArray(v) && !/^\d+$/.test(name)))
      return undefined;
    v = (v as Record<string, unknown>)[name];
  }
  return v;
}
const scalar = (v: unknown): v is Scalar => v === null || ["string", "boolean", "number"].includes(typeof v);
function matches(v: unknown, p: Predicate) {
  switch (p.op) {
    case "equals":
      return v === p.value;
    case "minimum":
      return typeof v === "number" && typeof p.value === "number" && v >= p.value;
    case "maximum":
      return typeof v === "number" && typeof p.value === "number" && v <= p.value;
    case "present":
      return v !== undefined;
    case "absent":
      return v === undefined;
    case "type":
      return (v === null ? "null" : Array.isArray(v) ? "array" : typeof v) === p.value;
    case "count":
      return Array.isArray(v) && v.length === p.value;
    default:
      return false;
  }
}
export function checkData(data: unknown, { field, each, test }: DataCheck): boolean | undefined {
  if (test.op === "same") {
    const rows = each ? data : [data];
    if (!Array.isArray(rows) || !rows.length) return;
    return rows.every((row) => {
      const v = getField(row, field);
      return scalar(v) && v === getField(row, test.value);
    });
  }
  if (!each) {
    if (field && (!data || typeof data !== "object" || Array.isArray(data))) return;
    if (field.includes(".") && typeof data === "object" && data && Object.hasOwn(data, field)) return;
    return matches(getField(data, field), test);
  }
  if (!Array.isArray(data)) return false;
  if (!data.length) return undefined;
  if (data.some((r) => !r || typeof r !== "object" || Array.isArray(r))) return false;
  const values = data.map((r) => getField(r, field));
  if (test.op === "unique")
    return values.every((v) => scalar(v) && v !== null && v !== "") && new Set(values).size === values.length;
  if (test.op === "members") {
    const actual = new Set(values);
    return (
      actual.size === values.length &&
      values.length === test.value.length &&
      test.value.every((v) => actual.has(v))
    );
  }
  if (test.op === "ascending" || test.op === "descending") {
    if (!values.every((v) => typeof v === typeof values[0] && (typeof v === "number" || typeof v === "string")))
      return false;
    const items = values as (string | number)[];
    return items.every((v, i) => !i || (test.op === "ascending" ? items[i - 1] <= v : items[i - 1] >= v));
  }
  return values.every((v) => matches(v, test));
}
