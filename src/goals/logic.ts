import { sourceMismatch } from "./source-logic.ts";
import { GroupConflict, checkedGroups, type Group } from "./rules.ts";

export type Truth = true | false | "unknown";
const unknown = "unknown";
const comparisons = { gt: ">", gte: ">=", lt: "<", lte: "<=", eq: "=" } as const;
const joins = { all_of: "All required", any_of: "At least one", exactly_one_of: "Exactly one" } as const;
const durations: Record<string, number> = {
  ms: 1,
  millisecond: 1,
  milliseconds: 1,
  s: 1000,
  second: 1000,
  seconds: 1000,
  minute: 60000,
  minutes: 60000,
  hour: 3600000,
  hours: 3600000,
  day: 86400000,
  days: 86400000,
};
type Join = keyof typeof joins;
type Compare = keyof typeof comparisons;
export type Expression =
  | ["fact", string]
  | [Join, ...Expression[]]
  | ["not", Expression]
  | ["implies", Expression, Expression]
  | [Compare, string, string, string]
  | ["forall" | "exists", string, Expression]
  | ["before" | "after" | "until", string, string]
  | ["within", string, string, string, string];

export const logicGuide = `For each precisely expressible part, even in an optional feature, put its satisfaction rule in logic as a JSON array encoded in a string. Use "" when there is no precise part. Omit subjective aspects and unclear rules from logic. Preserve original text and conditions. No guessed facts. Use short descriptive field names. Syntax:
["fact","active"] is a boolean observation. Nest expressions using ["all_of",expr,expr,...], any_of, exactly_one_of, ["not",expr], ["implies",trigger,outcome] (one way only). Include exceptions in the trigger. Prohibitions require negation of the forbidden case. For decimal comparisons use ["gt","size","10","MB"] or gte,lt,lte,eq with exact digits and unit ("" for unitless). Example: ["implies",["gt","size","10","MB"],["fact","background"]].
For collections use ["forall","endpoints",["fact","authenticated"]] or exists. For strict event order use ["before","paid","shipped"] or after. Name both events using exact words on opposite sides of before or after in the quote. For a sequence with several actions, isolate the explicit pair. Preserve every other action and dependency separately. ["within","created","expired","15","minutes"] is inclusive elapsed time. ["until","locked","verified"] requires continuous truth from the start up to but excluding the event. Read each expression back in plain language against the original quote. Preserve event order, every versus at least one, negation, nested alternatives and the original direction. Never add the converse of a one-way rule. Never convert optional scope into obligations. Use only what the item's exact quotation supports.`;

const decimal = (x: unknown): x is string =>
  typeof x === "string" && x.length <= 100 && /^-?\d+(?:\.\d+)?$/.test(x);
const text = (x: unknown): x is string =>
  typeof x === "string" && !!x.trim() && x.length <= 160 && !/[\x00-\x1f]/.test(x);
const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const time = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x >= 0;

export class SourceConflict extends Error {}

