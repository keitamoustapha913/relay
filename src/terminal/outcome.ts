import { assessmentTitle, goalStatus, statusLines, closed, acceptHint } from "../goals/status.ts";
import type { Goal } from "../goals/goal.ts";
import type { Message } from "../sharing/conversation.ts";
import type { Report } from "./activity.ts";

const sentences = new Intl.Segmenter("en", { granularity: "sentence" });

export function outcome(goal: Goal) {
  const { status, note, pair, autonomous } = goal;
  const state = goalStatus(goal);
  const done = closed(goal);
  const evidence = autonomous?.evidence;
  const count = evidence?.length && state.verification === "Passed" ? " · " + evidence.filter(Boolean).length + " of " + evidence.length + " steps checked" : "";
  const title = { accepted: "Goal accepted by user", done: "✓ Task complete", blocked: state.canAccept ? "Verification pending · Awaiting your decision" : "Blocked · Needs attention", paused: "Paused", continue: "In progress" };
  const sections = ["## " + (assessmentTitle(goal) ?? title[status]) + count];
  if (!(pair && !autonomous)) sections.push(statusLines(goal).join("\n"));
  if (state.accepted) sections.push("You accepted this implementation with verification gaps. No further work is scheduled.");
  const section = (heading: string, value?: string) => {
    if (value?.trim()) sections.push("## " + heading + "\n" + value.trim());
  };

  if (!done && autonomous?.plan && !autonomous.approved) {
    section("Waiting for plan approval", autonomous.plan.understanding);
    section("What Relay needs", autonomous.plan.needs.join("\n"));
  } else if (status === "done" && goal.adaptive && evidence) {
    section("What Relay did", autonomous?.actions?.filter(Boolean).join("\n\n") || note?.current);
    section("Checks and limitations", evidence.filter(Boolean).join("\n\n"));
    section("Next step", note?.next || "Review the results above. No further steps are scheduled.");
  } else if (status === "done" && pair?.summary) {
    // Older planners saved a free-form final answer. Preserve it in full, even
    // when the rolling checkpoint or the report preview was shortened.
    const summary = pair.summary.trim();
    if (/^(?:## |\s*```|\s*~~~)/m.test(summary)) sections.push(summary);
    else {
      const blocks = summary.split(/\n\s*\n/);
      const first = Array.from(sentences.segment(blocks[0]), s => s.segment);
      const open = first.findIndex(s => /^(?:Open|Visit|Launch|Run|Start|To use|You can now)\s/i.test(s));
      const next = open >= 0 ? first.splice(open, 1)[0] : "";
      blocks[0] = first.join("").trim();
      const checks = blocks.findIndex((s,i) => i > 0 && /\b(testing|checks?|tests?|verified|passed)\b/i.test(s));
      const results = checks >= 0 ? blocks.splice(checks) : [];
      section("What Relay did", blocks.join("\n\n"));
      const checksText = results.join("\n\n") || note?.verified || "";
      const details = Array.from(sentences.segment(checksText), s => s.segment.trim());
      section("Checks and limitations", details.length > 1 && !checksText.includes("\n")
        ? details.map(s => "- " + s).join("\n") : checksText);
      section("Next step", next || "Review the result above. Relay has finished this task.");
    }
  } else {
    section(done || state.canAccept ? "What Relay did" : "Progress", note?.current);
    section("Checks and limitations", note?.verified || evidence?.filter(Boolean).join("\n\n"));
    section(goal.assessment ? (state.accepted ? "Original blocker" : "Blocker") : state.accepted || state.canAccept ? "Unverified checks" : "Still outstanding", pair?.unavailable || note?.remaining);
    if (!state.accepted) section("Next step", status === "blocked" && pair?.summary && pair.summary.startsWith(note?.next || "") ? pair.summary : note?.next);
  }
  if (state.canAccept) sections.push(acceptHint);
  if (!done) sections.push(pair && !autonomous ? "Use /recover to continue." : "Use /goal resume to continue.");
  sections.push("/reports · View individual updates and checks");
  return sections.join("\n\n");
}

// Only replace a matching final message. A later unrelated exchange must stay last.
export function restoredMessages(messages: Message[], goal?: Goal) {
  if (!goal?.reportRun || !closed(goal)) return messages;
  const last = messages.findLastIndex(m => m.run === goal.reportRun);
  if (last < 0) return messages;
  const final = messages[last];
  const replace = final.who === "Relay" && [goal.pair?.summary, goal.note?.current, outcome(goal)].includes(final.text);
  const copy = messages.slice();
  copy.splice(last + (replace ? 0 : 1), replace ? 1 : 0, {
    who: "Relay", text: outcome(goal), run: goal.reportRun, time: final.time,
  });
  return copy;
}

export function reportTitle(report: Report) {
  if (!report.step) return report.title;
  const first = sentences.segment(report.title).containing(0)?.segment.trim();
  return first && first.length <= 60 ? first : "Step " + report.step;
}

export function reportDetails(report: Report) {
  const { title, text } = report;
  if (["Task complete","Goal accepted","Verification pending","Needs attention","Goal completed","Goal completed with limitations","Goal blocked","Goal failed"].includes(title) && text.startsWith("## ")) return text;
  const body = report.step ? text.replace(/ Check · /, "\n\n## Check\n") : text;
  const warning = /…$/.test(text) ? "\n\nThis older update may be incomplete. Use /goal status for the saved result." : "";
  return "## " + reportTitle(report) + "\n" + body + warning +
    (report.step && title !== reportTitle(report) && !title.endsWith("…") ? "\n\n## Planned step\n" + title : "");
}

export function reportsForDisplay(reports: Report[], goal?: Goal) {
  if (!goal?.reportRun) return reports;
  const latest = reports.findLastIndex(r => r.run === goal.reportRun);
  if (latest < 0) return reports;
  const final = reports[latest];
  if (goal.status === "blocked" && final.title === "Needs attention")
    return reports.with(latest, {...final, title:goalStatus(goal).canAccept ? "Verification pending" : final.title, text:outcome(goal)});
  if (goal.status !== "done") return reports;
  if (final.title !== "Goal complete" && !(final.title === "Planner update" && goal.pair?.summary)) return reports;
  return reports.with(latest, { ...final, title: "Task complete", text: outcome(goal) });
}
