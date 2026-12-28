import { remoteTerminal } from "../src/terminal/io.ts";
import { createTerminal } from "../src/terminal/terminal.ts";
import { output } from "../src/terminal/output.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { stripVTControlCharacters as strip } from "node:util";
import { layoutLine, messageLines, type Speaker } from "../src/terminal/messages.ts";
import { cells } from "../src/terminal/ui.ts";
import { addChat } from "../src/terminal/progress.ts";

function render(text: string, who: Speaker, width = 48) {
  const rows = messageLines(text, who).flatMap(line => layoutLine(line, width));
  assert.ok(rows.every(row => cells(row) <= width));
  return rows.map(strip);
}

test("every wrapped user row fills the band and user text stays literal", () => {
  const message = "Explain 会話 🎯\n# Example\nVisual: flow | Tasks | Add | Save";
  for (const width of [2, 8, 10, 23, 80]) {
    const rows = render(message, "You", width).slice(1);
    assert.ok(rows.every(row => cells(row) === width));
    if (width >= 23) assert.match(rows[0], /You › Explain 会話 🎯/);
    if (width === 80) assert.match(rows[2], /Visual: flow/);
  }
});

test("reply sections and paragraphs get one gap and list continuations line up", () => {
  assert.deepEqual(render("Intro\n## Steps\n1. Read the file\n2. Save\nDone\n\n\n**Next**\nCheck it", "Relay", 12),
    ["", "Relay", "Intro", "", "Steps", "1. Read the", "   file", "2. Save", "", "Done", "", "Next", "Check it"]);
  assert.deepEqual(render("First\r\n\r\nSecond", "Relay"), ["", "Relay", "First", "", "Second"]);
});

test("fences keep whitespace, Markdown and diagram syntax literal until a matching close", () => {
  const visual = "Visual: flow | Tasks | Add | Save";
  const rows = render("Example\n~~~~\n  # raw\n\n~~~\n" + visual + "\n~~~~\n" + visual, "Relay");
  assert.deepEqual(rows.slice(2, 8), ["Example", "", "│   # raw", "│ ", "│ ~~~", "│ " + visual]);
  assert.ok(rows.includes("Tasks"));
  assert.deepEqual(render("```\nabc def ghi\n```", "Relay", 8).slice(2,4), ["│ abc de", "│ f ghi"]);
});

test("goal chat keeps paragraphs and indentation across live updates", () => {
  const messages = { chat: [], draft: "", pending: [], notice: "" };
  addChat(messages, "Agent", "First\n\nSecond\n  - Detail");
  assert.deepEqual(messages.chat, [{who: "Agent", text: "First\n\nSecond\n  - Detail"}]);
});

test("live turns and restored history render identically after resizing", async () => {
  let frame = "";
  const client = remoteTerminal(data => { frame = data; }, () => {});
  const terminal = createTerminal();
  try {
    const question = "What should I check first?";
    const reply = "## Checks\n1. **Read** the file\n2. Test the changes\n```bash\nnpm test\n```";
    const answer = terminal.ask("› ");
    client.input.write(question + "\r");
    assert.equal(await answer, question);
    output.message("Relay", reply);
    client.resize(26, 18);
    const live = frame;
    assert.match(strip(live), /You › What/);
    assert.match(strip(live), /Relay\r\n Checks/);
    if (process.env.TERM !== "dumb" && !process.env.NO_COLOR) {
      assert.match(live, /48;5;\d+m You ›/);
      assert.doesNotMatch(live.slice(live.indexOf("Relay")), /48;5;/);
    } else assert.doesNotMatch(live, /48;5;/);
    terminal.restoreHistory([{who:"You", text:question, time:1}, {who:"Relay", text:reply, time:2}]);
    assert.equal(frame, live);
  } finally {
    terminal.close();
  }
});

test("bold and inline code wrap without leaking formatting into later rows", () => {
  const reply = "Use **two words** and `**raw**`.\n- __Next__ use `git status`";
  assert.deepEqual(render(reply, "Relay", 10).slice(2),
    ["Use two", "words and", "**raw**.", "", "- Next use", "  git", "  status"]);
  const rows = messageLines(reply, "Relay").flatMap(row => layoutLine(row, 10));
  if (process.env.TERM !== "dumb") {
    assert.equal(rows[2], "Use \x1b[1mtwo\x1b[0m");
    assert.equal(rows[3], "\x1b[1mwords\x1b[0m and");
  }
  assert.deepEqual(render("**One** and **two**", "Relay").slice(2), ["One and two"]);
  assert.deepEqual(render("x ** y, `unfinished", "Relay").slice(2), ["x ** y, `unfinished"]);
});

