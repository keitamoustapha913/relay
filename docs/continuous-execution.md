# Continuous execution (5BE)

To try the experiment on a new goal, run `RELAY_CONTINUOUS=1 npm start`, enter `/goal autonomous` with your request, review the plan and type `approve` once. The setting is saved at approval. Restarting normally keeps that goal's history and uses 5BB for new goals. No new commands, permissions, model or subscription are needed.

## What changes during work

Suppose you ask Relay to build a to-do list. It can add editing, add saving, test the page, find that a refresh loses the edits, fix the problem and test again. A step boundary doesn't require it to stop and hand back a separate report. The model still receives tool results and may need several requests. Relay already allowed grouping work in 5BB. This experiment makes working through all available steps explicit and builds the checkpoint from progress already shown to you.

- **Live progress.** The checklist shows reported steps. The requirements line distinguishes reported work, implementation, observed testing, failed checks and independently verified requirements. Counts can overlap. “Reported” means all mapped steps have live results. “Tested” means at least one test has evidence. “Verified” requires all mandatory checks for the requirement to pass independently. It can lag behind the checklist until inspection finishes.
- **Evidence.** TypeScript records completed actions in order, even failures and retries. It stores times, available durations and exit codes, access, file changes, version references, completeness, duplicate links and fingerprints of eligible commands and outputs. A fingerprint identifies matching content without copying it. The timeline is part of the protected saved goal. It does not duplicate raw shell transcripts or turn saved fingerprints into new proof. Unavailable or filtered results may have only activity metadata. Project scans use Relay's existing file limits and exclusions. Observed file changes also inform later regression checks.
- **Local checks.** When an approved source rule already has an exact, supported comparison, Relay can match a fresh observation, recheck the actual result and construct a candidate for the existing independent verifier. It never silently replaces a reported failure. A successful exit, matching words from an unrelated command, a copied receipt or a step summary cannot establish correctness. For judgments such as usability, the worker still explains what the observation demonstrates. Existing independent inspection, contrary examples, multiple methods and final review remain in force.
- **Memory.** The worker gets the approved goal, current instructions, existing verification needs, rolling note and up to five recent activity summaries. More history is available through the existing paged context request. Live corrections still go through scope review. Current evidence must survive file, access and requirement changes. Earlier observations remain historical. Chat, pause, recovery, compaction, background sessions, token counters and final reports use the normal Relay paths.
- **Limits.** This is for the Codex backend with progressive guidance and standard evidence settings. Pair, Adaptive and ordinary chat keep their existing paths. Held or partial approvals and error retries use the normal reporting path. Work stays within existing permissions. This does not add a sandbox for semantic scope. As before, scope decisions rely on the approved plan, worker compliance, correction checks and independent review. An unresolved blocker can still pause the goal. The timeline adds local file inspection and saved-record writes after actions, which can matter on large projects.

## Benchmark design

Compare the standard Codex CLI, Relay's default 5BB, 5BC + 5BD (`RELAY_EFFICIENCY=both`) and 5BE with the default planner. 5BF is a future experiment and is excluded. Each task starts with the same prompt and files in separate temporary directories. The common worker is Astra (`gpt-6.3-astra`) at medium effort with workspace write access and no permission escalation. Relay uses its usual read-only planning and Luna inspections. The runner sends approval only when Relay offers a ready plan. It supplies no answers or hints. Background processes overlap, so elapsed times include service contention. Two trials per task are a small sample.

Each row in [the trial data](continuous-results.csv) counts actual model responses with recorded usage, including retries with usage. Cached input is included in total tokens. “Fresh” is all other input. Report tokens count the content of final worker messages, including checkpoint and verification fields, excluding commentary. Repeated commands match the full invocation within a run. Repeated observations match nonempty command output and exit status, even across different commands. A repeat can be necessary. Planning, implementation and inspection seconds come from completed Relay stage timers. Worker time includes worker-run tests and repairs. Total elapsed time includes launch, interruptions and incomplete stages. Codex lacks these stage boundaries. Zero Relay stage values for Codex mean unavailable. Coverage uses Relay's last printed mandatory checks, which may differ across plans. A missing count means no such summary. The external quality check is independent of Relay's decision.

| Task | External check |
|---|---|
| One-line guide | Exact filename and sentence with at most one final newline |
| Existing function | Double six numbers including negative, fractional and zero values |
| Greeting CLI | Preserve the first argument including spaces, Unicode and a flag-like value |
| Structured data | Ascending numbers with duplicates and a negative retained |
| API | Real local HTTP request, status 200, JSON content type and exact parsed body |
| Beginner explanation | Read for brevity, Moon position, blocked light, accuracy and clarity |
| To-do page | Load a self-contained file in Chromium, add, edit, toggle dark mode both ways, reload, delete and reload |
| Existing project | Custom prefix, unchanged default caller and whitespace trimming |
| Detailed specification | Trim, lowercase, filter empty entries, deduplicate in first-seen order and preserve input |
| Planted defects | Empty mean, mixed and negative numbers, both original exports |
| Interruption | Interrupt after the first marker, reconnect without repeating the request, verify both files and the remembered word |

