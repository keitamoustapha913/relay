import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { stripVTControlCharacters } from "node:util";
import { clip, cells, header, wrap } from "../src/terminal/ui.ts";

test("terminal width respects combining characters, emoji and pasted control codes", () => {
  assert.equal(clip("会話abc", 5), "会話…");
  assert.equal(clip("old 🎯", 3, true), "…🎯");
  assert.equal(clip("\x1b[2Je\u0301", 1), "e\u0301");
  assert.deepEqual(wrap("abc de 文字", 4), ["abc", "de", "文字"]);
  assert.deepEqual(wrap("abcdefghijk", 4, 2), ["abcd", "efg…"]);
});

test("status retains permissions and context with long session names", () => {
  for (const width of [37, 53, 93]) {
    const lines = header({ name: "会話".repeat(90), access: "workspace", model: "Astra · medium", remaining: "78%" }, width);
    assert.ok(lines.every(row => cells(row) === width));
    assert.match(stripVTControlCharacters(lines[0]), /◇ Relay  /);
    assert.match(stripVTControlCharacters(lines[0]), /Workspace$/);
    assert.match(lines[1], /78%/);
  }
});

test("goal display adapts to resizing, supports history and details, and restores terminal", () => {
  // Isolate the simulated TTY so the test runner keeps its own stdout.
  const result = execFileSync(process.execPath, ["--input-type=module", "-e", `
    import {liveProgress} from '../src/terminal/progress.ts';
    import {Activity} from '../src/terminal/activity.ts';
    import assert from 'node:assert/strict';
    import {stripVTControlCharacters as strip} from 'node:util';
    import {cells} from '../src/terminal/ui.ts';
    const out = process.stdout;
    Object.assign(out, {isTTY:true, columns:96, rows:24});
    process.stdin.isTTY = true;
    const write = out.write.bind(out);
    let screen = "", events = "";
    out.write = data => {events += data;screen = strip(data);return true};
    const messages = {activity:new Activity("test",()=>null),chat:Array.from({length:40},(_,i)=>({who:"You",text:"Chat line "+i})),
      draft:"Draft", tokens:42, status:{model:"Luna · medium",access:"workspace",name:"Daily",remaining:"80%"}};
    const panel = liveProgress({objective:"Test goal", step:0, specification:{inspection:{tokens:12}}, autonomous:{approved:true,
      plan:{steps:["First","Second","Third"]}, evidence:["Passed"]}},messages);
    try {
      assert.match(screen, /Right now/);
      panel.update({type:"agent_message",phase:"commentary",text:"Now: Checking the last step.\\nPlan: 3 | 1,2\\nResult 2: Saved tasks | Reopened the page"}, true);
      panel.update({type:"command_execution",command:"npm test",id:"a"},false);
      assert.match(screen,/Latest report · Step 2/);
      assert.match(screen,/Running tests/);
      messages.activity.key("g",true);
      messages.refresh();
      assert.match(screen,/Activity · ↑↓ Scroll/);
      messages.activity.key("escape");
      messages.refresh();
      messages.scroll('wheelup');
      assert.match(screen,/3 more below/);
      assert.match(screen,/█/);
      messages.scroll('wheeldown');
      assert.match(screen,/Chat line 39/);
      messages.scroll('home');
      assert.match(screen,/Chat line 0/);
      messages.scroll('end');
      assert.match(screen,/Chat line 39/);
      messages.scroll('tab'); messages.scroll('home'); messages.scroll('enter');
      assert.match(screen,/How it checked.*[\\s\\S]*Passed/);
      messages.scroll('escape'); messages.scroll('tab');
      panel.update({type:"agent_message",phase:"commentary",text:"Reply: Your list is local.\\nVisual: flow | Saving tasks | Add | Save | Reopen"}, true);
      assert.equal(messages.hasVisual,true);
      assert.equal(messages.chat.at(-1).text, "Your list is local.");
      messages.fullChat=true;
      messages.refresh();
      assert.match(screen,/Saving tasks/);
      assert.match(screen,/──▶/);
      assert.doesNotMatch(screen,/Visual: flow/);
      messages.fullChat=false;
      for(const width of [40,56,96]){
        out.columns = width; out.emit("resize");
        assert.equal(screen.includes("Right now"), width===96);
        assert.match(screen, /Inspector 12/);
        assert.match(screen, /42 tokens/);
        assert.match(screen, /Ctrl\\+C Pause/);
        assert.match(screen, /Message › Draft/);
        const lines=screen.split("\\r\\n");
        assert.equal(lines.length,24);
        assert.ok(lines.every(line=>cells(line)<width));
      }
    } finally {panel.stop()}
    assert.ok(events.includes('\\x1b[?1049h') && events.endsWith('\\x1b[?1049l'));
    write("ok");
  `], { cwd: import.meta.dirname, encoding: "utf8" });
  assert.equal(result, "ok");
});
test("standalone pair shows live steps, checks, quiet time, chat and the handoff", () => {
  const result = execFileSync(process.execPath, ["--input-type=module", "-e", `
    import {liveProgress, addChat} from '../src/terminal/progress.ts';
    import {createBoard} from '../src/pair/pair-board.ts';
    import assert from 'node:assert/strict';
    import {stripVTControlCharacters as strip} from 'node:util';
    const out = process.stdout;
    Object.assign(out, {isTTY:true, columns:108, rows:24});
    process.stdin.isTTY = true;
    const write = out.write.bind(out);
    let screen = "", time=100;
    Date.now=()=>time;
    out.write = data => {screen=strip(data);return true};
    for (const optimized of [true,false]) {
      const board=createBoard("A postcard", ["Write a greeting","Check the spelling"], "Write a short note");
      const pair={optimized, board, assignment:"Write the text"};
      const goal={objective:"Create a postcard", step:0, pair};
      const messages={chat:[],draft:"",status:{model:"Luna",access:"workspace",name:board.title,remaining:"90%"}};
      let panel=liveProgress(goal,messages);
      try {
        assert.match(screen,/Checklist · 1\\/4 done/);
        assert.equal(screen.includes("Chat ·"),false);
        panel.update({type:"agent_message",phase:"commentary",text:"Now: Reading the greeting.\\nPlan: 3 | 1,2\\nResult 2: Wrote a greeting | Read it back"}, true);
        assert.match(screen,/2\\/4 done/);
        assert.match(screen,/Now +3. Check the spelling/);
        panel.update({type:"agent_message",phase:"commentary",text:"Plan: 2 | 1\\nResult 3: Checked a different thing | Passed"},true);
        assert.equal(board.results[3],undefined);
        assert.equal(board.results[2],undefined);
        panel.update({type:"agent_message",phase:"commentary",text:"Plan: 3 | 1,2\\nResult 2: Rewrote the greeting | Read it back"},true);
        time+=19000;messages.refresh();assert.match(screen,/Last update 19s ago/);
        messages.scroll("tab");messages.scroll("up");messages.scroll("enter");
        assert.match(screen,/Read it back/);
        messages.scroll("escape");messages.scroll("tab");
        addChat(messages,"You","Keep it brief");messages.refresh();
        assert.match(screen,/Keep it brief/);
        assert.match(screen,/Ctrl\\+C Stop/);
      } finally {panel.stop()}
      pair.assignment=undefined;pair.report="report";pair.ready=true;
      panel=liveProgress(goal,messages);
      try {
        assert.match(screen,/Now +4. Review the result/);
        assert.match(screen,/2\\/4 done/);
        assert.match(screen,/Keep it brief/);
      } finally {panel.stop()}
    }
    write("ok");
  `], { cwd: import.meta.dirname, encoding: "utf8" });
  assert.equal(result, "ok");
});

