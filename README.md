# Relay

Relay is a full-screen terminal assistant built with TypeScript, the OpenAI Codex SDK and the OpenAI Agents SDK. Use it to discuss a project, edit code, run tests, or follow a longer task through a live checklist.

## Install

On Linux, WSL or macOS with Bash, Git and curl, run the following command.

```sh
curl -fsSL https://raw.githubusercontent.com/keitamoustapha913/relay/main/install.sh | bash
```

The [installer](install.sh) downloads the main branch and installs Relay for your user without sudo. It uses Node.js 24 or newer if available and otherwise installs Node.js 24 through NVM. Open a new terminal if the installer added `~/.local/bin` to your shell path.

```sh
relay doctor
relay login   # Only if you need to sign in to Codex
cd ~/your-project
relay
```

Relay starts with your local Codex ChatGPT sign-in. Model requests use your account's allowance or billing. Relay starts with permission to edit files in the current folder. Use `/permissions` to review access. Full access allows commands to run with your computer user's permissions.

## Switch backends

At an idle prompt, type `/backend` to choose an SDK. Use `/backend agents` for paid API execution or `/backend codex` for Codex with ChatGPT. New interactive sessions start on Codex. Reattaching keeps the running backend. Relay never switches automatically.

Set `OPENAI_API_KEY` in your environment before launching Relay to enable Agents. Its default model is `gpt-5.4-mini`. Set `RELAY_AGENTS_MODEL` to choose another supported API model. The next Agents prompt sends the visible chat history to the API. Returning to Codex includes the intervening exchanges in your next ordinary prompt. Large histories can exceed model limits. Both backends work in the same project folder.

Use `/model` for the active backend. Relay remembers each model and reasoning choice separately for the folder and named agent. Agents lists recognized text models available to your API key. Model capabilities and account restrictions can vary. `/tokens` reports usage for the selected backend. Codex credits may apply under your ChatGPT account settings.

Both backends support the same slash commands. `/rename` updates the Relay session. `/compact` on Agents summarizes the conversation with the selected API model while keeping the original messages for export. During Agents goals, new instructions enter at the next checkpoint. `/recover` continues the saved task on the selected backend. During a switch, paired workflows retain the assignment and use the destination backend’s selected model for both roles. Returning restores the original role choices.

### Conversation context

Relay keeps the full transcript locally for resume and export. When rebuilding chat history for Agents or handing work to Codex, it sends at most 48 KiB of serialized history before SDK formatting. Longer chats use a saved summary when available, the opening requests, recent exchanges and selected earlier user messages. Very long messages may be excerpted. Selecting excerpts runs locally. Use `/tokens` to see the saved message count and replay size.

In Codex mode, independent goal inspections use Luna where available. In Agents mode, these inspections use the selected API model in a separate request without tools or chat history. These requests count toward API usage.

Agents automatically requests a summary after 48 KiB of new serialized messages or a combination of messages and completed Agents command output. Relay checks after a prompt, at goal checkpoints and on resume. This uses the selected API model and incurs API usage. It keeps selected original user directions and corrections separately, with bounded excerpts of long requests. Prompts and goals retain recent tool outcomes and interruptions separately from summaries. Goals also keep their checkpoint, assignments and verified step numbers when available. Relay asks for tracked identifiers explicitly. If a summary omits one, Relay keeps the narrative and supplies the identifier from saved directions. Empty, oversized or one-word replies trigger fallback to saved context. The local session keeps the last 50 compaction outcomes, missing identifier counts and fallback reasons. Relay tracks actions and file changes since the last goal report. If that report is stale, pause and resume show observed receipts or flag work for verification. Goal summaries cover decisions and constraints while Relay supplies execution evidence separately. During goal compaction Relay rebuilds the narrative from the original conversation, excluding the active run’s checkpoint reports, fulfilled single-token “reply only” acknowledgements and previous generated summaries. The full transcript remains available locally. Compaction diagnostics count exclusions. The action journal records the source of displayed progress and when Relay ignores placeholder updates, without copying commentary text into those entries. Always verify important work against the workspace.

Codex keeps its native thread and automatic compaction. Relay sends only missing Agents exchanges to an existing Codex thread. Isolated builders continue to receive their assignments separately. The replay budget excludes the current request, approved plans, tool output and native context, so it cannot guarantee a particular token cost or prevent every context overflow. Earlier details can fall outside the replay. Use `/compact` to request an earlier summary.

Both use the local Codex runtime to enforce shell access. `/permissions` offers read-only, workspace, workspace plus a folder, and full access. Agents runs shell commands through the local command service without starting a Codex model turn. It discovers enabled skills and MCP tools from the same installation. Read-only MCP discovery filters for tools marked read-only by the server. External services have their own permissions. Full access allows network access and commands as your user. Use it only with trusted projects.

## Sessions and updates

| Terminal command | What happens |
| --- | --- |
| `relay` | Reconnect to detached work or reopen this folder's conversation |
| `relay new` | Start fresh without deleting previous sessions |
| `relay resume` | Pick a different saved session |
| `relay sessions` | List sessions for the current folder |
| `relay "your question"` | Open with a prompt |
| `relay --version` | Show the installed version |
| `relay update` | Install the latest main branch after checking the new release |
| `relay uninstall` | Remove the installed application and keep session data, Node.js and NVM |

Interactive startup remembers each folder separately. On first use, Relay looks for the most recent session with Relay records in that folder. Codex threads are checked against the current account. Agents-first chats are local to the folder and named agent. Read-only access is retained. Full Access and additional folder permissions must be selected again. Piped input starts fresh.

## Run several agents at once

Give each agent a name and a separate task. Both commands return to the shell as soon as Relay saves the task.

```sh
relay start docs "Write a getting started guide in docs/setup.md"
relay start tests "Add tests for the parser in tests/parser.test.ts"
relay agents
```

**Agents share your project files.** Give them different files to edit, or use separate project folders for overlapping work. Each agent keeps its own conversation and recovery record and can run one task at a time. The `/agent` command inherits the current backend. Shell launches via `relay start` use Codex.

| Command | What it does |
| --- | --- |
| `relay agents` | List this project's agents and their current or last saved task |
| `relay agent docs` | Open the docs agent to chat, pick a model or use `/goal`, `/pair` or `/lean` |
| `relay attach docs` | Follow the docs agent in this terminal. Press Ctrl+D to leave it running |
| `relay status tests` | Check only the tests agent |
| `relay stop tests` | Stop only the tests agent |
| `relay recover tests` | Continue its interrupted work |

Inside Relay, type `/agent` for guided setup or `/agent docs Write a setup guide` to start immediately. Use `/agents` for a status snapshot. Omitting the name from status, attach, stop and recover selects the original `default` agent. Names use up to 32 lowercase letters, digits, hyphens or underscores and start with a letter or digit.

Reusing a name continues its conversation. Use `/new` inside that agent for a fresh one. Background starts accept plain prompts and refuse to replace unfinished tasks. They use workspace access unless the agent or the launching Relay session is read-only. Full Access and extra folders must be selected inside the agent.

## Leave a task running

Start a prompt, goal, `/pair` or `/lean` in an interactive terminal. Once work starts, press **Ctrl+D** or close the terminal. Relay keeps working with the same permissions and model usage continues. If a plan needs approval, Relay waits for you. Return to the **same project folder** to use these commands.

| Command | What happens |
| --- | --- |
| `relay status` | Check whether work is running, waiting, interrupted or finished |
| `relay attach` | Return to the live screen, taking over from another terminal if connected |
| `relay stop` | Request a stop and save progress. Changes already made remain in place |
| `relay recover` | Continue the latest interrupted task |

A detached worker exits when work finishes. Open `relay` to read the saved conversation. Close open sessions before updating or uninstalling.

### Pause and resume work

Press Ctrl+C during a prompt, `/pair`, `/lean` or `/goal` and wait for Relay to report the pause. Optionally select `/backend agents` or `/backend codex`, then type `continue` in the same paused conversation. Use `/recover` for the latest unfinished task or `/goal resume` for a saved goal in the current conversation. Recovery starts immediately on the selected backend and uses its allowance or billing. Existing access policies and plan reviews still apply.

