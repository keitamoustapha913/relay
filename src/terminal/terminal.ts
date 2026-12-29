import { reviewName } from "../codex/approvals.ts";
import { approvalKey, drawApproval } from "./approval.ts";
import { modeLine, type Mode } from "./mode.ts";
import { ReportMenu } from "./report-menu.ts";
import { layoutLine, messageLines, type Speaker, type TranscriptLine } from "./messages.ts";
import { enterScreen } from "./screen.ts";
import { readKeys } from "./mouse.ts";
import type { Key } from "node:readline";
import { createInterface } from "node:readline/promises";
import { stdin, stdout, detach } from "./io.ts";
import { localFile, pasteGoalInput } from "../goals/goal-input.ts";
import { setDisplay } from "./output.ts";
import { PassThrough, Writable } from "node:stream";
import { accent, bold, cells, clip, header, highlight, pad, rule, withScrollbar, wrap, type Status } from "./ui.ts";

const goalHint = "All modes run autonomously. For modes 2–6, approve the plan once.";
const goalModes = [
  ["Default", "One model starts without plan approval."],
  ["Single model", "One model plans, builds and checks its work."],
  ["Planner + Builder", "The planner reviews each builder report and assigns the next step."],
  ["Optimized Pair", "The builder follows the plan with fewer planner check-ins."],
  ["Adaptive", "Relay chooses one model, a pair or two independent builders."],
  ["Delegate", "A Director supervises an Executor that performs every tool call."],
];

const commands = [
  ["/goal", "Start a goal", "Work"],
  ["/pair", "Plan and build one task"],
  ["/lean", "Use the optimized pair"],
  ["/delegate", "Use a Director and Executor for chat or one task"],
  ["/visual", "Explain with a diagram"],
  ["/new", "Start a fresh conversation", "Conversations"],
  ["/resume", "Continue a saved session"],
  ["/agent", "Start a background task · shared files"],
  ["/agents", "See agents in this project"],
  ["/recover", "Continue interrupted work"],
  ["/rename", "Name this session"],
  ["/compact", "Make room by summarizing the chat"],
  ["/copy", "Copy replies, code or diagrams"],
  ["/export", "Save or copy the conversation"],
  ["/handoff", "Prepare a project summary"],
  ["/backend", "Switch between Codex and Agents", "Settings and usage"],
  ["/model", "Choose model and reasoning effort"],
  ["/permissions", "Change what Relay can access"],
  ["/status", "See the current mode and where messages go"],
  ["/reports", "Read saved progress reports"],
  ["/tokens", "See context space and session usage"],
  ["/tokens details", "See model usage and saved history"],
  ["/exit", "End this session"],
];
const permissions = [
  ["read-only", "Read files without editing"],
  ["workspace", "Edit the workspace (default)"],
  ["full", "Files, commands and network as your user, no approval"],
  ["folder", "Workspace plus one folder (created if missing)"],
  ["ask", "You decide when Codex requests extra access"],
  ["auto", "Codex reviews eligible requests automatically"],
];

export const menu = permissions.map(([name, text], i) => `${i + 1}  ${reviewName(name) ?? name}  ${text}`).join("\n");

