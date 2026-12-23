# Relay

Relay is a full-screen terminal assistant built with TypeScript and the OpenAI Codex SDK. Use it to discuss a project, edit code, run tests, or follow a longer task through a live checklist.

## Getting started

Use Node.js 24 and npm in a Linux terminal. With [NVM](https://github.com/nvm-sh/nvm), `nvm install` reads `.nvmrc` and selects Node.js 24. Skip that command if Node.js 24 is already active.

```sh
git clone git@github.com:keitamoustapha913/relay.git
cd relay
nvm install
npm ci
npm start
```

Relay uses your local Codex sign-in. If you haven't signed in, run `npx codex login` after installing the dependencies. Model requests use your account's allowance or billing.

Relay starts with permission to edit files in the current workspace. Use `/permissions` to review access before starting a task. Full access allows commands to run with your computer user's permissions.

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
| `src/agent.ts` | Entry point, command handling, and session lifecycle |
| `src/codex/` | Codex sessions, permissions, and token tracking |
| `src/goals/` | Goal input, planning, execution, and saved progress |
| `src/pair/` | Planner and builder coordination, task directions, and checklists |
| `src/terminal/` | Screen layout, keyboard and mouse input, activity, and diagrams |
| `src/sharing/` | Conversation history, clipboard, exports, and handoffs |
| `tests/` | Automated tests, including interactive terminal checks |

## Tests

Run `npm test` to run the TypeScript tests with Node's built-in test runner.
