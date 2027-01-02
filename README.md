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

Relay uses your local Codex sign-in. Model requests use your account's allowance or billing. Relay starts with permission to edit files in the current folder. Use `/permissions` to review access. Full access allows commands to run with your computer user's permissions.

## Choose a backend

Relay starts with Codex using your ChatGPT sign-in. Type `/backend` to choose between Codex and the OpenAI Agents SDK. Reattaching to a running agent keeps its current backend.

- `/backend agents` uses paid API calls. Set `OPENAI_API_KEY` in your environment before starting Relay. Never paste the key into chat. The default API model is `gpt-5.4-mini`. Set `RELAY_AGENTS_MODEL` to change it.
- `/backend codex` returns to Codex. Both backends work in the same project. Switching sends recent conversation context to the selected backend when you continue. Keep sensitive data out of prompts.
- `/model` saves separate choices per backend. When resuming a paired task on a different backend, both roles use that backend’s selected model. `/tokens` shows usage for the current backend.
- Agents uses the local Codex command sandbox. During a goal, new messages reach Agents at the next checkpoint. `/compact` summarizes the chat while preserving the original transcript.

## Stable and experimental workflows

All `/goal` modes run autonomously. **Default** starts immediately. With **Single model**, **Planner + Builder**, **Optimized Pair** or **Adaptive**, review the plan and type `approve` once. Relay works through the steps without waiting for approval between them. It can still pause if it needs your help. The shortcut `/goal autonomous` still selects Single model.

