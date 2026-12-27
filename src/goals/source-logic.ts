import type { Expression } from "./logic.ts";

// Compare against the quoted source, never the planner's paraphrase. Only
// infer directions when the words identify the relevant roles unambiguously.
const words = (s: string) =>
  s
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\badministrative\b/g, "admin")
    .replace(/\binactive\b/g, "not active")
    .replace(/\bdisabled\b/g, "not enabled")
    .replace(/\s+/g, " ")
    .trim();
const tokens = (s: string) => words(s).match(/[\p{L}\p{N}]+/gu) ?? [];
const singular = (s: string) => s.replace(/([^s])s$/, "$1");
function mentions(text: string, name: string) {
  const wanted = tokens(name).map(singular),
    actual = tokens(text).map(singular);
  return wanted.length > 0 && actual.some((_, i) => wanted.every((w, j) => actual[i + j] === w));
}

function orderIssue(source: string, op: "before" | "after", a: string, b: string) {
  const match = /\b(before|after)\b/.exec(source);
  if (!match || /\b(not|never|no later|no earlier)\b/.test(source)) return;
  let left = source.slice(0, match.index),
    right = source.slice(match.index + match[0].length);
  if (!left && right.includes(",")) [right, left] = right.split(",", 2);
  const forward = mentions(left, a) && mentions(right, b);
  const reverse = mentions(left, b) && mentions(right, a);
  if (forward !== reverse && forward !== (match[0] === op)) return "The event order is reversed.";
  if (!forward && !reverse && !/\b(before|after)\b/.test(right))
    return "Match both event names to the original wording to confirm the order.";
}

const twoWay = /\b(?:if and only if|iff|vice versa|both directions|equivalent)\b/;
function clauses(source: string) {
  if (twoWay.test(source)) return;
  const first = /^(?:if|when|whenever) (.+?)(?:,\s*(?:then )?| then )(.+)$/.exec(source);
  if (first) return [first[1], first[2]];
  const unless = /^unless (.+?), (.+)$/.exec(source);
  if (unless) return ["not " + unless[1], unless[2]];
  const except = /^(.+?) unless (.+)$/.exec(source);
  if (except) return ["not " + except[2], except[1]];
  const simple = /^(?:if|when|whenever) (.+?) ((?:require|must|shall|allow|deny|block|send|log)\b.+)$/.exec(
    source,
  );
  if (simple) return [simple[1], simple[2]];
  const only = /^(.+?) only if (.+)$/.exec(source);
  if (only) return [only[1], only[2]];
  const last = /^(.+?) (?:if|when|whenever) (.+)$/.exec(source);
  if (last) return [last[2], last[1]];
  const modal = /^(.+?) (?:must|shall|requires?|needs?|implies) (.+)$/.exec(source);
  if (modal) return [modal[1], modal[2]];
}

function anchored(e: Expression, text: string): boolean {
  switch (e[0]) {
    case "not":
      return anchored(e[1], text);
    case "fact":
      return mentions(text, e[1]);
    case "gt":
    case "gte":
    case "lt":
    case "lte":
    case "eq":
      return mentions(text, e[2] + " " + e[3]) || text.includes(e[2] + e[3].toLowerCase());
    default:
      return false;
  }
}

// Bind "no" to its direct object, never to an unrelated fact in the
// sentence. A ban on members also rules out "some members comply".
function bannedObject(text: string) {
  const match = /^(?:(?:[a-z]+ ){0,4}(?:must|shall) )?(?:use|allow|include|permit|accept|send|store|save|log|write|export|display|show|return|disclose|publish|contain) no ([a-z]+(?: [a-z]+){0,4})[.!]?$/.exec(text);
  if (!match || /\b(?:and|or|but|unless|except|if|when|later|earlier|more|less|longer|fewer|than|before|after|not|never|no)\b/.test(match[1])) return;
  return match[1];
}