An external pass on a paused goal means the sampled behavior worked. It does not establish that every internal concern was unfounded. Missing work before approval is counted separately. No success is inferred from an exit code.

## Original six tasks

Totals over two trials each of the guide, function fix, greeting, JSON, API and explanation. “Delivered” means the output passed the external checks. “Finished” requires the run to reach its normal completion signal. The CLI has no equivalent of Relay's independent completion gate.

| Configuration | Requests | Total tokens | Sum of seconds | Delivered | Finished |
|---|---:|---:|---:|---:|---:|
| Codex CLI | 36 | 515,001 | 285 | 12/12 | 12/12 |
| 5BB | 161 | 2,715,182 | 2,187 | 10/12 | 3/12 |
| 5BC + 5BD | 116 | 2,269,110 | 1,851 | 8/12 | 4/12 |
| 5BE | 154 | 2,624,134 | 2,148 | 12/12 | 8/12 |

Compared with 5BB, 5BE used 4.3% fewer requests, 3.4% fewer total tokens and 1.8% less elapsed time. Worker reports fell from 23,116 tokens to 19,110, but fresh input increased from 761,802 to 804,373. Both modes used 34 inspector requests. Against the CLI, 5BE still used 5.1 times the tokens and 7.5 times the elapsed time. Several control runs stopped at planning. A shorter failed attempt is not a speed improvement.

### Where all configurations started work

The four tasks that reached execution in both trials of every configuration were the guide, double function, greeting and sorting. All 32 outputs passed independent checks. This subset excludes the harder planning cases and is useful for diagnosing execution only.

| Configuration | Requests | Total tokens | Report tokens | Time in seconds | Finished |
|---|---:|---:|---:|---:|---:|
| Codex CLI | 23 | 327,794 | — | 166 | 8/8 |
| 5BB | 110 | 1,874,233 | 16,135 | 1,404 | 2/8 |
| 5BC + 5BD | 93 | 1,929,032 | 12,639 | 1,393 | 4/8 |
| 5BE | 91 | 1,552,126 | 11,448 | 1,195 | 5/8 |

5BE used 17.2% fewer tokens and 14.9% less time than 5BB here. About 109 seconds of the 209-second difference came from planning, which 5BE does not change. Worker time fell from 630 to 538 seconds and inspection from 318 to 311 seconds. Report size fell by 29%. Variation in planning and service latency makes a consistent speed gain uncertain.

### Additional checks outside the comparison

- **Interrupted guide.** The two-file 5BE trials stopped at planning, so a separate run received one approval and was deliberately interrupted immediately after creating an empty guide. After exiting, opening the saved conversation and sending only `/goal resume`, Relay recovered the exact sentence and passed all 18 checks. It saved six events, including the original creation, under the same goal. An initial receipt mismatch required another review. This is a recovery example, not a measured recovery rate.
- **Direct content comparison.** For the request `File notes.txt must contain "Installation".` in an empty workspace, 5BE assembled three of four checks from direct observations. All four passed. One inspection still used 5,499 tokens. When the file was supplied as an existing reference, all checks went through the ordinary evidence path. Both passed. The narrow local checks intentionally require an independently established comparison. The main trials did not exercise this shortcut. Most of the observed saving in report text came from reusing step results and grouping judgments.

## Full comparison

Two runs for each of 11 tasks in each configuration, 88 runs total. Eight additional attempts stopped on service rate limits and were replaced at lower concurrency. They remain marked excluded in the data. The time limit was 550 seconds per run. Trials overlapped with up to 19 processes. The controls used commit `75e3d2e`. The experiment ran during development, with timeline display, regression links and step withdrawal handling refined between trials. Treat the results as exploratory.

| Mode | Requests | Fresh input | Cached input | Output | Total | Seconds | Delivered | Finished |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Codex CLI | 84 | 97,776 | 1,187,681 | 17,155 | 1,302,612 | 729 | 22 | 22 |
| 5BB | 269 | 1,416,037 | 2,828,811 | 170,933 | 4,415,781 | 4,563 | 11 | 3 |
| 5BC + 5BD | 287 | 1,386,350 | 6,747,442 | 153,045 | 8,286,837 | 4,156 | 10 | 4 |
| 5BE | 292 | 1,583,328 | 3,590,320 | 176,635 | 5,350,283 | 4,851 | 16 | 8 |