export function createTerminal(share?: import("../sharing/share.ts").Share, agent = "default") {
  const interactive = Boolean(stdin.isTTY && stdout.isTTY);
  // Route keys through the menu first. Readline still handles editing and history.
  const input = interactive ? new PassThrough() : stdin;
  // Readline edits the draft. Only the screen renderer moves the real cursor.
  const sink = new Writable({ write(_chunk, _encoding, done) { done(); } });
  const rl = createInterface({ input, output: interactive ? sink : stdout, terminal: interactive });
  const lines = rl[Symbol.asyncIterator]();
  let closed = false;
  rl.once("close", () => { closed = true; });
  let kind: string | string[][] = "";
  let options: string[][] = [];
  let reportMenu: ReportMenu | undefined;
  let focusLines = 0;
  let choices: string[][] = [];
  let index = 0;

  let stopKeys: (() => void) | undefined;
  let leaveScreen: (() => void) | undefined;
  let status: Status | undefined;
  let inputMode: Mode | undefined;
  let tokens = "";
  let welcome = false;
  let label = "› ";
  let activity: import("./activity.ts").Activity | undefined;
  function showActivity(value: NonNullable<typeof activity>) {
    if (!interactive) return () => {};
    activity = value;
    draw();
    const timer = setInterval(draw, 500);
    return () => {
      clearInterval(timer);
      activity = undefined;
      draw();
    };
  }
  let offset = 0;
  let page = 1;
  let messageWidth = 0;
  const history: TranscriptLine[] = [];
  function layout(line: TranscriptLine) {
    return layoutLine(line, messageWidth);
  }
  let transcript: string[] = [];
  function prompt(info: Status, usage: string, initial: boolean, mode?: Mode) {
    inputMode = mode;
    status = info;
    tokens = usage;
    welcome = initial;
    return interactive ? "› " : "";
  }

  function append(message: string, who?: Speaker, redraw = true) {
    welcome = false;
    const lines = messageLines(message, who);
    history.push(...lines);
    focusLines = who === "Report" || (who === "Relay" && /^## (✓ Task complete|Blocked ·|Paused)/.test(message)) ? lines.length : 0;
    if (messageWidth) {
      const added = lines.flatMap(layout);
      if (offset) offset += added.length;

      transcript.push(...added);
    }
    if (history.length > 5000) {
      history.splice(0, history.length - 5000);
      messageWidth = 0;
    }
    if (redraw) draw();
  }

  function restoreHistory(messages: readonly import("../sharing/conversation.ts").Message[]) {
    clearHistory();
    // Rebuild the scrollback in one pass. Each reply has its own code fences.
    messageWidth = 0;
    for (const {who,text} of messages) {
      append(text, who, false);
    }
    draw();
  }

  function clearHistory() {
    history.length = 0;
    focusLines = 0;
    transcript = [];
    offset = 0;
  }

  function menuRows(width: number, limit: number) {
    const query = rl.line.toLowerCase();
    choices = [];
    if (kind === "commands" && query.startsWith("/")) {
      choices = commands.filter(([name]) => name.startsWith(query));
    } else if (options.length) {
      if (reportMenu) {
        const exact = options.find(row => row[2] === query);
        choices = exact ? [exact] : options.filter(row => row.some(field => field.toLowerCase().includes(query)));
        if (!choices.length && limit > 0) return [" " + clip("No matching reports. Edit the filter or press Esc.", width)];
      } else choices = options.filter(([name, text, id], i) =>
        query === String(i + 1) || (id ? text.toLowerCase().includes(query) : name.toLowerCase().startsWith(query)));
    }
    if (!choices.length || limit < 1) return [];
    index = Math.min(index, choices.length - 1);
    if (reportMenu) return reportMenu.rows(choices, index, width, limit);
    const groups = kind === "commands" && choices.length === commands.length && limit >= commands.length + 3;
    const descriptions = options.length && choices.length * 2 <= limit
      ? choices.map(([, text]) => wrap(text, width - 6, 2)) : [];
    const stacked = descriptions.length > 0 && width >= 25 &&
      descriptions.reduce((n, lines) => n + lines.length + 1, 0) <= limit;
    const start = Math.max(0, index - limit + 1);
    const rows: string[] = [];
    for (let i = start; i < Math.min(start + limit, choices.length); i++) {
      const [name, text, group] = choices[i];
      if (groups && group) {
        if (rows.length && limit >= commands.length + 5) rows.push("");
        rows.push(" " + accent(group));
      }
      const number = options.length ? (options.indexOf(choices[i]) + 1) + "  " : "";
      const label = number + (kind==="permissions" ? reviewName(name) ?? name : name);
      const item = stacked ? label : pad(label, Math.max(15, cells(label) + 2)) + text;
      const row = clip((i === index ? "› " : "  ") + item, width);
      rows.push(" " + (i === index ? highlight(pad(row, width)) : row));
      if (stacked) {
        rows.push(...descriptions[i].map(line => "       " + line));
        if (descriptions.length <= 5 && descriptions.length * 4 <= limit) rows.push("");
      }
    }
    return rows;
  }

  function draw() {
    if (!interactive || closed || drawApproval() || goalKey || share?.draw()) return;
    const width = Math.max(2, stdout.columns - 3);
    const height = stdout.rows;
    const top = status && height >= 7 && width >= 18 ? header(status, width).map(line => " " + line) : [];
    const longLabel = cells(label) > width - 3;
    const question = longLabel ? wrap(label, width, Math.max(1, height - top.length - 4)).map(row => " " + bold(row)) : [];
    const indicator: string[] = [];
    if (height >= 6) {
      if (activity) indicator.push(" " + accent(clip(activity.role === "Planner" ? "● Preparing goal plan" : "● Working on request", width)));
      else if (inputMode && (kind === "commands" || kind === "review")) indicator.push(" " + modeLine(inputMode, width));
    }
    const room = Math.max(0, height - top.length - question.length - indicator.length - 3);
    const heading = kind === "goalModes" && room > 1
      ? wrap(goalHint, width, room - 1).map(line => " " + accent(line)) : [];
    const menu = [...heading, ...menuRows(width, room - heading.length)];
    const live = activity?.rows(width, Math.min(activity.expanded ? room : 10, room - menu.length - 2)).map(row => " " + row) ?? [];
    const available = room - menu.length - live.length;
    page = Math.max(1, available - 1);
    if (messageWidth !== width) {
      messageWidth = width;
      transcript = history.flatMap(layout);
    }
    // Start a long result at its heading. Page Down and End still reach the last line.
    if (focusLines && !offset && available > 0) {
      const height = history.slice(-focusLines).flatMap(layout).length;
      offset = Math.max(0, height - available);
      focusLines = 0;
    }
    offset = Math.min(offset, Math.max(0, transcript.length - available));
    const end = transcript.length - offset;
    const first = Math.max(0,end-available);
    const body = withScrollbar(transcript.slice(first,end),width,first,transcript.length).map(line => " " + line);
    if (welcome && !activity && !menu.length && available >= 10 && width >= 37) {
      body.push("", " " + bold("What would you like to do?"), "",
        " " + clip("Folder   " + process.cwd(), width),
        " Access   Can edit this folder.", "",
        " " + accent("/goal   ") + "Start a goal and track it",
        " " + accent("/resume ") + "Continue a saved session",
        " " + accent("/backend") + " Switch between Codex and Agents");
    }
    while (body.length < available) body.push("");
    let hint = kind === "commands" ? "/ Commands    Enter Send" : "Enter Send";
    const fix = kind === "commands" && correction(rl.line);
    if (menu.length) {
      hint = kind === "commands" ? "↑↓ Move   Tab Complete   Enter Choose   Esc Back" : "↑↓ Move    Enter Choose    Esc Back";
      if (reportMenu) hint = "↑↓ Select   Wheel / PgUp PgDn Scroll   Type to filter   Enter Details   Esc Back";
      if (width < cells(hint)) hint = kind === "commands" ? "↑↓ Move  Tab Fill  Enter OK  Esc Back" : "↑↓ Move  Enter OK  Esc Back";
    } else if (fix) {
      hint = "Tab to correct to " + fix;
    } else if (transcript.length > available) {
      const scroll = width < 57 ? "Wheel / Shift+↑↓" : "Wheel / Shift+↑↓ Scroll   Page Up/Down";
      const below = offset + (offset === 1 ? " line below" : " lines below");
      hint = offset ? "End Latest · " + below + "   " + scroll : "/ Commands   " + scroll;
    }
    if (activity && !menu.length && detach) hint = "Ctrl+D Detach · relay attach"+(agent === "default" ? "" : " "+agent)+" to return";
    if (!menu.length && share?.notice) hint = share.notice;
    else if (kind === "commands" && !menu.length && share && width >= cells(hint) + cells(tokens) + 22 && !fix) hint += "   Ctrl+Y Copy last";
    if (!menu.length && !activity && !offset && !share?.notice && !fix &&
        cells(hint) + cells(tokens) + 2 > width && cells(tokens) + 12 <= width) hint = "/ Commands";
    const footer = cells(hint) + cells(tokens) + 2 <= width ? pad(hint, width - cells(tokens)) + tokens : clip(hint, width);
    const prefix = longLabel ? "› " : label;
    const space = width - cells(prefix);
    const before = clip(rl.line.slice(0, rl.cursor), rl.cursor < rl.line.length ? Math.max(1, space - 4) : space, true);
    const after = clip(rl.line.slice(rl.cursor), space - cells(before));
    const rows = [...top, ...body, ...live, ...menu, ...question, " " + footer, " " + rule(width),
      ...indicator, " " + accent(prefix) + before + after].slice(-height);
    const cursor = 2 + cells(prefix) + cells(before);
    stdout.write("\x1b[H" + rows.map(row => row + "\x1b[K").join("\r\n") + `\x1b[${height};${cursor}H`);
  }

  let pausePrompt:(()=>void)|undefined;
  let goalKey: ((text: string, key: Key) => void) | undefined;

  let paste: string | undefined;
  const blocks = new Map<string, string>();
  function enteringGoal() {
    return kind === "goal" || (kind === "commands" && /^\/(?:goal|pair|lean)(?:\s|$)/.test(rl.line));
  }
  function insertPaste(value: string) {
    value = value.replace(/\r\n?/g, "\n").replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, " ");
    if (enteringGoal() && localFile(value.trim())) {
      const file = value.trim();
      const quote = file.includes('"') ? "'" : '"';
      value = " " + quote + file + quote + " ";
    }
    if (value.includes("\n")) {
      const label = `[Pasted text ${blocks.size + 1}]`;
      blocks.set(label, value);
      rl.write(label);
    } else if (value) rl.write(value);
  }

  function onKey(text: string, key: Key) {
    if (approvalKey(key)) return;
    if (share?.key(key)) return;
    if (detach && paste === undefined && key.ctrl && key.name === "d") return detach();
    if (pausePrompt && key.ctrl && key.name==="c")return pausePrompt();
    if (goalKey) return goalKey(text, key);
    if (share && paste === undefined && key.ctrl && key.name === "y" && !rl.line) return share.open("quick");
    if (share && paste === undefined && key.ctrl && key.name === "k" && !rl.line) return share.open("/copy");
    if (share && paste === undefined && (key.name === "return" || key.name === "enter") &&
        /^\/(copy|export|handoff)$/.test(rl.line.trim())) {
      const command = rl.line.trim();
      rl.write(null,{ctrl:true,name:"e"});
      rl.write(null,{ctrl:true,name:"u"});
      choices = [];
      index = 0;
      return share.open(command);
    }
    const wheel = key.name === "wheelup" || key.name === "wheeldown";
    const direction = key.name === "wheelup" ? "up" : key.name === "wheeldown" ? "down" : key.name;
    if (activity?.key(direction,key.ctrl)) return draw();
    if (wheel && paste !== undefined) return;
    if (key.name === "paste-start") {
      paste = "";
      return;
    }
    if (paste !== undefined) {
      if (key.name === "paste-end") {
        insertPaste(paste);
        paste = undefined;
        draw();
      } else paste += text ?? "";
      return;
    }
    if (key.ctrl && key.name === "v" && enteringGoal()) {
      try {
        insertPaste(pasteGoalInput());
      } catch {
        append("Could not paste. Drop a file here or type its path.");
        rl.prompt(true);
      }
      draw();
      return;
    }
    if (reportMenu && choices.length && key.name &&
        (wheel || ["pageup", "pagedown", "home", "end"].includes(key.name) ||
         (key.shift && (direction === "up" || direction === "down")))) {
      index = reportMenu.scroll(key.name);
      return draw();
    }
    if (wheel || (key.shift && (direction === "up" || direction === "down"))) {
      const lines = wheel ? 3 : 1;
      offset = Math.max(0,offset + (direction === "up" ? lines : -lines));
      return draw();
    }
    if (key.name === "end" && offset) {
      offset = 0;
      return draw();
    }
    if (key.name === "pageup" || key.name === "pagedown") {
      offset = Math.max(0, offset + (key.name === "pageup" ? page : -page));
      return draw();
    }
    if (kind === "commands" && key.name === "tab" && rl.line.startsWith("/")) {
      const completed = choices[index]?.[0] ?? correction(rl.line);
      if (completed) {
        rl.write(null, {ctrl:true, name:"e"});
        rl.write(null, {ctrl:true, name:"u"});
        rl.write(completed);
        index = 0;
        draw();
      }
      return;
    }
    const items = choices;
    choices = [];
    if (items.length && (key.name === "up" || key.name === "down")) {
      index = (index + (key.name === "up" ? -1 : 1) + items.length) % items.length;
    } else {
      const enter = key.name === "return" || key.name === "enter";
      if ((items.length && enter) || (key.name === "escape" && (items.length || options.length))) {
        rl.write(null, { ctrl: true, name: "e" });
        rl.write(null, { ctrl: true, name: "u" });
        if (enter) {
          const item = items[index];
          rl.write(options.length && item[2] ? String(options.indexOf(item) + 1) : item[0]);
        }
        if (enter || options.length) rl.write("\r");
      } else {
        rl.write(text, key);
      }
      index = 0;
      if (enter || closed || (key.name === "escape" && options.length)) return;
    }
    draw();
  }

  if (interactive) {
    leaveScreen = enterScreen();
    setDisplay(append);
    stdout.on("resize", draw);
    stdin.setRawMode(true);
    stopKeys = readKeys(stdin,onKey);
    rl.on("SIGINT", () => rl.close());
  }

  async function ask(prompt: string, picker: string | string[][] | Mode = "", current = "", reports = false): Promise<string | undefined> {
    if (typeof picker === "object" && !Array.isArray(picker)) {
      inputMode = picker;
      kind = "review";
    } else kind = picker;
    reportMenu = reports ? new ReportMenu() : undefined;

    options = Array.isArray(picker) ? picker : picker === "permissions" ? permissions : picker === "basicPermissions" ? permissions.slice(0,4) : picker === "goalModes" ? goalModes : [];
    if (!interactive && picker === "goalModes") console.log(goalHint);
    index = Math.max(0, options.findIndex(([name]) => name === current));
    if (!interactive) options.forEach(([name, text], i) => console.log(i + 1, picker==="permissions" ? reviewName(name) ?? name : name, text));
    if (!closed) {
      label = prompt;
      rl.setPrompt(interactive ? "" : prompt);
      rl.prompt();
      if (interactive) draw();
    }
    const allowPaste = interactive && (kind === "goal" || kind === "commands");
    if (allowPaste) stdout.write("\x1b[?2004h");
    const line = await lines.next();
    if (interactive) {
      offset = 0;
      choices = [];
      label = "› ";
    }
    if (allowPaste) stdout.write("\x1b[?2004l");
    kind = "";
    reportMenu = undefined;
    const answer = line.value?.replace(/\[Pasted text \d+\]/g, (label: string) => blocks.get(label) ?? label).trim();
    blocks.clear();
    const selected = options.find(([name, , id], i) => (!id && name === answer) || String(i + 1) === answer);
    options = [];
    if (interactive && line.value && !reports) append(selected?.[0] ?? line.value, "You");
    else if (interactive) draw();
    return selected?.[2] ?? selected?.[0] ?? answer;
  }

  function close() {
    rl.close();
    if (interactive) {
      setDisplay();
      stdout.off("resize", draw);
      stopKeys?.();
      stdin.setRawMode(false);
      stdin.pause();
      leaveScreen?.();
    }
  }

  return { ask, close, draw, showActivity, clearHistory, restoreHistory, prompt, interactive, onPromptPause(handler?:()=>void){pausePrompt=handler;}, onGoalKey(handler?: typeof goalKey) { goalKey = handler; if (!handler) draw(); } };
}

// Only offer a unique one-letter fix. Never change arguments or run it on Tab.
export function correction(line: string) {
  const word = line.toLowerCase();
  if (!/^\/[a-z]{3,}$/.test(word) || commands.some(([name]) => name.startsWith(word))) return;
  const matches = commands.filter(([name]) => {
    let i = 0;
    while (i < word.length && word[i] === name[i]) i++;
    if (name.length !== word.length) {
      return name.slice(i + 1) === word.slice(i) || word.slice(i + 1) === name.slice(i);
    }
    return word.slice(i + 1) === name.slice(i + 1) ||
      (word[i] === name[i + 1] && word[i + 1] === name[i] && word.slice(i + 2) === name.slice(i + 2));
  });
  return matches.length === 1 ? matches[0][0] : undefined;
}
