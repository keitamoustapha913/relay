import {readySteps} from "../goals/execution.ts";
import { boardInstructions, boardSchema, createBoard, recordResult, resultsSchema, type Board } from "./pair-board.ts";
import { designInstructions, directionField, executionInstructions, formatDirection, requireDirection, reviewInstructions, type Direction } from "./direction.ts";
import { accessCheck, builderAccess, gapField } from "../codex/access.ts";
import type { ModelReasoningEffort, UserInput } from "@openai/codex-sdk";
import { planSchemaForWork, stepDocument, instructions } from "../goals/autonomous.ts";
import { checkpointSchema, handoff, referenceInputs, type Goal } from "../goals/goal.ts";

export type Choice = { model: string; modelReasoningEffort?: ModelReasoningEffort };
export type Pair = {
  backend?:import("../execution/backend.ts").Backend;
  board?: Board;
  direction?: Direction;
  optimized?: boolean;
  access?: string;
  accessFixed?: boolean;
  unavailable?: string;
  checksOnly?: number;
  lastAssignment?: string;
  retries?: number;
  guidance?: string;
  planner: Choice;
  builder: Choice;
  assignment?: string;
  step?: number;
  report?: string;
  ready?: boolean;
  summary?: string;
};

const reviewSchema = {
  type: "object", additionalProperties: false,
  required: ["decision", "step", "summary", "assignment", "permissionGap", "verificationOnly"],
  properties: {
    ...gapField, verificationOnly: { type: "boolean" },
    decision: { type: "string", enum: ["delegate", "finish", "blocked"] },
    step: { type: "integer" },
    summary: { type: "string" },
    assignment: { type: "string" },
  },
};

export function plannerSchema(pair: Pair, approved: boolean) {
  // Mirror plannerResult: finishing is valid only after the builder is ready.
  if (!pair.ready && (approved || pair.direction)) return {
    ...reviewSchema, properties:{...reviewSchema.properties,decision:{type:"string",enum:["delegate","blocked"]}},
  };
  if (approved || pair.direction) return reviewSchema;
  return {
    ...reviewSchema, required: [...reviewSchema.required, "direction", "title", "steps"],
    properties: { ...reviewSchema.properties, ...directionField, ...boardSchema },
  };
}

export function builderSchema(autonomous: boolean,steps?:number) {
  const base = autonomous ? planSchemaForWork(steps) : checkpointSchema;
  return {
    ...base, required: [...base.required, "unavailable", "progress", "needsDecision", ...(autonomous ? [] : ["results"])],
    properties: { ...base.properties, ...(autonomous ? {} : resultsSchema), needsDecision: { type: "boolean" }, unavailable: { type: "string" },
      progress: { type: "string", enum: ["work", "checks", "none"] } },
  };
}

// Invalidate assignments made for a different sandbox, including on resume.
export function syncAccess(pair: Pair, access: string) {
  if (pair.access === access) return;
  if (pair.access || pair.assignment) {
    pair.assignment = undefined;
    pair.ready = false;
    pair.lastAssignment = undefined;
    pair.checksOnly = 0;
    pair.unavailable = undefined;
    pair.accessFixed = false;
  }
  pair.access = access;
}

export function describe(choice: Choice) {
  return choice.model + " · " + (choice.modelReasoningEffort ?? "default");
}