test("code labels replace fences only in replies and code stays literal", () => {
  const block = "```js\n  const x = `**raw**`;\n```\n**Done**";
  assert.deepEqual(render(block, "Relay").slice(2), ["╭ js", "│   const x = `**raw**`;", "", "Done"]);
  assert.ok(render(block, "You")[1].includes("```js"));
  assert.deepEqual(messageLines(block).flatMap(line => layoutLine(line, 48)), block.split("\n"));
});

test("reports open at the beginning and scroll to the full ending without echoing timestamps", async () => {
  let screen = "";
  const client = remoteTerminal(data => { screen = strip(data); }, () => {});
  const terminal = createTerminal();
  try {
    client.resize(44, 12);
    const selection = terminal.ask("Reports › ", [["07:14:52","Task complete","1","Complete","Finished","Task complete"]], "", true);
    client.input.write("\r");
    assert.equal(await selection, "1");
    assert.doesNotMatch(screen, /You › 07:14:52/);
    output.message("Report", "## First line\n" + "Details\n".repeat(45) + "Last line");
    assert.match(screen, /First line/);
    client.input.write("\x1b[F");
    assert.match(screen, /Last line/);
  } finally { terminal.close(); }
});

test("report selection previews distinct actions, filters on checks and keeps original numbering", async () => {
  const { reportChoice, ReportMenu } = await import("../src/terminal/report-menu.ts");
  const base = { time: 1, title: "Step 2 · Save tasks.", run: "r", step: 2 };
  const choices = [
    { ...base, text: "Added saving. Check · Saved a draft." },
    { ...base, text: "Verified reload. Check · Confirmed in Firefox." },
    { ...base, step: undefined, title: "Progress", text: "Fixed the warning.\nRetesting." },
  ].map(reportChoice);
  for (const width of [12, 32, 52, 80, 118]) {
    const rows = new ReportMenu().rows(choices, 1, width, 12);
    assert.ok(rows.length <= 12 && rows.every(row => cells(row) <= width + 2));
  }
  let screen = "";
  const client = remoteTerminal(data => { screen = strip(data); }, () => {});
  const terminal = createTerminal();
  try {
    client.resize(84, 22);
    const selection = terminal.ask("Reports › ", choices, "", true);
    assert.match(screen, /Step 2[^\n]*\n +Added saving/);
    assert.match(screen, /Step 2[^\n]*\n +Verified reload/);
    assert.match(screen, /Update[^\n]*\n +Fixed the warning/);
    assert.match(screen, /Saved a draft/);
    client.input.write("\x1b[B");
    assert.match(screen, /Confirmed in Firefox/);
    client.input.write("firefox");
    assert.doesNotMatch(screen, /Added saving/);
    client.input.write("\r");
    assert.equal(await selection, "2");
  } finally { terminal.close(); }
});

test("the reports list scrolls through every line of an oversized report without clipping", async () => {
  const { reportChoice } = await import("../src/terminal/report-menu.ts");
  const first = "First sentence. " + "Long description. ".repeat(50) + "Final detail.";
  const options = [first, "Last entry."].map((text, i) =>
    reportChoice({time:1, run:"saved", title:"Progress", text}, i));
  let screen = "";
  const client = remoteTerminal(data => { screen = strip(data); }, () => {});
  const terminal = createTerminal();
  try {
    client.resize(46, 13);
    const selection = terminal.ask("Reports › ", options, "", true);
    assert.match(screen, /First sentence/);
    assert.doesNotMatch(screen, /…|Last entry/);
    client.input.write("\x1b[<65;4;4M");
    assert.doesNotMatch(screen, /First sentence/);
    for (let i = 0; i < 6; i++) client.input.write("\x1b[6~");
    assert.match(screen, /Final detail\./);
    assert.match(screen, /Last entry\./);
    assert.doesNotMatch(screen, /…/);
    client.input.write("\x1b[H");
    assert.match(screen, /First sentence/);
    client.input.write("\x1b[F");
    client.input.write("\r");
    assert.equal(await selection, "2");
  } finally { terminal.close(); }
});
