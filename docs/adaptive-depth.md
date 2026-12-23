# Adaptive planning depth and delegation

December 24, 2026 · [Per-run measurements](adaptive-depth.csv)

One fresh run per version per prompt. Baseline is commit 554ab9a. The updated development build adds variable planning depth and a delegation threshold. Both retained approval. All ten goals reported completion. Scores count independent checks passed, including results the agents could not test in their workspace.

| Task | Old seconds | New seconds | Change | Old tokens | New tokens | Change | Old checks | New checks |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Shipping fix | 37.9 | 16.1 | -57.5% | 102,420 | 42,310 | -58.7% | 9/9 | 9/9 |
| Two modules | 76.5 | 54.5 | -28.8% | 130,290 | 100,108 | -23.2% | 23/23 | 23/23 |
| To-do app | 160.4 | 159.5 | -0.6% | 219,688 | 305,299 | +39.0% | 25/27 | 24/27 |
| Requested Pair | 84.9 | 59.8 | -29.6% | 169,981 | 107,923 | -36.5% | 23/23 | 23/23 |
| Requested Parallel | 97.7 | 63.4 | -35.1% | 261,190 | 207,348 | -20.6% | 23/23 | 23/23 |

## Interpretation

- Both versions chose Solo for all three automatic prompts. The small fix used a local approval plan. The modules and app used short plans. The three automatic runs totaled 274.8 vs 230.1 seconds and 452,398 vs 447,717 tokens. These are sums of individual runs and exclude the two explicitly requested strategies.
- On the app, planning fell from 34.2 to 12.5 seconds and from 31,277 to 14,576 tokens. Execution went from 8 to 14 model requests, consuming 188,411 vs 290,723 tokens. Both apps passed all 22 main checks. Both lost draft edits when toggling or deleting a different task. Only the updated app kept a warning visible after saving recovered.
- The two requested strategies repeated the modules task with an explicit instruction, so the automatic savings threshold was bypassed. The updated parallel run included 27.3 seconds of overlap. It still took longer than the updated one-builder run and used 92% more tokens. These tasks did not exercise an automatic switch to a builder or Full planning. The savings gate and Full path have automated tests.
- The results support keeping lightweight planning for tightly bounded edits. The sample is too small to predict general savings or validate the numerical thresholds.

## Method

The [earlier prompts and scoring](adaptive-benchmark.md) were reused. Both versions ran with workspace permissions, GPT-6.3-Astra and GPT-6-Luna at medium reasoning in fresh folders. The input driver supplied approval for the fixed local test tasks. Runs overlapped and varied in load. Timing covers first recorded task start through final recorded completion including handoffs and tools. App planning and work timers also include local startup and cleanup, so they can sum to slightly more than the recorded version comparison. Total tokens include reused input once, and matched /tokens for every run. Billing was not measured.

The generated files were left untouched. Node 24 ran the shipping and module checks. Offline Chrome ran the 22 app checks and five extra storage and editing checks outside the workers. Scores do not cover visual taste or full accessibility.
