import type { Goal } from "./goal.ts";
import { requestLine } from "./guidance.ts";

// Native tools remain in the parent. Save model replies with the goal when
// focused work may continue across a restart. Legacy recall is first-turn only.
export function planningMemory(archive?:string[]) {
  const replies: string[] = [];
  let available = true, joined = false;
  return {
    archived: !!archive,
    record(response: string, usedTools: boolean, combined=false) {
      archive?.push(response);
      joined ||= combined;
      if (usedTools || response.length > 48000 || replies.length >= 2) available = false;
      if (available) replies.push(response);
    },
    recall(goal: Goal) {
      const state = goal.autonomous, spec = goal.specification;
      if (!available || replies.length !== (joined ? 1 : 2) || !state?.approved || !spec ||
          goal.pair || goal.adaptive || goal.step || goal.note || goal.reconciled ||
          goal.pending?.length || goal.references.length || spec.files.length ||
          state.revisions.length || state.previous?.length || state.amendment ||
          spec.clarifications?.length || spec.changes?.length || spec.discoveries?.length)
        return;
      return "Earlier planning responses for reference only. The approved plan, current permissions and later corrections take precedence.\n" +
        replies.join("\n");
    },
  };
}

export const focusGuide = "The approved task and checks are here. If you need the earlier planning responses or detailed verification guidance, send this exact standalone commentary once before proceeding: " + requestLine;

export function workSummary(goal: Goal) {
  return JSON.stringify({status:goal.status, checkpoint:goal.note, actions:goal.autonomous?.actions,
    evidence:goal.autonomous?.evidence});
}
