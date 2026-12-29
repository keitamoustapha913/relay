import type { ThreadOptions } from "@openai/codex-sdk";
import type { Report } from "../terminal/activity.ts";

export type Decision = "once" | "session" | "decline";
export type Review = {
  reviewer: "user" | "auto_review";
  role: string;
  pending?: (delta:number)=>void;
  ask: (details:string, scope:string, signal:AbortSignal)=>Promise<Decision>;
  record: (title:string, details:string)=>void;
};

export function reviewName(mode:string) {
  return mode==="ask" ? "Ask for approval" : mode==="auto" ? "Approve for me" : undefined;
}

export function reviewAccess(reviewer:Review["reviewer"], directory=process.cwd()) {
  const who=reviewer==="user" ? "the user" : "the Codex automatic reviewer for eligible actions";
  return "Workspace "+JSON.stringify(directory)+". Restricted operations require approval by "+who+
    ". Use native Codex approval requests when necessary. Respect denials and never bypass restrictions.";
}

export function reviewSettings(sandbox:ThreadOptions["sandboxMode"], review?:Review) {
  if (!review || sandbox!=="workspace-write") return {approvalPolicy:"never"};
  return {approvalPolicy:"on-request", approvalsReviewer:review.reviewer};
}

export function checkReview(result:any, review:Review) {
  if (result.approvalPolicy!=="on-request" || result.approvalsReviewer!==review.reviewer ||
      result.sandbox?.type!=="workspaceWrite" || result.sandbox.networkAccess!==false)
    throw Error("Codex did not confirm the requested workspace and approval settings. Check /permissions and your Codex policy.");
}

const prefix="Permission · ";
export function approvalSummary(reports:Report[], pending:number) {
  const count=(label:string)=>reports.filter(r=>r.title===prefix+label).length;
  const auto=count("Auto-approved"), manual=count("Allowed once")+count("Allowed for turn")+count("Allowed for session");
  const denied=count("Declined")+count("Auto-denied");
  const stopped=count("Review timed out")+count("Review aborted");
  return auto+manual+denied+stopped+pending
    ? ["## Permission activity","Auto-approved · "+auto,"Manually approved · "+manual,"Denied · "+denied,
      ...(stopped ? ["Unfinished reviews · "+stopped] : []),"Pending · "+pending].join("\n") : "";
}

// Display untrusted model text as data. Keep the scope and choices outside this text.
function literal(value:unknown) {
  return JSON.stringify(value)?.replace(/[\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,
    c=>"\\u"+c.charCodeAt(0).toString(16).padStart(4,"0"));
}

export class ApprovalHandler {
  private changes = new Map<string,unknown>();
  private active = new Set<string>();
  private review:Review;
  constructor(review:Review) { this.review=review; }

  async handle(method:string, p:any, reply:(response:object)=>void, signal:AbortSignal) {
    const {role,record,ask}=this.review;
    if (method==="item/started" && p.item.type==="fileChange") this.changes.set(p.item.id,p.item.changes);
    if (method==="item/completed") this.changes.delete(p.item.id);
    if (method==="autoApprovalReview/strictReviewRequired") {
      record(prefix+"Strict review required",role+" · Codex requires stricter review.");
      return true;
    }
    if (method==="item/autoApprovalReview/started" || method==="item/autoApprovalReview/completed") {
      const start=method.endsWith("/started");
      const action=p.action;
      const label=start ? "Reviewing" : ({
        approved:"Auto-approved",denied:"Auto-denied",timedOut:"Review timed out",aborted:"Review aborted"
      } as Record<string,string>)[p.review.status] ?? "Review aborted";
      if (start && !this.active.has(p.reviewId)) {
        this.active.add(p.reviewId);
        this.review.pending?.(1);
      } else if (!start && this.active.delete(p.reviewId)) this.review.pending?.(-1);
      // Avoid copying stdin or command arguments (which may contain secrets) into reports.
      const description=action.type==="command" || action.type==="execve" ? "Command in "+literal(action.cwd)
        : action.type==="writeStdin" ? "Terminal input" : literal(action);
      record(prefix+label,[role,description,p.review.rationale].filter(Boolean).join("\n"));
      return true;
    }
    const permission=method==="item/permissions/requestApproval";
    const file=method==="item/fileChange/requestApproval";
    if (!permission && !file && method!=="item/commandExecution/requestApproval") return false;
    const changes=this.changes.get(p.itemId);
    const scope=permission ? "turn" : "once";
    const target=permission ? "Extra permissions · "+literal(p.permissions)
      : file ? [p.grantRoot && "Write access · "+literal(p.grantRoot),changes && "Changes · "+literal(changes)].filter(Boolean).join("\n")
      : [p.networkApprovalContext && "Network · "+literal(p.networkApprovalContext),
          p.command && (p.kind==="writeStdin" ? "Terminal input" : "Command")+" · "+literal(p.command)].filter(Boolean).join("\n");
    const known=permission ? p.permissions?.fileSystem || p.permissions?.network
      : file ? p.grantRoot || (Array.isArray(changes) && changes.length)
      : p.command || p.networkApprovalContext;
    const details=[role, p.cwd && "Directory · "+literal(p.cwd), target,
      p.reason && "Reason · "+literal(p.reason)].filter(Boolean).join("\n");
    const decision=known && !signal.aborted ? await ask(details,scope,signal) : "decline";
    const allowed=!signal.aborted && (decision==="once" || decision==="session");
    const session=allowed && decision==="session";
    if (signal.aborted) return true;
    if (permission) {
      const permissions=allowed ? Object.fromEntries(Object.entries(p.permissions).filter(([k,v])=>
        (k==="fileSystem" || k==="network") && v!=null)) : {};
      reply({permissions,scope:session ? "session" : "turn"});
    } else reply({decision:!allowed ? "decline" : session ? "acceptForSession" : "accept"});
    const label=!allowed ? "Declined" : session ? "Allowed for session" : permission ? "Allowed for turn" : "Allowed once";
    const summary=permission ? target : file ? "File change · "+literal(p.grantRoot ?? (Array.isArray(changes) ? changes.map(c=>c.path) : [])) : p.networkApprovalContext
      ? "Network · "+literal(p.networkApprovalContext.host) : "Command in "+literal(p.cwd ?? process.cwd());
    record(prefix+label,[role,summary,p.reason,!known && "Missing action details."].filter(Boolean).join("\n"));
    return true;
  }
  close() {
    for (const id of this.active) this.review.record(prefix+"Review aborted",this.review.role+" · "+id);
    this.review.pending?.(-this.active.size);
    this.active.clear();
  }
}
