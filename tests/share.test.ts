import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(),"relay-share-"));
process.env.CODEX_HOME = home;
after(() => rmSync(home,{recursive:true,force:true}));
const { Conversation, parts, transcript, userPrompt } = await import("../src/sharing/conversation.ts");
const { Share } = await import("../src/sharing/share.ts");
const { saveExport } = await import("../src/sharing/clipboard.ts");

test("copy original code, preserve diagram spacing and keep code examples literal", () => {
  const block = "function hello() {\n  return '世界';\n}";
  const visual = "Visual: flow | Save | Add | Store | Reopen";
  const text = ["\x1b[31mHello\x1b[0m","~~~ts",block,"~~~",visual,"```",visual,"```"].join("\n");
  const result = parts(text,true);
  assert.deepEqual(result.code,[block,visual]);
  assert.equal(result.visuals.length,1);
  assert.match(result.visuals[0],/──▶/);
  assert.ok(result.visuals[0].includes("  Add  "));
  assert.doesNotMatch(result.text,/\x1b/);
  assert.match(result.text,/```text/);
});

test("save complete original messages before and after the thread gets an ID", () => {
  let id: string | null = null;
  const chat = new Conversation(()=>id);
  chat.add("You","What changed?");
  id = "first";
  const long = "a\n".repeat(5100)+"Last line";
  chat.add("Relay",long);
  const resumed = new Conversation(()=>id);
  resumed.reset(home);
  assert.equal(resumed.messages[1].text,long);
  assert.equal(resumed.messages[0].text,"What changed?");
  const file = saveExport(transcript(resumed.messages),"md",home);
  assert.ok(readFileSync(file,"utf8").includes(long));
  assert.equal(statSync(file).mode & 0o777,0o600);
  id = null;
  resumed.reset(home);
  assert.equal(resumed.messages.length,0);
});

test("recovery skips tools, instructions and planner payloads in older sessions", () => {
  const folder = join(home,"sessions","2026","12","23");
  mkdirSync(folder,{recursive:true});
  const data = [
    ["user_message","Hello\nFor substantial tasks only, give short plain-language commentary."],
    ["exec_command_end","internal command"],
    ["agent_message","Hi!"],
    ["user_message","Goal: secret instructions"],
    ["agent_message","internal JSON"]
  ].map(([type,message]) => JSON.stringify({type:"event_msg",payload:{type,message}}));
  writeFileSync(join(folder,"test-old.jsonl"),data.join("\n"));
  const chat = new Conversation(()=>"old");
  chat.reset(home);
  assert.deepEqual(chat.messages.map(m=>m.text),["Hello","Hi!"]);
});

test("quick copy, ordered multiple messages and clipboard fallback",async () => {
  const chat = new Conversation(()=>null);
  chat.add("You","First");
  chat.add("Relay","Second");
  let value = "";
  const share = new Share(chat,async text=>{value=text;return true});
  share.open("quick");
  await Promise.resolve();
  assert.equal(value,"Second");
  share.open("/copy");
  for (const name of ["down","down","return","space","down","space","return"]) share.key({name});
  await Promise.resolve();
  assert.equal(value,"You\nFirst\n\nRelay\nSecond");
  const fallback = new Share(chat,async ()=>false);
  fallback.open("quick");
  await Promise.resolve();
  assert.ok(fallback.active);
  fallback.key({name:"escape"});
  assert.ok(!fallback.active);
});

test("handoff includes recorded evidence and next action without marking gaps complete", () => {
  const chat = new Conversation(()=>null);
  chat.goal = {objective:"Build a list",step:1,status:"paused",references:[],
    note:{current:"Built list",verified:"Opened page",remaining:"Save tasks",next:"Test saving",decisions:"Local only"},
    autonomous:{revisions:[],approved:"plan.md",plan:{steps:["Build","Save"],understanding:"List",needs:[]},evidence:["Opened page",""]}};
  const handoff = chat.handoff();
  assert.match(handoff,/\[x\] Build/);
  assert.match(handoff,/\[ \] Save/);
  assert.match(handoff,/Test saving/);
});

test("a live goal keeps receiving updates while the copy menu protects the draft", async () => {
  const {execFileSync} = await import("node:child_process");
  execFileSync(process.execPath,["--input-type=module","-e",`
    import {liveProgress} from '../src/terminal/progress.ts';
    import {Conversation} from '../src/sharing/conversation.ts';
    import {Share} from '../src/sharing/share.ts';
    import assert from 'node:assert/strict';
    import {stripVTControlCharacters as strip} from 'node:util';
    const out = process.stdout;
    Object.assign(out,{isTTY:true,columns:96,rows:24});
    process.stdin.isTTY = true;
    let screen = "", copied = "";
    out.write = data => { screen = strip(data); return true };
    const chat = new Conversation(()=>null);
    chat.add("Relay","First message");
    const share = new Share(chat,async text=>{copied=text;return true});
    const messages = {chat:[],draft:"Do not lose this",share};
    const panel = liveProgress({objective:"Run tests",step:0},messages);
    try {
      share.refresh = messages.refresh;
      share.open("/copy");
      panel.update({type:"agent_message",phase:"commentary",text:"Now: Checking the last file"},true);
      assert.match(screen,/Latest response/);
      share.key({name:"return"});
      await Promise.resolve();
      assert.equal(copied,"First message");
      assert.match(screen,/Checking the last file/);
      assert.match(screen,/Do not lose this/);
      assert.match(screen,/Copied to clipboard/);
    } finally {panel.stop()}
  `], { cwd: import.meta.dirname });
});


test("resume previews hide Relay's extra instructions and preserve the original question", () => {
  const title = "Explain how saving works";
  const guide = "When a diagram clarifies an explanation, plan or decision, include one standalone line outside code fences:";
  for (const separator of [" ", "\n"]) assert.equal(userPrompt(title + separator + guide),title);
  assert.equal(userPrompt("When a diagram clarifies a process"),"When a diagram clarifies a process");
});