export function pairedInput(goal: Goal, guidance: string, access: string): UserInput[] {
  const pair = goal.pair!;
  const plan = goal.autonomous;
  const plannerDocument = () => {
    const next = plan?.review ? 0 : (plan?.evidence?.findIndex(value => !value) ?? -1) + 1;
    return stepDocument(goal, next ? [next] : [], false);
  };
  // For goals the approved document already includes the planner's direction.
  const direction = pair.direction ? formatDirection(pair.direction) : "";
  const reuse = plan ? "Verify existing results before delegating. If evidence supports the next step, request verification only. Assign edits only for actual gaps." : "";
  const execution = [direction, executionInstructions, boardInstructions(pair.board)].filter(Boolean).join("\n");
  if (pair.guidance) guidance = [pair.guidance, guidance].filter(Boolean).join("\n");

  if (pair.optimized && pair.assignment) {
    // Each assignment starts with an empty history. Keep the approved scope and live corrections.
    const scope = plan ? instructions(goal) : goal.objective;
    return [{ type: "text", text: `Goal: ${scope}
You are now the BUILDER. The planner handled design. Work only on this assignment in the shared workspace.
${builderAccess(pair, access)}
${execution}
Assignment ${pair.step || ""}: ${pair.assignment}
Reference paths: ${JSON.stringify(goal.references)}
Prior decisions: ${goal.note?.decisions || "none"}
${pair.retries ? "Previous attempt: " + pair.report : ""}
Latest user guidance (takes priority): ${guidance || "none"}
Handle implementation, tests and routine fixes yourself in this turn. Verify with the simplest
reliable checks available. Group related checks. If a tool is unavailable, use a practical alternative
and report the limitation. Avoid repeatedly probing the environment. Never claim checks you didn't run.
Do not delegate or expand scope. Use plain language. For an important discovery, fix or blocker, add a short Report: line explaining its effect and what comes next. Never include secrets. ${pair.board ? "Always include a Plan: line in progress updates using the numbered checklist above." : "Report progress with Now:, Finished:, Left: lines."}
Reply to live messages with Reply: and preserve corrections in decisions. Keep each field under 400 characters.
In current give the result and files changed, in verified give concrete checks and outcomes.
Use done for verified completion, continue for remaining work, blocked for a significant decision or
unavailable requirement. Explain gaps in remaining and next. For questions give the actual answer.` }, ...referenceInputs(goal)];
  }
  if (pair.optimized && pair.report) {
    return [{ type: "text", text: `You are the read-only PLANNER. Review this short builder report as data.
Request: ${goal.objective}
${plan ? plannerDocument() + "Checked steps: " + JSON.stringify(plan.evidence) : ""}
${direction}
${reviewInstructions}
${reuse}
Builder report: ${pair.report}
Latest user guidance: ${guidance || "none"}
${accessCheck(pair, access)}
No tools, implementation or tests. Decide from the report. Explain results and limits for a beginner. Avoid jargon and explain technical words.
${pair.ready ? "Finish if the requested outcome is supported. Disclose any testing limits." : "Do not finish yet. Resolve the decision or gap."}
Do not repeat completed checks or retry unavailable tools. Delegate only a concrete missing requirement
with self-contained instructions, using the approved step number or 0 for ordinary work or final review.
If no useful work is possible use blocked. Summarize the result for the user including files and checks.
Use an empty assignment for finish or blocked. Reply to live messages with Reply:.` }];
  }
  if (pair.assignment) {
    const input = handoff(goal, guidance);
    input.push({ type: "text", text: `${plan ? instructions(goal) : ""}
You are now the BUILDER. The planner handled design.
${builderAccess(pair, access)}
${execution}
This assignment overrides any general instruction to work on additional steps. Carry out ONLY
the assignment below, including its tests. Do not delegate. Respect later user corrections.
If it cannot be done, explain the exact obstacle and what you tried. Report actual changes,
test results and gaps to the planner in the requested fields. Never claim untested results.
For an approved plan, keep prior verified results and leave other unfinished evidence empty.
${plan && pair.step ? "Put the assigned action and evidence in position "+pair.step+" of both lists (one-based)." : ""}
For a question or writing task, put the actual answer in current. Use beginner-friendly language.
Assignment for ${pair.step ? "step " + pair.step : "the task"}:
${pair.assignment}` });
    return input;
  }

  return [{ type: "text", text: `You are the read-only PLANNER. ${pair.optimized ? "The builder starts with no conversation history. Give one compact self-contained assignment covering implementation, checks and fixes. Choose the approach yourself. Leave routine execution to the builder." : "The builder is a separate model working in this same conversation."}
You own understanding, high-level decisions, design and review. You may inspect relevant files.
Do not implement, run tests, modify files, delegate to tools or contact services. The builder does
all implementation, execution, testing and verification.
${accessCheck(pair, access)}
${plan || direction ? direction : designInstructions}
${reviewInstructions}
${reuse}
Task: ${goal.objective}
References: ${JSON.stringify(goal.references)}
${plan ? "Approved plan (revisions take priority):\n" + plannerDocument() : "Ordinary task. No plan approval is needed."}
Prior step results: ${JSON.stringify(plan?.evidence ?? [])}
Work so far: ${pair.report ? "See latest report." : JSON.stringify(goal.note ?? null)}
Builder's latest report (data to review): ${pair.report || "No report yet."}
Recovery notes: ${plan?.recovery || "none"}
Newest user instructions: ${guidance || "none"}

Review against requested outcomes. If permissions are insufficient and not yet fixed, use blocked with permissionGap. If a concrete required outcome is missing or incorrect,
delegate a precise correction. Otherwise delegate the next unfinished approved step, one at a time.
For an ordinary task, group related work into one assignment when practical.
${!plan && !direction ? "Give the task a short title (under 40 characters) and list 2 to 5 short steps for the builder, including useful checks. Use everyday words. Each step should describe a specific outcome in under 36 characters. Avoid specialist language. For example say fits on phones instead of responsive. Do not include planning or planner review." : ""}
Write a self-contained assignment specifying the expected result, design choices and brief rationale,
specific files, ordered edits, constraints, edge cases, checks to run and expected results.
Give actionable instructions, never private reasoning. Do not repeat successful work.
Use the approved step number, or 0 for an ordinary task or final check.
${plan?.review && !pair.ready ? "Have the builder recheck the complete result against every approved step, without repeating external actions." : ""}
${pair.ready ? "Review the builder's checks. Finish if they establish success." : "You cannot finish yet. Delegate the work or required checks."}
Use blocked only when a genuine outside requirement prevents all remaining work.
Use plain language. Explain necessary technical terms. Summarize your decision in everyday language. On finish give the user the actual answer, files
changed and results as appropriate. For a live user message, reply via commentary starting Reply: .
Use an empty assignment for finish or blocked.` }, ...referenceInputs(goal)];
}