test("returning from live goals keeps the harness on its own screen until exit", () => {
  const output = execFileSync(process.execPath, ["--input-type=module", "-e", `
    import {enterScreen} from '../src/terminal/screen.ts';
    import {liveProgress} from '../src/terminal/progress.ts';
    Object.assign(process.stdout, {isTTY:true, columns:96, rows:24});
    process.stdin.isTTY = true;
    const leave = enterScreen();
    for (let i=0; i<2; i++) {
      const panel = liveProgress({objective:"Test goal", step:0}, {chat:[], draft:""});
      panel.stop();
    }
    process.stdout.write("Back at prompt");
    leave();
    leave();
  `], { cwd: import.meta.dirname, encoding:"utf8"});
  assert.equal(output.split("\x1b[?1049h").length - 1, 1);
  assert.equal(output.split("\x1b[?1049l").length - 1, 1);
  assert.ok(output.indexOf("Back at prompt") < output.indexOf("\x1b[?1049l"));
});

test("the draft stays below menus and scrolling output, including after resizing", () => {
  execFileSync(process.execPath, ["--input-type=module", "-e", `
    import assert from "node:assert/strict";
    import {stripVTControlCharacters as strip} from "node:util";
    import {createTerminal, correction} from "../src/terminal/terminal.ts";
    import {output} from "../src/terminal/output.ts";
    const {stdin, stdout} = process;
    Object.assign(stdout, {isTTY:true, columns:80, rows:24});
    Object.assign(stdin, {isTTY:true, setRawMode() {}});
    let frame = "";
    stdout.write = chunk => {
      if (chunk.startsWith("\\x1b[H")) frame = chunk;
      return true;
    };
    const send = text => stdin.emit("data",Buffer.from(text));
    const key = (name, text = "", ctrl = false) => send(({
      down:"\\x1b[B", tab:"\\t", escape:"\\x1b", pageup:"\\x1b[5~", pagedown:"\\x1b[6~", end:"\\x1b[F"
    })[name] ?? (ctrl ? "\\x15" : text));
    const type = text => { for (const char of text) key(char, char); };
    function check(draft) {
      const rows = strip(frame).split("\\r\\n");
      assert.equal(rows.length, stdout.rows);
      assert.equal(rows.at(-1), " › " + draft);
      return rows.slice(0, -1).join("\\n");
    }
    const term = createTerminal();
    const label = term.prompt({name:"Test", access:"workspace", model:"Test", remaining:"100%"}, "0 tokens", true);
    const answer = term.ask(label, "commands");
    type("/");
    assert.match(check("/"), /Start a goal/);
    key("down");
    key("tab");
    check("/pair");
    key("escape"); await new Promise(resolve => setTimeout(resolve,600));
    type("/gaol");
    assert.match(check("/gaol"), /Tab to correct/);
    key("tab");
    check("/goal");
    key("escape"); await new Promise(resolve => setTimeout(resolve,600));
    assert.equal(correction("/exit now"), undefined);
    assert.equal(correction("/gool"), "/goal");
    assert.equal(correction("/goal extra"), undefined);
    output.log("Other session");
    term.restoreHistory([{who:"You",text:"How does saving work?"},{who:"Relay",text:"Here is the answer.\\nVisual: flow | Tasks | Add | Save"}]);
    const restored = check("");
    assert.match(restored,/› How does saving work/);
    assert.match(restored,/Here is the answer/);
    assert.match(restored,/──▶/);
    assert.doesNotMatch(restored,/Other session|Visual: flow/);
    type("unfinished draft");
    output.log(Array.from({length:36}, (_,i) => "Line " + i).join("\\n"));
    assert.match(check("unfinished draft"), /Line 35/);
    assert.match(check("unfinished draft"), /Line 35 +█/);
    send("\\x1b[1;2A");
    assert.match(check("unfinished draft"), /1 line below/);
    send("\\x1b[1;2B");
    assert.match(check("unfinished draft"), /Line 35/);
    send("\\x1b[<64;1");
    send("5;5M\\x1b[<0;4;5M\\x1b[<0;4;5m");
    assert.match(check("unfinished draft"), /3 lines below/);
    send("\\x1b[<65;15;5M");
    assert.match(check("unfinished draft"), /Line 35/);
    send("\\x1b[<64;10;3M\\x1b[<64;10;3M");
    assert.match(check("unfinished draft"), /6 lines below/);
    output.log("New message");
    assert.match(check("unfinished draft"), /7 lines below/);
    key("end");
    assert.match(check("unfinished draft"), /New message/);
    key("pageup");
    assert.doesNotMatch(check("unfinished draft"), /Line 35/);
    key("pagedown");
    assert.match(check("unfinished draft"), /Line 35/);
    key("u", "", true);
    type("/per");
    Object.assign(stdout, {rows:10, columns:40});
    stdout.emit("resize");
    assert.match(check("/per"), /permissions/);
    key("tab");
    check("/permissions");
    key("return", "\\r");
    assert.equal(await answer, "/permissions");
    term.close();
  `], { cwd: import.meta.dirname, stdio:["pipe","pipe","inherit"]});
});

test("resumed goals retain verified progress across placeholders and allow real corrections",()=>{
  const output=execFileSync(process.execPath,["--input-type=module","-e",`
    import {liveProgress} from "../src/terminal/progress.ts";
    const panel=liveProgress({objective:"Collect pages",status:"paused",step:1,
      reconciled:{verified:"Pages 1 through 2 are recorded in receipts.jsonl."}},
      {chat:[],draft:"",onProgress:s=>console.log("source",s)});
    for(const text of ["Nothing yet","None","Not yet.","Nothing checked yet.","Receipt 2 is invalid"]){
      panel.update({type:"agent_message",id:text,phase:"commentary",text:"Now: Checking receipts\\nFinished: "+text+"\\nLeft: Verify results"},true);
    }
    panel.stop();
  `],{cwd:import.meta.dirname,encoding:"utf8"});
  assert.equal(output.match(/Finished: Pages 1 through 2/g)?.length,5);
  assert.equal(output.match(/source placeholder-ignored/g)?.length,4);
  assert.match(output,/Finished: Receipt 2 is invalid/);
});