The separate [experimental branch](https://github.com/keitamoustapha913/relay/tree/experimental/verification) contains specification analysis, independent inspection, verification protocols and research benchmarks. To run it beside a source checkout of stable Relay:

```sh
git fetch origin
git worktree add -b experimental/verification ../relay-experimental origin/experimental/verification
(cd ../relay-experimental && npm ci)
mkdir -p ~/.local/bin
ln -s "$PWD/../relay-experimental/scripts/relay-experimental" ~/.local/bin/relay-experimental
```

Stable Relay saves goals under `terminal-goals/stable-goals` and uses separate recovery records and worker connections. Older conversations and plain v0.3 goals remain available in `/resume`. Reopen experimental goals with `relay-experimental`. The two programs share Codex credentials and can open the same transcript. Use separate conversations and avoid running both on the same files at once.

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

Interactive startup remembers each folder separately. On first use, Relay looks for the most recent session with Relay records in that folder. It checks the current Codex account's session list before restoring history. Read-only access is retained. Full Access and additional folder permissions must be selected again. Piped input starts fresh.

## Run several agents at once

Give each agent a name and a separate task. Both commands return to the shell as soon as Relay saves the task.

```sh
relay start docs "Write a getting started guide in docs/setup.md"
relay start tests "Add tests for the parser in tests/parser.test.ts"
relay agents
```

**Agents share your project files.** Give them different files to edit, or use separate project folders for overlapping work. Each agent uses its selected backend, keeps its own conversation and recovery record, and can run one task at a time.

| Command | What it does |
| --- | --- |
| `relay agents` | List this project's agents and their current or last saved task |
| `relay agent docs` | Open the docs agent to chat, pick a model or use `/goal`, `/pair` or `/lean` |
| `relay attach docs` | Follow the docs agent in this terminal. Press Ctrl+D to leave it running |
| `relay status tests` | Check only the tests agent |
| `relay stop tests` | Stop only the tests agent |
| `relay recover tests` | Review its interrupted work before continuing |

Inside Relay, type `/agent` for guided setup or `/agent docs Write a setup guide` to start immediately. Use `/agents` for a status snapshot. Omitting the name from status, attach, stop and recover selects the original `default` agent. Names use up to 32 lowercase letters, digits, hyphens or underscores and start with a letter or digit.

Reusing a name continues its conversation. Use `/new` inside that agent for a fresh one. Background starts accept plain prompts and refuse to replace unfinished tasks. They use workspace access unless the agent or the launching Relay session is read-only. Full Access and extra folders must be selected inside the agent.

## Leave a task running

Start a prompt, goal, `/pair` or `/lean` in an interactive terminal. Once work starts, press **Ctrl+D** or close the terminal. Relay keeps working with the same permissions and model usage continues. If a plan needs approval, Relay waits for you. Return to the **same project folder** to use these commands.

| Command | What happens |
| --- | --- |
| `relay status` | Check whether work is running, waiting, interrupted or finished |
| `relay` | If another terminal is connected, type **y** and press Enter to take over. Press Enter alone to leave it connected. |
| `relay attach` | Return to the live screen, taking over from another terminal if connected |
| `relay stop` | Request a stop and save progress. Changes already made remain in place |
| `relay recover` | Review interrupted work and choose whether to continue |

A detached worker exits when work finishes. Open `relay` to read the saved conversation. Close open sessions before updating or uninstalling.

### After a crash or restart

A reboot stops the worker. Logging out may also stop it. Relay saves the latest task for each agent in each folder under `$CODEX_HOME/terminal-goals/stable-recovery` (normally `~/.codex/terminal-goals/stable-recovery`). This includes request text and, for goals, the last saved steps and messages. Avoid putting secrets in prompts. Unfinished checkpoints are retained separately.

Use `relay recover` or type `/recover` inside Relay. Recovery starts work again immediately. Relay asks the model to inspect existing work before continuing. Check any external actions yourself if repeating them could have consequences. Work since the last save may be incomplete. For an older unfinished goal, reopen its session and use `/goal resume`.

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
| `/delegate`, `/delegate <task>` | Enable Delegate chat or delegate one request |
| `/goal delegate <task>` | Review a plan before delegating a goal |
| `/goal status` | Review implementation, verification and outstanding work |
| `/goal accept` | Close an implemented goal while keeping outstanding checks on record |
| `/goal adaptive` | Review a plan that chooses how many builders to use |
| `/goal` | Start or resume a longer task with progress updates |
| `/pair`, `/lean` | Choose a planner and builder for a task |
| `/backend` | Switch between Codex and Agents |
| `/model` | Choose a model and reasoning effort |
| `/visual` | Ask for a diagram |
| `/new`, `/resume`, `/rename` | Manage conversations |
| `/permissions` | Choose workspace access and approval settings |
| `/compact`, `/tokens` | Manage context and review token use |
| `/status` | See the current mode, models and how the next message will be handled |
| `/reports` | Read progress reports |
| `/copy`, `/export`, `/handoff` | Copy messages or prepare a project summary |
| `/exit` | Return to your shell |

The line above the input shows where your next message goes. In normal chat, each message starts a regular request, even after a goal finishes. During a running goal or paired task, messages guide that work. Use `/status` to check the workflow without sending a message to the model. Press Esc to return from the live status view. Use `/goal resume` to return to a paused goal.

Scroll with the mouse wheel, Shift plus the arrow keys, or Page Up and Page Down. Press End to return to the latest message.

Saved sessions are associated with the working directory. Relay stores its goal and message records in `terminal-goals` under `CODEX_HOME` (by default `~/.codex`). Review exported files for private information before sharing them.

## Permissions and approvals

Open `/permissions` to change access. Workspace remains the default. The original numeric choices 1–4 are unchanged. The Codex backend adds two workspace options for chat, Delegate, paired work and goals.

| Command | What happens when an operation needs extra access |
|---|---|
| `/permissions workspace` | The sandbox blocks the operation. Relay cannot request an exception. |
| `/permissions ask` (5) | **Ask for approval** shows you the requested action, reason and scope when available. |
| `/permissions auto` (6) | **Approve for me** sends eligible requests to Codex’s separate automatic reviewer. It can approve or deny. You may still receive a manual prompt. |
| `/permissions full` | Commands can use your computer user’s permissions and network without approval prompts. |

Both approval modes keep the workspace sandbox. Routine work inside it proceeds without extra prompts. Planning and explicit read-only inspections cannot request more access. Plan approval still requires typing `approve` where applicable. Delegate’s Director cannot approve its Executor’s requests.

Use the arrow keys to select a decision and Enter to confirm. Decline is selected initially. Esc declines, and Page Up and Page Down scroll long requests. An explicit permission grant can last for a turn. A session grant applies to the current Codex server session, which can end between Relay turns or Executor assignments. Piped input cannot approve requests. A detached interactive session can wait for you to return with `relay attach`.

Use `/status` for decision counts and `/reports` for recorded actions and explanations. Review reports before sharing because they can contain paths and other project details. If Codex cannot confirm the selected reviewer, Relay stops the turn. Choose the mode again after restarting Relay. Switching to the Agents backend resets an approval mode to Workspace.

## Reviewing goal results

Relay shows implementation and verification separately. For example, an app can be complete while browser checks are restricted by permissions. New **Single model** goals show completion criteria before approval. Relay checks the results against those criteria during execution. A conclusive negative finding can finish an investigation. A required fix still has to work. Use `/goal status` to see individual checks and optional limitations.

On resume, Relay compares the workspace files listed as evidence with their earlier fingerprints using a read-only sandbox. Changed or missing evidence requires a recheck. Relay may ask the model to clarify conflicting results without tools. Plan approval never changes execution permissions. Existing saved goals keep their original approval documents and review process.

New Delegate goals use the Director’s structured assessment. Older records and other modes use the saved summary, blocker and evidence to identify verification gaps. If the result is ambiguous, review it with `/goal status`.

When Relay offers `/goal accept`, choose `/goal resume` to continue checking or `/goal accept` to close the goal with those gaps. Acceptance is final for that goal. The original evidence and limitations stay in the report. Acceptance runs locally without calling a model, changing permissions or marking outstanding checks as passed. Use `approve` during plan review to begin work.

## Delegate

On the Codex backend, type `/delegate` to choose a Director and an Executor. The defaults are GPT-6.3 Astra and GPT-6 Luna, both at medium reasoning. The Director decides how to do the work and evaluates the results. Its only tool is the Executor, which inspects the workspace, makes changes and runs checks. Relay passes each assignment and report through unchanged. The Executor keeps its thread across assignments. Each Director turn allows up to ten assignments.

- `/delegate status` shows the chat roles. `/delegate models` starts a new pairing. `/delegate off` returns to normal chat.
- From normal chat, `/delegate <task>` runs one request and leaves normal chat selected. Delegate chat starts work immediately under the current `/permissions` setting.
- In both chat and goals, the Executor follows `/permissions` on each assignment, including after a resume. Read-only prevents edits. Workspace allows local edits, optionally with one additional folder. Both restrict network access. Full access allows commands, files and network access as your user without approval prompts. Planning and explicit read-only inspections stay read-only under every setting. The Director has access only to the Executor.
- Choose **Delegate** in `/goal` or type `/goal delegate <task>`. Inspection is read-only until you type `approve`. Use `/goal resume` to return to a saved plan or paused goal.
- Use `/reports` to inspect the exchanges and `/tokens details` to see usage by role and model.

### Delegate goal completion

For `/goal delegate`, the Director derives requirements from your objective, revisions and referenced specifications. Approving a plan authorizes the work. A test chosen by the Director becomes essential only if you require it or the requested outcome cannot be established without it. The Director checks each requirement against current evidence from the Executor.

An approved fallback can satisfy a required outcome when an optional check is unavailable. For example, if the plan allows checking HTML with Node when a browser is unavailable, Relay can show **Goal completed with limitations**. The report lists the fallback result and the rendering checks that remain unverified. If you specifically require a real browser check, that check remains mandatory.

Relay shows **Goal in progress** and automatically continues when required work remains. A genuine impasse becomes **Goal blocked** only after the same obstacle persists for at least three consecutive Director execution turns and no safe progress is possible. Individual Executor assignments do not count as separate turns. A different obstacle starts a new count. Resuming a blocked goal starts a fresh assessment. A resolved goal can finish immediately.

The Director reports implementation, verification, required checks and overall outcome separately. Relay checks these fields against one another, requires evidence for each completed step and matches the quoted fallback to the approved plan. Missing mandatory checks keep the goal open. Failed checks cannot be accepted as successful. An inconsistent assessment pauses the goal for review with `/goal resume`. Only you can use `/goal accept` to close eligible work with recorded gaps.

## Adaptive goals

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

Use Tab and the arrow keys to inspect step results. You can send corrections while work runs. Press Ctrl+C to pause and use `/goal resume` to continue. `/goal status` shows time spent planning and executing, time when two builders ran together, work assignments, and tokens by role. One assignment can involve several model requests. Use `/tokens` to compare current context space with the cumulative session total shown in the footer. Use `/tokens details` to see recorded request counts by model and role when available. Reused input counts toward token totals. The times exclude waiting for plan approval.

## Repository layout

| Location | Contents |
| --- | --- |
| `install.sh`, `scripts/relay` | Per-user installer and global launcher |
| `src/adaptive/` | Strategy, step scheduling, isolated project copies and usage measurements |
| `src/runtime/` | Background worker, terminal connections and recovery records |
| `src/agent.ts` | Entry point, command handling, and session lifecycle |
| `src/execution/` | SDK adapters, tool access and conversation handoffs |
| `src/codex/` | Codex sessions, permissions, and token tracking |
| `src/goals/` | Goal input, planning, execution, and saved progress |
| `src/pair/` | Planner and builder coordination, task directions, and checklists |
| `src/terminal/` | Screen layout, keyboard and mouse input, activity, and diagrams |
| `src/sharing/` | Conversation history, clipboard, exports, and handoffs |
| `tests/` | Automated tests, including interactive terminal checks |

## Tests

Run `npm test` to run the TypeScript tests with Node's built-in test runner.