// Expressions are data, never code. Bound both nesting and total work.
export function parseLogic(raw: string, quote: string, groups: Group[] = []): Expression {
  if (typeof raw !== "string" || raw.length > 8192 || !quote.trim()) throw new Error("Missing or oversized rule.");
  const root = JSON.parse(raw);
  let count = 0;
  function visit(node: unknown, depth: number): boolean {
    if (++count > 128 || depth > 16 || !Array.isArray(node) || typeof node[0] !== "string") return false;
    const [op, a, b, c, d] = node;
    const child = (n: unknown) => visit(n, depth + 1);
    if (Object.hasOwn(joins, op)) {
      if (node.length < 3 || !node.slice(1).every(child)) return false;
      const terms = node.slice(1);
      if (terms.every((e) => e[0] === "fact")) {
        const words = terms.map((e) => e[1].toLowerCase().replaceAll("_", " "));
        if (new Set(words).size !== terms.length) return false;
        const join = op === "all_of" ? "all" : op === "any_of" ? "any" : "exactly one";
        for (const g of groups)
          if (
            g.terms.length === terms.length &&
            g.terms.every((t) => t.operator === "is" && words.includes(t.value.toLowerCase())) &&
            g.join !== join
          )
            throw new SourceConflict("The rule changes how the listed choices combine.");
        checkedGroups(
          [
            {
              role: "outcome",
              quote,
              join,
              terms: words.map((value) => ({ field: "choice", operator: "is", unit: "", value })),
            },
          ],
          quote,
          "Logic",
        );
      }
      return true;
    }
    if (Object.hasOwn(comparisons, op)) {
      if (node.length !== 4 || !text(a) || !decimal(b) || typeof c !== "string" || (c && !text(c))) return false;
      const operator = comparisons[op as Compare];
      checkedGroups(
        [{ role: "outcome", quote, join: "all", terms: [{ field: a, operator, value: b, unit: c }] }],
        quote,
        "Logic",
      );
      return true;
    }
    switch (op) {
      case "fact":
        return node.length === 2 && text(a);
      case "not":
        return node.length === 2 && child(a);
      case "implies":
        return node.length === 3 && child(a) && child(b);
      case "exists":
      case "forall":
        return node.length === 3 && text(a) && child(b);
      case "before":
      case "after":
      case "until":
        return node.length === 3 && text(a) && text(b) && a !== b;
      case "within":
        return (
          node.length === 5 &&
          text(a) &&
          text(b) &&
          a !== b &&
          decimal(c) &&
          !c.startsWith("-") &&
          text(d) &&
          Object.hasOwn(durations, d) &&
          new RegExp("(?<![\\d.])" + c.replace(".", "\\.") + "\\s*" + d + "\\b").test(quote)
        );
      default:
        return false;
    }
  }
  let valid: boolean;
  try {
    valid = visit(root, 0);
  } catch (error) {
    if (!(error instanceof GroupConflict)) throw error;
    throw new SourceConflict(error.reason);
  }
  if (!valid) throw new Error("Unsupported or inconsistent rule.");
  const issue = sourceMismatch(quote, root);
  if (issue) throw new SourceConflict(issue + " Relay read this as “" + describeExpression(root) + "”.");
  return root;
}

function negate(t: Truth): Truth {
  return t === unknown ? t : !t;
}
export function combine(op: Join, values: Truth[]): Truth {
  const yes = values.filter((x) => x === true).length,
    missing = values.includes(unknown);
  if (op === "exactly_one_of") return yes > 1 ? false : missing ? unknown : yes === 1;
  if (op === "all_of") return values.includes(false) ? false : missing ? unknown : true;
  return yes ? true : missing ? unknown : false;
}
function fraction(s: string) {
  const scale = BigInt(s.split(".")[1]?.length ?? 0);
  return { n: BigInt(s.replace(".", "")), d: 10n ** scale };
}
// Compare exact elapsed times without rounding decimal durations.
export function sameDuration(a?: Expression, b?: Expression) {
  if (a?.[0] !== "within" || b?.[0] !== "within" || a[1] !== b[1] || a[2] !== b[2]) return false;
  const x = fraction(a[3]),
    y = fraction(b[3]);
  return x.n * BigInt(durations[a[4]]) * y.d === y.n * BigInt(durations[b[4]]) * x.d;
}
export function compare(op: Compare, a: string, b: string) {
  const x = fraction(a),
    y = fraction(b);
  const diff = x.n * y.d - y.n * x.d;
  return { gt: diff > 0n, gte: diff >= 0n, lt: diff < 0n, lte: diff <= 0n, eq: diff === 0n }[op];
}
export type Result = { value: Truth; label: string; children: Result[]; missing: string[]; unnecessary: string[] };
function result(value: Truth, label: string, children: Result[] = []): Result {
  const needed = children.flatMap((c) => c.missing);
  return {
    value,
    label,
    children,
    missing: value === unknown ? (children.length ? needed : [label]) : [],
    unnecessary: [...children.flatMap((c) => c.unnecessary), ...(value === unknown ? [] : needed)],
  };
}

