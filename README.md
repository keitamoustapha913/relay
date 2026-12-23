# Relay

Relay is a full-screen terminal assistant built with TypeScript and the OpenAI Codex SDK. Use it to discuss a project, edit code, run tests, or follow a longer task through a live checklist.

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

## Leave a task running

Start a prompt, goal, `/pair` or `/lean` in an interactive terminal. Once work starts, press **Ctrl+D** or close the terminal. Relay keeps working with the same permissions and model usage continues. If a plan needs approval, Relay waits for you. Return to the **same project folder** to use these commands.

| Command | What happens |
| --- | --- |
| `relay status` | Check whether work is running, waiting, interrupted or finished |
| `relay attach` | Return to the live screen, taking over from another terminal if connected |
| `relay stop` | Request a stop and save progress. Changes already made remain in place |
| `relay recover` | Review interrupted work and choose whether to continue |

One interactive worker runs per project folder and Codex home. A detached worker exits when work finishes. Open `relay` to read the saved conversation. Close open sessions before updating or uninstalling.

### After a crash or restart

A reboot stops the worker. Logging out may also stop it. Relay saves the latest task for each folder under `$CODEX_HOME/terminal-goals/recovery` (normally `~/.codex/terminal-goals/recovery`). This includes request text and, for goals, the last saved steps and messages. Avoid putting secrets in prompts. Starting another task replaces this checkpoint.

Use `relay recover` or type `/recover` inside Relay. Review the request and select **Resume** to continue. Cancel is selected by default. Relay asks the model to inspect existing work before continuing. Check any external actions yourself if repeating them could have consequences. Work since the last save may be incomplete. For an older unfinished goal, reopen its session and use `/goal resume`.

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
| `/goal` | Start or resume a longer task with progress updates |
| `/pair`, `/lean` | Choose a planner and builder for a task |
| `/model` | Choose a model and reasoning effort |
| `/visual` | Ask for a diagram |
| `/new`, `/resume`, `/rename` | Manage conversations |
| `/compact`, `/tokens` | Manage context and review token use |
| `/reports` | Read progress reports |
| `/copy`, `/export`, `/handoff` | Copy messages or prepare a project summary |
| `/exit` | Return to your shell |

Scroll with the mouse wheel, Shift plus the arrow keys, or Page Up and Page Down. Press End to return to the latest message.

Saved sessions are associated with the working directory. Relay stores its goal and message records in `terminal-goals` under `CODEX_HOME` (by default `~/.codex`). Review exported files for private information before sharing them.

## Repository layout

| Location | Contents |
| --- | --- |
| `install.sh`, `scripts/relay` | Per-user installer and global launcher |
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
