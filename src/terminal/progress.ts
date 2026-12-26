import {line as requirementLine} from "../goals/continuous.ts";
import {assessment,counts as verificationCounts} from "../goals/verification.ts";
import {stepContext,explain} from "../goals/governing.ts";
import { parseVisual, renderVisual } from "./visual.ts";
import { enterScreen } from "./screen.ts";
import { planningStep, reviewStep, readBuiltSteps, recordResult } from "../pair/pair-board.ts";
import { accent, bold, cells, clip, done as completedStyle, header, highlight, pad, rule, withScrollbar, wrap } from "./ui.ts";
import { stdin, stdout } from "./io.ts";
import { stripVTControlCharacters } from "node:util";
import type { ThreadItem } from "@openai/codex-sdk";
import type { Messages } from "../goals/goal-turn.ts";
import { goalTitle, type Goal } from "../goals/goal.ts";

export function addChat(messages: Messages, who: "You" | "Agent", text: string) {
  const clean = stripVTControlCharacters(text).replace(/\s+/g, " ").trim();
  if (!clean) return;
  messages.record?.(who,text);
  messages.chat.push({ who, text: clean });
  messages.saveChat?.();
}

export function liveProgress(goal: Goal, messages: Messages, summarizing = false) {
  const feed = messages.activity;
  messages.hasVisual ??= messages.chat.some(m => m.who === "Agent" && !!parseVisual(m.text));
  const started = messages.started ??= Date.now();
  const live = stdout.isTTY && stdin.isTTY;
  const checkpoint=goal.reconciled??goal.note;
  let now = goal.reconciled?.next || goal.status === "continue" && checkpoint?.next || "Reviewing your goal and checking where to start.";
  let done = checkpoint?.verified || "Nothing checked yet.";
  if (!summarizing && checkpoint?.verified) messages.onProgress?.(goal.reconciled?"reconciled":"checkpoint");
  let left = checkpoint?.remaining || "Check the result against your goal.";
  let activity = "";

  // Checkpoints replace the panel. Compute once instead of on each keystroke.
  const checks=goal.specification?.verification?assessment(goal.specification):undefined;
  const state = goal.autonomous;
  const pair = goal.pair;
  if (pair && !summarizing) {
    now = pair.assignment ? pair.summary || "Following the plan." : pair.report
      ? "The planner is reviewing the builder's results." : "The planner is preparing instructions.";
  }
  const ordinary = !!pair && !state;
  const board = ordinary ? pair.board : undefined;
  const steps = state?.approved ? state.plan?.steps ?? [] : ordinary ?
    board?.steps ?? [planningStep, "Carry out the work", "Check the result", reviewStep] : [];
  const reviewing = ordinary && !pair.assignment && !!pair.report;
  feed?.start(summarizing ? "Making room in the conversation" : now, !pair ? "" : pair.assignment ? "Builder" : "Planner");
  let changed = Date.now();
  function note(text: string) {
    if (!board || !text || board.recent.at(-1) === text) return;
    board.recent.push(text);
    if (board.recent.length > 5) board.recent.shift();
  }
  if (board && !summarizing) {
    now = reviewing ? "Comparing the finished work with your request." : pair!.summary || "Starting the work.";
    if (reviewing && pair!.ready) note("The builder sent the results to the planner.");
  }
  if (ordinary && !board && !summarizing) now = "Reading your request and deciding how to do it.";
  if (ordinary && messages.selectedStep !== undefined && messages.selectedStep >= steps.length) {
    messages.selectedStep = steps.length - 1;
  }
  const checked = new Set<number>();
  state?.evidence?.forEach((value, i) => { if (value) checked.add(i + 1); });
  const held=(n:number)=>state?.execution?.hold&&!state.execution.hold.allowed.includes(n)&&!checked.has(n);
  let active = summarizing ? 0 : pair?.step ?? (state?.review ? 0 : steps.findIndex((_, i) => !checked.has(i + 1)&&!held(i+1)) + 1);
  if (messages.running) active=messages.running[0];
  const rechecking = new Set(goal.specification?.changes?.flatMap(c=>!c.verified&&c.plan===state?.approved?c.steps.filter(s=>s.evidence).map(s=>s.step):[]));
  const reports = new Map<number, { action: string; check: string }>();
  if (ordinary && !summarizing) active = reviewing ? steps.length : board?.active ?? 1;
  if (board) for (const [step, result] of Object.entries(board.results)) {
    checked.add(Number(step));
    reports.set(Number(step), result);
  }
  const summaries = new Map<number,string[]>();
  let planBottom = 0;
  let planPage = 1;

  function updatePlan(text: string) {
    const match = text.match(/^Plan:[ \t]*(\d+)[ \t]*\|[ \t]*([\d, \t]*)$/im);
    if (board && pair?.assignment && !match) {
      readBuiltSteps(board, text);
      active = board.active;
      return;
    }
    if (board && pair?.assignment && match) {
      const completed = new Set(match[2].split(",").map(Number));
      const n = Number(match[1]);
      if (n > 1 && n < steps.length) {
        active = board.active = n;
        checked.delete(n);
        reports.delete(n);
        delete board.results[n];
        delete board.built[n];
      }
      for (const result of text.matchAll(/^Result (\d+):[ \t]*(.+?)\s*\|[ \t]*(.+)$/gim)) {
        const step = Number(result[1]);
        if (!completed.has(step) || step === active) continue;
        recordResult(board, step, result[2], result[3]);
        if (step > 1 && step < steps.length && board.results[step]) {
          reports.set(step, board.results[step]);
          if (!checked.has(step)) note(board.results[step].action);
          checked.add(step);
        }
      }
      return;
    }
    if (ordinary || !match || !steps.length || Number(match[1]) > steps.length) return;
    const verified = match[2].split(",").filter(s => s.trim()).map(Number);
    if (verified.some(n => n < 1 || n > steps.length)) return;
    for (const result of text.matchAll(/^Result (\d+):[ \t]*(.+?)\s*\|[ \t]*(.+)$/gim)) {
      const n = Number(result[1]);
      if (verified.includes(n)) reports.set(n, { action: result[2].trim(), check: result[3].trim() });
    }
    active = Number(match[1]);
    checked.clear();
    for (const n of verified) checked.add(n);
  }

  function planRows(space: number, width: number) {
    const lines: string[] = [];
    const selected = messages.selectedStep ?? Math.max(0, active - 1);
    const details = messages.detailTop !== undefined;
    let hint = ordinary ? `Checklist · ${checked.size}/${steps.length} done` : `Approved plan · ${checked.size}/${steps.length} checked`;
    if(state?.plan?.stepRoots?.[selected]?.length && !summaries.has(selected)){
      const c=stepContext(goal,[selected+1]);
      if(c)summaries.set(selected,explain(c,false));
    }
    const summary=summaries.get(selected);
    const linked = state?.plan?.stepRules?.[selected]?.length;
    if (summary && linked && !messages.readingPlan) hint += " · " + linked + (linked === 1 ? " rule" : " rules");
    if (details) {
      const n = selected + 1;
      const report = reports.get(n);
      const action = report?.action || board?.built[n] || state?.actions?.[selected];
      const check = checked.has(n) && (report?.check || state?.evidence?.[selected]);
      const status = held(n)?"Waiting for your answer":(messages.running?.includes(n) ?? n === active) ? (state?.review ? "Checking" : "In progress") : checked.has(n) ? "Done" : board?.built[n] ? "Built, not checked" : "Still left";
      hint = `Step ${n} · Esc back · ↑↓ scroll · ${status}`;
      const section = (label: string, value: string) => {
        lines.push(accent(label), ...wrap(value, width));
      };
      section("What it did", action || (n === active ? now : "No separate work description yet."));
      section("How it checked", check || (checked.has(n) ? "Waiting for the check details." : "No check confirmed yet."));
      const saved = feed?.byStep.get(n);
      if (saved && checked.has(n) && !action) section("Progress report", saved.text);
      section(ordinary ? "Task step" : "Approved step", steps[selected]);
      if(checks){
        const ids=state?.plan?.stepRules?.[selected];
        const items=checks.items.filter(i=>ids?.includes(i.check.requirement));
        if(items.length)section("Required checks",items.map(i=>i.check.id+" · "+i.status+" · "+i.check.expected).join("\n"));
      }
      if(summary)section("Rules for this step",summary.join("\n"));
    } else {
      if (messages.readingPlan) hint = "↑↓ Select a step · Enter Details";
      for (const [i, step] of steps.entries()) {
        const n = i + 1;
        const current = messages.running?.includes(n) ?? n === active;
        const label = held(n)?"! Wait":current ? (state?.review ? "› Check" : "› Now") : checked.has(n) ? "✓ Done" : rechecking.has(n) ? "↻ Check" : board?.built[n] ? "· Built" : "○ Left";
        const focus = messages.readingPlan && selected === i;
        const prefix = (messages.readingPlan ? (focus ? "▶ " : "  ") : "") + label.padEnd(8) + n + ". ";
        const text = step.replace(/^\d+[.)]\s+/, "");
        const row = clip(prefix + text, width);
        const selectedRow = messages.readingPlan ? focus : current;
        lines.push(selectedRow ? highlight(pad(row, width)) : current ? accent(row) : checked.has(n) ? completedStyle(row) : row);
      }
    }
    planPage = space;
    planBottom = Math.max(0, lines.length - space);
    const follow = Math.max(0, selected - Math.floor(space / 3));
    const first = Math.min(planBottom, messages.detailTop ?? follow);
    if (details) messages.detailTop = first;
    return [accent(clip(hint, width)), ...lines.slice(first, first + space)];
  }

  // Wrap new messages once. A fixed top line keeps older chat still as replies arrive.
  const history: string[] = [];
  let wrapped = 0;
  let columns = 0;
  let page = 1;

  function chatRows(space: number) {
    if (columns !== stdout.columns) {
      columns = stdout.columns;
      history.length = wrapped = 0;
    }
    while (wrapped < messages.chat.length) {
      const { who, text } = messages.chat[wrapped++];
      const visual = who === "Agent" && parseVisual(text);
      if (visual) {
        history.push(...renderVisual(visual,columns-3));
        continue;
      }
      const color = who === "You" ? accent : completedStyle;
      const lines = wrap(text, columns - 10);
      lines.forEach((line, i) => history.push(
        color((i ? "" : who).padEnd(7)) + line));
    }
    page = space;
    const bottom = Math.max(0, history.length - page);
    if (messages.chatTop !== undefined && messages.chatTop >= bottom) messages.chatTop = undefined;
    const first = messages.chatTop ?? bottom;
    const hint = messages.fullChat ? "↑↓ Scroll · End Latest · Esc Back" :
      messages.hasVisual && !messages.readingPlan ? "Chat · Ctrl+O Expand · ↑↓ Scroll" :
      messages.readingPlan ? "Chat · Tab to scroll chat" : first < bottom
      ? `Chat · End for latest · ${bottom - first} more below · ↑↓ scroll`
      : columns < 48 ? "Chat · ↑↓ Scroll · End Latest" : "Chat · ↑↓ Scroll · Page Up/Down · Home/End";
    return [accent(clip(hint, columns - 3)), ...withScrollbar(history.slice(first, first + page), columns-3, first, history.length)];
  }

  function scroll(key: string) {
    if (key === "tab" || (key === "escape" && messages.detailTop === undefined)) {
      if (!steps.length) return;
      messages.readingPlan = !messages.readingPlan;
      messages.selectedStep = messages.readingPlan ? Math.max(0, active - 1) : undefined;
      messages.detailTop = undefined;
      draw();
      return;
    }
    const wheel = key === "wheelup" || key === "wheeldown";
    if (steps.length && messages.readingPlan) {
      if (wheel) key = key === "wheelup" ? "up" : "down";
      const details = messages.detailTop !== undefined;
      const last = details ? planBottom : steps.length - 1;
      const moves: Record<string, number> = { up: -1, down: 1, pageup: -planPage, pagedown: planPage, home: -last, end: last };
      if (key === "enter" || key === "return" || key === "escape") {
        messages.detailTop = details ? undefined : 0;
      } else {
        const pos = messages.detailTop ?? messages.selectedStep ?? 0;
        const next = Math.max(0, Math.min(last, pos + moves[key]));
        if (details) messages.detailTop = next;
        else messages.selectedStep = next;
      }
      draw();
      return;
    }
    const bottom = Math.max(0, history.length - page);
    const moves: Record<string, number> = { up: -1, down: 1, wheelup: -3, wheeldown: 3, pageup: -page, pagedown: page, home: -bottom, end: bottom };
    const first = (messages.chatTop ?? bottom) + moves[key];
    messages.chatTop = first >= bottom ? undefined : Math.max(0, first);
    draw();
  }

  function draw() {
    if (messages.share?.draw()) return;
    const width = Math.max(2, stdout.columns - 3);
    const height = stdout.rows;
    const wide = width >= 85 && steps.length > 0 && messages.detailTop === undefined;
    const elapsed = Math.floor((Date.now() - started) / 1000);
    const clock = `${Math.floor(elapsed / 60)}m ${elapsed % 60}s`;
    const role = goal.adaptive ? "Adaptive · "+state?.plan?.schedule?.strategy : !pair ? "" : pair.assignment ? "Builder" : "Planner";
    const stage = messages.running && messages.running.length>1 ? "Steps "+messages.running.join(" + ") : summarizing ? "Summarizing" : state?.review ? "Review" :
      steps.length ? (active ? `Step ${active} of ${steps.length}` : "Checking the plan") : "Step " + (goal.step + 1);
    const stageLabel = [summarizing ? "" : role, stage, clock].filter(Boolean).join(" · ");
    const rows: string[] = [];
    const put = (text: string) => rows.push(cells(text) > width ? clip(text, width) : text);
    if (messages.status && height >= 14) header(messages.status, width).forEach(put);
    if (height >= 20) put(rule(width));
    const goalLines = board ? [] : wrap(goalTitle(goal), width, height >= 22 ? 2 : 1);
    goalLines.forEach(line => put(bold(line)));
    put(accent(stageLabel));
    if(checks?.items.length&&height>=18&&!messages.fullChat)put(accent(goal.continuous?.rows.length?clip(requirementLine(goal.continuous),width):width>=68?verificationCounts(checks):
      "Built "+checks.built+"/"+checks.required.length+" · Checks "+checks.passed+"/"+checks.items.length+" · Failed "+checks.failed));
    if(checks&&height>=21&&!messages.fullChat){
      const stale=checks.gaps.filter(i=>i.status==="outdated").length;
      const joint=checks.items.filter(i=>i.check.workflow);
      if(stale||joint.length)put(accent([stale?stale+" checks need updating":"",joint.length?"Combined checks "+joint.filter(i=>i.status==="passed").length+"/"+joint.length:""].filter(Boolean).join(" · ")));
    }
    const detail = messages.detailTop !== undefined;
    const compact = height < 20;
    const quiet = Math.floor((Date.now() - changed) / 1000);
    const status = feed ? now : ordinary && quiet >= 12
      ? `Last update ${quiet}s ago: ${now}`
      : ordinary ? activity || now : [activity, now].filter(Boolean).join(" ");
    const pause = pair && !state ? "Ctrl+C Stop" : "Ctrl+C Pause";
    const keys = [pause, width >= 55 ? "Ctrl+D Detach" : "", messages.share && width >= 70 ? "Ctrl+K Copy" : "", steps.length ? (messages.readingPlan ? "Tab Chat" : "Tab Plan") : "",
      messages.readingPlan ? (detail ? "Esc Back" : "Enter Details") : "↑↓ Scroll",
      !messages.readingPlan && width >= 51 ? "Enter Send" : ""].filter(Boolean).join(width < 45 ? " " : "   ");
    const tokens = (messages.tokens?.toLocaleString("en-US") ?? "?") + " tokens";
    const pairedCounts = messages.roles && (pair || goal.adaptive)
      ? `Planner ${messages.roles.Planner.toLocaleString("en-US")}   Builder ${messages.roles.Builder.toLocaleString("en-US")}` : "";
    const reviewed = messages.roles?.Inspector ?? goal.specification?.inspection?.tokens;
    const counts = [pairedCounts, reviewed ? "Inspector " + reviewed.toLocaleString("en-US") : ""].filter(Boolean).join("   ");
    const footer = [pad(counts, width - cells(tokens)) + bold(tokens), rule(width), keys];
    if (counts && cells(counts) + cells(tokens) + 1 > width) {
      footer[0] = counts;
      footer.unshift(bold(tokens));
    }
    if (compact) footer.splice(footer.length - 2, 1);
    const notice = messages.share?.notice || messages.notice || (height>=16 && messages.recorded ? clip(messages.recorded(),width):"");
    if (notice) footer.unshift(notice);
    const available = () => height - rows.length - footer.length - 1;
    const add = (label: string, value: string) => {
      const wrapped = wrap(value, width - 11, compact ? 1 : 2);
      wrapped.forEach((s, i) => put(bold(pad(i ? "" : label, 11)) + s));
    };
    if (messages.fullChat) {
      // The chat below gets all available rows while the goal keeps running.
    } else if (feed?.expanded) {
      feed.rows(width,available()).forEach(put);
    } else if (steps.length) {
      if (!wide && !detail) wrap(status, width, compact ? 1 : 2).forEach(put);
      if (!compact && !feed) put("");
      const planWidth = wide ? Math.floor(width / 2) : width;
      const size = Math.max(1, Math.min(messages.readingPlan ? 14 : 7,
        available() - (messages.readingPlan ? 2 : feed ? (messages.chat.length ? 9 : 7) : 4)));
      const plan = planRows(size, planWidth);
      if (wide) {
        const right = [accent("Right now"), ...wrap(status, width - planWidth - 3, Math.max(1, size - 1))];
        const next = !summarizing && !reviewing && steps.find((_, i) => !checked.has(i + 1) && (ordinary ? i + 1 > active : i + 1 !== active));
        if (next && right.length + 2 <= size + 1) right.push("", bold("Next  ") + clip(next, width - planWidth - 9));
        for (let i = 0; i < Math.max(plan.length, right.length); i++) {
          put(pad(plan[i] ?? "", planWidth) + " │ " + (right[i] ?? ""));
        }
      } else plan.forEach(put);
    } else {
      add("Doing now", status);
      add("Finished", done);
      add("Still left", left);
    }
    if (!compact && !feed && available() >= 4) put("");
    if (feed && !detail && !feed.expanded && !messages.fullChat) {
      const room = available() - (messages.hasVisual ? Math.min(7,available()-1) : messages.chat.length ? 3 : 0);
      feed.rows(width, Math.min(10, room), true).forEach(put);
    } else if (!feed && ordinary && !detail && !messages.chat.length && available() >= 3) {
      if (board) {
        const previous = board.recent.filter(line => line !== now);
        if (!previous.length || available() >= 7) {
          put(accent("Your request"));
          wrap(goalTitle(goal), width, previous.length ? 2 : Math.min(4, available() - 1)).forEach(put);
          if (previous.length) put("");
        }
        if (previous.length && available() >= 2) {
          put(accent("Recent updates"));
          previous.slice(-Math.min(4, available() - 1)).forEach(text => put(clip("  " + text, width)));
        }
      } else {
        put(accent("Working together"));
        wrap("The planner makes a checklist. The builder does the work.", width, available()).forEach(put);
      }
    }
    const room = feed?.expanded || (ordinary && !messages.chat.length) ? 0 : available() - 1;
    if (room > 0) rows.push(...chatRows(room));
    while (available() > 0) put("");
    // Keep the keyboard shortcuts and input visible even on short terminals.
    rows.splice(Math.max(0, height - footer.length - 1));
    footer.slice(-Math.max(1, height - 1)).forEach(put);
    const prompt = width < 16 ? "› " : "Message › ";
    const draft = clip(messages.draft, width - cells(prompt), true);
    const output = rows.map(row => " " + row + "\x1b[K").join("\r\n");
    stdout.write("\x1b[H" + output + "\r\n " + accent(prompt) + draft + "\x1b[K");
  }

  const leaveScreen = live ? enterScreen() : undefined;
  if (live) {
    messages.refresh = draw;
    messages.scroll = scroll;
    stdout.on("resize", draw);
    draw();
  }
  else console.log(`Step ${goal.step + 1} · Your goal: ${goalTitle(goal)}\nDoing now: ${now}\nFinished: ${done}\nStill left: ${left}`);
  const timer = live ? setInterval(draw, 500) : undefined;

  function update(item: ThreadItem, completed: boolean) {
    if (item.type === "agent_message" && item.phase === "commentary" && /Visual:/i.test(item.text)) {
      const lines = item.text.split("\n");
      const diagrams = lines.filter(line => parseVisual(line));
      if (diagrams.length) {
        if (completed) {
          messages.hasVisual = true;
          for (const diagram of diagrams) addChat(messages, "Agent", diagram);
        }
        item = {...item, text:lines.filter(line => !diagrams.includes(line)).join("\n")};
        if (!item.text.trim()) {
          if (live) draw();
          return;
        }
      }
    }
    feed?.update(item, completed);
    if (item.type === "agent_message" && item.phase === "commentary" && item.text.trim()) {
      updatePlan(item.text);
      if (completed && feed && !summarizing) {
        for (const [n, result] of reports) {
          if (checked.has(n) && item.text.match(new RegExp("^Result " + n + ":", "im"))) {
            feed.stepReport(n, steps[n-1], result.action, result.check);
          }
        }
        const milestone = item.text.match(/^Finished:[ \t]*(.+)/im)?.[1]?.trim();
        if (!steps.length && milestone && !/^(nothing|none|not yet|—|-)/i.test(milestone)) feed.report("Progress", milestone);
      }
      changed = Date.now();
      const current = item.text.match(/^Now: *(.+)/im);
      const reply = item.text.match(/(?:^|\n)Reply:\s*(.+?)(?=\n(?:Now|Finished|Left|Plan|Result \d+):|$)/is);
      const plain = !current && !/^(Report|Finished|Left|Plan|Result \d+):/im.test(item.text);
      if (completed && item.id !== "summary" && (reply || (plain && messages.chat.at(-1)?.who === "You"))) {
        messages.notice = "";
        addChat(messages, "Agent", reply?.[1] || item.text);
      }
      if (current || (plain && !reply)) now = current?.[1] || item.text.replace(/^Report:.*$/gim, "").trim() || now;
      const finished = item.text.match(/^Finished:[ \t]*(.+)/im)?.[1]?.trim();
      if (finished && completed) {
        const placeholder=/^(?:(?:nothing|none)(?: (?:checked|verified|completed|done))?(?: (?:yet|so far))?|not yet|—|-)[.!…]*$/i.test(finished);
        if (!placeholder) done=finished;
        if (!summarizing) messages.onProgress?.(placeholder?"placeholder-ignored":"commentary");
      }
      left = item.text.match(/^Left: *(.+)/im)?.[1] || left;
      activity = "";
      if (current && completed) {
        if (finished && !/^(?:nothing|none|—|-|not yet)/i.test(finished)) note(finished);
        else if (current[1] && !/^Result /im.test(item.text)) note(current[1]);
      }
    } else if (item.type === "todo_list") {
      const completedTasks = item.items.filter(t => t.completed).map(t => t.text);
      const pending = item.items.filter(t => !t.completed).map(t => t.text);
      if (completedTasks.length) done = completedTasks.join(" · ");
      if (pending.length) {
        now = pending[0];
        left = pending.join(" · ");
      } else left = "Checking whether everything is finished.";
    } else if (ordinary && ["command_execution", "file_change", "web_search"].includes(item.type)) {
      changed = Date.now();
      if (item.type === "command_execution") {
        const failed = item.status === "failed" || (typeof item.exit_code === "number" && item.exit_code !== 0);
        activity = !completed ? "Running a command on your computer." : failed
          ? "A command did not finish successfully. Checking what happened."
          : "Reading the result of a command.";
        if (completed && failed) note("A command reported a problem.");
        if (completed && !failed) activity = "";
      } else if (item.type === "file_change") {
        activity = completed ? "Reviewing the file changes." : "Editing files.";
        if (completed) note(activity);
      } else activity = completed ? "Reading the search results." : "Searching the web.";
    } else if (item.type === "command_execution") {
      activity = completed ? "Reviewing the result." : "Working on your computer.";
    } else if (item.type === "file_change") {
      activity = completed ? "Checking the changes." : "Editing files.";
    } else if (item.type === "web_search") {
      activity = completed ? "Reviewing search results." : "Searching the web.";
    } else return;
    if (live) draw();
    else console.log(activity || `Doing now: ${now}\nFinished: ${done}\nStill left: ${left}`);
  }

  function stop() {
    messages.refresh = undefined;
    messages.scroll = undefined;
    clearInterval(timer);
    if (live) {
      stdout.off("resize", draw);
      leaveScreen?.();
    }
  }
  return { update, stop };
}
