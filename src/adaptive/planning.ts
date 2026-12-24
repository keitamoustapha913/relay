import { lstatSync, realpathSync } from "node:fs";
import { relative } from "node:path";
import type { Goal } from "../goals/goal.ts";
import { safeFile, type Schedule } from "./schedule.ts";

type Strategy = Schedule["strategy"];
type Estimate = { seconds: number; tokens: number };
export type Estimates = Record<Strategy, Estimate>;
export type Depth = "minimal" | "short" | "full";

const estimate = {
  type: "object",
  additionalProperties: false,
  required: ["seconds", "tokens"],
  properties: { seconds: { type: "integer" }, tokens: { type: "integer" } },
};
export const estimateField = {
  estimates: {
    type: "object",
    additionalProperties: false,
    required: ["solo", "pair", "parallel"],
    properties: { solo: estimate, pair: estimate, parallel: estimate },
  },
};

export const estimateGuide = `Estimate total elapsed seconds and total input plus output tokens for each viable strategy from here, zero for infeasible options.
Include repeated context, handoff, workspace copies, integration, waiting for dependencies and checks.
Do not assume faster builders or discount their input. Prefer solo when uncertain. Give instructions that also work if Relay reduces delegation.`;

export function preference(goal: Goal): Strategy | undefined {
  const requests = [goal.objective, ...goal.autonomous!.revisions];
  for (const text of requests.reverse()) {
    if (/^(solo|pair|parallel)[.!]?$/i.test(text.trim()))
      return text
        .trim()
        .replace(/[.!?]$/, "")
        .toLowerCase() as Strategy;
    const match = text
      .trim()
      .match(
        /(?:^|[.!?\n]\s*)(?:for this execution\s+)?(?:please\s+)?(?:use|choose|switch to|run) (?:the )?(solo|pair|parallel)(?: strategy\b| mode\b| instead\b|[.!?]|$)/i,
      );
    if (match) return match[1].toLowerCase() as Strategy;
    if (/^(?:automatic|adaptive|choose automatically)[.!]?$/i.test(text.trim())) return;
  }
}

// Only a small, explicitly scoped local edit can skip the read-only planning call.
export function depthFor(goal: Goal, workspace: boolean): Depth {
  const changes = goal.autonomous!.revisions;
  const text = [goal.objective, ...changes].join(" ");
  const files = new Set(text.match(/[\w/-]+\.[a-z][\w-]*/gi) ?? []);
  if (
    text.length > 1200 ||
    files.size >= 4 ||
    goal.references.length > 1 ||
    /\b(deploy\w*|migrat\w*|production|credentials?|secrets?|passwords?|authentication|api keys?|payments?|network|database|infrastructure|security|architecture|monorepo|multiple services|across (?:the )?(?:project|repo\w*)|full plan|detailed plan|end.to.end system|e.commerce|full.stack|multiple components|schema changes?|infra|rollout|repository.wide|refactor\w*|multi[- ]phase)\b/i.test(
      text,
    )
  )
    return "full";
  if (
    workspace &&
    !changes.length &&
    !preference(goal) &&
    text.length <= 360 &&
    goal.references.length === 1 &&
    files.size === 1 &&
    /^(?:please\s+)?(?:fix|correct|adjust|change|replace|update)\b/i.test(text) &&
    !/\b(optional|may|should|choose|decide|unless|except|delete|remove|publish|push|install|send|run scripts?|external|upload|download|parallel|builder|pair|service|account|api|git|sudo|execute)\b/i.test(
      text,
    )
  ) {
    const path = goal.references[0];
    const file = relative(process.cwd(), path);
    const stat = lstatSync(path, { throwIfNoEntry: false });
    const scope = text
      .match(/\bonly\s+(?:modify|edit|change|update|touch)\s+[`"']?([\w./-]+)/i)?.[1]
      ?.replace(/\.$/, "");
    if (
      scope === file &&
      safeFile(file) &&
      stat?.isFile() &&
      stat.size <= 65536 &&
      realpathSync(path) === path &&
      /\.(?:[cm]?[jt]sx?|py|go|rs|java|css|html|md|txt|rb|php|c|cpp|h)$/i.test(file)
    )
      return "minimal";
  }
  return "short";
}

export function localPlan(goal: Goal) {
  const file = relative(process.cwd(), goal.references[0]);
  const brief =
    "Inspect " +
    file +
    ", make only the requested change, and check the new behavior and nearby cases. Stop if broader work or access is needed.";
  const schedule: Schedule = {
    strategy: "solo",
    depth: "minimal",
    reason: "One small local edit needs no handoff.",
    jobs: [{ after: [], files: [file], brief }],
  };
  return {
    understanding: "The change is limited to " + file + ". Keep unrelated behavior intact.",
    steps: [brief],
    needs: [],
    schedule,
  };
}

function valid(e?: Estimate) {
  return !!e && Number.isFinite(e.seconds) && Number.isFinite(e.tokens) && e.seconds > 0 && e.tokens > 0;
}

// A material time win with bounded token cost OR a material token win without a slowdown.
export function worthIt(base: Estimate, candidate: Estimate) {
  return (
    valid(base) &&
    valid(candidate) &&
    base.seconds >= 60 &&
    ((candidate.seconds <= base.seconds * 0.8 && candidate.tokens <= base.tokens * 1.1) ||
      (candidate.tokens <= base.tokens * 0.8 && candidate.seconds <= base.seconds))
  );
}

export function applyThreshold(plan: Schedule, estimates?: Estimates, explicit?: Strategy) {
  if (explicit) {
    plan.strategy = explicit;
    plan.reason = "Using the " + explicit + " strategy you requested.";
    return;
  }
  const proposed = plan.strategy;
  if (proposed === "solo") return;
  const pair = estimates && worthIt(estimates.solo, estimates.pair);
  const simpler = pair ? "pair" : "solo";
  const parallel =
    proposed === "parallel" &&
    estimates &&
    worthIt(estimates[simpler], estimates.parallel) &&
    worthIt(estimates.solo, estimates.parallel);
  plan.strategy = parallel ? "parallel" : simpler;
  if (plan.strategy !== proposed)
    plan.reason =
      plan.strategy === "solo"
        ? "The expected savings do not justify handing this work to a builder."
        : "One builder is worthwhile, but splitting the work is unlikely to save enough.";
}
