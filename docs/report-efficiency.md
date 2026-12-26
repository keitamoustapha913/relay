# Evidence capture and shared reports · 5AQ and 5AR

## What changed

Relay can now associate one tool result with several distinct findings in an autonomous work turn. The worker explicitly names the checks it considers implemented and passed, describes each outcome and includes any required workflow and edge-case records. Relay supplies each check's version from the start of the turn and reconstructs the full records before existing evidence intake. Grouping by itself cannot establish a pass.

The worker can quote the result once or give an exact command with an empty receipt. Relay looks for one matching observation among the current worker's retained receipts, allowing a standard shell wrapper. It never runs the command again for this lookup. Failed, incomplete, ambiguous, missing or oversized results cannot supply an automatic receipt. The worker can still cite a distinctive excerpt through the normal evidence path. The reconstructed records go through the same independent verification, contradiction, freshness and completion checks.

The shorter format is available for autonomous turns eligible for [same-turn review](../src/goals/review-turn.ts) in Progressive and Concise settings. Original keeps the previous format. Full entries remain available in the same response for failures, limitations and separate methods. Higher-risk turns and recovery retain the existing format. No change to approval, permissions, model selection or planning.

## Benchmark method

[Totals](report-results.csv) and [turns](report-turns.csv) use the same four prompts as the [5AP comparison](context-efficiency.md). The previous autonomous measurements are historical. The new CLI and Relay trials used Codex 0.180.0, gpt-6.3-astra medium, empty workspaces, workspace-write with networking disabled for file tasks, and read-only planning. Relay used Progressive guidance, immediate plan approval when ready and read-only gpt-6-luna low inspection. Codex CLI received the same user tasks without Relay's reporting requirements.

Each request's usage is counted once, including cached input and inspector usage. Elapsed time spans the first and last session events, excluding launcher startup and shutdown. Individual turns omit time between stages. The file tasks were compared byte for byte including the final newline. The planning tasks check the strict threshold and optional diagram only. The lack of a target application prompted a clarification in the export plan.

Runs labeled goal- are development samples before shell wrapper handling and the missing-receipt fallback were finalized. Runs labeled final- use the final reporting path. Planning and CLI controls were unaffected by the reporting changes and ran once. Some runs overlapped. One sample per task, changing generated checks, cache reuse and model latency limit conclusions about typical speed and cost.

## File results

| Run | Requests | Total tokens | Generated tokens | Seconds | Result |
|---|---:|---:|---:|---:|---|
| CLI Notes | 3 | 42,868 | 119 | 8.23 | Exact |
| Relay Notes | 8 | 133,983 | 1,641 | 63.07 | Exact, 4/4 checks |
| CLI Guide | 2 | 28,332 | 107 | 7.70 | Exact |
| Relay Guide | 10 | 183,700 | 4,589 | 125.29 | Exact, 13/13 checks |
| CLI combined | 5 | 71,200 | 226 | 15.93 | Both exact |
| Relay 5AP combined | 15 | 281,066 | 6,605 | 180.86 | Both exact, 15/15 |
| Relay 5AR combined | 18 | 317,683 | 6,230 | 188.36 | Both exact, 17/17 |

The two new worker responses contained three groups covering 17 checks. Serializing the verification arrays as compact JSON gave 1,010 characters for Notes and 3,641 for Guide. Reconstructing the same findings with version 1 and all repeated fields gave 1,626 and 5,967 characters respectively. That is a 38.7% reduction for this section alone. Both workers quoted actual output once per group. The automatic lookup with an empty receipt was exercised by tests.

Worker output fell from 2,710 to 2,082 tokens. The final Guide worker response alone went from 1,729 tokens in 36.51 seconds to 1,170 in 24.80 seconds. Guide used one extra work request because the edit and file listing ran separately. Its 13 checks required two independent review batches (12 and 1). Notes had four checks and an independent review call in addition to discovery. These account for the three additional requests relative to 5AP.

Total usage increased 13.0% and elapsed time increased 4.1% over 5AP. The change in usage comprised 37,770 more cached input tokens, 778 fewer fresh input tokens and 375 fewer generated tokens. These totals do not establish a change in billing or a consistent slowdown. The largest remaining opportunity is reducing repeated input across work requests while keeping evidence and independent checks intact.

## Planning only

| Prompt | CLI tokens / seconds | Relay tokens / seconds | Interpretation |
|---|---:|---:|---|
| Export | 14,059 / 7.80 | 52,437 / 56.59 | Strictly above 10 MB |
| Eclipse | 14,007 / 5.40 | 32,323 / 35.51 | Diagram optional |

Both planning comparisons preserved the tested meaning. No deliverables were requested in these two trials. The reporting changes apply after planning.
