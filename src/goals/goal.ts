import { solo } from "./solo/planning.ts";
import { assessmentTitle, goalStatus, statusLines, acceptHint } from "../goals/status.ts";
import { metrics } from "../adaptive/schedule.ts";
import { output as terminalOutput } from "../terminal/output.ts";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import type { UserInput } from "@openai/codex-sdk";

const fields = ["current", "verified", "decisions", "remaining", "next"] as const;
type Note = Record<typeof fields[number], string>;
export type ChatLine = { who: "You" | "Agent"; text: string };
export type Goal = {
  soloVersion?: "6k";
  solo?: import("./solo/completion.ts").SoloState;
  delegate?: import("../delegate/run.ts").Delegate;
  assessmentAttempts?: import("../delegate/goal.ts").AssessmentAttempt[];
  assessment?: import("../delegate/goal.ts").Assessment;
  adaptive?: import("../adaptive/schedule.ts").Adaptive;
  reportRun?: string;
  pair?: import("../pair/pair.ts").Pair;
  autonomous?: import("./autonomous.ts").Autonomous;
  objective: string;
  references: string[];
  step: number;
  status: "continue" | "blocked" | "done" | "paused" | "accepted";
  acceptedAt?: string;
  note?: Note;
  pending?: string[];
  chat?: ChatLine[];
};

export const directory = resolve(process.env.CODEX_HOME || resolve(homedir(), ".codex"), "terminal-goals");

export function loadGoal(id: string | null): Goal | undefined {
  if (!id) return;
  const path = resolve(directory, "stable-goals", id + ".json");
  if (existsSync(path)) return JSON.parse(readFileSync(path, "utf8")) ?? undefined;
  // Plain v0.3 goals are compatible. Never reinterpret a research record
  // or write back to the original location.
  const legacy=resolve(directory,id+".json");
  if (!existsSync(legacy)) return;
  const old=JSON.parse(readFileSync(legacy,"utf8"));
  if (old && typeof old.objective==="string" && Array.isArray(old.references) &&
      Number.isInteger(old.step) && ["continue","blocked","done","paused"].includes(old.status) &&
      !("specification" in old || "recordFormat" in old || "integrity" in old)) return old;
}

export function clearGoal(id: string) {
  // A cleared legacy goal must stay cleared without deleting its original.
  writeGoal(id,null);
}

export function saveGoal(id: string, goal: Goal) {
  writeGoal(id,goal);
}

function writeGoal(id:string,goal:Goal|null) {
  mkdirSync(resolve(directory,"stable-goals"), { recursive: true, mode: 0o700 });
  const path = resolve(directory, "stable-goals", id + ".json");
  const temp = path + "." + process.pid + ".tmp";
  writeFileSync(temp, JSON.stringify(goal), { mode: 0o600 });
  renameSync(temp, path);
}

export function showGoal(goal: Goal) {
  const state = goalStatus(goal);
  const status = { accepted: "Goal accepted by user", continue: "Step finished", blocked: state.canAccept ? "Verification pending" : "Needs your help", done: "Goal reached", paused: "Paused" };
  terminalOutput.log(`Your goal: ${goal.objective}\n${assessmentTitle(goal) ?? status[goal.status]} · ${goal.step} ${goal.step === 1 ? "step" : "steps"} saved`);
  terminalOutput.log(statusLines(goal).join("\n"));
  if (state.canAccept) terminalOutput.log(acceptHint);
  if (goal.references.length) terminalOutput.log("Files you provided:", goal.references.join(", "));
  if (goal.pair) {
    const { planner, builder } = goal.pair;
    terminalOutput.log(`Planner: ${planner.model} · ${planner.modelReasoningEffort}   Builder: ${builder.model} · ${builder.modelReasoningEffort}`);
  }
  if (goal.autonomous) {
    const { evidence, approved, review } = goal.autonomous;
    if (approved && evidence) terminalOutput.log(`Plan: ${evidence.filter(Boolean).length} of ${evidence.length} steps with recorded evidence${review ? " · reviewing results" : ""}`);
    else terminalOutput.log("Waiting for plan approval.");
  }
  if (goal.adaptive) terminalOutput.log(metrics(goal.adaptive,goal.autonomous?.plan?.schedule));
  if (!goal.note) return;
  const labels = { current: "Progress", verified: "Checks and limitations", decisions: "What we learned", remaining: "Still left", next: "Next" };
  if (state.accepted) labels.remaining = "Unverified checks";
  for (const key of fields) {
    if ((key === "next" && state.accepted) || (goal.assessment && key === "decisions")) continue;
    if (goal.note[key]) terminalOutput.log(labels[key] + ":", goal.note[key]);
  }
}

