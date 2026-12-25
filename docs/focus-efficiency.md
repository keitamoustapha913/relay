# Focused execution context · 5AS

## How it works

The original Codex session remains the home of the plan, approval, transcript and saved goal. On an eligible first work turn Relay starts a linked worker using the selected model, reasoning effort and workspace permissions. It receives the original request, approved instructions, live requirements and checks, progress guidance and current access. The two planning exchanges stay in the original session. If the worker asks for detailed guidance, Relay supplies the earlier planner responses alongside verification guidance. The approved plan remains authoritative.

The worker's native tool history remains in its linked session. Relay keeps the evidence and progress records in the saved goal and includes the worker's decisions, actions and results in a checkpoint for the next parent exchange. The terminal transcript keeps its short user-facing text. Replay uses the existing bounded history mechanism. The full stored conversation is not truncated. The parent tracks worker and inspector usage, including interrupted requests.

The default Progressive mode uses this path on fresh Codex autonomous goals only when all approved checks are present and eligible for same-turn review. Existing conversations, referenced files, planning tool use, retries, corrections, recovery, complex reviews and later turns keep the original context. This changes neither the approval flow nor the mandatory completion checks. No extra model call summarizes the plan.

## Comparison

[Totals](focus-results.csv) and [individual turns](focus-turns.csv) use the same prompts and scoring as [5AR](report-efficiency.md). The reference numbers are historical. The new CLI and Relay trials used Codex 0.180.0, gpt-6.3-astra medium, empty workspaces, workspace-write with networking disabled for execution, and read-only planning. Relay used immediate approval and read-only gpt-6-luna low inspection. Times span first to last session event for each task, including transitions. Combined seconds sum the two durations even when trials overlapped. Counts include cached inputs and inspector use. These are individual samples, with differing cache reuse, tool calls and service latency.

The first development trials (goal- rows) produced correct files in 304,332 tokens and 248.20 seconds combined. Guide passed. Notes passed four checks but stayed blocked because the discovery inspector treated a missing-file message recorded before creation as later evidence. Relay now puts verified relative timing beside the observation as well as in the index map. It keeps both observations and still checks historical obligations. A separate read-only replay of that disputed input with the new labels correctly identified the earlier observation (4,051 tokens, excluded from task totals). Both file tasks were then repeated (final- rows). CLI and planning controls ran once because the inspection change does not affect them.

### Planning only

| Prompt | CLI tokens / seconds | Relay tokens / seconds | Meaning |
|---|---:|---:|---|
| Export | 14,089 / 7.23 | 53,163 / 55.41 | Strictly above 10 MB |
| Eclipse | 14,014 / 6.53 | 32,315 / 34.67 | Diagram optional |

Both planners preserved the tested distinction. Relay asked for the missing target project before implementation of the export queue. The new execution path begins after approval, so these runs are controls.

### Work context

The first work request for Notes dropped from 22,696 to 17,423 tokens. Guide dropped from 25,860 to 18,854. The work stages together used 148,234 tokens, down from 223,288. Guide also took one fewer model request. The worker prompts still included the approved instructions and individual verification obligations. Neither worker requested additional planning detail. On-demand delivery was tested separately.

### File results

| Run | Requests | Total tokens | Fresh input | Cached input | Output | Seconds | Result |
|---|---:|---:|---:|---:|---:|---:|---|
| CLI Notes | 3 | 42,840 | 3,520 | 39,202 | 118 | 8.46 | Exact |
| Relay Notes | 8 | 112,994 | 37,044 | 74,259 | 1,691 | 63.02 | Exact, 4/4 |
| CLI Guide | 2 | 28,310 | 3,292 | 24,913 | 105 | 5.88 | Exact |
| Relay Guide | 9 | 130,018 | 52,792 | 72,488 | 4,738 | 124.32 | Exact, 14/14 |
| CLI combined | 5 | 71,150 | 6,812 | 64,115 | 223 | 14.34 | Both exact |
| Relay 5AR combined | 18 | 317,683 | 58,968 | 252,485 | 6,230 | 188.36 | Both exact, 17/17 |
| Relay 5AS combined | 17 | 243,012 | 89,836 | 146,747 | 6,429 | 187.34 | Both exact, 18/18 |

Relay used 23.5% fewer total tokens than 5AR and took 1.02 seconds less. Starting a fresh context can reduce cache reuse. Fresh input rose 52.3% while cached input fell by 105,738 tokens. Total usage alone cannot establish cost savings. Relay still used 3.42 times the CLI tokens and took 13.06 times as long. No consistent speedup can be inferred.

The final files matched the intended bytes, including one trailing newline. Reopening both saved goals from their respective workspaces restored the approved plan, completed state and worker checkpoint. Relay's linked session totals matched the independently summed request records. All 510 tests passed in each of Original, Concise and Progressive modes.
