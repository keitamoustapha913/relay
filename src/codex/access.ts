import type { ThreadOptions } from "@openai/codex-sdk";
import type { Pair } from "../pair/pair.ts";

export function describeAccess(sandbox: ThreadOptions["sandboxMode"], folder?: string, directory=process.cwd()) {
  const cwd = JSON.stringify(directory);
  if (sandbox === "danger-full-access") return "Full access as your computer user, including network access. System permissions and sign-ins still apply.";
  if (sandbox === "read-only") return "Read-only. Inspect files and run read-only commands. No file changes or network access.";
  return `Workspace. Edit files in ${cwd}${folder ? " and " + JSON.stringify(folder) : ""}. Commands run with restricted access. No network access.`;
}

export const gapField = { permissionGap: { type: "string" } };

export function accessCheck(pair: Pair, access: string, proposal = false) {
  return `You are read-only. The builder's current access overrides any previous access description: ${access}
Before assigning work, identify the files, commands, services and privileges needed for the request and its essential checks.
Compare them with the BUILDER's access, not yours. Never bypass restrictions. Use the narrowest sufficient setting available here: read-only, workspace, workspace plus one folder,${pair.backend==="agents" ? "" : " workspace with manual or automatic Codex approvals,"} or full access as the computer user.
If the builder already has an approval mode, let it request eligible actions through Codex. Do not flag those actions as missing access just because they require review.
Never suggest unsupported settings. Full access cannot supply missing tools, logins or administrator rights.
${pair.accessFixed ? "The user has fixed this access. Return an empty permissionGap. Never ask again or put permissions in needs. Plan all useful permitted work, state what cannot be done, and report a blocker if nothing is possible."
: "Only if a necessary operation exceeds this setting, put a short plain-language explanation in permissionGap: the operation, why it needs different access, the smallest sufficient change and what can still be done. Do not assign work yet. Otherwise return an empty string. Missing tools, credentials and optional checks are not permission changes."}
${pair.checksOnly && pair.checksOnly >= 2 ? "No more optional checks. Finish, identify a concrete fix, or report a genuine blocker." : ""}
${proposal ? "" : "Set verificationOnly true only when delegating extra checks of existing results, never for a new deliverable, a specific repair or a required unfinished approved step."}
Avoid speculative tests. Accept adequate evidence. After a limitation, use a genuinely different permitted check or explain what remains unverified. Never keep adding checks to an already satisfied request.
Known unavailable operations: ${pair.unavailable || "none"}.`;
}

export function builderAccess(pair: Pair, access: string) {
  return `Current builder permissions (override any earlier access description): ${access}
Stay within this setting and the user's request. Never escalate on your own, bypass a denial or request the same denied action again. Use native Codex approval requests only when the current setting allows them.
Fix ordinary errors yourself. If restricted or missing a tool, do not repeat the failed operation.
Use a permitted alternative if useful. Finish independent work. Never claim an unavailable check passed.
Known unavailable operations: ${pair.unavailable || "none"}. Keep a short cumulative list of unavailable operations in unavailable, or "" if none.
Use blocked if a required result remains impossible. If only an optional check was unavailable, report the limitation and finish once the request is satisfied.
Set progress to work for new deliverables or fixes, checks for verification alone, or none for no new results.`;
}