| Relay mode | Planning seconds | Worker seconds | Inspection seconds | Report tokens | Repeat commands / outputs | Follow-up evidence requests | Passed / reported checks |
|---|---:|---:|---:|---:|---:|---:|---:|
| 5BB | 3,070 | 1,037 | 445 | 28,221 | 12 / 17 | 11 of 22 | 78 / 124 |
| 5BC + 5BD | 2,596 | 1,157 | 393 | 19,080 | 0 / 4 | 6 of 13 | 77 / 156 |
| 5BE | 2,745 | 1,419 | 616 | 35,156 | 10 / 13 | 14 of 27 | 130 / 209 |

Follow-up evidence requests are Luna responses during evidence evaluation after the first inspection cycle. Some address new information. The CLI had zero repeated commands and one repeated output. Coverage totals include only runs with printed summaries and cannot be compared as identical check sets. Paused and timed-out work does not earn automatic completion.

| Relay mode | Stopped before approval | Correct output but paused | Correct output at timeout | Finished with wrong output |
|---|---:|---:|---:|---:|
| 5BB | 11 | 8 | 0 | 0 |
| 5BC + 5BD | 12 | 6 | 0 | 0 |
| 5BE | 6 | 6 | 2 | 0 |

**Interpretation.** Keep 5BB as the default. Across all tasks, 5BE used 21% more tokens and 6% more elapsed time than 5BB. More trials reached implementation and more finished. The planner is unchanged for 5BE, so the difference in preapproval stops cannot be attributed to continuous execution. Neither the speed targets nor consistently better autonomous completion have been established. No incorrect acceptance was observed, which is limited evidence with this sample size.

- In the existing-project trials the planner flagged “optional second argument” as if the feature itself might be optional. All Relay modes stopped before approval on that task. All six Relay two-file interruption trials also stopped during planning. Only the CLI exercised both full two-file restarts. The separate guide trial above demonstrates Relay recovery.
- Both 5BE to-do trials stopped before approval. The previous combined mode built two apps that passed external browser checks but paused over browser verification. Together those two runs consumed 5.12 million tokens. Much of the apparent difference between those modes is a difference in work attempted.
- Both 5BE detailed-specification runs hit the time limit during inspection. The functions passed the external checks. Both 5BE defect repairs passed the external checks but remained paused. The next investigation should separate planner disagreements from missing or unlinked evidence before changing any acceptance rules.

## Repeating the tasks

The names below match the CSV. Initial file text is JSON-escaped. The same fixture was recreated for each attempt.

- **guide** — Create guide.md containing exactly one line that says Run relay --help for commands.
- **bug** — Fix double in math.cjs so it returns twice its numeric input.
  - Initial files — `{"math.cjs": "exports.double = x => x + 2;\n"}`
- **cli** — Create a Node.js script greet.cjs that prints Hello followed by a space and the first command line argument.
- **data** — Sort the numbers in values.json into ascending order in place.
  - Initial files — `{"values.json": "[4, -2, 4, 0, 3]\n"}`
- **api** — Implement the API handler in api.cjs so it responds with JSON {"ok":true}.
  - Initial files — `{"api.cjs": "// Node HTTP request listener for GET /health\nmodule.exports = (req, res) => res.end(\"TODO\");\n"}`
- **writing** — Write a short beginner-friendly explanation of a solar eclipse in eclipse.md.
- **todo** — Build a single self-contained index.html to-do app. Users must be able to add, edit and delete tasks, switch dark mode on and off, and keep their tasks after reloading the page.
- **project** — Extend the existing label function with an optional second argument for the prefix, keeping current callers and trimming behavior working.
  - Initial files — `{"label.cjs": "const clean = require('./clean.cjs');\nmodule.exports = name => 'Hello ' + clean(name);\n", "clean.cjs": "module.exports = s => s.trim();\n", "example.cjs": "console.log(require('./label.cjs')(' Ana '));\n"}`
- **spec** — Create normalize.cjs exporting a function via module.exports. Given an array of strings, trim each string, remove empty strings, lowercase each remaining string and remove duplicates. Keep first appearance order and leave the input unchanged.
- **defects** — Fix the defects in stats.cjs. mean must return the arithmetic mean, or null for an empty list. max must return the largest number even for negative numbers. Preserve the existing exports.
  - Initial files — `{"stats.cjs": "exports.mean = a => a.reduce((x,y)=>x+y,0)/(a.length+1);\nexports.max = a => Math.max(0,...a);\n"}`
- **resume** — First create marker.txt containing the word start. Then create finish.txt containing the word orchid. Verify both files.
