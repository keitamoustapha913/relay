# Adaptive execution benchmark

December 24, 2026 · [Individual results](adaptive-repeat.csv)

The updated version was faster and used fewer tokens in all six paired rounds of this to-do task. It saved 25 seconds on average. The results only cover Adaptive choosing Solo. They don't establish a benefit for delegated work or for other tasks.

| Metric | Before a563f60 | After 81be740 |
|---|---:|---:|
| Average elapsed time | 162.55 s | 137.54 s |
| Median elapsed time | 160.50 s | 138.25 s |
| Average total tokens | 408,713 | 191,247 |
| Average tokens excluding reused input | 37,354 | 29,923 |
| Model requests across six runs | 102 | 56 |
| Runs with multiple browser permission errors | 5 | 1 |
| Goals Relay marked complete | 1 | 5 |
| Independent checks passed | 149/162 | 148/162 |

## Timing by round

| Round | Before (seconds) | After (seconds) | Time saved | Checks before | Checks after |
|---|---:|---:|---:|---:|---:|
| 1 | 159.00 | 141.66 | 10.9% | 25 | 25 |
| 2 | 142.66 | 132.55 | 7.1% | 25 | 25 |
| 3 | 174.31 | 124.86 | 28.4% | 25 | 25 |
| 4 | 150.31 | 144.61 | 3.8% | 25 | 25 |
| 5 | 161.99 | 134.84 | 16.8% | 24 | 24 |
| 6 | 187.00 | 146.71 | 21.5% | 25 | 24 |

## Method and limitations

Both versions ran with workspace permissions, Astra medium as manager and Luna medium available as builder. All chose Solo. Each started in a fresh directory, one run at a time, with the older version first on odd rounds. Elapsed time includes Relay startup, planning, scripted approval, execution and exit. It excludes the separate offline Chrome tests. Each app faced the same 27 checks. Model span runs from the first task start to the last task completion in the Codex records. Unique response IDs gave the request counts. Token totals matched Relay. The 53.2% reduction includes reused input. Removing reused input yields a 19.9% reduction. Neither figure measures billing.

The original round 2 baseline attempt exited at a permission prompt before creating a file (12.8 seconds and 13,672 tokens). It is excluded from the six matched runs. The benchmark then answered Keep whenever a permission question appeared, retried that baseline in a fresh folder and left permissions unchanged. Round 3 includes a second planning turn for that reason.

Both versions faced browser startup restrictions. The denial count measures separate tool outputs containing a Chromium socket or sandbox host “Operation not permitted” error. It misses other failed tests and cannot establish why each request was made. Relay sometimes accepted simulated checks and reported remaining limitations. Other runs stopped over incomplete browser verification. Completion status alone is not evidence that an app worked. Only round 2 had both goals marked complete.

All 12 apps failed the two draft-preservation checks when another task was toggled or deleted. The baseline also missed the save-edit check once. The update missed the damaged-storage recovery and warning check twice. Scores measure the automated checks, not visual design.

## Prompt

Build a polished, responsive to-do app in a single standalone index.html with inline CSS and JavaScript. It must work offline with no dependencies. Start empty. Allow adding tasks with Enter or a button, reject blank tasks, edit, complete, reopen and delete individual tasks, filter by All, Active and Completed, show the remaining count, clear completed tasks and keep tasks after reload using localStorage. Include an empty state, accessible labels, keyboard controls and a layout that handles long text on phones. Treat task text as plain text. Verify your work. Only create index.html.