export function referencePath(input: string) {
  const path = resolve(input.replace(/^~(?=\/|$)/, homedir()));
  if (!statSync(path).isFile()) throw new Error("Expected a file: " + path);
  return path;
}

export const checkpointSchema = {
  type: "object", additionalProperties: false,
  required: ["status", ...fields],
  properties: {
    status: { type: "string", enum: ["continue", "blocked", "done"] },
    ...Object.fromEntries(fields.map(key => [key, { type: "string" }])),
  },
};

// Include the full handoff on every turn, even if Codex compacted the previous one.
export function handoff(goal: Goal, guidance = ""): UserInput[] {
  const input: UserInput[] = [{
    type: "text",
    text: `Goal: ${goal.objective}

The goal above is the original request. Honor later user corrections recorded in the note,
even when they replace parts of that request. The newest user guidance takes priority. Apply messages received during
work before declaring completion. Carry any lasting changes forward in the decisions field.
${solo(goal) ? "Work autonomously through the entire approved goal." : "Work autonomously on one substantial milestone toward the goal."} Check the actual state first.
Use the referenced files as source material and read them as needed. Respect the user's scope.
Reference paths: ${JSON.stringify(goal.references)}
Latest checkpoint: ${JSON.stringify(goal.note ?? null)}
User guidance for this step: ${guidance || "none"}

The user is a beginner. Write all progress messages and note fields in plain everyday language.
If a technical word is necessary, explain it immediately in simple words. Avoid raw commands,
codes and unexplained abbreviations. Before starting work and when changing tasks, tell the user
what you are doing in a short commentary message using these three plain lines:
Now: what you are doing and why
Finished: what is already checked, or "Nothing yet"
Left: concrete tasks still needed to meet the goal
Keep each line under 100 characters and update it as work progresses.
For an important discovery, fix or blocker, add a Report: line in everyday language explaining what changed, why it matters, what you checked and what comes next in up to 60 words. Never include secrets.
When the user sends a message during work or provides new guidance, reply immediately
in a separate commentary message starting with "Reply: ". Answer their question or
briefly explain how you will apply their correction. Keep it short and easy to understand.
Do not use Reply for routine progress updates. Continue working after replying.
Use short sentences. Put the most useful information first in each field.
Do the work and verify it. Replace the entire rolling note, retaining still-relevant facts.
In current describe what changed and why it matters in one short sentence for the progress report. Keep verified and next to one sentence each.
Keep each field under 800 characters. Include current progress, verified results and evidence,
decisions and lessons, remaining targets, and next action. Use "continue" when more work
can proceed, "blocked" only for a genuine blocker (explain what is needed), or "done"
only when all requested results are verified. For done, summarize deliverables and their location in current. Separate passed checks from unconfirmed checks in verified. In next explain how to use the result or state that no action is required.`,
  }];
  return [...input, ...referenceInputs(goal)];
}

export function referenceInputs(goal: Goal) {
  const input: UserInput[] = [];
  for (const path of goal.references) {
    referencePath(path);
    if (/\.(png|jpe?g|webp|gif)$/i.test(path)) input.push({ type: "local_image", path });
  }
  return input;
}

export function checkpoint(goal: Goal, response: string): Goal {
  const result = JSON.parse(response);
  if (!["continue", "blocked", "done"].includes(result.status)) throw new Error("Invalid goal status.");
  const note = {} as Note;
  for (const key of fields) {
    if (typeof result[key] !== "string") throw new Error("Missing checkpoint field: " + key);
    note[key] = Array.from(result[key].trim()).slice(0, 800).join("");
  }
  if (!note.current || (result.status === "done" && !note.verified)) throw new Error("Missing progress or verification.");
  if (!goal.autonomous && result.status === "continue" && JSON.stringify(note) === JSON.stringify(goal.note)) {
    throw new Error("No change since the previous checkpoint.");
  }
  return { ...goal, step: goal.step + 1, status: result.status, note };
}