function oppositeFact(text: string, name: string, negative: boolean): boolean {
  // Normalize negative labels in the expression independently of the source.
  const label = words(name);
  if (label.startsWith("not ")) return oppositeFact(text, label.slice(4), !negative);
  if (!mentions(text, name)) return false;
  const object = bannedObject(text);
  if (object && mentions(object, name)) return !negative;
  const predicate = text.split(/\b(?:must|shall|requires?|needs?|cannot)\b/);
  if (predicate.length === 2 && mentions(predicate[0], name) && !mentions(predicate[1], name)) return false;
  const prohibited = /\b(?:not|never|without|forbidden|prohibited|omit|exclude|mustn't|cannot)\b/.test(text);
  // A negation in a separate clause might govern a different fact.
  if (prohibited && /\b(?:and|or|except|unless|but)\b/.test(text)) return false;
  return prohibited !== negative;
}

export function sourceMismatch(quote: string, expr: Expression): string | undefined {
  const source = words(quote);
  function visit(e: Expression, text: string, negative = false): string | undefined {
    const [op, a, b] = e;
    switch (op) {
      case "not":
        return visit(a, text, !negative);
      case "before":
      case "after":
        if (negative && !/\b(?:not|never)\b/.test(text)) return "A required event order was negated.";
        return orderIssue(text, op, a, b);
      case "forall":
      case "exists": {
        const object = bannedObject(text);
        if (object && tokens(a).some(t => singular(t) === singular(object.split(" ").at(-1)!)) &&
            (op === "exists") !== negative)
          return "Check the prohibition against every member.";
        const quantifier = /\b(every|each|all|at least one|some)\s+([^,.;]+)/.exec(text);
        if (quantifier && mentions(quantifier[2], a)) {
          const universal = ["all", "each", "every"].includes(quantifier[1]);
          if (universal !== ((op === "forall") !== negative))
            return "Check whether the rule covers every member or at least one.";
          return visit(b, clauses(text)?.[1] ?? text, negative);
        }
        return visit(b, text, negative);
      }
      case "implies": {
        if (negative) return "The entire condition and its result were negated.";
        const parts = clauses(text);
        if (!parts) {
          // An imperative can contain a threshold without an explicit "if".
          if (!twoWay.test(text) && /\b(?:over|above|below|exceeding|under) \d/.test(text))
            return visit(a, text) ?? visit(b, text);
          return;
        }
        const [condition, result] = parts;
        if ((anchored(a, result) && !anchored(a, condition)) || (anchored(b, condition) && !anchored(b, result)))
          return "The condition and its required result appear to be reversed.";
        return visit(a, condition) ?? visit(b, result);
      }
      case "fact":
        if (oppositeFact(text, a, negative)) return "Check whether “" + a + "” is required or negated.";
        return;
      case "all_of":
      case "any_of":
      case "exactly_one_of": {
        const children = e.slice(1) as Expression[];
        if (
          children.length === 2 &&
          children.every((child) => anchored(child, text)) &&
          !/\b(?:not|unless|except)\b/.test(text)
        ) {
          const and = /\band\b/.test(text),
            or = /\bor\b/.test(text);
          if (and !== or && ((op === "any_of" && and) || (op === "all_of" && or)))
            return "Check whether both conditions are needed or either one is enough.";
        }
        if (op === "all_of" && !twoWay.test(text)) {
          const directions = new Set<string>();
          for (const child of children)
            if (child[0] === "implies") {
              const [, from, to] = child;
              if (directions.has(JSON.stringify([to, from])))
                return "A one-way condition was made mandatory in both directions.";
              directions.add(JSON.stringify([from, to]));
            }
        }
        for (const child of children) {
          const issue = visit(child, text, negative);
          if (issue) return issue;
        }
        return;
      }
      case "gt":
      case "gte":
      case "lt":
      case "lte":
      case "eq":
        if (negative && !/\b(?:not|never|unless|except|no)\b/.test(text)) return "A comparison was negated.";
    }
  }
  return visit(expr, source);
}
