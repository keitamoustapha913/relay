import type { Goal } from "./goal.ts";

// Only errors in the generated review can be repaired by asking for it again.
export class ReviewValidationError extends Error {
  readonly problem: string;
  constructor(problem: string) {
    super(problem + " Use /goal resume to retry.");
    this.problem = problem;
  }
}

// Keep reason codes only. Proposals may include private source material.
export function reviewEvent(goal: Goal, event: string) {
  if (goal.reviewDiagnostics) goal.reviewDiagnostics = [...goal.reviewDiagnostics, event].slice(-24);
}

// Preserve literal quotes in the source. Never fuzzy-match or rewrite the inside.
export function sourceExcerpt(quote: string, ...sources: string[]) {
  if (typeof quote !== "string" || sources.some(text => text.includes(quote))) return quote;
  const inner = quote.slice(1, -1);
  if (inner.trim() && ['""', "''", "“”", "‘’"].includes(quote[0]+quote.at(-1)) &&
      sources.some(text => text.includes(inner))) return inner;
  return quote;
}

export function parseReview(response: string) {
  try {
    const value = JSON.parse(response);
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  throw new ReviewValidationError("Return a complete JSON review object.");
}