No configuration is required. Agents shell and foreground commands can run until they finish or you interrupt them. Individual programs and external services can still have their own time limits. Recovery information travels with the work. Test, build and inspection commands may run repeatedly. The journal provides context and does not decide which commands may run. Use `/goal status` for goal requirements and progress.

Recovery works with ordinary project files and tool events. Each attempt gets its own identity, even when the command repeats. A direct result gives the tool status. A file change observed during an interruption can corroborate activity while the outcome remains unknown. Relay keeps changes from overlapping tools in the same workspace unattributed. Adaptive builders see observations for their own assignment. Private drafts stay separate from the published project.

For short goals that ask for counts, Relay can record before and after counts for up to four named project files of at most 1,600 bytes each. This works when each nonempty line is a simple label from the request. Relay stores the frequencies in the journal and keeps the command output separate. A literal stopping count can guide recovery even when the previous report is stale. File changes alone cannot prove which process made them.

When a review is missing a citation, Relay checks the existing evidence before requesting more work. A file edit can invalidate a result without granting another automatic attempt for the same check version. A disagreement about a tally can be rechecked against the file without changing the approved plan. Decisions about scope or permissions still follow the normal review process.

For numbered Node and Python batches, Relay distinguishes direct command evidence, corroborated effects and unknown outcomes. For example, a successful `cat receipts.jsonl && node collect '5'` identifies the final command. With `node collect 5 | tail`, the shell exit can belong to `tail`. A new receipt and matching start and commit events can corroborate page 5 without proving the collector's exit. Relay checks these records automatically and never reruns a command to fill a journal gap.

A completed command records an observation. It does not mark a requirement as verified. Relay includes recent activity, changed paths and uncertain actions in the next execution context and asks the selected backend to inspect existing work before retrying. An interrupted tool may already have caused a side effect. Check external services before repeating irreversible work.

During prompt and workflow execution Relay writes a local action log and progress snapshot under `$CODEX_HOME/terminal-goals/progress`, keyed by run. They contain action categories, exit codes, timestamps, short progress notes and relative filenames. Relay records the backend and observation times. Agents can launch foreground processes directly using an argument array in the existing sandbox. Relay records the requested mode for these launches. It also recognizes simple foreground Python, Node and shell script commands and retains a sanitized interpreter and script name when available. This describes the requested launch, without proving completion or side effects. Other command forms have no inferred mode. Relay omits raw command lines, argument values and tool output from action records. File tracking compares metadata in the project folder, skips links, common sensitive paths and generated directories, and limits scans to 6,000 entries. Other processes can change these files too. The snapshot keeps the latest 100 project paths, 10 recent actions, 16 selected outcomes, 8 exact command observations and 8 interruptions. Each action can include up to 8 observed paths. Large or unreadable trees may have partial coverage.

Relay distinguishes an exact, recognized command such as `npm test` from an abbreviated label for a command with additional arguments or shell syntax. During short goal reviews, an independent reviewer can compare recent successful calls with current contents of up to four small files named in the request. Relay also counts repeated plain-text labels in small files. A count alone cannot establish what ran. Interrupted commands and overlapping changes remain separate observations. You can repeat commands normally.

### Execution Guard for local batches

For a standard `/goal`, start a fresh Relay session with `RELAY_GUARD=/absolute/path/profile.json npm start`. Keep the trusted profile outside the project. Use the same profile when reopening the session. A guarded goal refuses to resume without its matching profile. The default without a profile is ordinary execution.

Example profile for a trusted foreground script that accepts integer IDs and appends JSON lines to a local ledger. Set the canonical project root and the actual SHA-256 digest of the script before starting.

```json
{
  "root": "/absolute/project",
  "interpreter": "python3",
  "script": "batch.py",
  "sha256": "<64 lowercase hex characters>",
  "ledger": "events.jsonl",
  "event": "committed",
  "field": "id",
  "ids": [1, 2, 3, 4],
  "output": "summary.txt"
}
```

Codex and Agents call the same `relay_batch` operation. The ordinary goal shell is read-only. The registered script runs with workspace write access, so trust the script and its dependencies. Use `python3` or `node`, with plain filenames in the project root. The optional action `relay_output` can create the configured output file once. Start with a new thread because Codex registers these tools at thread creation.

Use this adapter only when the ledger authoritatively records the effect. Each row needs a string `event` and an integer ID in the configured field. A matching success event confirms the ID, even after interruption. Other records for an ID without success leave it unknown. Only IDs with no evidence of an attempt are eligible. One duplicate, unknown or disallowed ID rejects the entire request. Reconcile uncertain effects against the authoritative system before retrying. Never delete records to force a retry.

The local guard stores numeric IDs, decisions, backend, run and outcomes under `$CODEX_HOME/terminal-goals/operations`. The workspace, ledger, event and ID field define the identity scope across restarts and goals. Use non-sensitive, stable IDs. A lock serializes submissions. After a crash, inspect the ledger and verify that no writer survives before manually removing an abandoned empty `busy` directory. These protections apply to registered operations. Other processes, ordinary chats, unregistered tools and external services need their own controls. Shared services should enforce idempotency at the destination.

### After a crash or restart

A reboot stops the worker. Logging out may also stop it. Relay saves unfinished tasks for each agent in each folder under `$CODEX_HOME/terminal-goals/recovery` (normally `~/.codex/terminal-goals/recovery`). This includes request text and, for goals, the last saved steps and messages. Avoid putting secrets in prompts. A side question leaves earlier paused work available. With several unfinished tasks, `/recover` resumes the most recent one and `continue` targets a paused task in the current conversation. Finishing that task makes the previous unfinished task available again. When a local Agents conversation acquires a Codex thread, its checkpoints follow it.

Use `relay recover` or type `/recover` inside Relay. Use `relay status` first if you want to inspect the saved task without starting it. Relay asks the model to inspect existing work before continuing. Check any external actions yourself if repeating them could have consequences. Work since the last save may be incomplete. For an older unfinished goal, reopen its session and use `/goal resume`.

The launcher lives in `~/.local/bin/relay`, and application files live under `~/.local/share/relay`. Updates and uninstall leave Codex data alone.

## Run from source

With Node.js 24 and npm installed, run the following commands. If you use NVM, run `nvm install` in the repository to select the version in `.nvmrc`.

```sh
git clone https://github.com/keitamoustapha913/relay.git
cd relay
npm ci
npm start
```

Run `bash install.sh --local` to install the current checkout instead of downloading main.

## Using Relay

Type a prompt, or type `/` to browse commands. Use the arrow keys to select a command, Tab to complete it, and Enter to run it.

| Command | Purpose |
| --- | --- |
| `/agent` | Start another agent in the same folder |
| `/agents` | See agents and their progress |
| `/goal review` | Inspect requirements, rules, section references, corrections and examples |
| `/goal adaptive` | Review a plan that chooses how many builders to use |
| `/goal` | Start or resume a longer task with progress updates |
| `/pair`, `/lean` | Choose a planner and builder for a task |
| `/backend` | Choose Codex or Agents |
| `/model` | Choose a model and reasoning effort |
| `/visual` | Ask for a diagram |
| `/new`, `/resume`, `/rename` | Manage conversations |
| `/compact`, `/tokens` | Manage context and review token use |
| `/reports` | Read progress reports |
| `/copy`, `/export`, `/handoff` | Copy messages or prepare a project summary |
| `/exit` | Return to your shell |

Scroll with the mouse wheel, Shift plus the arrow keys, or Page Up and Page Down. Press End to return to the latest message.

Saved sessions are associated with the working directory. Relay stores its goal and message records in `terminal-goals` under `CODEX_HOME` (by default `~/.codex`). Review exported files for private information before sharing them.

## Saved requests and draft requirements

