# Selective working context (5BB)

Relay keeps the approved plan, original sources, saved discussion, checkpoints and native Codex sessions. The working context is the portion of that material a worker receives on a particular turn.

- **5BB.1 and 5BB.2** Eligible autonomous Codex goals run in a linked worker. Planning can include tool use, an existing file, attachments, earlier steps or revisions. The worker starts with the current assignment, approved scope, recorded corrections, reference inputs, current checks and work summary. It uses the selected sandbox. The parent stays available for planning, user decisions and subsequent conversation. Planning replies for new focused runs are also stored with the saved goal. Old saves retain their existing discussion and plan.
- **5BB.3 and 5BB.4** Relay rebuilds the assignment and checks every turn. It can replace an unchanged guidance line of 160 characters or more with a reference to the same worker's earlier copy. Matching is exact, including whitespace. The current assignment, plan, user messages and images stay outside this dictionary. Changes appear in full. References never count as evidence. The dictionary lives only in memory and advances after successful processing. A restart, new worker, failed turn, pending correction, detected compaction or low context resets reuse.
- **5BB.5** Workers can request the complete guidance, unabridged approved document and earlier discussion using a standalone commentary message. Relay supplies the material in the active turn. Long responses offer numbered continuation requests after at most 32,000 UTF-16 code units. Raw tool logs, hidden instructions and unrelated sessions are outside this channel. Earlier decisions cannot override the current plan. A rejected request invalidates reuse. The provider's context window still limits how much a model can read at once.
- **5BB.6** With `RELAY_METRICS=1`, `worker.context` records original and transmitted text length, characters on exact repeated lines and characters replaced by references. This covers the generated handoff before separate runtime activity and tool messages. `worker.recall` measures requested context. Worker and connected planner usage events report fresh and cached input, output and milliseconds since turn start or the previous usage update. These intervals include tool and transport time. They are an approximation of request latency. The metrics contain counts only.

The default is `RELAY_CONTEXT=both`. Use `base` for the previous behavior, `focus` for linked work alone or `delta` for guidance reuse on the pre-existing thread selection. For example, run `RELAY_CONTEXT=base npm start`. These switches leave approval and acceptance rules intact. Pair, Adaptive, guard-protected work, other backends and non-progressive guidance keep their existing execution paths.

## 5BB.7 · Memory and quality checks

Run `node scripts/benchmark-working-context.mjs` to reconstruct eight handoffs, including a verification change and a reset, and retrieve a saved 160-message discussion in five pages. The local test recovered all 141,538 history characters exactly. Generated handoff text fell from 45,850 to 29,649 characters (35.3%). This measures transport only. A model can still overlook earlier material or fail to request it.

Run `node scripts/benchmark-local.mjs` for paired correct and defective examples. All four settings accepted five correct examples and rejected five faulty ones each. These checks exercise the verification engine independently of model behavior.

## Live comparison

The [six prompts and independent checks](performance.md#live-comparison) cover a one-line file, an existing code defect, a command-line script, data sorting, an HTTP handler and beginner writing. Each configuration ran once per task in a separate directory. The baseline was commit `0132ccb`. Codex CLI 0.180.0 and Relay used gpt-6.3-astra at medium effort and workspace write access. Relay used gpt-6-luna at low effort for read-only inspection. The runner approved ready plans once and supplied no further intervention. Runs overlapped, with up to six control jobs and nine experimental jobs. Timing includes startup, planning, tool calls and verification. The sum of task times is different from elapsed batch time.

[Task results](context-bb-results.csv) count all attempts, including pre-approval stops. [Turn records](context-bb-turns.csv) separate planning, work and inspection by model and sandbox. [Timing and reuse](context-bb-timing.csv) uses the interval between consecutive distinct usage records within each turn, starting at task start. Totals include cached input. Cached tokens can also be repeated context, so these measures must not be added together. Blank handoff fields mean unavailable. Quality counts independent output checks. Finished counts the CLI returning normally or Relay passing its own completion checks.

## Like-for-like work

Three tasks reached implementation under all settings. These were the guide, greeting script and data sort. All 15 outputs passed independent checks.

| Setting | Requests | Total tokens | Uncached input | Cached input | Seconds | Finished |
|---|---:|---:|---:|---:|---:|---:|
| Codex CLI | 7 | 99,368 | 10,062 | 88,887 | 34.33 | 3/3 |
| Previous Relay | 37 | 783,496 | 146,539 | 618,037 | 494.46 | 2/3 |
| Focus | 39 | 729,919 | 152,273 | 559,527 | 491.05 | 1/3 |
| Delta | 29 | 536,959 | 136,244 | 385,784 | 403.25 | 2/3 |
| Both | 36 | 647,162 | 186,892 | 440,972 | 507.62 | 2/3 |

Combined 5BB reduced worker tokens from 594,068 to 420,848. Planning grew from 127,174 to 167,479 tokens and inspection moved from 62,254 to 58,835. Total tokens fell 17.4%, uncached input rose 27.5% and time rose 2.7%. Starting a separate worker can lose cached prefix reuse. Total tokens alone cannot establish a monetary saving. Delta alone had the lowest total and time among Relay settings on these three tasks. Request counts and plans varied, so this single sample cannot establish a consistent ranking.

No live worker requested the archive in this sample. The local retrieval tests include a simulated Codex server, successful and rejected delivery, multi-page recall and a saved revised goal. Live trials began during development. Persistence of planning replies, paged recall, delivery failure handling and diagnostics were finalized during the batch. No trials were dropped or replaced.

## All six tasks

| Setting | Requests | Total tokens | Uncached input | Cached input | Seconds | Median interval | Correct | Finished |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Codex CLI | 17 | 244,337 | 21,585 | 221,344 | 89.02 | 3.61 s | 6/6 | 6/6 |
| Previous Relay | 61 | 1,187,823 | 284,087 | 870,784 | 873.32 | 4.92 s | 4/6 | 3/6 |
| Focus | 85 | 1,533,046 | 342,755 | 1,150,961 | 1,079.94 | 5.20 s | 5/6 | 1/6 |
| Delta | 63 | 1,300,611 | 312,446 | 954,501 | 905.93 | 5.86 s | 5/6 | 4/6 |
| Both | 88 | 1,544,587 | 383,792 | 1,120,176 | 1,127.72 | 5.11 s | 5/6 | 2/6 |

Across 11 combined handoffs, Relay found 107,939 repeated characters and referenced 40,181. Including label overhead, it sent 244,551 of 282,086 characters, a 13.3% reduction. The uncached input and number of requests increased across the entire experiment. Smaller handoffs alone did not reduce overall time.

The baseline stopped before approval on the function and API tasks. Combined 5BB reached both, spending 820,899 tokens on them, but stopped before approval on the writing task over a disputed edge-case label. Its three correct outputs that remained paused were the function (source line tracking), greeting script (linking proof to a check) and API (a command combined too many operations for the evidence check). The independent HTTP check ran outside the model sandbox. It cannot retroactively establish what the worker observed inside it.

For an efficiency-first comparison, try `RELAY_CONTEXT=delta npm start`. Repeat before drawing a general speed conclusion. The highest-value follow-up is to reduce repeated verification of correct work while preserving evidence requirements.
