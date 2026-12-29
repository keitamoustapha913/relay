import { assessmentTitle, goalStatus, statusLines, closed, acceptHint } from "../goals/status.ts";
import { describeDelegate, type Delegate } from "../delegate/run.ts";
import type { Goal } from "../goals/goal.ts";
import type { Work } from "../runtime/checkpoint.ts";
import { describe } from "../pair/pair.ts";
import { accent, bold, cells, clip, done, pad, type Status } from "./ui.ts";

export type Mode = {
  delegate?: Delegate;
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
  if (goal.delegate) return "Delegate";
  if (goal.adaptive) return "Adaptive";
  if (goal.pair) return goal.pair.optimized ? "Optimized Planner + Builder" : "Planner + Builder";
  return goal.autonomous ? "Single model" : "Default";
}

export function chatMode(saved?: Goal, work?: Work, delegate?: Delegate): Mode {
  const mode: Mode = { label: "Normal chat", next: "Your next message starts a regular request.", detail: "", command: "/goal" };
  if (delegate) {
    mode.delegate=delegate;
    mode.label="Delegate chat";
    mode.next="Messages go to the Director.";
    mode.command="/delegate off";
  }
  // A checkpoint is recoverable work, not an active destination for input.
  if (work && work.phase !== "done") {
    mode.resumeOnContinue = work.phase === "paused";
    mode.goal = work.goal;
    const name = work.kind === "pair" ? "Pair task" : work.kind === "prompt" ? "Request" : "Goal";
    const state = { running:"interrupted", paused:"paused", waiting:"waiting for input", blocked:"blocked" };
    mode.detail = name + " " + state[work.phase];
    if (work.goal && goalStatus(work.goal).canAccept) mode.detail = "Verification pending";
    if (work.goal) mode.detail = assessmentTitle(work.goal) ?? mode.detail;
    mode.command = work.kind === "goal" && saved?.reportRun && saved.reportRun === work.goal?.reportRun
      ? "/goal resume" : "/recover";
    return mode;
  }
  if (delegate && !saved) return mode;
  const goal = work?.kind === "pair" ? work.goal : saved;
  if (goal) {
    mode.goal = goal;
    const pair = !!goal.pair && !goal.autonomous;
    mode.detail = (pair ? "Pair task" : "Goal") +
      (goal.status === "done" ? " completed" : goal.status === "blocked" ? " blocked" : " paused");
    if (goal.status === "accepted") mode.detail = "Goal accepted";
    if (goalStatus(goal).canAccept) mode.detail = "Verification pending";
    mode.detail = assessmentTitle(goal) ?? mode.detail;
    if (!closed(goal)) mode.command = pair ? "/recover" : "/goal resume";
  }
  return mode;
}

export function goalMode(goal: Goal, review = false): Mode {
  if (goal.delegate) return {
    label:review ? "Plan review" : goal.autonomous ? "Goal running" : "Delegate chat",
    next:review ? "Your answer goes to the Director." : "Messages go to the Director.",
    detail:"Delegate · Director + Executor",goal,running:!review,review
  };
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
  const route = mode.running || mode.review || mode.delegate ? mode.next : "Messages start a regular request.";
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
  const permissions=status.permissions?.();
  if (permissions) lines.push(permissions);
  if (mode.delegate) lines.push("## Delegate chat",describeDelegate(mode.delegate));
  if (goal) {
    const roles = goal.adaptive ?? goal.pair;
    lines.push("## " + (mode.running || mode.review || mode.delegate ? "Current workflow" : mode.detail), workflow(goal));
    if (goal.objective.trim() !== status.name.trim()) lines.push(goal.objective);
    if (goal.delegate) lines.push(describeDelegate(goal.delegate));
    if (roles) lines.push("Planner · " + describe(roles.planner), "Builder · " + describe(roles.builder));
    const state = goalStatus(goal);
    if (!(goal.pair && !goal.autonomous) && !(goal.delegate && !goal.autonomous)) {
      if (mode.running) lines.push("Implementation · In progress","Verification · In progress");
      else lines.push(...statusLines(goal));
      if (!mode.running && state.canAccept) lines.push(goal.note?.remaining || "",acceptHint);
      if (state.accepted && !goal.assessment) lines.push("Goal accepted by user",goal.note?.remaining || "");
      if (goal.assessment && mode.delegate) lines.push(assessmentTitle(goal)!);
    }
    const checks = goal.autonomous?.evidence;
    const total = goal.autonomous?.plan?.steps.length ?? checks?.length ?? goal.pair?.board?.steps.length;
    const verified = liveChecks ?? checks?.filter(Boolean).length;
    if (total && verified !== undefined && (mode.running || state.verification === "Passed")) lines.push(verified + " of " + total + " steps checked");
  } else if (mode.detail) lines.push("## " + mode.detail);
  if (mode.command) lines.push("## Next step", mode.command === "/delegate off" ? "Use /delegate off to return to normal chat." : mode.command === "/goal"
    ? "Send a message to chat, or use /goal to start a new goal."
    : "Use " + mode.command + " to return to the unfinished work.");
  return lines.join("\n");
}