New goals keep the original request and make private local copies of supported attachments before work starts. Use `/goal review` to see the numbered list, supporting quotes and saved folder. You can also enter it at the approval prompt. The draft appears in the plan. During a new review, each requirement keeps its number within the saved goal even if the list changes order.

- **P** refers to your prompt. **F1**, **F2** and so on refer to files in the original order. **V1** is your first planning revision.
- Relay matches quotes against the saved prompt, revisions and text files. It pauses if the reviewed list contains unmatched text or broken links between items. Image observations and wording from PDF and Office files are labelled separately. A matching quote does not prove that the interpretation is correct or that all requirements were found.
- Short default goals with no attachments or one small numeric text list can use a single read-only review. Explicit “Correction:” messages update these requirements before work resumes. Relay preserves literal quotes and can remove a pair of added quotation marks only when the inner excerpt matches the source exactly. Complex requests and failed citation checks fall back to the full review. Other goals generally use two read-only turns with the selected model or planner. One extracts a draft and one checks it against the original and prepares any approval plan. Minimal Adaptive edits keep their local check. Saved reviews are reused on resume.
- For more complex goals, Relay adds one independent reading before the final review. It uses the same model in a fresh read-only session with the original request, revisions and saved references. It gets no first draft or conversation history. It looks especially for exceptions, prohibitions, constraints and observable outcomes. The final review sees both drafts. Only the reviewed list goes into the plan.
- The extra reading runs for six or more draft items, a request including revisions of at least 1,500 characters, two or more saved files, or an indexed source with a section reference, a table, at least three headings or at least 30 lines. These are practical triggers and can miss short but complex instructions.
- `/goal review` shows why the extra reading ran, both draft counts, elapsed time and token use. The session total includes the extra reading. The same model can repeat mistakes, and matching counts do not guarantee matching interpretations.
- Copies live under `$CODEX_HOME/terminal-goals/specifications` (normally `~/.codex/terminal-goals/specifications`). The draft stays with the saved goal. Relay checks saved originals when planning or resuming. Changes to live files do not replace the originals. `/goal clear` removes the current goal’s copies. Approved plans and Codex session history can remain.
- Common documents, images, text and code files share a 64 MiB limit per goal. Paths detected in your prompt can be treated as attachments. Relay reports path-only references for linked, unsupported, oversized and common credential files. Name-based filtering cannot identify every secret. Avoid including secrets or sensitive attachments.

### Requirement history

Use `/goal review R001` to see the source, earlier versions and relationships of one requirement. A change to its meaning keeps its ID and starts a new revision. For example, changing a limit from 10 words to 20 words can move R002 from revision 1 to revision 2. The current IDs and revisions accompany the plan or goal after a restart or conversation compaction. Earlier versions stay in the local goal file.

- A new requirement gets a fresh ID. Splitting one requirement or merging several creates new IDs with links back to the original records. Retired IDs stay reserved.
- The existing review compares the updated request with previous requirements. Relay checks the proposed matches locally. A removal must cite a new user revision. Unexplained omissions or uncertain matches pause work if the usual recheck cannot resolve them. Check the history when a change has several possible interpretations.
- History starts at the first saved review available to this version. Older approved plans keep their exact text. Older drafts gain records when reviewed again.
### When you change a goal

Tell Relay in chat, or use `/goal resume` followed by your correction. A change to an existing limit can continue under the original approval. New deliverables, access changes or changes Relay cannot match safely go back through plan review. Relay keeps the original approval file intact.

- `/goal review` shows numbered changes such as `CHG-0001`, earlier checks and affected steps. Use `/goal review R001` to see why a requirement changed and which files and results were linked to it.
- A related rule can change what a requirement means even if its wording stays the same. Relay calls this its **effective revision**. For example, expanding the definition of private information affects exports that hide private information.
- Relay follows saved links, including removed links, and checks for shared files and step dependencies. A completed step marked **↻ Check** needs another look. Relay asks the agent to inspect it before rewriting anything. File links come from agent reports and planned jobs and can be incomplete.
- A change identified during work triggers a read-only review of the revised requirements. Ordinary unchanged steps need no additional review call. Relay relies on the model to interpret the message and confirm test conditions. It calculates simple numeric results locally. For example, a measured 180 ms can satisfy a revised 300 ms limit if the same implementation, test method and environment are confirmed. A past “passed” alone cannot.
- The journal, earlier observations and results stay in the local goal record. After a restart or compaction, Relay uses the latest reviewed rules and carries outstanding checks into the next assignment.

### What Relay can decide

During a goal review, Relay separates mandatory work and prohibitions from recommendations, permitted features and optional extras. It also records whether a detail was stated, follows from other rules, is missing, is unclear, conflicts with another rule, was left to Relay, or does not apply. Unknown results never count as proof.

- Use `/goal review` for the summary and decision history. Use `/goal review R002` to see the choices linked to one requirement. Each consequential choice has a number such as `DEC-001`, a reason and the versions of the requirements it refers to.
- “You choose the tone, friendly or formal” lets Relay choose within those limits. A delegated choice must reference a matching quotation from your prompt or a revision. A file alone cannot grant that authority. Relay can make ordinary reversible implementation choices within the task. Silence does not grant extra access.
- Relay rechecks important gaps it can investigate and pauses for essential questions only you can resolve. The planner still interprets natural language. Check the proposed choices and limits before approving an autonomous plan.
- Current decisions travel with the reviewed goal or approved plan, including Pair, Lean and Adaptive goals. Earlier decisions remain available for review. These records do not change computer permissions or authorize new external actions. Minimal Adaptive edits retain their limited local check. Standalone prompts do not create a goal register.

### Finding the original wording

Relay builds a local outline without an extra model call. Use `/goal review` for the whole review. To focus on one item, append the ID shown in the review. For example, `R003` selects a requirement, `F1` shows the first file’s outline and `F1:P003` opens up to 80 lines of its third paragraph.

Use the IDs shown in your own outline. For example, `F1:R002` means the second table row indexed in file F1. `P:P001` is the first paragraph of your prompt. Lines start at 1. Single-line quotes include character columns. If identical wording occurs more than once, Relay lists up to three possible matches unless a verified starting line identifies the passage.

Relay saves the request and file outline in `structure.json` beside the originals. It builds revision outlines from the saved revisions. Prompts, Markdown, TXT and RST use Markdown structure rules. Other supported plain-text files and documents above 25,000 lines or 2 million UTF-16 code units get line locations only. Images, PDF, Office, RTF and path-only references have no text outline. Earlier saved goals keep their previous format. The outline records where passages are, without claiming their meaning has been reviewed.

### Checking for skipped passages

During the existing review, Relay accounts for headings, paragraphs, individual list items, table rows, code blocks and other indexed text. A heading covers its title alone. Nested text is counted once. Relay uses exact, uniquely located quotations and the reviewer’s explicit classifications. Relay uses the same coverage check before work starts and at completion. In ordinary prose, a comma followed by whitespace between cited phrases or a final sentence period can be left outside the quotations. Quoted text stays unchanged. Gaps inside versions, filenames and technical expressions still need review. The active SDK rechecks unexplained wording against the saved source. Only essential decisions require a user answer. A passage may also be classified as background, an example, a definition, superseded wording or outside the task.

`/goal review` shows passages needing attention first, including missing links, unclear meaning and conflicting labels. It shows up to 60 entries. Append the source ID, for example `/goal review F1`, for the full source list. The review prompt includes up to 180 passage IDs and points to the saved outline for more. Local checks still count every indexed passage. Files without a usable outline are reported separately. Earlier reviews and minimal Adaptive edits retain their original format.

A classification records a review decision and cannot guarantee that every obligation was understood.

### How Relay verifies a goal

1. Relay checks observable facts from command results and workspace snapshots. For short ordered batches with an explicit page, item or order range and one named JSONL receipt file, it compares recorded IDs with the requested range. It can also report starts and commits from a local events log. A repeated start alone does not establish a repeated commit.
2. The active SDK checks what the observations mean for each requirement. For supported batches it can cite numbered lines from the evidence. Relay validates those references and keeps ordinary review for unsupported formats. A matching list alone cannot certify which command ran.
3. Relay asks for input when a decision or permission is missing. A contradiction or an unsuccessful inspection can still hold completion. Check `/goal review` for the reason. A technical retry uses `/goal resume` without an answer.

