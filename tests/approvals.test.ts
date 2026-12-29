import { spawnSync } from "node:child_process";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ApprovalHandler, approvalSummary, checkReview, reviewSettings, type Review, type Decision } from "../src/codex/approvals.ts";
import { reviewedThread } from "../src/execution/reviewed.ts";
import { askApproval } from "../src/terminal/approval.ts";
import type { Report } from "../src/terminal/activity.ts";

function fixture(decision:Decision="decline") {
  const reports:Report[]=[], prompts:string[]=[], replies:object[]=[];
  const review:Review={role:"Executor",reviewer:"user",
    ask:async text=>{prompts.push(text);return decision;},
    record:(title,text)=>reports.push({title,text,time:0,run:"test"})};
  const handler=new ApprovalHandler(review);
  const control=new AbortController();
  const send=(method:string,p:object)=>handler.handle(method,p,r=>replies.push(r),control.signal);
  return {review,handler,control,send,reports,prompts,replies};
}
test("review modes require a restricted workspace and the requested native reviewer",()=>{
  const {review}=fixture();
  for(const reviewer of ["user","auto_review"] as const) {
    review.reviewer=reviewer;
    const settings=reviewSettings("workspace-write",review);
    assert.deepEqual(settings,{approvalPolicy:"on-request",approvalsReviewer:reviewer});
    const result={...settings,sandbox:{type:"workspaceWrite",networkAccess:false}};
    checkReview(result,review);
    for(const override of [{approvalsReviewer:null},{approvalPolicy:"never"},{sandbox:{type:"dangerFullAccess"}},{sandbox:{type:"workspaceWrite",networkAccess:true}}])
      assert.throws(()=>checkReview({...result,...override},review));
    assert.deepEqual(reviewSettings("read-only",review),{approvalPolicy:"never"});
    assert.deepEqual(reviewSettings("danger-full-access",review),{approvalPolicy:"never"});
  }
  assert.deepEqual(reviewSettings("workspace-write"),{approvalPolicy:"never"});
});

test("approval choices apply only to the displayed action, including file diffs and explicit grants",async()=>{
  for (const decision of ["once","session","decline"] as const) {
    const {send,prompts,replies,reports}=fixture(decision);
    await send("item/commandExecution/requestApproval",{command:"run\x1b[2J",cwd:"/tmp",reason:"test"});
    await send("item/started",{item:{type:"fileChange",id:"edit",changes:[{path:"a",diff:"+abc"}]}});
    await send("item/fileChange/requestApproval",{itemId:"edit"});
    await send("item/permissions/requestApproval",{permissions:{network:{enabled:true},fileSystem:null}});
    assert.match(prompts[1],/\+abc/);
    assert.doesNotMatch(prompts[0],/\x1b/);
    const expected=decision==="once"?"accept":decision==="session"?"acceptForSession":"decline";
    assert.deepEqual(replies,[{decision:expected},{decision:expected},
      {permissions:decision==="decline"?{}:{network:{enabled:true}},scope:decision==="session"?"session":"turn"}]);
    assert.match(approvalSummary(reports,0),decision==="decline"?/Denied · 3/:/Manually approved · 3/);
  }
});

test("missing details and interrupted prompts fail closed",async()=>{
  const {send,replies,prompts,control}=fixture("once");
  await send("item/commandExecution/requestApproval",{});
  assert.equal(prompts.length,0);
  control.abort();
  await send("item/fileChange/requestApproval",{grantRoot:"/tmp"});
  assert.deepEqual(replies,[{decision:"decline"}]);
  assert.equal(await askApproval("command","once",control.signal),"decline");
});

test("automatic review records the native outcome without approving on the agent's behalf",async()=>{
  const {send,replies,reports,prompts,review}=fixture();
  review.reviewer="auto_review";
  const request={reviewId:"1",action:{type:"command",cwd:"/tmp",command:"secret"},review:{status:"inProgress"}};
  await send("item/autoApprovalReview/started",request);
  await send("item/autoApprovalReview/completed",{...request,review:{status:"denied",rationale:"Outside scope"}});
  assert.deepEqual([replies,prompts],[[],[]]);
  assert.match(reports[1].text,/Outside scope/);
  assert.doesNotMatch(reports[1].text,/secret/);
  assert.match(approvalSummary(reports,0),/Denied · 1/);
  await send("item/commandExecution/requestApproval",{command:"manual fallback"});
  assert.deepEqual(replies,[{decision:"decline"}]);
});

