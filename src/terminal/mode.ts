import type { Goal } from "../goals/goal.ts";
import type { Work } from "../runtime/checkpoint.ts";
import { describe } from "../pair/pair.ts";
import { accent, bold, cells, clip, done, pad, type Status } from "./ui.ts";

export type Mode = {
  label: string;
  next: string;
  detail: string;
  command?: string;
  goal?: Goal;
  running?: boolean;
  review?: boolean;
  resumeOnContinue?: boolean;
};

function workflow(goal: Goal) {
  if (goal.adaptive) return "Adaptive";
  if (goal.pair) return goal.pair.optimized ? "Optimized Planner + Builder" : "Planner + Builder";
  return goal.autonomous ? "Single model" : "Default";
}

export function chatMode(saved?: Goal, work?: Work): Mode {
  const mode: Mode = { label: "Normal chat", next: "Your next message starts a regular request.", detail: "", command: "/goal" };
  // A checkpoint is recoverable work, not an active destination for input.
  if (work && work.phase !== "done") {
    mode.resumeOnContinue = work.phase === "paused";
    mode.goal = work.goal;
    const name = work.kind === "pair" ? "Pair task" : work.kind === "prompt" ? "Request" : "Goal";
    const state = { running:"interrupted", paused:"paused", waiting:"waiting for input", blocked:"blocked" };
    mode.detail = name + " " + state[work.phase];
    mode.command = work.kind === "goal" && saved?.reportRun && saved.reportRun === work.goal?.reportRun
      ? "/goal resume" : "/recover";
    return mode;
  }
  const goal = work?.kind === "pair" ? work.goal : saved;
  if (goal) {
    mode.goal = goal;
    const pair = !!goal.pair && !goal.autonomous;
    mode.detail = (pair ? "Pair task" : "Goal") +
      (goal.status === "done" ? " completed" : goal.status === "blocked" ? " blocked" : " paused");
    if (goal.status !== "done") mode.command = pair ? "/recover" : "/goal resume";
  }
  return mode;
}

export function goalMode(goal: Goal, review = false): Mode {
  const pair = goal.pair && !goal.autonomous;
  return {
    label: review ? "Plan review" : pair ? "Pair running" : "Goal running",
    detail: workflow(goal), goal, running: !review, review,
    next: review ? "Your answer goes to the planner." :
      pair ? "Messages guide this paired task." : "Messages guide this goal.",
  };
}

export function modeLine(mode: Mode, width: number) {
  const label = "● " + mode.label;
  const detail = [mode.detail, mode.command].filter(Boolean).join(" · ");
  const route = mode.running || mode.review ? mode.next : "Messages start a regular request.";
  const room = width - cells(label) - 2;
  if (room < 1) return accent(clip(label, width));
  const right = cells(detail) <= room ? detail : mode.detail || mode.command || "";
  const left = cells(route) + cells(right) + 4 <= room ? "  " + route : "";
  const value = clip(right, room);
  return accent(label) + pad(left, width - cells(label) - cells(value)) +
    (mode.detail.endsWith("completed") ? done(value) : bold(value));
}

export function modeReport(mode: Mode, status: Status, stage?: string, liveChecks?: number) {
  const { goal } = mode;
  const lines = ["## " + mode.label, mode.next];
  if (mode.resumeOnContinue) lines.push("Typing “continue” alone resumes the paused work.");
  if (stage) lines.push(stage);
  lines.push("## Session", status.name, "Model · " + status.model, "Access · " + status.access);
  if (goal) {
    const roles = goal.adaptive ?? goal.pair;
    lines.push("## " + (mode.running || mode.review ? "Current workflow" : mode.detail), workflow(goal));
    if (goal.objective.trim() !== status.name.trim()) lines.push(goal.objective);
    if (roles) lines.push("Planner · " + describe(roles.planner), "Builder · " + describe(roles.builder));
    const checks = goal.autonomous?.evidence;
    const total = goal.autonomous?.plan?.steps.length ?? checks?.length ?? goal.pair?.board?.steps.length;
    const verified = liveChecks ?? checks?.filter(Boolean).length;
    if (total && verified !== undefined) lines.push(verified + " of " + total + " steps checked");
  } else if (mode.detail) lines.push("## " + mode.detail);
  if (mode.command) lines.push("## Next step", mode.command === "/goal"
    ? "Send a message to chat, or use /goal to start a new goal."
    : "Use " + mode.command + " to return to the unfinished work.");
  return lines.join("\n");
}