Relay can verify a literal numbered Node or Python batch locally when the direct commands, recorded commits, initial receipts, current receipts and recorded starts and commits all agree. It keeps up to 64 recent launches. Missing or partial history still requires independent review. An unresolved prior failure cannot be cleared by a matching receipt alone.

Relay can retry a pending inspection against the current files before sending more work to the builder. Evidence collection requires no setup and leaves command permissions unchanged. External side effects can still repeat.

### When a goal is ready

For a short local build or test request, Relay can use the same brief requirements check in an autonomous plan as in a standard goal. It can repair a missing step mapping once without regenerating the plan. Complex requests and revisions follow the full review. The initial plan approval still applies. An SDK switch preserves that approval.

Before work starts, Relay checks the proposed requirements against your original words and changes. It can make up to two read-only repairs for different review problems. A repeated failure, a missing source or an unresolved user decision still stops execution. Independent plan reviews require explicit verdicts. The local goal record keeps up to 24 short review diagnostics without copying proposal text. Use `/goal review` to see what Relay settled on its own, what it rechecked and what still needs attention.

| Result | What happens next |
| --- | --- |
| Ready | Work can follow the usual approval and permission rules. |
| Ready with notes | Work can proceed with known limits, such as a missing example or an uncertain reference. |
| Needs your answer | Relay waits for an essential choice, source or access only you can provide. Answer in the plan screen or use `/goal resume` with your clarification. Never paste secrets. |
| Review incomplete | Work stays paused. Inspect the remaining issue and use `/goal resume` to try the review again. |

Relay makes routine choices during review. If a necessary detail can still be checked in the sources, such as a passage marked required but missing from the list, Relay makes up to one extra read-only request per review. This can use extra time and tokens. A corrected plan replaces the earlier proposal before approval. A coverage percentage alone never decides readiness. Adaptive’s minimal local check still makes no planning request and reports its limited scope.

### Reading the coverage summary

`/goal review` starts with counts and percentages calculated locally from the saved evidence. This adds no model calls. Each line measures something different.

| Measure | What counts |
|---|---|
| Sources preserved and outlined | The original request, revisions and supplied attachments. A path alone does not count as a saved copy. Large files with line numbers only have no full outline. |
| Passage evidence and classification | A unique quote or explicit review note gives evidence. Partial quotes alone and conflicting labels leave classification gaps. Only indexed passages are counted. |
| Reviewed items and unique text locations | Final items with a recorded decision, and separately those traced to one exact text location. Repeated wording and visual observations cannot establish a unique text location. |
| References located | Each section reference with exactly one target. Circular links are flagged separately. |
| Linked pairs checked | Distinct pairs of directly connected binding rules or exceptions with a joint example. |
| Rules checked both ways | Binding rules with both an allowed and a forbidden example. The next line also requires the applicable boundary, exception and alternative checks. |
| Examples with clear results | Examples whose recorded judgments are clear, agree with the source after correction and pass applicable value checks. |

“Not measured” means the review lacks that evidence. “Not applicable” means the recorded check had no eligible items. Incomplete results never round up to 100%. The attention list highlights gaps, uncertain examples, limitations and open questions. Counts can overlap. They are never averaged into a completeness score. Even a fully reviewed list can miss a requirement.

### Checking for lost or changed requirements

Every model-based goal review audits the draft against the saved wording and revisions. The same final review handles both single and independent readings. No extra model turn is needed.

- **Missing** counts binding rules restored to the final list that the first draft missed. Examples and background information are excluded.
- **Invented** counts proposals removed because the source did not support them. A user revision replacing an earlier choice is tracked separately.
- **Distorted** counts proposals that changed the meaning, such as weakening a prohibition or doubling a time limit.

The last two counts cover proposals from either reading. `/goal review` shows their IDs, corrections and source references. Only the summary and reviewed requirements go into execution. Relay checks each draft decision, its links and cited evidence. It stops a review if an explicitly rejected invention remains as an identical demand or a clear direct substitution still changes the wording. These local checks catch common English patterns. More complex meaning depends on model judgment. A zero count cannot prove completeness. Minimal Adaptive edits and older saved plans keep their previous behavior.

### Testing the interpretation with examples

During the existing final review, Relay compares hypothetical behavior against the original request, first draft and corrected requirements. For example, a UTF-8 CSV file containing a personal email address could pass a draft that forgot the privacy rule. A valid JSON report could fail a draft that wrongly demands CSV.

`/goal review` shows the examples and their decisions. Relay looks for allowed and forbidden cases for each binding rule, examples around numerical limits, exceptions, alternatives and combinations of related rules. It checks numerical examples against the stated cutoff and unit. Missing or uncertain cases are shown as gaps. If a final verdict still contradicts the original, Relay stops that review before approval or execution. Only the summary goes into the plan and handoff.

These checks use the model’s judgment about each example. They can miss mistakes and do not run the finished application. Earlier saved reviews and minimal Adaptive edits retain their previous behavior.

### How Relay chooses a check

During the existing review, Relay keeps the wording for each part of a requirement and suggests how to check it. Use `/goal review` for counts and `/goal review R001` for individual suggestions and history.

| Level | Example from one dashboard requirement | Suggested check |
| --- | --- | --- |
| F1 · Judgment | Beautiful and intuitive | Inspect appearance and ease of use. |
| F2 · Structured behavior | A collapsible sidebar | Try expanding and collapsing it. |
| F3 · Local rule | Exactly 240 px wide when expanded | Compare the measured width with 240 px in the expanded state. |

A requirement can appear at several levels. Each level counts the requirement once. The summary excludes examples and background. The counts describe how the request is represented, not progress or quality. Passing a width check leaves the appearance and behavior to review separately. Optional features remain optional even when their limits are precise.

Relay checks excerpts against the source, looks for common lost quality expectations, and flags unsupported measurements for its existing recheck. For example, “fast” alone does not establish a 100 ms limit. Local checks recognize common English phrasing and units. The model still interprets the meaning, so inspect the suggestions if a distinction matters. Methods guide the work within existing permissions. They do not automatically run extra tests, ask for approval or require a browser.

Current suggestions accompany the goal after compaction and restart. Older approved plans keep their saved format. Changing only a suggested check leaves the requirement revision unchanged.

### Tracking what was built and verified

Relay keeps four separate answers for each requirement. Did it understand the request? Is it mandatory? Has the work been done? What evidence shows it works?

- **Built** counts applicable mandatory requirements with implementation reported for all their parts. A feature can be built and still fail a check.
- **Checks passed** counts the individual mandatory checks with sufficient current evidence. A beautiful collapsible sidebar could have separate checks for appearance, collapsing, expanding and width. A passing width measurement covers only the width.
- The live panel updates these counts at checkpoints. Use `/goal review` for the overall breakdown and `/goal review R001` for methods, expected results, observations, related rules and history. Each check has a number such as `VER-0001` and a version. The original approval stays unchanged.
- Relay creates checks during the existing review. It asks for actual observations in the work response. Visual and behavioral results rely on the agent’s reports. Relay evaluates precise rules against reported facts locally. An example outside a rule’s conditions cannot demonstrate the required behavior. Confirmed exclusions and optional preferences stay outside the mandatory counts.
- A missing, failed, outdated or blocked mandatory check prevents completion. Relay allows one focused follow-up per unresolved check version at final review. It skips blocked checks until circumstances change and preserves the retry history across restarts. If you need to supply access or information, use the existing permission controls or `/goal resume` with your answer.
- Changes can reopen a check while preserving its prior results. Unrelated checks stay valid. Older goals without check records acquire them on resumption. An earlier step summary alone cannot establish that every requirement was met.

### Evaluating reported observations