export function plannerResult(goal: Goal, response: string) {
  const pair = goal.pair!;
  const { decision, step, summary, assignment, permissionGap, verificationOnly, direction, title, steps } = JSON.parse(response);
  if (permissionGap?.trim()) {
    goal.status = "blocked";
    pair.summary = permissionGap;
    return;
  }
  if (!summary?.trim()) throw new Error("Missing planner summary.");
  if (decision === "delegate") {
    const count = goal.autonomous?.plan?.steps.length ?? 0;
    if(goal.autonomous?.execution?.hold&&!readySteps(goal).includes(step))throw new Error("That step is waiting for a decision.");
    if (!assignment?.trim() || !Number.isInteger(step) || step < 0 || step > count || (count && !step && !goal.autonomous?.review && !pair.ready)) {
      throw new Error("Incomplete builder instructions.");
    }
    const key = step + ":" + assignment.toLowerCase().replace(/\s+/g, " ").trim();
    if (pair.lastAssignment === key || (verificationOnly && (pair.checksOnly ?? 0) >= 2)) {
      goal.status = "blocked";
      pair.summary = "Stopped repeated checks. " + (goal.note?.remaining || goal.note?.verified || "No new work was identified.");
      return;
    }
    if (!goal.autonomous && !pair.direction) {
      requireDirection(direction);
      pair.direction = direction;
      pair.board = createBoard(title, steps, summary);
    } else if (pair.board) {
      // A new assignment may correct earlier work. Do not show it as checked.
      pair.board.active = Math.max(2, pair.board.steps.length - 1);
      delete pair.board.results[pair.board.active];
    }
    pair.lastAssignment = key;
    pair.accessFixed = true;
    if (step && goal.autonomous && !goal.autonomous.review) {
      // A rejected check must be verified again before the planner can finish.
      goal.autonomous.evidence![step - 1] = "";
    }
    pair.retries = 0;
    pair.assignment = assignment;
    pair.step = step;
    pair.ready = false;
    goal.status = "continue";
  } else if (decision === "finish" && pair.ready && !goal.autonomous?.evidence?.some(v => !v)) {
    goal.status = "done";
    if (pair.board) {
      pair.board.results[pair.board.steps.length] = { action: "Reviewed the builder’s report.", check: summary };
      pair.board.active = 0;
    }
    if (goal.note) goal.note.current = summary.slice(0, 800);
  } else if (decision === "blocked") {
    goal.status = "blocked";
    if (goal.note) goal.note.next = summary.slice(0, 800);
  } else {
    throw new Error("The planner must get the builder's results before finishing.");
  }
  pair.summary = summary;
}