export function evaluate(expr: Expression, facts: unknown = {}): Result {
  let budget = 4096;
  function run(e: Expression, data: unknown): Result {
    if (--budget < 0) return result(unknown, "Observation limit reached");
    const get = (k: string) => (record(data) && Object.hasOwn(data, k) ? data[k] : undefined);
    const [op, a, b, c, d] = e;
    switch (op) {
      case "fact": {
        const v = get(a);
        return result(typeof v === "boolean" ? v : unknown, a);
      }
      case "not": {
        const child = run(a, data);
        return result(negate(child.value), "Not", [child]);
      }
      case "implies": {
        const trigger = run(a, data),
          outcome = run(b, data);
        return result(
          combine("any_of", [negate(trigger.value), outcome.value]),
          "If the first holds, the second must hold",
          [trigger, outcome],
        );
      }
      case "all_of":
      case "any_of":
      case "exactly_one_of": {
        const children = (e.slice(1) as Expression[]).map((x) => run(x, data));
        return result(
          combine(
            op,
            children.map((x) => x.value),
          ),
          joins[op],
          children,
        );
      }
      case "forall":
      case "exists": {
        const list = get(a),
          label = (op === "forall" ? "Every member of " : "At least one member of ") + a;
        if (!record(list) || !Array.isArray(list.items)) return result(unknown, label);
        const children: Result[] = [];
        for (const item of list.items) {
          if (budget <= 0) break;
          const n = children.length + 1,
            part = run(b, item);
          part.label = a + " #" + n + " · " + part.label;
          part.unnecessary = part.unnecessary.map((s) => a + " #" + n + " · " + s);
          part.missing = part.missing.map((s) => a + " #" + n + " · " + s);
          children.push(part);
        }
        if (list.complete !== true || children.length !== list.items.length)
          children.push(result(unknown, a + " · remaining members unchecked"));
        return result(
          combine(
            op === "forall" ? "all_of" : "any_of",
            children.map((x) => x.value),
          ),
          label,
          children,
        );
      }
      case "gt":
      case "gte":
      case "lt":
      case "lte":
      case "eq": {
        const q = get(a);
        const label = [a, comparisons[op], b, c].filter(Boolean).join(" ");
        if (!record(q) || !decimal(q.value) || typeof q.unit !== "string") return result(unknown, label);
        if (q.unit !== c) return result(unknown, label + " (different unit)");
        return result(compare(op, q.value, b), label + " · observed " + q.value + " " + c);
      }
      case "before":
      case "after":
      case "within": {
        // A rule can check both the occurrence and the order of the same event.
        const eventTime = (key: string) => {
          const value = get(key);
          const timestamps = get("timestamps");
          return value === true && record(timestamps) && Object.hasOwn(timestamps, key)
            ? timestamps[key] : value;
        };
        const start = eventTime(a),
          end = eventTime(b);
        if (op === "within") {
          const limit = fraction(c);
          return result(
            time(start) && time(end)
              ? end >= start && BigInt(end - start) * limit.d <= limit.n * BigInt(durations[d])
              : unknown,
            b + " within " + c + " " + d + " of " + a,
          );
        }
        return result(
          time(start) && time(end) ? (op === "before" ? start < end : start > end) : unknown,
          a + " " + op + " " + b,
        );
      }
      case "until": {
        const interval = get(a),
          end = get(b);
        const label = a + " until " + b;
        if (!time(end) || !record(interval)) return result(unknown, label);
        if (time(interval.failedAt) && interval.failedAt < end) return result(false, label);
        if (interval.failedAt != null && !time(interval.failedAt)) return result(unknown, label);
        return result(time(interval.heldThrough) && interval.heldThrough >= end ? true : unknown, label);
      }
    }
  }
  return run(expr, facts);
}

// Keep field names intact so a fresh builder can supply the same observations.
export function describeExpression(e: Expression): string {
  const [op, a, b, c, d] = e;
  switch (op) {
    case "fact":
      return a;
    case "all_of":
    case "any_of":
    case "exactly_one_of":
      return joins[op] + " (" + (e.slice(1) as Expression[]).map(describeExpression).join(", ") + ")";
    case "not":
      return "Not (" + describeExpression(a) + ")";
    case "implies":
      return "If " + describeExpression(a) + ", then " + describeExpression(b);
    case "forall":
    case "exists":
      return (
        (op === "forall" ? "Every member of " : "At least one member of ") +
        a +
        " must satisfy (" +
        describeExpression(b) +
        ")"
      );
    case "before":
    case "after":
    case "until":
      return a + " " + op + " " + b;
    case "within":
      return b + " within " + c + " " + d + " of " + a;
    default:
      return [a, comparisons[op], b, c].filter(Boolean).join(" ");
  }
}