During the existing review, Relay can turn a binding requirement into a rule it evaluates locally. For example, “If size > 10 MB, then background processing” allows either processing method at exactly 10 MB. Relay preserves the original words. Subjective or unsupported requirements stay in the text review.

Use `/goal review` for the overall results. Use `/goal review R002` to see the individual cases, the observations still needed and the checks that would make no difference to that result.

- **Confirmed** means the reported observations satisfy the expression in those cases. A model reports the observations, so this alone cannot establish that the implementation is correct in every situation.
- **Failed** means a reported case violates the rule. Relay blocks completion until the failure is addressed. A new observation for the same case and revision replaces the active result and preserves the earlier evidence.
- **Unknown** means evidence is missing, incomplete or incompatible. Mandatory checks need current evidence before completion. Relay keeps different cases separate.

The evaluator supports nested all, any, exactly one, negation and one-way conditions. It compares exact decimal quantities with matching units. For “every” and “at least one,” a partial list can establish a violation or a qualifying example respectively. A known complete empty list satisfies “every” in logic and fails “at least one.”

Relay separately checks whether the observations actually exercise the required behavior. For example, “Every administrative endpoint requires a second sign-in check” remains **unverified** if the list is empty or contains only public endpoints. Only a reviewed exclusion can remove the duty. An empty, complete inventory can still prove an explicit absence requirement, such as “No unsafe endpoints exist.”

For nested rules, each mandatory condition needs a matching case. Distinct cases can exercise independent duties. A condition and its outcome must come from the same case. If each team needs at least one qualifying member, Relay checks each team separately. Valid alternatives require only one matching choice. Use `/goal review R001` to see which conditions applied and what remains untested. Saved observations are evaluated again on review and resume.

Before and after are strict. Within includes the deadline and uses elapsed milliseconds on one timeline. Until needs continuous coverage from the start up to the event, excluding the event itself. An isolated reading cannot establish continuous coverage.

No separate model call is required. Rule extraction and observations add data to the existing calls. Other checks use the same work response to record what the agent inspected and observed.

### Reviewing the meaning of your request

When Relay runs two readings, `/goal review` shows their comparison. For example, “Corrected · A1 + B3 → R002” means the first item from reading A and the third from reading B were checked against the source and corrected in requirement R002. A rule found by just one reading can be kept. The review can also recover a rule missed by both. Rejected proposals stay out of the requirements, and unresolved questions pause work.

This happens in the existing final review. Relay checks that every draft item received exactly one decision and every final requirement has an explanation. It checks quoted text against the saved sources. These checks cannot guarantee that the model interpreted every passage correctly. Older saved reviews keep their previous format.

The same review automatically follows references such as “Section 2.1”, “§ 3”, `Section "Privacy"` and Markdown links to headings in supplied files. It shows the source line, target section and matching requirement IDs. Numbered references prefer the same document. Missing targets, multiple possible matches and circular links are flagged. Relay only checks saved outlines and never opens a new file or website through these links. References guide the review without turning every cited sentence into an obligation. The planner checks which rules actually apply and asks for help only when an unresolved reference prevents a decision.

For example, “over 10 MB except previews” excludes exactly 10 MB from the trigger. It says nothing about whether smaller files may also run in the background. Each comparison shows what happens below, at and above the limit. Within a group, AND requires every choice, OR allows one or more, and “exactly one” excludes multiple choices.

Relay keeps the original wording and source IDs. If all exports must hide personal details but only administrative endpoints require extra verification, the combined view can show both rules with that condition attached. It keeps preferences separate and follows applicable connections through further rules and definitions.

### Following connected requirements

Use `/goal review R001` to see which rules affect R001 and why. For example, an export can lead to a privacy rule, then to the definition of personal data. An exception for demonstration data on a logging rule affects logging alone. Read each line with the conditions on the path leading to it.

- Each connection has an ID such as `REL-0001`, revision, scope, source excerpt and an explicit or inferred label. Earlier versions and removed connections remain in the history. Unknown and excluded connections are shown separately from the rules Relay follows.
- A rule covering a category such as administrative operations also reaches newly reviewed features with the same category label. The model identifies the categories and links during the existing review. Relay checks the endpoints and quotes locally. A matching excerpt cannot prove that the interpretation is correct.
- Plans list relevant rule IDs under each mapped step. Only a mandatory “must wait for” link imposes an order on separate mapped steps. A feature can depend on another capability while both are developed together. Circular mandatory ordering requires review.
- Changes travel back through affected connections. Relay flags earlier observations for those requirements and keeps unrelated checks. Old approved plans keep their saved format.
- An unresolved conflict needs a decision. A replacement link alone cannot retire a requirement. Unknown conditions remain open and are never permission to bypass a restriction.

These checks use the saved goal and the existing review request. They require no extra agent or database.

### Reviewing a relationship

Use `/goal review R001` to see the history of links involving that requirement. Each new relationship revision records when it was checked and why it changed. **Supported** means the link was stated explicitly with a matching source excerpt. **Inferred** means Relay connected the requirements during review. Neither label proves the interpretation is correct. The history also identifies unresolved, excluded and retired links. Older records keep their original history without invented review dates.

Before approval, resumption, handoff and completion, Relay checks the saved links against the reviewed requirements. A current link must refer to the current revision at both ends. Earlier links retain their original revision numbers. A corrected source excerpt can reopen affected checks without changing the requirement itself. If a link points to a missing version or the saved history is inconsistent, Relay stops and identifies the problem. Restore the intact goal record before continuing. A local fingerprint helps detect accidental edits to new histories. It is not a digital signature.

### Where a rule applies

In a goal with scope rules, `/goal review` reports how many features Relay classified and counts decisions for each rule and feature. Use `/goal review R002` for the reasons, original wording and revisions. Scope S-R002 belongs to requirement R002 and follows its permanent ID. The review counts features described in the goal. It cannot find an undocumented feature by scanning your application.

For example, a billing page can inherit the rules for administrative pages and all pages. A public help page may have an explicit exemption from authentication while still needing dark mode. Relay follows reviewed parent categories and equivalent names. If a rule requires several conditions together, such as an administrator exporting personal data in production, a match on just one is insufficient.

- **Always** means the rule covers the feature without another condition.
- **Conditional** means a trigger or exception affects when the rule applies.
- **Excluded** records a reason for leaving the rule out of this case.
- **Unknown** means membership or an exemption still needs investigation. Missing labels cannot establish an exemption.

When a precise rule starts with an if-condition, Relay uses the reported facts to show whether the condition held for each sample. A sample outside the rule cannot confirm the covered behavior. Missing facts leave applicability unknown. Rules expressed only in words still require review.

New reviews of the same goal check added features against the current scope. Changes can invalidate earlier checks on affected work. Relay includes rule references in mapped plan steps and preserves them after resuming or compacting. A separate new goal starts with its own specification.

### Which rules govern this step?

Use `/goal review R001` to see the starting requirement, the rules that govern it and the reasons for including or excluding each one. For example, an export can lead to a privacy rule and then to a definition of personal data. A condition on the first link carries through the second. If a separate rule also requires the same check, Relay lists both routes and collects the check once.

- **Complete** means Relay collected the known governing information in the reviewed specification. It says nothing about whether the implementation passed its checks.
- **Complete with notes** includes review limitations. **Incomplete** identifies gaps to investigate, such as a missing appendix or an uncertain link.
- **Blocked** indicates a pending decision. **Conflicting** identifies incompatible rules. Existing review and approval safeguards still apply.
- **Suggested checks** include visual judgment, behavior and precise rules. Prior step evidence can prompt a reuse recommendation. Builders must check that the earlier work is still suitable.

New plans save the starting requirement IDs for each mapped step. Use `/goal review` for step summaries or select a live step and press Enter. Relay rebuilds the relevant rules from saved records after a restart or compaction. A case with reported facts evaluates its own trigger independently. Conditions expressed only in words still need judgment.