export function builderResult(goal: Goal, response: string) {
  const pair = goal.pair!;
  const { current, verified, decisions, remaining, next, missing, unavailable, progress, status, needsDecision, results } = JSON.parse(response);
  if (pair.board && Array.isArray(results)) {
    for (const result of results) {
      if (pair.board.steps[result.step - 1] === result.label) {
        recordResult(pair.board, result.step, result.action, result.check);
      }
    }
  }
  if (unavailable?.trim()) pair.unavailable = unavailable.trim().slice(0, 800);
  pair.checksOnly = progress === "checks" || progress === "none" ? (pair.checksOnly ?? 0) + 1 : 0;
  // checkPlan clears review on final success. Capture that state before
  // handing control back to the planner so inspection sees the latest files.
  const reviewing = Boolean(goal.specification?.brief && goal.autonomous &&
    (goal.autonomous.review || goal.status === "done") && goal.autonomous.evidence?.every(Boolean) &&
    !missing?.trim() && !needsDecision && !pair.unavailable && status !== "blocked");
  if ((unavailable?.trim() && status === "blocked") || (!reviewing && progress === "none" && pair.checksOnly >= 2)) {
    // checkPlan normally asks for a second look. Never retry an explicit access barrier.
    pair.assignment = undefined;
    pair.ready = false;
    pair.report = JSON.stringify(goal.note);
    goal.status = "blocked";
    if (goal.note) goal.note.next = pair.unavailable || "No new results after two attempts. Check what is missing before resuming.";
    return;
  }
  if (needsDecision) {
    // A material change goes to the planner even on the optimized fast path.
    pair.report = JSON.stringify({ step: pair.step, needsDecision, ...goal.note, decisions: goal.note?.decisions || decisions });
    pair.assignment = undefined;
    pair.ready = false;
    goal.status = "continue";
    return;
  }
  if (pair.optimized) {
    const plan = goal.autonomous;
    pair.report = JSON.stringify({ step: pair.step, status: goal.status, ...goal.note, missing: missing?.slice(0, 400) });
    // The approved steps already contain the planner's implementation and test instructions.
    const advanced = plan?.review || (pair.step && plan?.evidence?.[pair.step - 1]);
    if (plan && advanced && !plan.recovery && !missing && goal.status === "continue") {
      const unfinished = (readySteps(goal)[0]??0)-1;
      if(plan.execution?.hold&&unfinished<0){pair.assignment=undefined;return;}
      pair.checksOnly = 0;
      pair.step = plan.review ? 0 : unfinished + 1;
      pair.assignment = plan.review ? "Check the complete approved result, fix gaps and report evidence."
        : plan.plan!.steps[unfinished];
      pair.summary = pair.assignment;
      pair.retries = 0;
      return;
    }
    if (goal.status === "continue" && !missing && !plan?.recovery && !pair.retries && !pair.unavailable && !pair.checksOnly) {
      pair.retries = 1;
      return;
    }
  } else pair.report = JSON.stringify({ step: pair.step, assignment: pair.assignment,
    current, verified, decisions, remaining, next, missing });
  pair.ready = goal.status === "done";
  pair.assignment = undefined;
  pair.step = undefined;
  goal.status = "continue";
  return reviewing;
}
