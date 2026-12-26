# Evidence references and focused recovery

Relay enables 5AX and 5AY together. To compare behavior, use `RELAY_EVIDENCE=base npm start` for the previous path, `ax` for capture and references, `ay` for reporting and recovery, or `both` for the default. This switch is separate from the [5AV and 5AW settings](performance.md). No new commands or approvals are needed.

## How evidence travels

1. **5AX.1** Each authenticated observation gets a unique ID. Relay keeps it with the check's saved run and fingerprints. Workers use short names within the current turn. Pasting an old ID or copying a tool object cannot produce another authenticated result.
2. **5AX.2** Relay automatically numbers completed commands and tool calls in completion order, including filtered positions. It retains up to 32 eligible results per turn. An unavailable position stays unavailable. Workers can use `@E2` or cite a unique exact command with `@method`. Existing quotes still work.
3. **5AX.3** For a measured command, Relay distinguishes empty output and exit status. A silent exit of zero alone proves only that the process exited successfully. Short results cannot remove a required check through a category exclusion.
4. **5AX.4** A worker can request a comparison such as `@F1` for an attached text file. Relay verifies the saved source and reads its current workspace counterpart. The combined observation must fit the 1,600-character limit. The worker cannot choose a path in private storage. A comparison cannot replace an interaction, visual judgment or higher-depth control.
5. **5AX.5** Relay checks the actual tool event, method and output. It rejects ambiguous, failed, incomplete, altered or superseded references. The existing contract, file watches, environment, revision and saved-record checks still govern reuse.
6. **5AX.6** Primary and alternative observations can reference commands and tools. One observation cannot count as two independent methods. Text comparisons are primary observations only.

## Reporting and recovery

1. **5AY.1** Eligible autonomous workers can group findings under one artifact and source. An exact command works without 5AX. With both enabled a short event reference can replace the command and transcript.
2. **5AY.2** Relay expands each explicit claim with its check version and method. Separate findings, edge cases, measurements and workflow details still need independent support. Failures and limitations keep the full format.
3. **5AY.3** Current accepted checks can be omitted from subsequent reports. An identical restatement without new evidence preserves the qualified result. Contradictions and changes still require review.
4. **5AY.4** Missing results, failed commands, unresolved references, unavailable reviewers and responses Relay cannot validate have separate explanations. None counts as a pass.
5. **5AY.5** Recovery uses the unresolved checks, their individual gaps and the existing retry budget. Workers can use the same compact format in recovery. A changed or disputed requirement retains the more detailed guidance.
6. **5AY.6** Repeated evidence remains subject to prior review and retry limits. Empty checkpoints after a spent retry and repeated blocked reviews with no actionable checks go back through the normal completion gate. An outstanding question, change or independent task still needs attention.

## Live comparison

The [task results](evidence-results.csv) and [per-turn records](evidence-turns.csv) use the [six prompts, fixtures and external checks from the preceding benchmark](performance.md#live-comparison). The baseline ran commit `3c286de`. All 30 fresh runs used Codex CLI 0.180.0, Astra medium, workspace write access and no tool approval prompts. Relay used progressive guidance, both earlier optimization sets, read-only planning and Luna low for independent review. The harness approved a ready plan once. It gave no clarifications or corrections.

Tokens include cached input, fresh input and output summed over unique model usage records. Time sums individual launch-to-decision durations. Trials overlapped. There was one sample per task and setting. Early stops reduce totals, so differences in totals alone cannot establish efficiency. A correct deliverable means the external check passed. A finish means Relay cleared all mandatory checks without a manual restart, or the CLI ended normally. The CLI has no equivalent Relay approval gate.

| Setting | Model requests | Total tokens | Cached input | Summed seconds | Correct outputs | Finished |
|---|---:|---:|---:|---:|---:|---:|
| Codex CLI | 18 | 257,963 | 235,294 | 83.82 | 6/6 | 6/6 |
| Previous Relay | 48 | 993,574 | 739,603 | 806.89 | 3/6 | 1/6 |
| 5AX only | 98 | 2,334,931 | 1,864,114 | 1,386.60 | 6/6 | 1/6 |
| 5AY only | 81 | 1,737,684 | 1,365,291 | 1,092.72 | 6/6 | 1/6 |
| Both | 67 | 1,508,646 | 1,197,460 | 944.01 | 4/6 | 1/6 |

The guide and data tasks were the only two that reached execution across all settings. For those two, previous Relay used 509,173 tokens and 338.16 seconds. Both together used 553,542 tokens and 367.40 seconds. That is 8.7% more tokens and 8.6% more time, with two correct outputs and one autonomous finish in each setting. This sample gives no evidence of a consistent efficiency gain.

The combined run spent 410,110 tokens planning, 986,820 working and 111,716 inspecting. Of the worker tokens, 900,546 were cached input. The earlier baseline only reached execution three times. Its bug fix, API and writing runs stopped before approval. The AX-only greeting task alone used 916,948 tokens and 443.75 seconds over repeated reviews.

| Combined run | External result | Relay decision |
|---|---|---|
| Guide | Correct | Completed with all 17 checks passed |
| Bug fix | Correct | All 2 checks passed. Source review still flagged line locations only |
| Greeting CLI | Missing | Planning stopped with invalid requirement history |
| Sort data | Correct | Method review unavailable for 9 checks |
| API | Correct | All 9 checks passed. Source review still flagged line locations only |
| Eclipse | Missing | Applicability question before approval |

The external checks cover the six requested outcomes. They do not prove general quality equivalence. The live trials started before final diagnostic refinements and the empty or blocked recovery guards. The table retains those original attempts. The final guards were verified locally, so the table does not measure their effect. All four settings passed 530 automated tests and 10 local benchmark cases each. The local benchmark accepted five correct examples and rejected their five faulty counterparts across file, JSON, CSV, command and API checks.