Relay validates the full approved document before each handoff. A single assignment can use a shorter review section when all omitted features are independent, mapped elsewhere and outside the current work. The original request, revisions, plan, access and decision boundaries stay available. Uncertain assignments and final reviews retain the full document. Earlier approved plans keep their saved format.

### Exceptions and conflicting instructions

Use `/goal review` for current decisions and `/goal review R002` for the wording and history behind a requirement. Relay saves exceptions (EXC), conflicts (CON) and priority decisions (PRE) with the goal. Earlier saved plans keep their original wording.

For example, a demo-only export may be exempt from logging. If financial exports cannot use that exemption, logging is required for a financial demo. Missing facts leave the exemption undecided. The waiver never forbids logging or removes unrelated duties.

Relay checks matching fields and units, opposite actions, simple alternatives, ordering cycles and linked definitions. A mandatory rule outweighs a preference. Relay can apply an explicit priority such as “Section 8 overrides Section 3.” when both sections and their shared scope are clear. A later statement alone does not establish priority. Complex wording, uncertain definitions and unsupported comparisons still need review.

Answer essential questions before starting, then type **approve** once. If a new conflict appears during work, Relay checks the saved request, exceptions and earlier decisions in a read-only review. It can keep working on independent approved steps while the affected steps wait. If it cannot establish independence, the remaining work waits. Final verification must finish before the goal can close.

Answer in live chat or use `/goal resume` followed by your answer after a pause. Relay checks messages at a safe stopping point. Clarifications within the approved scope continue automatically. Material changes to the task or access require a revised approval. Use `/goal review` for the decision history. Existing limited approvals retain their original boundaries.

Run `node scripts/benchmark-closure.mjs` to measure local rule collection without any model calls.

Before work starts, Relay compares formal rules with the quoted source even when both readings agree. Local checks look for reversed event order, changes between “every” and “at least one”, negation, swapped conditions and outcomes, added reverse obligations, and changes to numbers, units or alternatives. For example, “shipment after payment” agrees with “payment before shipment”. A contradiction triggers one read-only recheck. If it persists, approval stays blocked. Use `/goal review` to see the issue.

Relay also checks whether the review preserved how strongly you worded each instruction. “Must” requires delivery, “must not” forbids an action, “may” gives permission, and “optional” leaves the choice open. “Should” is a recommendation unless a quoted definition makes it binding. To change a requirement, give the revised wording in a clarification. Relay checks the saved source if a review finds no mandatory work, including plain text, Markdown and reStructuredText attachments. A genuinely optional request can pass without mandatory checks.

These checks recognize common English phrasing. They cannot prove that every condition was found or that complex wording was interpreted correctly. Older goals and Adaptive’s minimal local review keep their existing format.

Use `/goal review` at the approval prompt or after a goal pauses or finishes. Each numbered item shows its role, any conditions or exceptions, and connections to other items. Preferences, definitions, examples and background information are separate from obligations. For example, “limits R001” means this rule restricts what the first item allows.

Relay compares the draft with the original wording and revisions. It looks for missing, invented or altered rules and shows examples of what should be allowed and ruled out. For “over 10 MB”, an example at exactly 10 MB can expose a mistaken “at least” interpretation. The corrected list goes to execution. The examples stay in the review. It does not certify completeness or test the finished software.

If incompatible requirements need your decision, answer at the plan prompt. In Default mode use `/goal resume` followed by your clarification. Relay checks the revised request before starting. Minimal Adaptive edits keep the local shortcut. Their limited review covers only the file restriction.

### How Relay verifies a goal

1. Relay checks observable facts from command results and workspace snapshots. For short ordered batches with an explicit page, item or order range and one named JSONL receipt file, it compares recorded IDs with the requested range. It can also report starts and commits from a local events log. A repeated start alone does not establish a repeated commit.
2. The active SDK checks what the observations mean for each requirement. For supported batches it can cite numbered lines from the evidence. Relay validates those references and keeps ordinary review for unsupported formats. A matching list alone cannot certify which command ran.
3. Relay asks for input when a decision or permission is missing. A contradiction or an unsuccessful inspection can still hold completion. Check `/goal review` for the reason. A technical retry uses `/goal resume` without an answer.

Relay can verify a literal numbered Node or Python batch locally when the direct commands, recorded commits, initial receipts, current receipts and recorded starts and commits all agree. It keeps up to 64 recent launches. Missing or partial history still requires independent review. An unresolved prior failure cannot be cleared by a matching receipt alone.

Relay can retry a pending inspection against the current files before sending more work to the builder. Evidence collection requires no setup and leaves command permissions unchanged. External side effects can still repeat.

### When a goal is ready to finish

Relay checks the rules behind mandatory work before approval and again before completion. If a privacy rule might govern an export, Relay checks the source again. If it still cannot establish whether the rule applies, the export cannot pass simply because its individual tests succeeded. Known conditions and explicitly excluded cases stay separate from unanswered questions. Unrelated preferences can remain as notes.

Use `/goal review` or `/goal status` to see why completion is pending or on hold. During an approved goal, Relay keeps working on steps it can establish are independent. Clarify a held rule in live chat or with `/goal resume` followed by your answer. Relay checks the clarification against the original approval. Material changes still need review.

### Reopening saved goals

Relay saves a checksum (a fingerprint of the saved data) with each goal and recovery checkpoint. It binds that fingerprint to the session or recovery slot. A separate fingerprint records the reviewed requirements and their history. Saving progress cannot refresh that review.

When Relay opens a record it checks the saved request and source copies, the document outline, approved plan when present, requirement versions, relationships and expected checks. It reassesses the recorded evidence against those checks and inspects tracked project files. A previously completed goal can reopen if its proof is stale. Loading performs these checks locally without calling a model.

If a record is incomplete or its fingerprint disagrees, Relay stops using it. Restore the matching goal, original snapshots and approval document from a known good backup. Keep the damaged file for investigation. Older records without a checksum keep their reports for context but require fresh verification before those passes count again.

These checks detect accidental changes. Someone with permission to rewrite both the data and its checksum could replace them together. Restoring an entire older valid snapshot can also go undetected.

### Testing edge cases

During a full review, Relay looks for examples that could expose a mistake in the requirements. It uses confirmed examples of prohibited behavior, boundaries, exceptions, alternatives and interactions to check the finished work. For example, an export can contain all requested names and still leak email addresses. The builder can export a fictional contact and inspect the resulting file to check for that leak.

Use `/goal review` to see **Edge cases** and `/goal review R001` to see what the builder tried, what happened and why it matters. An example alone cannot pass a check. A reported violation keeps the goal open even if the builder also marked it passed. A check blocked by permissions stays blocked. Existing approvals stay valid, but older goals with reviewed examples may need additional evidence when resumed.

For numeric boundaries Relay records the actual field, decimal value and unit separately. It compares them directly to the reviewed limit. An upload of 9 MB cannot establish what happens above 10 MB, even if the description mentions a planned 11 MB upload. Missing measurements, mismatched units and conflicting input descriptions leave the check open.

Relay checks for direct contradictions in simple prohibitions. In the existing review request, Luna also compares the original rule, actual tool result, observation, finding and explanation. A claimed pass requires independent confirmation. A verified violation fails the check. Conflicting or incomplete evidence needs clarification from the builder. Run `node scripts/benchmark-edge-cases.mjs` for a metered review of five synthetic reports, or `node --test tests/verification.test.ts` for offline tests.

These checks depend on the examples identified during review and the builder's observations. They cannot establish that every possible failure has been tested. Optional choices remain optional.

### Features found during work

If every administrative endpoint needs a second sign-in check, a new settings endpoint needs one too. During a goal, the builder reports new features, where it found them and the evidence for how they fit the existing rules. Relay adds checks for applicable mandatory rules without changing the approved plan. A missing label leaves the question open. A confirmed exclusion needs evidence, and changes to tracked files reopen affected exclusions.

A builder’s explanation alone cannot remove a check. For example, calling an export public does not prove it has no administrative function. Relay looks for an exact result from the same builder’s tools during that turn, such as `results.md | Findings | chart=false`. This covers only the chart rule for that feature. It says nothing about tables or other features. The test must actually examine the feature. Relay checks the reported result but cannot prove the test itself is correct.

