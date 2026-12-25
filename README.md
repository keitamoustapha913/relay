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

Agents automatically requests a summary after 48 KiB of new serialized messages or a combination of messages and completed Agents goal command output. Relay checks after a prompt, at goal checkpoints and on resume. This uses the selected API model and incurs API usage. It keeps selected original user directions and corrections separately, with bounded excerpts of long requests. During goals it includes checkpoint and action evidence, including recent numeric IDs from small local receipt ledgers named in the goal and observed changing. Relay asks for tracked identifiers explicitly. If a summary omits one, Relay keeps the narrative and supplies the identifier from saved directions. Empty, oversized or one-word replies trigger fallback to saved context. The local session keeps the last 50 compaction outcomes, missing identifier counts and fallback reasons. Relay tracks actions and file changes since the last goal report. If that report is stale, pause and resume show observed receipts or flag work for verification. Goal summaries cover decisions and constraints while Relay supplies execution evidence separately. During goal compaction Relay rebuilds the narrative from the original conversation, excluding the active run’s checkpoint reports, fulfilled single-token “reply only” acknowledgements and previous generated summaries. The full transcript remains available locally. Compaction diagnostics count exclusions. The action journal records the source of displayed progress and when Relay ignores placeholder updates, without copying commentary text into those entries. Always verify important work against the workspace.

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

A completed command records an observation. It does not mark a requirement as verified. Relay includes recent activity, changed paths and uncertain actions in the next execution context and asks the selected backend to inspect existing work before retrying. An interrupted tool may already have caused a side effect. Check external services before repeating irreversible work.

During prompt and workflow execution Relay writes a local action log and progress snapshot under `$CODEX_HOME/terminal-goals/progress`, keyed by run. They contain action categories, exit codes, timestamps, short progress notes and relative filenames. Relay records the backend and observation times. Agents can launch foreground processes directly using an argument array in the existing sandbox. Relay records the requested mode for these launches. It also recognizes simple foreground Python, Node and shell script commands and retains a sanitized interpreter and script name when available. This describes the requested launch, without proving completion or side effects. Other command forms have no inferred mode. Relay omits raw command lines, argument values and tool output from action records. File tracking compares metadata in the project folder, skips links, common sensitive paths and generated directories, and limits scans to 6,000 entries. Other processes can change these files too. The snapshot keeps the latest 100 paths and 10 action outcomes. Large or unreadable trees may have partial coverage.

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
- Short default goals with no attachments or one small numeric text list can use a single read-only review. Explicit “Correction:” messages update these requirements before work resumes. Complex requests and failed citation checks fall back to the full review. Other goals generally use two read-only turns with the selected model or planner. One extracts a draft and one checks it against the original and prepares any approval plan. Minimal Adaptive edits keep their local check. Saved reviews are reused on resume.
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

During the existing review, Relay accounts for headings, paragraphs, individual list items, table rows, code blocks and other indexed text. A heading covers its title alone. Nested text is counted once. Relay uses exact, uniquely located quotations and the reviewer’s explicit classifications. A partial quotation alone leaves a gap. A passage may also be classified as background, an example, a definition, superseded wording or outside the task.

`/goal review` shows passages needing attention first, including missing links, unclear meaning and conflicting labels. It shows up to 60 entries. Append the source ID, for example `/goal review F1`, for the full source list. The review prompt includes up to 180 passage IDs and points to the saved outline for more. Local checks still count every indexed passage. Files without a usable outline are reported separately. Earlier reviews and minimal Adaptive edits retain their original format.

A classification records a review decision and cannot guarantee that every obligation was understood.

### When a goal is ready

Before work starts, Relay checks the proposed requirements against your original words and changes. Use `/goal review` to see what Relay settled on its own, what it rechecked and what still needs attention.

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

The evaluator supports nested all, any, exactly one, negation and one-way conditions. It compares exact decimal quantities with matching units. For “every” and “at least one,” a partial list can establish a violation or a qualifying example respectively. A known complete empty list satisfies “every” and fails “at least one.”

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

These checks use the saved goal and the existing review request. They require no extra agent or database. Complete tracking of implementation and test evidence for every requirement remains future work.These checks use the saved goal and the existing review request. They require no extra agent or database. Complete tracking of implementation and test evidence for every requirement remains future work.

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

This uses the existing model review. Local checks catch common mismatches in numbers, units, English comparisons and simple alternatives. They cannot prove that every condition was found or that complex wording was interpreted correctly. Older goals and Adaptive’s minimal local review keep their existing format.

Use `/goal review` at the approval prompt or after a goal pauses or finishes. Each numbered item shows its role, any conditions or exceptions, and connections to other items. Preferences, definitions, examples and background information are separate from obligations. For example, “limits R001” means this rule restricts what the first item allows.

Relay compares the draft with the original wording and revisions. It looks for missing, invented or altered rules and shows examples of what should be allowed and ruled out. For “over 10 MB”, an example at exactly 10 MB can expose a mistaken “at least” interpretation. The corrected list goes to execution. The examples stay in the review. It does not certify completeness or test the finished software.

If incompatible requirements need your decision, answer at the plan prompt. In Default mode use `/goal resume` followed by your clarification. Relay checks the revised request before starting. Minimal Adaptive edits keep the local shortcut. Their limited review covers only the file restriction.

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