test("reviewed chat and Executor turns route server requests even with overlapping request IDs",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"relay-review-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const cli=join(dir,"server.mjs");
  writeFileSync(cli,`
    import {createInterface} from "node:readline";
    const send=o=>console.log(JSON.stringify(o));
    for await(const line of createInterface({input:process.stdin})) {
      const {id,method,params,result}=JSON.parse(line);
      if(method==="initialize")send({id,result:{}});
      if(method==="thread/start" || method==="thread/resume") {
        if(params.approvalPolicy!=="on-request" || params.approvalsReviewer!=="user" || params.sandbox!=="workspace-write")process.exit(2);
        send({id,result:{...params,thread:{id:"same"},sandbox:{type:"workspaceWrite",networkAccess:false}}});
      }
      if(method==="turn/start"){
        send({id,result:{turn:{id:"t"}}});
        send({id:1,method:"item/commandExecution/requestApproval",params:{threadId:"same",command:"example"}});
      }
      if(!method && result?.decision==="accept"){
        send({method:"item/completed",params:{threadId:"same",item:{type:"agentMessage",id:"a",text:"finished"}}});
        send({method:"turn/completed",params:{threadId:"same",turn:{status:"completed"}}});
      }
    }`);
  for(const executor of [true,false]){
    const {review,prompts}=fixture("once");
    const thread=reviewedThread(cli,{sandboxMode:"workspace-write"},null,review,executor);
    for(let i=0;i<2;i++) {
      const {events}=await thread.runStreamed("go");
      const items=await Array.fromAsync(events);
      assert.equal(thread.id,"same");
      assert.equal(items[0].type,"thread.started");
      assert.equal(items[1].type,"item.completed");
    }
    assert.equal(prompts.length,2);
  }
});

test("terminal decisions default to decline, queue concurrent requests and clear on cancellation",async()=>{
  const {remoteTerminal}=await import("../src/terminal/io.ts");
  const {approvalKey,pendingApprovals}=await import("../src/terminal/approval.ts");
  const frames:string[]=[];
  const terminal=remoteTerminal(frame=>frames.push(frame),()=>{});
  terminal.resize(80,24);
  const control=new AbortController();
  const first=askApproval("First","once",control.signal);
  const second=askApproval("Second","turn",control.signal);
  assert.equal(pendingApprovals(),2);
  assert.match(frames.at(-1)!,/First/);
  approvalKey({name:"return"});
  assert.equal(await first,"decline");
  assert.match(frames.at(-1)!,/Allow for this turn/);
  approvalKey({name:"up"});
  approvalKey({name:"up"});
  approvalKey({name:"return"});
  assert.equal(await second,"once");
  const third=askApproval("Third","once",control.signal);
  control.abort();
  assert.equal(await third,"decline");
  assert.equal(pendingApprovals(),0);
  assert.equal(approvalKey({name:"return"}),false);
});

test("Relay starts in Workspace, retains legacy choices, and limits reviewers to Codex",t=>{
  const home=mkdtempSync(join(tmpdir(),"relay-permission-menu-"));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const run=spawnSync(process.execPath,["src/agent.ts"],{encoding:"utf8",timeout:15000,
    env:{PATH:process.env.PATH,HOME:home,CODEX_HOME:home,OPENAI_API_KEY:"dummy"},
    input:["/status","/permissions","5","/status","/permissions auto","/status",
      "/permissions 3","/permissions 1","/permissions 2","/permissions ask","/backend agents",
      "/permissions auto","/status","/exit",""].join("\n")});
  assert.equal(run.status,0,run.stderr);
  assert.match(run.stdout,/Access · workspace[\s\S]*5 Ask for approval[\s\S]*6 Approve for me/);
  assert.match(run.stdout,/Access · Ask for approval[\s\S]*Access · Approve for me/);
  assert.match(run.stdout,/Permissions: full\nPermissions: read-only\nPermissions: workspace/);
  assert.match(run.stdout,/Permissions reset to Workspace[\s\S]*Approval modes require \/backend codex[\s\S]*Access · workspace/);
});