Use short, focused checks. For exclusions Relay keeps up to eight tool results per turn. If that limit is exceeded, or the cited result failed, was cut short (over 1,600 characters), or conflicts with another result, the exclusion stays open for investigation. Relay also rechecks saved exclusions when reopening goals.

Relay marks these connections as “Found during work” and follows the same definitions, exceptions and prerequisites as the original rules. For example, an administrative export brings the sign-in rule and its definition into the reporting service’s instructions, even after resuming. Changing that definition flags the service for another check. Discoveries stay separate from the approved requirements.

Use `/goal review` for the list and `/goal review R001` for the supporting details. The approved plan and permissions stay the same.

### Does the check prove the requirement?

A backup file can exist and still be corrupt. For a recovery requirement, Relay asks how the builder restored it and compared the restored contents with the originals. A file listing leaves recovery unverified. For a rule about administrator access, checking the spelling of an address leaves the actual permissions unverified.

Default, Autonomous, Pair, Lean and Adaptive goals with reviewed requirements share this check. Before work, Relay supplies the original wording, relevant definitions, conditions, exceptions and what the check needs to establish. During work it compares the builder’s quoted result with the tools that worker actually ran. A human assessment must quote the user’s own message. The builder cannot approve its own evidence.

When Relay needs a second reading of a new autonomous goal, it can send the complete original text directly to a fresh reader using the planner’s model. This saves tokens and keeps the first draft out of the second reading. Larger sources, images, non-text documents and revised goals keep the regular reading process. Set `RELAY_SOURCE_READER=0` to use the regular reader for all goals.

Relay checks failures, missing results, measured conditions and coverage locally. It asks the lightweight Luna inspector to review new methods in batches, including proposed exclusions. Luna looks for an example where a test could succeed while the requirement is violated. Relay keeps a mandatory check open if that example survives, coverage is incomplete, evidence is missing or the review is unavailable. A failed test needs correction. A weak test needs a better method. Access limits stay in force and independent work can continue.

Use `/goal review` for the overall status and `/goal review R001` for the details. You can see whether the test ran, whether Relay observed the result, what the method tested, how much it covered and why the conclusion is supported or still uncertain. Method review tokens are included in **Inspector**. Saved goals with earlier unreviewed passes can reopen.

Relay keeps the most recent 32 eligible text results in memory per turn for ordinary checks. A quote must identify a single complete result of up to 1,600 characters. For large deliverables, use focused checks that report their method and coverage. A screenshot alone cannot establish a text result. Relay saves the verdict and fingerprints for reuse. The underlying builder report, quoted findings and review explanations remain part of the goal record. Changes to tracked files or expectations can require another review. Repeating an equivalent rejected search with the same output cannot produce a pass. The usual one focused recovery per check version still applies.

### What a check must cover

Relay asks Luna to judge the subject named in the original requirement. If the task says the saved dashboard must open offline, opening it with networking disabled can establish that. If **every** saved dashboard must open offline, checking one requires evidence that it is the entire applicable set or another way to establish full coverage.

Luna identifies missing evidence, incomplete coverage or genuinely ambiguous wording and cites the relevant requirement. Relay checks that the citation belongs to this check. A hypothetical extra scenario can appear in `/goal review` without becoming a new task. A missing or unrelated citation leaves the result unresolved. This happens in the existing review request. See the [scope benchmark](docs/verification-benchmark.md#phase-4ap-results).

### What happened and what remains uncertain

Use `/goal review R001` to see the inspector's observation and decision for a requirement. Relay numbers the results of each check. In the same request Luna identifies the evidence, summarizes what happened and compares it with the rule and the builder's account. Only observed results receive reference numbers. Relay validates them locally and keeps the short summary with the decision.

- **Verified** means the evidence supports the requirement and the method passed review.
- **Violation** means the evidence establishes a breach. Relay directs the builder to correct the affected work and check it again.
- **Unverified** means the evidence is missing, contradictory or insufficient. Relay asks the builder to resolve that uncertainty before editing. The check remains open.

For example, a missing record in a complete comparison can establish a violation. If the source list is incomplete, Relay needs more evidence. A reviewer's interpretation can still be mistaken. Older passes without a fact assessment need fresh evidence on resume. See the [qualitative verification benchmarks](docs/qualitative-benchmark.md).

### How Relay checks the test itself

A deletion test can report zero customers while counting only active accounts. Relay now looks for the script, its helpers and the filters they use. It includes relevant excerpts in the existing Luna review. The inspector reads permitted project snapshots and selected tool fields. It never runs those scripts itself.

Each method can include up to eight files, 2,200 characters per file and 4,200 characters total. Relay follows common local references, including package scripts, imports, queries and configuration overrides. It can compare simple file reads and counts with the snapshot and recalculate simple SUM ranges in unquoted CSV or TSV files. For a service, browser or binary workbook, provide observable actions, results and relevant source values. Relay cannot see inside external systems or decode arbitrary binary formats.

When the original check leaves a gap, the builder can supply a second result from a different method in the same turn. For example, read the finished guide directly to confirm the required sections. A second check is optional. Repeating the same script cannot establish independence.

In `/goal review`, **supported** means the primary method covers the claim. **High** means independent evidence covers it. **Limited** means proof is missing or incomplete. **Conflicting** flags evidence such as a file that changed after the check. Only supported or high results can satisfy the method review. These labels describe evidence, without guaranteeing that Luna interpreted it correctly.

Relay reuses assessments for unchanged evidence. Changes to tracked helpers or inputs can reopen a check, as can an older pass without a reliability assessment. See the [method benchmark](docs/verification-benchmark.md) and [source inspection results](docs/transparency-benchmark.md).

### Independent checks with Luna

During a reviewed goal, Relay records the starting state of the project and compares it with later changes. It also collects short text results from completed commands and tools. These can provide evidence for work such as research, document editing and system configuration. In Adaptive mode, Relay inspects the combined project after the workers publish their changes.

Relay batches small changes until the final review. Three changed files, a change of 2,000 characters, a file missing from the builder’s feature reports when category rules apply, or changed requirements can trigger an earlier check. Unchanged evidence needs no new request, including after a restart.

Luna receives the reviewed rules and selected excerpts in a fresh read-only session with web search and network access disabled. Relay uses low reasoning effort. A dedicated Codex SDK client loads short inspection instructions and disables the automatic skill list, shell, apps, browser, computer controls, plugins and subagents for these requests. Planner and builder sessions keep their own settings.

The initial request leaves out the builder’s report. Relay compares the results locally and asks Luna at most once more per batch to resolve disagreements. A finding must quote the evidence and point to an existing requirement. A new match gets the same checks as a builder report. Confirmed violations reopen verification. Unresolved significant differences prevent completion. If a request fails, Relay records the problem and waits for a resume before trying again. There is no automatic switch to another model.

Use `/goal review` to see Luna’s usage, findings and limits. Cached tokens are already part of input and reasoning tokens are already part of output. Older goals may have only a total for earlier reviews. The `/tokens` report separates **Inspector** from **Builder** even when both use Luna. See the [inspection benchmark](docs/inspection-benchmark.md) for measurements and test cases.

Relay scans the project folder only, skips hidden, linked, binary and commonly sensitive files, and respects Git ignore rules for untracked files. It checks up to 1,500 text files and 16 MiB per scan, with a 256 KiB limit per file. Each batch sends up to 18,000 characters of evidence across 40 excerpts. Filtering cannot guarantee removal of every secret. Keep private data outside the working folder and command output.

The goal saves file fingerprints, review results and short supporting quotes. Unsent command output is temporary. Work outside the project, results visible only in an external service and files beyond the limits can be missed. A lack of independent evidence is shown as a limitation, never as proof that a requirement passed.

### Checking that features still work together

A full goal review can add combined checks. For example, Relay can ask the builder to create a task, rename it, refresh the page and find the new title. Passing separate checks for editing and searching leaves that whole sequence unverified. A worker in a separate project copy cannot certify a change another worker has yet to publish.

One test can support several checks. Relay keeps the starting state, the actions in order, what happened for each requirement and how the final result connects them. For example, the task changed from Milk to Bread, search returned one Bread row, and the same renamed task was still searchable after a refresh. The same file or test can be reused. Copying one finding across separate required checks leaves them open. Older combined reports without these details stay in the history and need supporting evidence before they count again.

- Use `/goal review` for individual and combined results, earlier passes kept, and failures found and fixed. Use `/goal review R001` to see related checks and changes.
- A **baseline** is a saved record of the last successful evidence for each check. A **regression** means a previously passing check failed under the same requirement. A changed file alone means the result needs checking again.
- Relay looks at linked files at work checkpoints, on review or resume, and before completion. It uses reported dependencies and plan assignments to identify affected work. Relay can try one focused recovery for a gap, within the selected permissions. Blocked checks and checks requiring a person wait for input. A restart preserves outstanding work and the retry limit.
- Relay tracks up to 512 project files. It skips symbolic links and common sensitive paths, compares content fingerprints when file details change, and uses file details alone above 4 MiB. It does not scan the whole project or continuously monitor it. Unreported dependencies, external services and changes outside the project can escape detection. A passing result covers the recorded checks and depends on the accuracy of reported observations.

## Adaptive goals

[Initial mode comparison](docs/adaptive-benchmark.md) ·
[Compare the original and updated planning depths](docs/adaptive-depth.md) ·
[Six rounds comparing Adaptive execution](docs/adaptive-repeat.md).

Choose **Adaptive** in `/goal` or type `/goal adaptive` followed by your request. Select the manager and builder models and their reasoning levels. Review the proposed steps, checks, files and strategy. Describe changes or type `approve` to begin. The other modes keep their existing behavior.

| Strategy | Who does the work |
| --- | --- |
| Solo | The manager implements and checks the plan itself |
| Pair | The manager gives one builder the whole plan |
| Parallel | Relay runs up to two independent builders at a time and waits for required earlier steps before combining their work |

### How much planning does Relay do?

- **Minimal** prepares a local one-step plan without a model call for a narrow edit to one small, existing workspace file. For example, try `/goal adaptive Fix the off-by-one error. Only modify count.ts.` Relay asks for approval before the first model call.
- **Short** asks the manager for a compact checklist with instructions and checks in one pass.
- **Full** adds detailed design, checks and dependencies for larger requests or work involving sensitive operations. Say “use a full plan” when you want that detail.

Relay uses request length, file references and scope cues to select the depth. Revisions to a minimal plan go through the manager. You can still change the plan or save it for later before any work begins.

### When does Relay delegate?

For automatic decisions, the manager estimates time and total tokens including handoffs and combined checks. Relay keeps work with the simpler option if it should take less than a minute. Otherwise delegation must save at least 20% in time with at most 10% more tokens, or save at least 20% in tokens without taking longer. Two builders must beat Solo and any qualifying one-builder option. These are estimates, and actual usage can differ.

During review, reply `solo`, `pair` or `parallel` to request a strategy, or `automatic` to restore the normal decision. Explicit requests skip the savings thresholds. File and permission checks still apply.

Parallel work uses separate temporary copies with workspace permissions. It skips common sensitive files, Git metadata and installed Node dependencies. Relay uses one builder instead when it cannot split the steps safely, the project contains links or special files, the copy would exceed 5,000 files or 64 MiB, or permissions are different. Only approved regular file additions and edits are copied back. A conflicting edit pauses the goal. These checks protect the merge, and do not provide a security boundary or lock files against other programs. Avoid simultaneous edits by other agents in the same project.

Adaptive asks each model to group related file reads and checks, reuse results while they still apply, and skip repeated attempts with unavailable tools. Required checks still need evidence. Parallel builders start from one shared scan of the project, each in a separate folder. When only one step can run at a time, consecutive steps with the same allowed files can share an assignment.

Use Tab and the arrow keys to inspect step results. You can send corrections while work runs. Press Ctrl+C to pause and use `/goal resume` to continue. `/goal status` shows time spent planning and executing, time when two builders ran together, work assignments, and tokens by role. One assignment can involve several model requests. Use `/tokens` to see the recorded request count for each model and role across the session. Reused input counts toward token totals. The times exclude waiting for plan approval.

## Repository layout

| Location | Contents |
| --- | --- |
| `install.sh`, `scripts/relay` | Per-user installer and global launcher |
| `src/adaptive/` | Strategy, step scheduling, isolated project copies and usage measurements |
| `src/runtime/` | Background worker, terminal connections and recovery records |
| `src/agent.ts` | Entry point, command handling, and session lifecycle |
| `src/codex/` | Codex sessions, permissions, and token tracking |
| `src/goals/` | Goal input, planning, execution, and saved progress |
| `src/pair/` | Planner and builder coordination, task directions, and checklists |
| `src/terminal/` | Screen layout, keyboard and mouse input, activity, and diagrams |
| `src/sharing/` | Conversation history, clipboard, exports, and handoffs |
| `tests/` | Automated tests, including interactive terminal checks |

## Tests

Run `npm test` to run the TypeScript tests with Node's built-in test runner.

### Verification and evidence

New goals define what each required result must demonstrate before work starts. Autonomous goals include those checks in the existing plan approval. Use `/goal review` for decisions and `/goal review R001` to see the evidence for one requirement. See the [verification guide](docs/verification-protocol.md) for risk levels, expert review, protected session storage, limits and reproducible experiments.

### Progressive goal guidance

Relay selects detailed instructions during the existing first reading and restores them as needed during review and verification. It keeps the approved plan, permissions and mandatory checks. See the [design and benchmark results](docs/guidance-benchmark.md).

For eligible autonomous goals, Relay can finish the final review in the last work turn. Independent inspection and all required checks still apply. See [when Relay reuses evidence and how it performed](docs/verification-reuse.md).

Relay also checks whether proposed verification methods fit the request and limits repeated attempts. See [verification relevance and the Codex CLI comparison](docs/verification-efficiency.md).

Relay can also reuse verified source text and share repeated verification instructions. See [context efficiency and Codex CLI benchmarks](docs/context-efficiency.md).
See [shared verification reports and benchmark results](docs/report-efficiency.md) for automatic evidence capture.
See [focused execution and memory benchmarks](docs/focus-efficiency.md) for the autonomous worker handoff.
See [planning depth and shared evidence](docs/depth-efficiency.md) for the default optimizations and five-way comparison.
See [request timing and combined planning](docs/performance.md) for the execution switches, safety boundaries and six-task comparison.

See [evidence references and focused recovery](docs/evidence.md) for the 5AX and 5AY settings and live comparison.

See [planning reliability and completion review](docs/reliability.md) for the 5AZ and 5BA settings and benchmark results.
See [selective working context](docs/working-context.md) for memory recall, follow-up turns and the 5BB benchmarks.
See [planning and execution efficiency](docs/execution-efficiency.md) for the opt-in 5BC and 5BD settings and the benchmark comparison.

**Experimental continuous execution (5BE)** — Start with `RELAY_CONTINUOUS=1 npm start`, choose an autonomous goal and approve the plan as usual. Relay records work as it happens and reuses live step reports. A successful command alone never confirms a requirement. [How it works and benchmark results](docs/continuous-execution.md). Normal startup keeps 5BB.

## Working beside stable Relay

This worktree keeps the experimental requirement engine and benchmark suite. Run `npm ci` here, then link `scripts/relay-experimental` from your personal bin directory. The launcher uses this checkout while keeping your current project directory. Run `relay` for the stable workflow. Use separate chats and avoid concurrent edits to the same files.

The stable branch intentionally removed code already in our common Git history. Before reintegrating research, test on a new branch from current main. Review the restoration commit, reapply the desired components explicitly, and reconcile later changes from this branch. A normal merge alone may leave deleted components absent.
