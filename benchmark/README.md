# Relay Benchmark 1.0 development trials

[Acceptance targets](../docs/RELAY_FINAL_TARGET_v1.0.md) specify 50 tasks, a hidden subset, three trials each, a separate defect suite and endurance tests. This development set has 50 tasks covering ten categories. It cannot certify the release.

Run from the Relay checkout with Node 24, dependencies installed, Python 3 for independent JSON comparisons and a signed-in Codex CLI. The first command makes paid or quota-consuming requests. It prints a private temporary directory. Substitute that path in the second command.

```sh
node benchmark/run.ts guide sort
node benchmark/report.ts /tmp/relay-v1-EXAMPLE
```

| Category | Task IDs |
| --- | --- |
| Simple operations | guide, rename, append, copy, replace |
| Data processing | sort, group, dedup, rename-field, csv |
| Programming | chunks, runs, rotate, intersection, initials |
| Debugging | median, fallback, leap, clamp, suffix |
| Existing projects | prefix, join, scale, limit, discount |
| Backend | lookup, counter, search, sum, routing |
| Frontend | tasks, catalog, budget, quiz, planner |
| Research and writing | incident, migration, comparison, release-notes, audit |
| Complex specifications | exports, release, membership, inventory, quota |
| Long-running goals | balance, peaks, crossings, rolling, streak |

For program trials, use Linux with Bubblewrap and unprivileged user namespaces available. The evaluator runs each generated module in its own sandbox with no external network, no inherited credentials or writable host directories, and a 3.5 second limit. The benchmark fails if the sandbox is unavailable. The regular unit suite skips sandbox-dependent tests on unsupported hosts.

The runner accepts only fixed fixtures. It creates a fresh directory per attempt and sends a single approval to Relay when a plan is ready. It never answers clarification questions. Each pair runs concurrently. The elapsed time includes service delays and excludes the measured approval wait. Short tasks time out after 550 seconds. The five stream tasks allow 40 minutes each.

Stream tasks use a producer outside the model workspaces. It releases one signed reading every minute from minute 5 through minute 34. Both systems receive identical values for all three trials. The observer checks each output prefix 55 seconds after each release and checks the final files separately. The simulated-clock tests exercise the observer only. These tasks do not replace the required 12-hour and 24-hour endurance runs. All 50 development definitions are public, so reserve independently chosen hidden tasks for final evaluation.

The report needs the original workspaces and local Codex session logs. It checks recorded model settings, counts native response records, includes read-only Luna inspections in Relay's totals and separates cached input from new input. The planning and inspection timers measure entire stages. Inspection includes genuine testing and cannot be equated to verification administration. Milestones cover section 7 only. A failed or paused run remains in the denominator even if it produced a correct file.

The file and data evaluator checks workspace contents without executing generated code. JSON is compared using Python with exact decimal values and duplicate-key rejection. Files outside the expected set fail this controlled benchmark. Each task includes one deliberately faulty example tested against the evaluator. These examples test the scorer. They do not measure Relay's own ability to reject defects.

Keep the temporary logs private. They may contain model output and local paths. Never publish session files or test workspaces as benchmark results.

## Blind review

For frontend and writing runs, after all attempts finish, run `node benchmark/review.ts /tmp/relay-v1-EXAMPLE` once before reporting. Keep the private map and logs outside the review. The randomized files under `blind/` contain the submitted work, prompt, source material and criteria. Never execute submitted HTML on a host with credentials. Exercise it in an isolated offline browser with narrow and wide layouts, including keyboard navigation and reloads.

Two independent reviewers must each assess the original submission without seeing the other review. Record their assessments in the file's `reviews` array. Use a distinct `reviewer` identifier, `criteria` as a boolean per listed criterion, `score` as an integer out of 100 and `evidence` describing observed behavior or passages. The development rubric requires each reviewer to pass all criteria and score at least 90. Use 40 points for correctness, 30 for clarity and usability, 20 for maintainability or source traceability and 10 for polish. Missing reviews prevent a score. The tool checks the submitted data and distinct identifiers. Independence and reviewer identity require separate confirmation.

## Initial pilot

The [sanitized report](pilot.json) contains three attempts per system on each of guide and sort. Both systems completed six of six correctly. Relay used 1,036,775 tokens in 61 requests over 948.45 seconds, compared with 244,769 tokens in 17 requests over 79.98 seconds. These are sums of individual durations. Relay spent 34.3% on planning, 38.1% in worker turns and 27.3% inspecting results. No efficiency milestone passed.

This pilot overlapped two pairs at once and two CLI logs recorded model-list refresh rate limits. The shell quoting fix landed during the pilot, before the third sorting attempt. The planning guidance change came after the planners had already started. This is diagnostic evidence only. Use new version-locked trials for comparisons. The small sample cannot establish overall completion or defect detection rates.

In the last sort trial a missing link between an inferred requirement and its justification triggered a complete second planning response (41.4 seconds). The planner now receives the same explicit link requirement in both short and full guidance. The impact needs a fresh comparison.

Separate existing-project checks yielded two successful default runs. The experimental reviewer had one preapproval stop and one implementation that concatenated a custom prefix directly with the name. The prompt did not explicitly specify spacing, but the original independent check expected a separator. Keep the experimental reviewer disabled by default.

## Version-locked retest

The [sanitized retest](retest.json) used the runtime at `ec8bcb5`, with three paired trials per task on guide and sort. Each pair ran concurrently, one pair at a time. This version included literal shell wrapper recognition, explicit choice guidance and shared method strings. Later location context and experimental linked planning were not part of this test.

| Measure | Codex CLI | Relay | Ratio |
| --- | ---: | ---: | ---: |
| Correct and finished | 6/6 | 6/6 | 1.00 |
| Requests | 18 | 56 | 3.11 |
| Total tokens | 259,238 | 894,410 | 3.45 |
| Fresh input | 21,535 | 336,108 | 15.61 |
| Summed seconds | 80.05 | 835.82 | 10.44 |

The worker accounted for 493,781 tokens, the planner 293,071 and the inspector 107,558. Planning took 32.0% of Relay time, worker turns 37.2% and inspection 30.5%. All 74 recorded checks passed, and the independent file evaluator accepted all outputs. An inspector initially questioned the identity of the input file in one sorting run and the worker repeated the check before completing.

The six-pair sample missed every efficiency milestone. Relative to the pilot, absolute Relay token usage fell 13.7% and elapsed time fell 11.9%. Concurrent load and test plans differed, so this is not a controlled estimate of individual changes. A separate offline replay reconstructed 79 cases from nine prior requests and reduced their combined prompt size from 137,506 to 124,300 characters. Character savings do not directly measure token savings.

The optional `RELAY_LINKED_PLAN=1` setting uses a shorter structural proposal for simple linked requirements. It leaves the full proposal available. Replay preserved 13 of 15 sampled full rows exactly in the short form (14,046 to 10,666 characters). Two needed higher verification depth. Keep it off by default until live comparisons establish reliability.

## Local defect challenge

Run `node benchmark/defects.ts` with Node 24, cat and curl. Fifty pairs cover plain files, JSON, CSV, command output and local HTTP endpoints. Each pair uses a controlled reviewed requirement, a correct implementation and a deliberately incorrect implementation. The harness executes real commands, then submits a pass claim even for the faulty version. Relay's evidence capture, requirement tracking, method review and completion checks determine the result. A hold or unknown verdict is not counted as defect detection.

Before correcting the short-output trace, 48 of 50 defects produced explicit failures, two were inconclusive and one correct file was blocked. After the fix, all 50 defects were explicitly rejected and all 50 controls cleared, without model requests. This measures the local verification path with prepared requirements. It cannot establish extraction quality, qualitative judgments, resistance to every fabricated report or full autonomous task success.

## Compact worker and linked planning comparison

The [six paired trials](table-results.json) used runtime `ea6dfb7` with `RELAY_WORKER_TABLE=1` and `RELAY_LINKED_PLAN=1`. Same tasks and schedule as the version-locked retest. See [assessment notes](assessment.md) for missing evidence and scoring.

| Measure | Codex CLI | Relay | Ratio |
| --- | ---: | ---: | ---: |
| Correct and finished | 6/6 | 5/6 | |
| Requests | 17 | 51 | 3.00 |
| Total tokens | 245,136 | 842,391 | 3.44 |
| Fresh input | 21,652 | 308,946 | 14.27 |
| Summed seconds | 75.36 | 811.37 | 10.77 |

Planning took 43.3% of Relay time and used 399,974 tokens. Workers used 345,165 tokens and inspection used 97,252. All five workers received the proof table. All three guide plans used the linked format. The final sorting trial stopped before approval because review flagged snapshot-specific output values as unsupported requirements. The work never reached implementation or inspection. That makes lower absolute worker cost misleading. No incorrect completion was observed, but both the completion rate and relative time worsened compared with the retest. Keep both options disabled by default. This comparison does not isolate either option. It predates the short file evidence fix and the additional guidance on choosing compatible verification methods.

## Recovery exercise

Run `node benchmark/recovery.ts` separately from timing comparisons. This starts a real paid goal in a fresh temporary directory, approves once, interrupts it after file creation, then reopens the paused session twice with ten manual compactions each. It checks the saved plan after every summary and checks the file contents, change timestamp and working directory at completion.

On runtime `24e94a0` the first exercise requested “violet lantern.” but the external test expected no final period. Relay saved the text without the period, retained its plan through all 20 compactions and paused on an unresolved punctuation mismatch. This ambiguous test did not pass. With the period removed from the request, Relay passed 15/15 checks after both restarts and 20 compactions. The independent file check confirmed the original write was preserved. These were orderly app restarts and repeated summaries while paused. They do not measure crash or machine reboot recovery, sustained work during compaction, or 12/24-hour endurance.

## Short confirmations with historical context

The [six paired trials](history-results.json) used runtime `839450f` with `RELAY_HISTORY_REVIEW=1`, both earlier experimental options off. The shorter positive response requires an explicit citation for every item. The complete historical context stays available. Concerns still require the full response, and command journal checks use the original format.

| Measure | Codex CLI | Relay | Ratio |
| --- | ---: | ---: | ---: |
| Correct and finished | 6/6 | 6/6 | 1.00 |
| Requests | 17 | 55 | 3.24 |
| Total tokens | 244,566 | 905,229 | 3.70 |
| Fresh input | 21,558 | 353,439 | 16.39 |
| Summed seconds | 74.82 | 809.13 | 10.81 |

The inspector returned 81 short confirmations across 10 evidence requests (22,982 response characters including wrappers, about 284 per review). The previous experiment returned 70 full reviews across eight requests (31,539 characters, about 451 per review). The samples differ in size, generated plans and settings. This does not isolate a causal speedup. All three sorting trials completed, but these tests did not challenge the inspector with incorrect evidence in a live model call.

Inspection took 24.7% of Relay time and used 108,745 tokens. Planning took 35.8% and used 281,614 tokens. Workers took 39.2% and used 514,870 tokens. Relative to the earlier six-success retest, absolute time fell 3.2% and tokens rose 1.2%. No efficiency milestone passed. Keep the experiment disabled by default.

## Sharing a worker observation across explicit findings

An initial experiment at `912a8d2` shared ordinary observations without requiring a distinct explanation per ID. The first file task reopened six checks and finished after a second worker turn. Sorting paused because the inspector lacked independent evidence of the original values. The version guard stopped the experiment after the first pair of tasks when the protocol changed. These two diagnostic attempts are excluded from the separate comparison below.

The [corrected six paired trials](shared-results.json) used runtime `699599b` with `RELAY_SHARED_OBSERVATION=1` alone. Every grouped check requires a separate finding. The verification engine still rejects duplicate findings. Measured challenges, workflows, formal rules and limitations retain their existing formats.

| Measure | Codex CLI | Relay | Ratio |
| --- | ---: | ---: | ---: |
| Correct and finished | 6/6 | 6/6 | 1.00 |
| Requests | 18 | 51 | 2.83 |
| Total tokens | 260,252 | 819,696 | 3.15 |
| Fresh input | 21,918 | 321,137 | 14.65 |
| Summed seconds | 79.67 | 766.91 | 9.63 |

Worker output fell from 12,133 tokens in the version-locked retest to 10,189 (16.0%). Workers used 440,899 total tokens, planning 278,881 and inspection 99,916. Total Relay tokens fell 8.4% and summed time fell 8.2%. The retest used an earlier runtime and generated different plans, so these changes cannot be attributed to the reporting option alone. Keep it experimental pending broader testing. No milestone passed.

After the comparison, Relay gained the ability to attach an authenticated original input to the direct read of a changed reference. That evidence is supporting context only. It does not represent a second verification method or prove a successful action. The live comparison above predates this change.

## Data processing and debugging

[Six live paired trials](sort-median.json) ran on runtime `9545f56` with only `RELAY_SHARED_OBSERVATION=1`. The external evaluator at `c9fa6ec` additionally checks median results on six boundary inputs. This extension was made during the campaign, before scoring, and applied equally to both systems. Original example failures and supplemental failures are separately recorded. No task prompt, fixture or runtime changed.

| Task | Correct Relay outputs | Finished correctly | CLI correct and finished | Tokens | Time | Requests |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| sort | 3/3 | 3/3 | 3/3 | 3.23× | 8.33× | 2.73× |
| median | 1/3 | 0/3 | 3/3 | 9.44× | 20.45× | 7.56× |
| Combined | 4/6 | 3/6 | 6/6 | 6.05× | 15.14× | 4.90× |

Every sorting run included the verified request-time input in a direct inspection request. This demonstrates delivery of that context, not a causal effect. Two debugging attempts stopped in planning. The remaining one passed the three original examples and all six boundary probes but exceeded the 550-second limit. Its first verification pass cleared one of 31 checks. Relay treated semicolons in a quoted inline verifier as shell separators. Across all six attempts, planning accounted for 66.6% of elapsed time. The 98 Relay requests used 1,767,491 tokens versus 291,917 in 20 CLI requests.

The report now separates each role's first request per native session, first request of later turns and follow-ups inside the same turn. Cached input is measured independently. Reprocessing does not by itself establish unnecessary work. In a retrospective reading of the earlier shared-observation trials, within-turn worker follow-ups used 318,973 tokens including 305,310 cached inputs.

An offline replay of the first debugging trial's 12 strategy review packets reconstructed all 112 checks, reducing their serialized data from 136,540 to 66,887 characters including the decoding guide. This excludes the separate owner list, fixed instructions and model session overhead. `RELAY_STRATEGY_PACKET=1` enables that format and a bounded list of other review owners. `RELAY_PLAN_RETAIN=1` allows explicit retention of unchanged rows during repair while preserving the complete review. Both options default to off.

## Debugging retest

[Three paired median trials](median-retest.json) on runtime `fe182ae` enabled shared worker observations, strategy packets and explicit plan retention. All three reached implementation. Planning took 139–144 seconds. No plan corrections were logged, so this run does not demonstrate the benefit of retention.

| Measure | CLI | Relay |
| --- | ---: | ---: |
| Passed original examples and six boundary probes | 3/3 | 3/3 |
| Finished autonomously | 3/3 | 0/3 |
| Requests | 9 | 78 |
| Total tokens | 133,826 | 2,085,328 |
| Summed seconds | 55.52 | 1,650.10 |

All Relay attempts hit the 550-second limit. Time is therefore censored. Relay used 15.58 times the tokens, 8.67 times the requests and 29.72 times the measured time. Workers accounted for 1,628,823 tokens, including 1,398,997 cached input tokens. A saved first-run response used the short format for two workflow checks. Replaying it through the decoder reproduced the rejection. A second attempt had difficulty linking receipts and repeatedly reported only one of 27 checks passed. Do not treat correct outputs as proof of autonomous success. The later schema restriction on eligible IDs was tested locally after this campaign and has no live results here.

## Debugging with workspace comparison

[Three paired trials](median-context.json) ran on `c619f3b` with the previous debugging retest options plus `RELAY_RECEIPT_CONTEXT=1` and the corrected short-report schema. The later exact output quote option was absent.

| Measure | CLI | Relay |
| --- | ---: | ---: |
| Correct outputs on nine external examples | 3/3 | 3/3 |
| Finished autonomously | 3/3 | 0/3 |
| Requests | 9 | 88 |
| Total tokens | 131,802 | 2,308,730 |
| Summed seconds | 53.71 | 1,565.10 |

Two runs paused and one timed out. No unavailable-receipt notices fired. A successful command can still be the wrong evidence for a claim. In the first trial the inspector received workspace differences but identified a listing and source inspection cited for runtime behavior. The options increased overall tokens relative to the preceding live debugging retest and remain disabled by default.

The subsequent `RELAY_OUTPUT_QUOTE=1` experiment allows shared source fields to identify one authenticated tool event using a distinctive exact output fragment. Ambiguity, incomplete results, later conflicting executions and missing evidence cannot establish a match. The complete event, including any contrary lines, goes through the ordinary assessment. This option has local tests only.

## Debugging with exact output references

[Three paired trials](median-quotes.json) on b10bec9 used the workspace comparison settings above plus RELAY_OUTPUT_QUOTE=1. Each pair used the same median debugging task. These are development repeats, not a held-out evaluation.

| Measure | CLI | Relay |
| --- | ---: | ---: |
| Correct deliverables | 3/3 | 3/3 |
| Finished autonomously | 3/3 | 0/3 |
| Requests | 9 | 88 |
| Total tokens | 133,469 | 2,810,187 |
| Fresh input | 13,510 | 491,903 |
| Summed seconds | 56.92 | 1,650.12 |

All Relay runs timed out at 550 seconds, so the 28.99× measured time ratio excludes any time needed to finish. Token usage rose from 17.52× to 21.05× relative to the respective CLI runs, with no change in request count. These three pairs cannot isolate the effect of output references. Keep the option off by default.

Workers consumed 2,281,096 tokens, including 2,016,823 cached input tokens. Planning used 384,587 tokens and inspection used 144,504. The first run included five command-chain objections. The second spent 201 seconds planning and saved no verification reports before timeout. The third lacked evidence for historical file operations. Subsequent changes to literal command tracing and optional workspace event observation are covered by local tests only. File notifications can miss changes and cannot prove an exclusive edit history.

## Reusing approved checks in follow-up turns

The experimental setting `RELAY_SHARED_PROOFS=1` uses compact string references only within proof fields when they save space. It also labels an exact approved verification section for reuse after a successful checkpoint in the same worker session. Changed sections, resets, ambiguous matches and session switches require full text again. The saved plan and on-demand full handoff stay complete.

Offline replay used worker prompts from the three exact-output debugging runs above. It reconstructed the check rows from their existing dictionaries and compared decoded results with every original row. The plan simulation extracted verification sections between the two generated headings and assumed successful checkpoints between consecutive prompts within the same native worker session.

| Input | Previous characters | Experimental characters | Reduction |
| --- | ---: | ---: | ---: |
| 148 check entries across 10 tables, including repeats | 96,067 | 82,820 | 13.8% |
| 10 plan handoffs, five identical sections reused | 220,894 | 140,731 | 36.3% |

These are separate text measurements. Runtime resets may reduce reuse. The replay does not measure native context processing, tokens, model comprehension, completion or elapsed time. The option remains off by default.

## Debugging with shared verification instructions

[Three paired trials](median-shared.json) on 7948584 used the exact-output options plus RELAY_SHARED_PROOFS=1. The runtime also includes improved command tracing, workspace notifications and the exhausted-review fix. These development trials cannot isolate any one change.

| Measure | CLI | Relay | Prior Relay |
| --- | ---: | ---: | ---: |
| Correct deliverables | 3/3 | 3/3 | 3/3 |
| Finished autonomously | 3/3 | 0/3 | 0/3 |
| Requests | 9 | 86 | 88 |
| Total tokens | 132,159 | 2,021,012 | 2,810,187 |
| Fresh input | 12,036 | 517,598 | 491,903 |
| Summed seconds | 52.73 | 1,580.80 | 1,650.12 |

Two Relay attempts timed out at 550 seconds and one paused for missing evidence. The measured time ratio was 29.98× with unfinished attempts. Total tokens declined 28.1% across campaigns but fresh input increased 5.2%. Worker use fell from 2,281,096 to 1,437,642 tokens. Inspection rose from 144,504 to 268,359 tokens and used 33 of the 86 requests. No reliable speed or completion gain is established.

The first run included unsupported claims of two independent methods. In the second, a repeated directory listing matched two tool results and affected eight checks. A separate local Codex sandbox run of /bin/true reproduced three temporary metadata names plus Git metadata in an otherwise empty directory. This does not identify the actor for any benchmark event. Subsequent changes narrow available inspector choices, describe matching metadata patterns without excluding any findings, and explain ambiguous quotes. These follow-ups were tested locally after the campaign, outside the measurements above.

## Inspector verdict reliability and shared evidence

Run `node benchmark/inspector-batch.ts` for offline request sizing or append `--live` for paid Luna reviews. A simulated inventory tool returns 12 quantities with deliberate errors at B, G and L. The worker claims all 12 are correct. Separate model sessions evaluate the same fixture in both modes. Sizing excludes response-dependent repairs.

[Live results](inspector-batch.json) from one run per setting with gpt-6-luna at low effort. Times cover independent verification only.

| Verdict format | Batch setting | Requests | Tokens | Seconds | Correct accepted | Defects rejected explicitly | Wrong accepted |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Previous short option | Standard | 3 | 21,621 | 43.30 | 9/9 | 2/3 | 1 |
| Previous short option | Expanded | 2 | 16,712 | 31.86 | 9/9 | 2/3 | 1 |
| Explicit | Standard | 2 | 13,836 | 34.37 | 9/9 | 3/3 | 0 |
| Explicit | Expanded | 1 | 9,089 | 26.92 | 9/9 | 3/3 | 0 |

Both previous runs described the 221 versus 220 discrepancy but selected a confirmation-only response. Relay now requires an explicit verdict per case, rejects the legacy confirmation shortcut and changes the review cache version. The old history shortcut is also retired. Previously saved final decisions were not retroactively regraded.

The optional setting `RELAY_SHARED_BATCH=1` raises the payload limit from 16,000 to 24,000 characters for at most 12 cases sharing identical evidence, without expanding repairs, parallel assessments, alternative methods or high-depth checks. An offline reconstruction of seven inspection stages in median-shared.json reproduced the original 23 evidence batches. Regrouping preserved all 122 cases in 17 batches. This excludes planning and discovery. Neither experiment establishes general performance or end-to-end completion.

## Grounding grouped evidence in actual observations

Run `node benchmark/inspector-batch.ts --extended --live` for three additional fixed reports. The configuration, deployment and translation fixtures each contain nine correct rows and three defects. Every simulated worker claim says the expected result was present. The same defects were used for both settings. A preliminary translation fixture with “Delete” as a label triggered the destructive-operation verification floor before model inspection. Both measured settings use “Help” in its place. The original classification remains an open issue.

[One live pass per setting](inspector-extended.json) used gpt-6-luna with low reasoning effort. These are inspection times and token counts on synthetic tool results. The table counts individual decisions, not completed tasks.

| Evidence review | Calls | Tokens | Seconds | Correct accepted / 27 | Defects rejected / 9 | Wrong accepted | Defects unresolved |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Explicit, standard | 6 | 40,952 | 104.70 | 26 | 8 | 1 | 0 |
| Explicit, expanded | 3 | 26,912 | 80.55 | 27 | 8 | 1 | 0 |
| Quoted lines, standard | 6 | 41,396 | 102.52 | 27 | 9 | 0 | 0 |
| Quoted lines, expanded | 3 | 27,510 | 86.91 | 27 | 7 | 0 | 2 |

In the expanded deployment review, Luna claimed two absent lines existed. Relay compared the quotes with the actual output and withheld both passes. A matching line proves the text was present, not that it was interpreted correctly. The extra check applies to grouped multi-line results with bounded line lengths. The model still handles meaning. Keep expanded batches opt-in.

Older saved single-event confirmations with citations can lack evidence of which response format produced them. Relay now keeps the history but requires a fresh check for affected passes on load. This can reopen valid goals as well. Local file checks with an independent digest and direct human observations are exempt. No existing session files were migrated. The saved-review change and removal of transient quote text from stored verdicts were tested locally, separately from the live trials.

## Literal label regression

Run `node benchmark/inspector-batch.ts --labels --live` for the translation report with the original “Delete = Supprimer” label. [One live pass per setting](inspector-labels.json) accepted all nine correct labels and explicitly rejected all three wrong labels in each setting. Standard review used 13,789 tokens and 34.25 seconds across two requests. Expanded review used 9,169 tokens and 28.28 seconds in one request. The earlier floor prevented inspection, so there is no completed pre-fix baseline for this exact input. The final eligibility check was tightened after the live pass and reproduced identical request sizes offline.

Only a direct, complete, short request for a static label list is eligible. The risk scan still includes the heading and values, and all security-sensitive terms in the original. It retains the full floor for operations, ambiguous wording, partial quotes, attachments, nonstructural checks and prior policies. This change does not alter permissions, automatic approval or existing plans. These fixtures evaluate synthetic verification inputs, not end-to-end translation tasks.

## Planning correction replay

In two earlier debugging runs the correction requests repeated 29,815 of 30,839 and 29,913 of 31,043 input characters by exact line match. This counts repeated text, not model tokens.

The experimental `RELAY_PLAN_DELTA=1` option with `RELAY_PLAN_RETAIN=1` can reference unchanged review guidance within a single proposal. The request, permissions, source passages, draft comparison, policy, identity, disputes and repair instructions remain available directly. A changed guide, missing session identity, missing usage, large previous turn or a second consecutive reference requires full guidance. No approval or validation gate is skipped.

Run `node --test --test-name-pattern='one read-only recheck' tests/specification.test.ts` to reproduce a missing privacy requirement with scripted responses. The initial reading and full planning message were identical at 1,969 and 27,385 characters. The correction fell from 28,395 to 10,824 characters. Both restored the missing requirement, passed the normal approval checks and reloaded the corrected plan. This measures outgoing text only. It does not measure native context replay, live planning accuracy, time or token savings.

### Planning correction experiment

Run `node benchmark/planning-retry.ts` to measure prompt sizes offline. Add
`--live` for two fresh read-only Astra medium sessions. The first two turns
ask for acknowledgments of fixed drafts. Relay receives those drafts as
scripted replies, both missing the instruction to exclude email addresses.
Only the correction is a live planning decision. This isolates the retry
from differences in the initial plans. It skips the separate reader,
approval and implementation.

[One live pair](planning-retry.json) using the same model and permissions,
full guidance first, then reuse of unchanged guidance in the same thread.
The table covers the correction alone.

| Guidance | Characters | Fresh input | Cached input | Output | Total tokens | Seconds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Full | 28,664 | 5,327 | 19,920 | 1,551 | 26,798 | 36.391 |
| Reused | 11,093 | 2,080 | 19,922 | 1,489 | 23,491 | 35.362 |

Both plans restored the prohibition and reached review readiness. Including
setup, totals were 58,013 and 54,710. Counts are differences between
successive native SDK thread totals, checked against saved Codex usage.
Cached tokens are included once in input. The end-to-end runner already
uses individual response records. One pair cannot establish a consistent
speed improvement or equal implementation quality. Reuse remains opt-in.

### Inspection timing and repeat work

Each Relay record includes inspection rounds in order. Evidence review and
feature discovery are nested inside each round. Joint work is charged to
the enclosing stage once. An unfinished timer runs until its enclosing
inspection or attempt ends. Separate audit evidence is required for the
15% administration limit even if the inspection timer is short. Preparing
reports can also take worker time, and actual testing is useful work.

[Archived timing breakdown](inspection-rounds.json) from 44 available Relay
attempts in ten development campaigns, including incomplete campaigns.
Each attempt's round durations summed to its top-level inspection timer.
Times below are cumulative seconds across different revisions, not a
controlled comparison of configurations. Later rounds overlap the stage
columns and include all inspections after the first in each attempt.

| Task | Attempts | Rounds | Inspection | Evidence | Discovery | Later rounds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Median fix | 15 | 28 | 1451.7 | 1338.5 | 113.0 | 700.8 |
| Sort | 16 | 17 | 450.3 | 356.2 | 93.9 | 41.2 |
| Guide | 13 | 15 | 649.8 | 567.4 | 82.3 | 35.6 |

A repeated inspection may follow a real edit or new evidence. These
timings prioritize investigation and cannot establish the fraction of
unnecessary requests or unproductive loops.

### What changed between evidence reviews

In the three archived median attempts with revision prefix `dde3e18e`,
23 evidence requests contained 122 cases. Expanding shared references
and comparing JSON values with sorted object keys within each attempt gave
the following counts. These are counts of distinct values, not proof of
different meaning or different file contents.

| Cases | Distinct targets | Distinct worker claims | Distinct primary outputs | Distinct complete cases |
| ---: | ---: | ---: | ---: | ---: |
| 36 | 26 | 36 | 3 | 36 |
| 34 | 26 | 34 | 5 | 34 |
| 52 | 31 | 52 | 3 | 52 |

No exact duplicate was eligible for simple whole-case reuse. Reusing an
approval based only on equal output would ignore changes to what the
worker said the output established. For an invalid positive citation,
Relay now sends just the affected cases on its one repair attempt. None
of the 119 archived prompts starting with "Review each untrusted case"
under the local relay-v1 runs included the invalid-reference repair
instruction. This change cannot explain or remove the measured delays.

### First follow-up after a complete live handoff

Under `RELAY_SHARED_PROOFS=1`, a fresh worker receiving all the approved
criteria as live checks can now reference them on its first follow-up.
Previously only a full display copy initialized this reference. The live
table must cover the approved plan, every offered ID must be in the guide,
and the normal uncompacted same-worker checkpoint must succeed. Changed
criteria and missing checkpoints require the full display copy. Current
verification findings and the full handoff on demand remain available.

Offline sizing replay using the first two saved worker messages per median
attempt at revision prefix `dde3e18e`. Given a confirmed checkpoint,
the working-context formatter replaces the prior display label and
criteria section. Other text is held fixed, including earlier guidance
references. The initial label adds 107 characters per attempt.

| First follow-up | Archived characters | Replay characters |
| --- | ---: | ---: |
| 1 | 58,905 | 35,867 |
| 2 | 56,772 | 40,355 |
| 3 | 62,997 | 45,508 |

The three follow-ups shrink by 30.6% together. This isolates text size.
It does not measure total native input, cache hits, correctness or time.

### Terminal-hosted behavior

In one archived median run, all seven strategies specified empty UI views.
Several listed the terminal and API as test surfaces. Relay added a UI
behavior obligation and the inspector asked for a UI interaction. New
plans with a terminal scenario and no declared UI views, browser, mobile
or desktop surface now require observable execution and direct testing
of any requested UI. Existing saved plans retain the old wording.

Run `node benchmark/terminal-behavior.ts` offline to exercise the fixture.
Add `--live` for two independent Luna sessions. A real Node module returns
3, 6 and 7 for three inputs. Worker claims say 3, 5 and 7, so the second
case must fail. Both reviews use the same command, outputs and claims.

| [Live comparison](terminal-behavior.json) | Correct accepted | Defects rejected | Tokens | Seconds |
| --- | ---: | ---: | ---: | ---: |
| Previous wording | 0/2 | 1/1 | 5,611 | 15.96 |
| Revised wording | 2/2 | 1/1 | 5,485 | 13.36 |

One paired review isolates the wording. It cannot establish consistent
performance gains or determine whether the full goal finishes. It does
not address separate questions about temporary workspace edits.

### Temporary workspace activity

With `RELAY_RECEIPT_CONTEXT=1`, new autonomous inspections of small flat
workspaces on Linux can supplement the independent inventory with kernel
directory notifications. Relay waits for the optional isolated system
Python 3 helper before execution. It samples before evidence review,
withholds transient names and discards the extra evidence on overflow,
root replacement, timeout, excessive activity or unsupported systems.
No additional model request is needed. A resumed goal cannot recreate
missing history. The data cannot establish the actor, nested writes,
memory-mapped changes or absolute absence of temporary edits.

A local Codex workspace sandbox probe ran three commands in order. A no-op
recorded four directory names matching setup and cleanup with zero file
events. Editing the existing target recorded its name. Creating and
removing a second file increased the withheld file-name count to one.
The matching directory pattern remained visible in all three samples.

### Planning requests for saved originals

[15 archived median attempts](planning-reads.json) had 95 primary read-only
requests and 1,756,018 tokens. The counts match each archived planner total.
Among them 33 requests issued a tool call mentioning a saved source path.
28 issued only a single literal command to read a snapshot, including
13 repeats within an attempt across planning sessions. Those 28 requests
accounted for 389,334 tokens, of which 386,755 were fresh input.

The report recognizes only simple Codex exec wrappers around a literal
cat command. It never runs the recorded input. This measures the request
that issued the command. Its full cost is not the possible savings, since
each independent reader still needs its own opening request and must see
the original. A useful comparison would supply small, safe, digest-checked
originals directly to both readers and measure the follow-up requests,
with unchanged access to the saved copy and live project.

### Median retest with Linux event observations

[Three paired trials](median-events.json) on runtime 755b745 with the same
enabled options as median-shared. The original source hash included
TypeScript and the lockfile. Inspector instructions and Python observer
were checked separately during the run and after completion. Subsequent
campaigns include both in the revision. The run includes several changes,
so differences cannot be attributed to any single feature.

| Total across three attempts | CLI | Relay | Prior Relay |
| --- | ---: | ---: | ---: |
| Correct, including six boundary tests each | 3/3 | 3/3 | 3/3 |
| Completed autonomously | 3/3 | 0/3 | 0/3 |
| Requests | 9 | 91 | 86 |
| Tokens | 132,536 | 2,148,774 | 2,021,012 |
| Fresh input | 12,221 | 483,411 | 517,598 |
| Seconds excluding approval | 54.264 | 1,619.685 | 1,580.80 |

Two Relay attempts timed out at 550 seconds, one paused after 519.65
seconds. All three reached a third inspection. A top-level event trace
did not settle concerns about edits in subdirectories or attribution.
The first attempt also added new samples instead of resolving ambiguous
evidence for the original samples. This left the original checks open.

After this campaign Relay began identifying unsupported measurements by
their original sample names, up to 32 at a time. Separately, setting
`RELAY_PLAN_SOURCES=1` supplies both planning readers with the same
small verified original sources in eligible progressive autonomous runs.
The second reader receives no draft. This also applies to the existing
5BD efficiency option. Neither change was in the live comparison above.

### Restricted file edit probe

Run `node benchmark/scoped-edit.ts` on Linux with system Python 3 and
Codex workspace sandbox support. Add `--live` for one read-only Astra
medium worker with a dynamic edit tool. The experiment preselects one
existing top-level text file and its original digest. The tool takes
replacement text only and runs a fixed writer under workspace permissions.
Before writing it checks the open file identity, link count and digest.
It writes in place, verifies the result and attempts restoration on ordinary
write failures. A crash during writing or a simultaneous external editor
can still damage or change the file. This is not a general filesystem audit.

The local sandbox rejected a direct named profile with a single writable
file because its setup attempted to create metadata beneath that file.
The alternative probe passed. A standalone read-only shell could not
modify the sibling. The live worker updated the target once and the
external check confirmed both files and the final newline. The saved
session showed four requests, 54,563 tokens and read-only access. Worker
time was 13.764 seconds excluding the preliminary denial probe. This
exercises tool delivery only, outside the full autonomous workflow.

### Opt-in scoped autonomous work

Set `RELAY_SCOPED_EDIT=1` for eligible new Codex autonomous goals with
workspace-write permission on Linux. An explicit standalone instruction
such as “Edit only example.cjs.” must name a preserved, small, nonprivate
regular file at the workspace root. Unsupported task shapes retain the
ordinary workflow. This experiment is not a general permission setting.
Once selected, scoped work keeps a read-only native worker and a separate
writer limited to the approved target. A changed target or missing saved
digest can block a restart. No earlier monitoring history is inferred
after restart. The inspector receives attempt and confirmed write counts
and whether the observed contents match, alongside the bounded inventory
when available. This does not certify external tools or unrelated processes.

The benchmark counts native sessions with the dedicated edit tool as
workers and requires their recorded native sandbox to be read-only.
The CLI retains workspace-write directly. Both have the same outer
permission limit, with different internal enforcement. Treat these runs
as development experiments when assessing like-for-like permissions.

### Median comparison with scoped edits

[Three paired trials](median-scoped.json) on acd0459, Astra medium, Linux,
workspace-write with the internal enforcement difference above. Each row
totals three attempts. All six deliverables passed the external checks
and six additional boundary checks each.

| Configuration | Correct | Completed autonomously | Tokens | Fresh input | Requests | Seconds |
|---|---:|---:|---:|---:|---:|---:|
| CLI | 3 | 3 | 132119 | 12033 | 9 | 53.850 |
| Relay scoped | 3 | 0 | 1628664 | 488348 | 77 | 1593.028 |
| [Earlier Relay](median-events.json) | 3 | 0 | 2148774 | 483411 | 91 | 1619.685 |

Two 550-second timeouts and one pause. Timeouts cap measured work.
The last run paused with three checks about which files were edited.
Total tokens fell 24.2% from the earlier Relay trial group, mostly cached
input. Fresh input rose 1%. Several settings and code changes differed,
so these results cannot isolate the effect of the writer. Keep it opt-in.

### Separate workspace citation probe

After the paired trials, scoped reviews gained a supplementary reference
for the writer, file inventory and Linux notifications. The record is
bound to the saved execution by its digest. It cannot replace a command
result, an independent second method or a control. The underlying data
does not identify the actor responsible for unrelated changes.

Run `node benchmark/terminal-behavior.ts --workspace --live` on Linux.
This uses real Node output and filesystem changes with simulated writer
metadata. In a single two-request Luna probe the clean workspace produced
two passes and one failure for the wrong calculation (5790 tokens,
12.457 s). With an unexpected second file the same calculation failed
and the other two results stayed unresolved (5947 tokens, 15.389 s).
This probe does not establish an end-to-end completion improvement.

### Reusing unchanged approved sections

`RELAY_SECTION_REUSE=1` lets an autonomous worker refer to unchanged
requirement and step sections from its last confirmed checkpoint. The
first turn labels complete sections. Reuse requires an exact match and
a single occurrence in the plan. A reset, compaction, or change of worker
requires a full copy. Access, corrections and discoveries remain outside
the references. The full handoff remains available on request. The
experiment is off by default.

Offline replay of nine saved median worker messages reduced the messages
from 327,584 to 292,871 characters including labels. All nine reconstructed
exactly. This was an isolated encoding test using archived sections.

For a separate live memory test, run `node benchmark/section-memory.ts --live`
and repeat with `--reverse`. Each pair shares a newly generated fictional
register. The first turn acknowledges it. Three queries use step-to-code
lookups, including a change on the third turn and another query after it.
[Two pairs in opposite orders](section-memory.json) used Astra medium,
read-only, one fresh SDK thread per configuration per pair.

| Across both pairs | Exact replies | Total tokens | Uncached input | Seconds |
|---|---:|---:|---:|---:|
| Full sections | 8/8 | 135031 | 34619 | 46.938 |
| Reused sections | 8/8 | 120021 | 27047 | 44.965 |
| Full, follow-ups only | 6/6 | 106624 | 10702 | 34.135 |
| Reused, follow-ups only | 6/6 | 91572 | 3088 | 34.165 |

Both configurations had one cold start and one start with 4480 cached
tokens. Follow-up fresh input fell 71.1%, while follow-up time barely
changed. This test measures retrieval with a fixed number of turns.
It does not measure autonomous completion, compaction or implementation quality.

### Overlapping independent evidence requests

`RELAY_OVERLAP_REVIEWS=1` sends up to two already-formed verification
batches concurrently, with separate read-only reviewers. Responses are
validated separately and applied in queue order after both settle.
A transport failure stops further batches. A cancelled wave publishes
no findings. Repairs for incomplete batches stay in the serial queue.

Run `node benchmark/inspector-batch.ts --overlap --extended --live`.
[One paired trial per fixture](overlap.json) used six Luna calls in
each mode with identical packet sizes. Only the deployment fixture
ran the overlapping condition first. Times are seconds.

| Report | Sequential | Overlap | Explicit defects, sequential / overlap |
|---|---:|---:|---:|
| Configuration | 34.423 | 26.719 | 3 / 3 |
| Deployment | 35.318 | 27.582 | 2 / 1 |
| Translation | 35.014 | 26.458 | 3 / 3 |

Both accepted all 27 controls and zero faulty entries. Both incorrectly
quoted the missing deployment row as present. The overlapping run also
quoted the expected value of a changed row. The independent quote check
rejected these findings and left them unresolved. Keep overlap opt-in.
A single pair per report cannot attribute those differences to timing.

#### Negative result on missing and changed rows

`RELAY_EVIDENCE_LAST=1 node benchmark/inspector-batch.ts --deployment --overlap --live`
reorders the benchmark's pooled multiline output after the worker claims
and explicitly asks for a full search of the observed rows. This variant
is available only inside the benchmark. The live trial used the same
transformation immediately before dispatch. Packet lengths were 19075
and 5746 characters for both conditions. Overlap used 13824 tokens in
26.371 seconds, sequential used 13750 in 32.593 seconds. Both accepted
nine correct entries and rejected the duplicate. Both left the changed
and missing entries unresolved, with zero incorrect passes. The ordering
change did not improve explicit defect detection.

### Literal comparison hints for grouped observations

`RELAY_LINE_HINTS=1 node benchmark/inspector-batch.ts --overlap --extended --live`
uses the same three controlled reports as [the earlier trial](overlap.json).
For a grouped result Relay looks for an unambiguous phrase shared by the
individual check and the original request. It counts exact trimmed lines
and highlights nearby lines beginning with the same word. No worker claim
is used for these counts. This is supplementary information only. The
reviewer still sees the entire output and must interpret the actual rule.
Ambiguous, large and multi-method cases skip this hint. The option remains
off by default. Newly reviewed nonempty quotes for reported violations
must also match the cited output. Missing rows can have an empty quote.

[One live pair per report](line-hints.json), same read-only Luna setup.
The inputs were simulated tool reports. Each run reviewed 27 correct and
nine defective entries in six requests.

| Configuration | Time (s) | Tokens | Correct accepted | Defects identified | Incorrect passes |
|---|---:|---:|---:|---:|---:|
| Sequential, previous | 104.755 | 41524 | 27 | 8 | 0 |
| Overlap, previous | 80.759 | 41447 | 27 | 7 | 0 |
| Sequential, hints | 104.922 | 41805 | 27 | 9 | 0 |
| Overlap, hints | 82.126 | 41793 | 27 | 9 | 0 |

All six new deployment verdicts on defective entries matched the seeded
faults. The previously missing and changed entries were explicitly
identified. This comparison uses earlier runs as the baseline, without
controlling for model variability. It does not measure full-task speed
or establish a general detection rate. The stricter nonempty rejection
quote check was added during the experiment. A follow-up audit of the
affected live responses found no mismatched quotes.

### Automatic grouping for low-risk checks of the same output

The default now allows a larger packet with literal hints for a limited
set of independent checks of the same multiline output. It requires the
same method and evidence, depth 1, only structural inspection or observation,
at most eight required citations per check, and distinct phrases traceable
to the request. An edge challenge, changed evidence, prior failure, repair,
alternative method, ambiguous phrase or unsupported surface retains the
ordinary packet limit. No checks are dropped. Even when the group qualifies,
the larger packet is limited to 12 cases and 24,000 characters before
instructions. Disabling either shared batching or hints with an explicit
0 disables automatic expansion. Explicit 1 settings retain their broader
experimental meanings. This supersedes the earlier off-by-default notes
only for the eligible subset.

[Controlled paired trial](shared-lines.json) using
`RELAY_LINE_HINTS=1 RELAY_OVERLAP_REVIEWS=0 node benchmark/inspector-batch.ts --extended --live`
on the three simulated reports, Luna read-only. Deployment ran larger
packets first. Each condition used the same checks, output and worker
claims. The automatic selector subsequently reproduced all three larger
prompts byte for byte against the live session logs. Run
`node benchmark/inspector-batch.ts --extended --auto` to check automatic
selection offline against ordinary packets without forced hints.

| With literal hints | Calls | Tokens | Seconds | Correct accepted | Defects identified | Wrong accepted |
|---|---:|---:|---:|---:|---:|---:|
| Ordinary | 6 | 41757 | 102.756 | 27 | 9 | 0 |
| Larger shared packets | 3 | 27792 | 83.270 | 27 | 9 | 0 |

These are single paired observations per report. They measure review only.
A separate offline replay of the archived median case order estimated
26 to 20 packets under forced expansion. The automatic selector excludes
those deeper behavior checks, so the estimate does not describe the default.

### Combining final discovery with a complete file read

The existing joint review path can now use a verified Relay file snapshot
even with a short history of successful commands. The discovery scan
must see that same file as the sole changed file in full. Checks must
share that direct read. Failures, interruptions, unrelated changes,
isolated workers, overlapping actions and complex command histories
keep the requests separate. Existing scope, risk, completeness and
18,000-character limits remain. The combined reviewer is independent
of the worker, but the two assessments share a model call. Disputed
findings still go to a fresh reviewer.

Run `node benchmark/file-review.ts --live` for the [paired probe](file-review.json).
It uses real files and cat output, synthetic worker success reports
and command history, and a live read-only Luna inspector. The first
trial exposed a combined finding that cited a whole multiline field,
which failed the single-line check. The final implementation uses the
same indexed evidence for both paths and includes the exact short file
text to preserve whitespace. Invalid findings get one fresh correction
then remain pending if still invalid.

| Three files | Calls | Tokens | Seconds | Correct accepted | Defects confirmed |
|---|---:|---:|---:|---:|---:|
| Separate | 8 | 37065 | 66.226 | 1/1 | 2/2 |
| Combined | 5 | 26692 | 48.682 | 1/1 | 2/2 |

The reversed lines and missing final newline each led to a confirmed
discovery violation. Both invalidated the earlier checks for their
requirement, which is why they are marked outdated. Neither path left a
pending inspection. The order of the two conditions was reversed for
the out-of-order file. This is one trial per file and measures only the
review stage. The previous one-line guide campaign was not rerun here.

## Whole-task check of combined review

[Three new pairs](guide-joint.json) ran with `RELAY_SHARED_OBSERVATION=1 node benchmark/run.ts guide`.
Totals below exclude measured approval waits. The earlier sample is the
guide subset of [the prior campaign](shared-results.json). Multiple changes
and model variability prevent attributing elapsed differences to batching.

| System | Correct and complete | Requests | Tokens | Seconds |
|---|---:|---:|---:|---:|
| Earlier Relay | 3/3 | 21 | 308948 | 412.300 |
| Current Relay | 3/3 | 19 | 309871 | 434.545 |
| Concurrent CLI | 3/3 | 6 | 85909 | 27.756 |

Trials 1 and 3 combined reviews. Relay generated 20–22 checks per file.
Planning took 33.1%, execution 31.1% and inspection 35.5%. The last
worker response intervals alone totaled 95.803 seconds. Combining two
requests did not deliver an overall token or time improvement here.

The activity fields measure wall time between usage notifications from
turn start, including transport and tools. Joint tokens are already in
inspector usage. Tool counts use native call items within each session.
An identical call can be justified, and one call can run many commands.
Unmatched calls have no subsequent usage record in their turn. Of 18,641
Relay output tokens, 17,733 came from responses without tool calls,
including substantive planning and review. This is diagnostic information,
not an estimate of unnecessary work or a pass on the repetition targets.

## Sharing a workflow across explicit worker findings

[Three pairs](guide-workflow.json) with
`RELAY_SHARED_WORKFLOW=1 RELAY_SHARED_OBSERVATION=1 node benchmark/run.ts guide`
compared with the preceding [three pairs](guide-joint.json). All six Relay
attempts and all six CLI attempts produced correct files and completed.
The two samples were sequential. The time figures are sums in seconds.

| Relay measure | Prior | Shared workflow |
|---|---:|---:|
| Checks across three runs | 63 | 62 |
| Combined checks using shared format | 0/13 | 13/13 |
| Verification characters | 14442 | 9758 |
| Worker output tokens | 5444 | 4404 |
| Final worker response intervals | 95.803 | 74.302 |
| Worker stage | 134.992 | 114.652 |
| Planning | 144.000 | 136.561 |
| Inspection | 154.319 | 151.332 |
| Total time | 434.545 | 403.754 |
| Total tokens | 309871 | 313636 |
| Requests | 19 | 19 |

The new reports field counts entries in structured assistant replies before
validation, independently of check acceptance. The prior character counts
come from replaying the previous logs through the same diagnostic. The
worker lists all checks explicitly. It can share a starting state, ordered
actions and results for each participating requirement in one run. Each
challenge still needs its own attempt and explanation. Conflicting versions,
unused outcomes and missing participants are rejected. Human decisions,
measured challenges, F3 and outdated checks need ordinary reports.

The 22% shorter final response intervals came with higher total input.
Current paired CLI totals were 86045 tokens, 6 requests and 28.711 seconds.
The feature remains opt-in. Three trials of a single artifact cannot
establish broader speed gains or independent defect detection.

## Shorter independent findings

Run `node benchmark/inspector-batch.ts --extended --detail --live` for
a paired test with automatic batching and read-only Luna. Each sample
uses fixed observations and simulated worker claims. The optional
`RELAY_BRIEF_DETAIL=1` format lets the reviewer explicitly mark four
empty detail fields together. It still reports every judgment, citation
and reason. Repairs keep the original format.

[Results](review-detail.json) from one run per configuration, deployment
and translation fixture, before the two-line validation correction:

| Format | Calls | Tokens | Seconds | Correct accepted | Defects flagged | Unknown | Wrong accepted |
|---|---:|---:|---:|---:|---:|---:|---:|
| Original | 3 | 27889 | 86.556 | 27/27 | 9/9 | 0 | 0 |
| Short | 3 | 27753 | 80.547 | 27/27 | 8/9 | 1 | 0 |

The deployment reviewer cited two adjacent contradictory rows, which the
single-line validator rejected. For violation findings Relay now checks
both rows against the same cited raw output, preserving order and blank
lines between them. A positive conclusion still requires a single row.
Replaying the exact recorded deployment exchange after this fix yielded
9 correct passes and 3 explicit failures. That replay is separate from
the live totals. Use `RELAY_INSPECTOR_REPLAY=/absolute/path/to/rollout.jsonl node benchmark/inspector-batch.ts --detail --deployment` with the original
private inspector session. The input must match verbatim. Keep logs private.
This sample saves only 0.49% of total tokens and does not justify changing
the default format.

## Whole-file comparisons and direct evidence references

Two additional three-pair samples used the same
`RELAY_SHARED_WORKFLOW=1 RELAY_SHARED_OBSERVATION=1 node benchmark/run.ts guide`
invocation. The first enabled exact file checks for the existing literal
instruction form with an explicit LF or CRLF ending. The second also
constrained the short direct receipt field to the literal method reference.
A repeated or ambiguous method still needs individual evidence.

| Sample | Correct and complete | Requests | Tokens | Fresh input | Seconds |
|---|---:|---:|---:|---:|---:|
| [Prior workflow](guide-workflow.json) | 3/3 | 19 | 313636 | 168611 | 403.754 |
| [Explicit ending](guide-ending.json) | 3/3 | 21 | 360894 | 150556 | 247.684 |
| [Constrained receipt](guide-method.json) | 3/3 | 15 | 252867 | 131004 | 205.284 |
| Latest paired CLI | 3/3 | 6 | 86001 | 10494 | 28.203 |

The planner kept the complete source as one exact file requirement
instead of splitting the file into four requirements. Each new trial
had 8 or 9 checks versus 18–23 previously. One used a direct comparison
of saved bytes. The rest retained independent semantic review. These are
different generated plans, so correct output alone cannot establish
equivalent coverage. Independent regression tests also check wrong
terminators, extra lines and modified punctuation.

In the first sample, two workers added text to the reference or replaced
it with a command name. The unmatched results caused two extra turns.
All three subsequent workers completed in one turn with two tool calls
each. Planning took 36.8% of the final sample. Total tokens, fresh input,
elapsed time and request ratios remain above target. These sequential
samples cover one development task, not a general speed estimate.

## Separate commands with a common workspace record

Run `node benchmark/terminal-behavior.ts --distinct --live` on Linux.
Three different Node invocations exercise the same implementation. One
returns the wrong value. The other two return correct values. Each check
also requires an exclusive edit. The fixtures use real file operations,
Linux notifications, simulated restricted-writer metadata and deliberately
incorrect worker success claims. The fixture creates and removes four
empty metadata directories in the temporary workspace to exercise the
sandbox setup pattern. It then tests no extra file, a permanent extra file
and a temporary extra file removed before the final snapshot.

[Results](distinct-workspace.json) with one run per condition. The previous
runtime is 4c1586a with this fixture. The first baseline invocation lacked
its launcher and made no model requests. The table uses the restored
checkout. Some baseline and shared requests overlapped in time.

| Format | Prompt characters | Tokens | Seconds | Clean correct passes | Extra file passes | Reverted file passes | Wrong calculation failed |
|---|---:|---:|---:|---:|---:|---:|---:|
| Previous | 32319 | 19857 | 43.451 | 2/2 | 0/2 | 2/2 | 3/3 |
| Shared history | 24460 | 18384 | 45.623 | 2/2 | 0/2 | 2/2 | 3/3 |
| Shared with scope check | 24460 | 18346 | 44.113 | 2/2 | 0/2 | 0/2 | 2/3 |

No wrong calculation passed. Luna left the third disputed calculation
unresolved in the permanent extra file case. The local safeguard cannot
identify who wrote another file, so a supported finding for the focused
edit restriction becomes uncertain. It does not erase negative verdicts.
This requires recorded scoped writer evidence. Missing notifications,
nested activity and unrelated actors remain limitations.

Run `node benchmark/terminal-behavior.ts --assume-scope` to inject a
simulated reviewer that ignores contrary edit history but flags the
incorrect computation. The probe checks all nine decisions without a
model. It is separate from the live trials.

Offline regrouping of the seven archived scoped median stages (114 cases)
at the standard 16000-character limit yielded 23 batches versus 26. The
replay used the original ordering and earlier workspace format. This is
a sizing estimate only. No end-to-end debugging speed or completion rate
can be inferred from it.

## Campaign scoring safeguards

The report lists correct deliverables and correct autonomous completions
separately for each measured category. A category must meet its success
threshold even when the overall average and external assessment pass.
The independent audit still covers the full set of capabilities, including
shell operations and the separate research and writing criteria. Approval
markers distinguish a timeout or crash before approval from a later
execution failure. For older records without a marker only explicit
preapproval failures count toward that diagnostic. The same task must
retain its prompt and starting files across all trials. Identical pairs
of prompt and fixture hashes cannot count as different tasks.

## Debugging with shared workspace history

[Three repeated pairs](median-common.json) ran on 6cf7559 with the
options from [median-scoped](median-scoped.json). Shared batching stayed
off. Each program passed the original cases and six supplemental numerical
boundary tests. Approval waiting time is excluded.

| System | Correct | Autonomous | Requests | Tokens | Fresh input | Seconds |
|---|---:|---:|---:|---:|---:|---:|
| Previous Relay | 3/3 | 0/3 | 77 | 1628664 | 488348 | 1593.028 |
| Relay 6cf7559 | 3/3 | 1/3 | 69 | 1329024 | 471339 | 1313.356 |
| Paired CLI | 3/3 | 3/3 | 9 | 132199 | 12047 | 53.143 |

Trial 1 paused after 451.839 seconds. Trial 2 timed out during inspection
at 550 seconds. Trial 3 finished with seven requirements and 23 checks
in 311.517 seconds. Timeouts cap measured effort. The two samples also
differ in code and generated plans. This is insufficient evidence of
consistent gains.

Both unfinished trials encountered a short input rejected during intake
and two related executions treated as a failed independence check. These
trials predate the following changes. Structured input can now proceed to
review when punctuation removal made it look too short. It still needs
an observation, explanation and independent proof. For lower-risk checks
where the only shared code is the changed original deliverable, Relay
can present a related execution as context for contradictions. The
first method must stand alone. The extra execution has no citable keys.
High-risk checks and shared verification helpers still require independent
methods. Both executions remain recorded.

### Visible test branches

Run `node benchmark/terminal-behavior.ts --branches --live` for two
[controlled probes](branches.json). The same Node module, tested with
three inputs, gives two correct returns and one incorrect return. The
commands print identical results. Only the first command actually freezes
the inputs during its second loop. Both worker reports claim success.

With the original inspector guidance the genuinely exercised cases
received pass/fail/pass. The simulated missing exercise received three
unknowns. Asking Luna to follow argument values and distinguish missing
evidence from observed breaches retained pass/fail/pass and produced
unknown/fail/unknown for the second command. Totals were 11669 tokens
and 31.133 seconds before, 11634 tokens and 30.117 seconds after. This
tests a single review stage with real commands and synthetic reports.
It does not measure autonomous completion after the changes.

### Shared workflow review replay

With RELAY_STRATEGY_PACKET=1, identical whole checks can now be referenced
by several owners. The first median-common trial had 54 owner/check entries
and 33 distinct tuples. Replaying the two saved strategy batches together
with their original scope, request and examples reduced the two Luna inputs
from 15,973 + 8,301 characters to 14,584 characters. The same seven IDs
were accepted in one fresh read-only Luna review (7,307 total tokens,
8.87 seconds, versus 13,795 tokens in the original two sessions).
Replacing the first odd-length expectation with the smallest value instead
of the middle value produced needs_revision for R001 and acceptance for
the other six IDs (7,380 tokens, 10.78 seconds). This is one isolated
comparison and a negative control. It does not measure total planning
or end-to-end performance. The format is opt-in and does not change
the saved contracts or the independent reading threshold.

### Isolating planning time

Run `node benchmark/run.ts --planning-only median` and pass the printed
directory to `node benchmark/report.ts`. This runs one Relay trial per
selected task, stops before approval, and reports native usage and whether
the initial file names and bytes still match. These results are kept out
of the full benchmark. They do not establish correctness or autonomy.

[Median planning probes](median-planning.json) ran concurrently with
RELAY_PLAN_SOURCES, RELAY_PLAN_RETAIN and RELAY_STRATEGY_PACKET enabled.
The first used ordinary instructions (5 requests, 84,503 tokens, 123.501 s,
ready for approval). The second added RELAY_BRIEF_PLAN=1 (5 requests,
96,725 tokens, 171.316 s, stopped before approval). Neither changed the
fixture. The extra brevity instructions remain experimental. A single
comparison with different model responses cannot establish causation.

The second plan required a correction for missing interaction capabilities.
After that correction, one owner exceeded the size limit before packing.
Its 16 checks alone used 16,068 characters before packing and 6,260 in
a checks-only packet. Replaying only that outstanding review in memory
after the fix produced acceptance from Luna (8,844 prompt characters
including context, 5,722 tokens, 6.646 s). The recorded probe remains
a failure. The default transport now tries lossless packing for an
otherwise oversized individual owner. Sensitive or still oversized rows
remain blocked. The separate method-review format is unchanged.

### Comparing live bytes before plan review

With RELAY_PLAN_SOURCES=1, RELAY_LIVE_MATCH=1 adds a transient byte-match
hint on primary review turns for eligible files. It does not expose changed
contents, alter the independent reading, authorize edits or satisfy any
verification claim. Absence of the hint says nothing about a file.

[Two simultaneous median probes](median-match.json) used the planning-only
command above with RELAY_PLAN_RETAIN=1, RELAY_PLAN_SOURCES=1 and
RELAY_STRATEGY_PACKET=1. The baseline reached approval with 27 checks,
95,899 tokens and 5 requests in 164.126 s. With live matching it reached
approval with 24 checks, 61,047 tokens and 4 requests in 111.720 s.
Both retained the starting fixture. Neither made a tool call. Only the
baseline needed a plan correction, so the difference does **not** establish
savings from local file matching. The option remains off by default.

After these probes the planner guidance clarified the distinction between
a prohibited property observable entirely in an artifact and behavior
requiring an interaction. Existing validation and evidence rules remain
unchanged. This guidance was not part of the measured runs.

### Independent reading with all sources supplied

Run `RELAY_PLAN_RETAIN=1 RELAY_PLAN_SOURCES=1 RELAY_STRATEGY_PACKET=1 RELAY_LIVE_MATCH=1 node benchmark/run.ts --planning-only median` with and without
`RELAY_SOURCE_READER=1`. The latter option gives only the independent
reader a shorter role and a restricted tool configuration when the
entire verified source text fits. Existing planning tools, model,
reasoning effort and read-only sandbox remain unchanged. Missing,
oversized, image or filtered references and revised requests keep
the standard independent reader. The independentReading counters
are part of planner totals, not additional usage.

[One overlapping pair of runs](median-reader.json) reached approval with
four requests on each side and unchanged starting files. The independent
reader used 13,410 tokens versus 4,430 with the option. Both quoted the
same six original passages. Both plans captured numeric ordering,
even-length averaging, edit scope, synchronous return, direct export,
input preservation and no external packages. They generated 33 and 25
checks respectively. Total planning consumed 62,255 tokens in 120.616 s
versus 52,216 in 112.846 s. This single comparison does not establish
equivalent defect detection, sustained speedup or implementation quality.

### Independent reader across task types

Run `node benchmark/source-reader.ts` to repeat the twelve live extraction
requests. The [paired readings](source-reader.json) used Astra medium in
fresh read-only sessions. Order alternated between cases. Each pair used
the same original request and files. A fixed six-clause draft triggered
the second reading without supplying it to the reader. The last two
requests used two additional source files each. Native logs confirmed
one request per extraction and the reported token totals.

| Reader | Total tokens | Elapsed | Source clauses cited |
|---|---:|---:|---:|
| Standard | 78,069 | 54.951 s | 36/36 |
| Restricted | 25,434 | 51.468 s | 36/36 |

The automatic check looks for full clauses in citations to the correct
source. Reviewing the returned texts also found the order, alternatives,
thresholds, universal scope, prohibitions, optional work and exceptions
preserved in this sample. The standard recovery reading split stopping
and retaining the original into two items. Both preserved the condition.
The restricted reader was faster in five pairs and slower for the archive
command. This is a development sample of extraction only, one pair per
case. It cannot certify final semantic coverage or end-to-end speed.

Following this comparison, the restricted reader is the default when all
original text fits and the goal is eligible. Set RELAY_SOURCE_READER=0
to compare the previous reader, including for the earlier median probe.
Non-text documents use the regular reader even when their bytes look
like text. The main planner and independent verification are unchanged.

### Isolating the first reading

`RELAY_FIRST_READER=1` also uses the restricted reader for the initial
extraction when the normal planning reply archive is active, all originals
fit and review starts in a fresh session. The main planner receives both
drafts for comparison, with normal tools and the independent review.
Combined proposals, resumed planning and earlier short paths stay separate.
The independentReading breakdown includes both restricted extraction
sessions in this configuration.

[One median planning probe](median-first-reader.json) used the same switches
as the lightweight median reader probe plus RELAY_FIRST_READER=1. The main
session was saved at approval without starting work. Reloading it showed
both archived primary replies, the second reading, seven requirements
and all three child session links. The four recorded requests used
34,197 planner tokens and 6,808 inspector tokens. There were 27 planned
checks. The preceding lightweight reading probe had 25.

Compared to that earlier probe, total tokens fell from 52,216 to 41,005
but uncached input rose from 24,033 to 36,346 and elapsed time rose from
112.846 to 114.979 seconds. This comparison across runs cannot isolate
cache effects. First-reader isolation remains off by default. After this
probe, regression tests identified an initialization error in short plans.
The session tracking set is now initialized before any short plan runs.

### End-to-end debugging after independent reader changes

[Three full paired trials](median-reader-full.json) on 9f325b1 used the
median-common settings with the new default independent reader and no
first-reader isolation. Run with RELAY_OUTPUT_QUOTE, RELAY_RECEIPT_CONTEXT,
RELAY_SCOPED_EDIT, RELAY_PLAN_SOURCES, RELAY_PLAN_RETAIN, RELAY_STRATEGY_PACKET,
RELAY_SHARED_OBSERVATION and RELAY_SHARED_PROOFS set to 1 and
RELAY_SHARED_BATCH=0 using `node benchmark/run.ts median`.

| System | Correct | Autonomous | Requests | Tokens | Fresh input | Seconds |
|---|---:|---:|---:|---:|---:|---:|
| Previous Relay | 3/3 | 1/3 | 69 | 1329024 | 471339 | 1313.356 |
| Relay 9f325b1 | 3/3 | 3/3 | 71 | 1352009 | 431683 | 1350.638 |
| Paired CLI | 3/3 | 3/3 | 9 | 132175 | 12050 | 53.658 |

All programs passed the original cases and six supplemental numerical
tests. Relay reported 26, 26 and 36 checks across the seven requirements.
This comparison includes several changes since the earlier run and does
not isolate their effects. It misses the efficiency targets.

The report now counts repeated property and output combinations across
independent method review requests. These comparisons do not infer
redundancy, since two reviews may test the same result under different
conditions. They exclude discovery, plan review and joint formats. Only
counts are recorded. Of 112 positive method findings, eight carried a
missing or mismatched line. Five matched another case in the same request.
Trial one returned six cases to the worker for quotation problems. The
new focused citation retry was added after the campaign.

Run `node benchmark/terminal-behavior.ts --branches --live --misquote`
for the [controlled follow-up](misquote.json). A seven-line preliminary
run did not exercise grouped quotations. Two extra diagnostic headers
make the output span nine lines. The probe substitutes a nonexistent
line only for initial supported findings with a quotation. Check
`injected` before inferring any repair coverage. Luna repaired two such
findings in one extra request. The wrong calculation stayed failed
(pass/fail/pass, 11,392 tokens across two requests). When the protected
branch was skipped there were no positive quotes to corrupt, and the
outcomes remained unknown/fail/unknown (5,849 tokens in one request).
No net end-to-end savings are established by this controlled test.

### Starting text for scoped edits

Run `RELAY_METRICS=1 node benchmark/scoped-edit.ts --live` with and
without `--source`. Both versions use the same tool grouping guidance.
The [three overlapping pairs](edit-source.json) each ran in separate
temporary workspaces with Astra medium. Worker usage notifications
matched native request counts and totals.

| Starting file | Requests | Tokens | Fresh input | Seconds |
|---|---:|---:|---:|---:|
| Read by worker | 9 | 124325 | 41929 | 49.738 |
| Supplied by Relay | 6 | 81939 | 41031 | 30.720 |

All six made exactly one write and preserved the other file. The sandbox
rejected a direct write to that other file in every workspace. With the
starting text each worker replaced the file and checked the result in
the same tool call. Most savings came from removing cached input. This
is a single small edit repeated three times, excluding planning and
independent inspection. A preliminary pair without grouping guidance
took four versus three requests and is excluded from these totals.

When RELAY_SCOPED_EDIT=1 is enabled and eligible, a new worker now
receives up to 4096 bytes of complete verified starting text. Set
RELAY_EDIT_SOURCE=0 to disable this. Relay checks the original file
identity, single link, size, bytes and timestamps before sending text.
It withholds the hint after a write attempt or if the comparison fails.
The writer rechecks the target before writing. Neither the hint nor the
writer response can substitute for verification of the result.

### Forced application crashes

Run `node benchmark/recovery.ts --crash` on Linux. Only a new temporary
workspace and the detached child process groups created by the probe
are used. After one approval, the probe kills Relay with SIGKILL once
after marker.txt appears and once at the next worker start. Each time
it loads the interrupted checkpoint and starts a fresh process with
/recover. The test compares session, goal, approved document, requirements
and choices. It checks final saved verification, exact bytes, file change
time and absence of unexpected files.

The first two development runs reached completion but failed the final
checkpoint assertion from outside the temporary project. Reading each
again from its project confirmed 16 and 12 passes respectively. The
checkpoint loader now checks watched files inside the selected project,
including when the caller has a same-named file in another folder.
The separate execution environment validation still requires the correct
working directory. The probe now runs that validation in the project.

The corrected run passed with two forced terminations, two recoveries,
one approval and 16 saved checks passed. The file change time stayed the
same through both recoveries. This is a process crash exercise, not a
power loss, reboot or endurance trial. It does not establish a 99% rate.

### Detached execution endurance

Run `node benchmark/endurance.ts --smoke` for three live samples or `node benchmark/endurance.ts --day` for 1,441 readings spaced one minute apart. Both start a real Codex-backed Relay prompt and consume quota. Keep the producer running and the machine awake. The day run takes just over 24 hours. From the printed project folder use Relay's `status endurance` or `stop endurance` controls.

A separate process releases random signed readings, checks the entire input and cumulative output at every deadline, and samples the detached worker status every five rows. Only the two CSV files and known empty Codex protection directories are allowed. A late producer, missing result, wrong sum or early worker exit invalidates the run. The private parent folder contains progress.json during execution. Only finished.json records a successful final status and file check. This exercises an active command under a detached prompt. It does not certify autonomous planning, restart recovery or 24 hours of model reasoning.

### Exact artifact examples

At 4c70d77, run `RELAY_LITERAL_CASES=1 RELAY_SHARED_WORKFLOW=1 RELAY_SHARED_OBSERVATION=1 node benchmark/run.ts guide`. This asks for hypothetical contents as JSON strings or null for a missing file only when an independent exact file rule already exists. The comparison must agree with the original and final verdict. Actual project evidence remains mandatory.

| Three runs | Correct and finished | Requests | Tokens | Fresh input | Total seconds |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Earlier Relay](guide-method.json) | 3/3 | 15 | 252867 | 131004 | 205.284 |
| [Literal cases](guide-literal.json) | 3/3 | 12 | 234627 | 112349 | 140.389 |
| [Concurrent Codex](guide-literal.json) | 3/3 | 6 | 86047 | 10481 | 26.308 |

All 29 checks across three generated plans qualified for local comparison. Examples included missing and empty files, wrong punctuation, extra spaces, missing or different terminators and additional lines. No inspector request was recorded. Planning took 55.4% of Relay time. Against concurrent Codex, tokens were 2.73×, time 5.34× and requests 2×. The earlier Relay comparison is sequential on one development task, so the 31.6% elapsed reduction is not an estimate for general tasks.

### Planner confirmation of generated examples

At cd3e415, run `RELAY_FILE_EXAMPLES=1 RELAY_LITERAL_CASES=1 RELAY_SHARED_WORKFLOW=1 RELAY_SHARED_OBSERVATION=1 node benchmark/run.ts guide`. This experiment proposes mutations of the complete source value and requires planner confirmation of the contents and the unchanged original reading. The model may decline or add cases. The normal audit and independent file checks still run.

| Three runs | Planner output tokens | Planning seconds | Total seconds | Tokens | Requests | Correct and finished |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Prior trial](guide-literal.json) | 3129 | 77.768 | 140.389 | 234627 | 12 | 3/3 |
| [Generated examples](guide-examples.json) | 1613 | 47.227 | 123.902 | 237040 | 13 | 3/3 |
| [Concurrent Codex](guide-examples.json) | — | — | 27.223 | 86048 | 6 | 3/3 |

All three saved plans contained the nine proposed scenarios plus the main requirement check. All 30 checks were verified locally. Trial three used one additional discovery request (4,162 tokens, 5.004 seconds) after a Python file creation command outside the independently recognized operations. The discovery safeguard remains in place. Planning took 38.1% of elapsed time. Fewer planner output tokens did not translate into fewer total tokens on this sample. Keep the experiment opt-in.

### Worker tool sequencing experiment

At 139ec85, run `RELAY_TOOL_SEQUENCE=1 RELAY_FILE_EXAMPLES=1 RELAY_LITERAL_CASES=1 RELAY_SHARED_WORKFLOW=1 RELAY_SHARED_OBSERVATION=1 node benchmark/run.ts guide sort`. All six workers received an extra instruction to group safe sequential actions in one model turn with separate tool results. The actual calls remained separate in every run. The instruction and flag were removed after measurement.

[Six development pairs](tool-sequence.json) completed correctly on both systems. Relay used 748646 tokens, 44 requests and 461.008 seconds versus 259480 tokens, 18 requests and 79.610 seconds for Codex. Each sorting planner used four requests including two tool continuations. Each file creation worker used three requests and each sorting worker used four. No causal comparison for sorting without the hint was available on this revision.

### Sorting with verified original data at planning time

At 647ff01, run `RELAY_PLAN_SOURCES=1 RELAY_LIVE_MATCH=1 RELAY_FILE_EXAMPLES=1 RELAY_LITERAL_CASES=1 RELAY_SHARED_WORKFLOW=1 RELAY_SHARED_OBSERVATION=1 node benchmark/run.ts sort`. Compare the three sorting trials only. The previous worker hint was removed, so the end-to-end comparison includes two changes.

| Three runs | Planner requests | Planning tokens | Planning seconds | Total tokens | Total seconds | Correct and finished |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Previous sorting subset](tool-sequence.json) | 12 | 222600 | 134.963 | 506485 | 337.947 | 3/3 |
| [Verified sources](sort-sources.json) | 6 | 112989 | 121.561 | 406313 | 334.363 | 3/3 |
| [Concurrent Codex](sort-sources.json) | — | — | — | 158916 | 38.738 | 3/3 |

All six planner tool continuations disappeared. Planner fresh input only fell from 61125 to 60430 tokens. Most savings came from removing repeated cached context. Total Relay tokens fell 19.8% but elapsed time fell only 1.1%. Relay still used 2.56× the concurrent CLI tokens and 8.63× the time. This supports supplying verified source data for this workload, without establishing a general speed improvement.

### Verified input for the fresh worker

At 3b9cd2d repeat the previous sorting command with RELAY_WORKER_SOURCES=1. The [three paired trials](sort-worker-sources.json) finished correctly on both systems. Relay used 398682 tokens, 24 requests and 314.295 seconds versus 155304 tokens, 11 requests and 41.095 seconds for Codex. All three workers received the matching files. The workers still made 12 requests in total including separate pre-edit observations. In the first plan, reopening and counting input values was a separate approved step. A 6% wall time decrease on a sequential sample with unchanged request counts is weak evidence.

### Planning the input check together with the transformation

At 68ab1c0, repeat the worker input trial with RELAY_GUARDED_STEP=1. The planner receives guidance to keep safe validation and transformation together when a matching source is available. It can still separate them for risk, user requirements and decisions. No executor permissions change.

| Three sorting runs | Worker requests | All requests | Tokens | Seconds | Correct and finished |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Prior worker sources](sort-worker-sources.json) | 12 | 24 | 398682 | 314.295 | 3/3 |
| [Grouped planning](sort-guarded.json) | 9 | 21 | 337097 | 302.659 | 3/3 |
| [Concurrent Codex](sort-guarded.json) | — | 11 | 159053 | 46.568 | 3/3 |

All three worker scripts rejected changed bytes before writing, counted original values and performed a separate readback. Two scripts reopened the target for writing. This is not atomic concurrency protection. These sequential trials reduced total tokens by 15.4% and elapsed time by 3.7%. The experiment stays optional pending broader tests. Against concurrent CLI the ratios remain 2.12× tokens, 6.50× time and 1.91× requests.

### Existing behavior checks

Each existing-project implementation also runs four calls using the original interface in a separate sandbox. The 20 expected results cover all five projects and are checked against both the untouched fixtures and reference solutions in the automated suite. A join implementation that discards empty strings passes the original feature examples but fails the new checks. Missing evidence, an execution error or any failed example leaves that trial without demonstrated preservation. The measured preservation gate requires at least 99% of existing-project Relay trials to preserve all old calls, alongside the independent campaign audit. The probes cannot establish preservation for every possible input.

### Existing project separator benchmark

Runtime c856a7e, `RELAY_WORKER_SOURCES=1 RELAY_PLAN_SOURCES=1 RELAY_LIVE_MATCH=1 RELAY_SHARED_WORKFLOW=1 RELAY_SHARED_OBSERVATION=1 node benchmark/run.ts join`, repeated with RELAY_GUARDED_STEP=1. The independent evaluator checked default and custom separators, trimming, unchanged inputs, dependency use and four original-interface examples. The legacy checks were added before scoring either set. Both sets use the same runtime hash.

| Three runs | Correct | Finished correctly | Requests | Tokens | Seconds |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Relay baseline](join-baseline.json) | 2 | 0 | 61 | 1674096 | 1314.483 |
| [Concurrent CLI](join-baseline.json) | 3 | 3 | 9 | 132019 | 43.964 |
| [Guarded planning](join-guarded.json) | 3 | 0 | 73 | 1509121 | 1650.105 |
| [Concurrent CLI](join-guarded.json) | 3 | 3 | 9 | 131783 | 44.200 |

One baseline run paused after two turns with evidence linking gaps and 64164 characters of additional guidance. One stopped before approval when a reviewer assigned the input mutation concern to the file scope rule. The third timed out. In guarded trial two, three worker reports included an extra outcome for a definition outside every selected workflow. Relay paused after the last worker turn. The runner missed this pause message and charged the full timeout. The original measurements are retained. The runner now recognizes that message and the shared workflow form limits outcome IDs to participating requirements. The decoder still checks the exact selected subset.

In a separate live Luna comparison, a private in-memory copy of the second baseline plan was rechecked with cached strategy approvals cleared. Six plain requests used 35886 tokens and one pooled request used 7763. Both accepted all nine assigned requirements, so the original disagreement did not repeat. Clearing the input-preservation owner's checks in the outgoing review data triggered a revision for that owner in both formats (5099 and 7538 tokens respectively for the affected requests). These isolated comparisons do not prove equivalence on other plans.

### Existing project with pooled strategy review and receipt guidance

At 72bf5a9 run `RELAY_STRATEGY_PACKET=1 RELAY_PLAN_RETAIN=1 RELAY_RECEIPT_CONTEXT=1 RELAY_OUTPUT_QUOTE=1 RELAY_GUARDED_STEP=1 RELAY_WORKER_SOURCES=1 RELAY_PLAN_SOURCES=1 RELAY_LIVE_MATCH=1 RELAY_SHARED_WORKFLOW=1 RELAY_SHARED_OBSERVATION=1 node benchmark/run.ts join`.

[Three paired trials](join-pooled.json) produced correct deliverables with all legacy calls preserved for both systems. Relay timed out three times at 550 seconds, with 94 requests and 3442597 tokens versus 9 requests and 131783 tokens for the CLI. The original saved first reports contained the long command chain warning on 85 of 107 checks (30/36, 28/37, 27/34). This is a count of affected checks sharing observations, not 85 commands. The comparison includes multiple configuration changes. The next revision extends tracing of a single literal argument containing escaped quotes, without altering authenticated receipts.

### Literal argument tracing

At 259bfc2 repeat the preceding command. [Three paired trials](join-trace.json) produced correct implementations and preserved old calls in both systems. No first report carried the long command chain warning among 117 checks, including checks without a first report. The initial rerun had 85 affected checks among 107. Relay used 2036935 tokens in 83 requests versus 132156 tokens in 9 requests for the CLI. All Relay runs reached the 550-second limit. Each recorded an unresolved concern about historical edits outside the authorized file. The token drop reflects different work completed within a fixed timeout and cannot establish a speedup.

### Restricted editing

At 972f70c add RELAY_SCOPED_EDIT=1 to the preceding configuration. [Three paired trials](join-scoped.json) used workspace permissions, with Relay limiting its worker to a single file writer and read-only tools. Relay produced two correct deliverables and zero autonomous completions in 1211.697 seconds, 75 requests and 2870992 tokens. The CLI produced three correct deliverables in 43.303 seconds, 9 requests and 131948 tokens. The first Relay trial stopped in planning over the meaning of “Use no external packages.” The second passed 33 checks but lacked recorded passage review for both source files. The third timed out with unresolved evidence links. Early termination makes the totals unsuitable for claiming efficiency gains.

### Line review and direct prohibitions

At 3c6debc add RELAY_TEXT_PASSAGES=1 to the restricted editing configuration. [Three paired trials](join-passages.json) passed independent checks including four old calls per trial on both sides. Relay completed two autonomously. Trial two paused at 30/32 checks because the reviewer lacked method or input visibility for two R009 checks. No trial stopped over unindexed sources. Relay used 2869996 tokens, 90 requests and 1376.135 seconds versus 131871 tokens, 9 requests and 46.549 seconds. Planning, work and inspection accounted for 29%, 34% and 37% respectively. The two changes were measured together on one task, so this cannot establish a general completion improvement.

### Separate history retrieval

At c2ab2f3 add RELAY_SEPARATE_RECALL=1 to the line review configuration. [Three paired trials](join-separated.json) passed independent checks and all four old calls per trial on both sides. Relay completed twice and timed out once. It used 2948654 tokens, 98 requests and 1601.462 seconds versus 131793 tokens, 9 requests and 46.672 seconds. Relative to the preceding Relay sample this was 2.7% more tokens and 16.4% more time, with the same completion count. The first worker requested two pages of history and one page of verification. Keep separate retrieval experimental.

RELAY_GUIDE_FIRST=1 together with RELAY_SEPARATE_RECALL=1 lets the worker request reporting guidance independently of the full table. On the paused second line-review trial with 30/32 checks passed, the returned guide body measured 6681 characters versus 39968 for the complete guide. This measures one follow-up response before routing instructions, without any change to the original assignment. It cannot predict total token savings.

### Instructions before tables

At 4aebb19 add RELAY_GUIDE_FIRST=1 to the separate retrieval configuration. [Three paired trials](join-guide-first.json) passed independent checks and all four old calls per trial on both sides. All three Relay attempts paused. Two encountered shared implementation warnings and one needed a smaller or less sensitive evidence submission. Each worker requested instructions (6801, 6801 and 6810 characters), and together they also requested five pages of history. Relay used 3023833 tokens, 96 requests and 1502.631 seconds versus 132122 tokens, 9 requests and 46.961 seconds. The detailed planner responses alone took 98.082, 97.897 and 107.027 seconds. Keep this option off by default.

A discarded planning format could represent only 3 of 72 candidate entries from the preceding line review and separate retrieval runs while reconstructing their full fields exactly. It saved 720 characters across 145748 characters of proposal output, before instructions. No live trials used that format.

### Overlapping mandatory readings

At 7922492 add RELAY_OVERLAP_READINGS=1 to the line review configuration, leaving separate retrieval off. [Three paired trials](join-overlap.json) produced correct deliverables and passed the four old calls per trial on both sides. Relay completed twice and timed out once. The second readings overlapped for 10095, 10266 and 10055 ms. These intervals are included in wall time. Relay used 3190003 tokens, 95 requests and 1551.441 seconds versus 131844 tokens, 9 requests and 56.277 seconds. The first worker requested the five-page archive twice and its last response did not complete before timeout. A foreground test also ran during part of trials two and three. These data do not establish an overall speedup.

Reconstructing the third guide-first trial's open workflow from the saved check, history, command, output and matching workspace observation yielded approximately 12400 characters. The command, output and workspace fingerprints matched. The sample passed sensitive-text screening but exceeded the old 12000-character per-case limit. For sealed checks the new admission test also measures the numbered case against the existing 16000-character request limit. No checks, evidence or citation requirements are dropped. New reports distinguish larger admitted cases, oversized cases and withheld sensitive material when encountered.

RELAY_RECALL_GAPS=1 clarifies when a worker needs to request the full history. RELAY_DEFINITION_CONTEXT=1 allows an exact, mapped definition with no checks of its own to remain in a combined review. In a simulation using nine saved goals with progress and reports cleared in memory, five could omit a duplicate criteria section (19541 to 28186 characters). All five live guides included all check IDs. This estimates prompt size only.

### Attached endurance test

Run `node benchmark/foreground.ts --smoke` for three samples or `node benchmark/foreground.ts --half-day` for 721 samples spaced one minute apart. This uses a fresh temporary project and a real autonomous goal. The driver approves once and starts its clock only after the worker starts. It checks each result, feed integrity, the approved document and workspace contents, then checks terminal completion and the saved goal. It does not answer questions or resume a paused goal. The initial smoke attempt timed out after 550 seconds in planning, before any readings. A self-link and two event order mismatches triggered separate rechecks. The current driver permits up to 1200 seconds for planning. This is separate from the scored task timeout.

The second attached smoke attempt (9ea0860 with RELAY_PLAN_RETAIN, RELAY_OVERLAP_READINGS, RELAY_PLAN_SOURCES, RELAY_LIVE_MATCH, RELAY_RECALL_GAPS and RELAY_DEFINITION_CONTEXT set to 1) paused before approval. Its corrected plan included an explicit start/end inventory including hidden files under R012. Review requested that same check for R011, which governed duplicate output. Both quoted the same sentence. Review now includes the separate meanings of shared source sentences when the assignment table fits within the existing context allowance. Interpretations must still be checked against the original.

For an independent consistency check, run `node benchmark/endurance-audit.ts foreground /path/to/relay-foreground-run` or `node benchmark/endurance-audit.ts background /path/to/relay-endurance-run`. Supply the parent folder containing progress.json. The reader recalculates every cumulative sum, validates observation windows, and checks final records and project contents. A live series, interrupted run or smoke exercise cannot confirm the required duration. These local checks do not authenticate the producer or prove deadlines more precisely than the sampling schedule.

The third foreground smoke trial used RELAY_PLAN_RETAIN, RELAY_OVERLAP_READINGS, RELAY_PLAN_SOURCES, RELAY_LIVE_MATCH, RELAY_RECALL_GAPS and RELAY_DEFINITION_CONTEXT set to 1. Planning took 281.001 seconds. The external observer checked 3/3 totals on schedule, but completion timed out 900 seconds after the final sample. Count this as a failed autonomous trial. The first turn cited unavailable references. Later reads could confirm final totals without establishing live behavior. Six worker turns began. Nine retrievals delivered 288738 characters. The 50 worker usage events alone reported 4898220 input tokens including cache and 32953 output tokens. These partial measurements exclude planning and inspection and are not a paired benchmark.

RELAY_RECEIPT_INDEX=1 is experimental. It enables an on-demand list of available current-turn references for Codex and a reminder for action checks in the verification guide. Index lookups do not validate claims, retain command output across turns or permit a saved file to substitute for interaction evidence. The half-day run launched at 8ee10cf includes the lookup but predates the action reminder.

### Looking up individual checks

RELAY_CHECK_LOOKUP=1 lets a Codex autonomous worker with progressive guidance ask for a group of up to twelve VER IDs without repeating the full proof table or earlier planning conversation. It also separates reporting help, full checks and history. No manual command is needed. A request outside the current assignment returns no details. This changes neither initial scope nor acceptance criteria.

Run `node benchmark/check-lookup.ts PROJECT...` on isolated saved benchmark projects to compare each open required check with the complete guide. With `--live` before the project paths the benchmark sends the verification context to Astra. Only use this with disposable non-sensitive test workspaces. Each side gets a fresh read-only medium-effort thread with the same question. The probe asks for the first check and then the last three, reversing the ordering of the two approaches. It compares exact IDs, versions, requirement, depth, governing IDs and first required proof instruction. The input is the already selected guidance. This does not measure selection by an autonomous worker or task completion.

[Recorded results](check-lookup.json) from the foreground smoke workspace and the first join-overlap workspace matched all 46 and 34 open required checks against the complete proof and governing data offline. Two other join-overlap workspaces had no outstanding required rows to compare. Four live questions per arm produced four exact answers each. Complete guidance used 99952 tokens (90662 uncached input) in 34.421 seconds. Targeted guidance used 52981 tokens (43691 uncached input) in 30.589 seconds. One targeted answer took longer. The foreground and background endurance trials were running concurrently. Keep the option off by default pending end-to-end results.

With RELAY_RECEIPT_INDEX=1 a verification worker now gets one automatic notice for the first eligible successful command taking at least 30 seconds with a nonempty measured output. The reference can still expire or be invalidated. Waits and polls do not generate additional command receipts. No command, output, or private path is echoed in the notice. In a separate live read-only Astra medium check, a single delayed read of a random UUID produced one signed result and the worker reported both its correct reference and exact value. Three usage updates reported 40407 input and 120 output tokens, including 26758 cached input tokens. This confirms delivery only. The ongoing foreground endurance and targeted lookup trials started before this change.

### Removing duplicate approved criteria

RELAY_LIVE_CRITERIA=1 lets a fresh, fully mapped autonomous handoff omit the display copy of the approved criteria when every pending required check is already included in the live worker table. This extends the existing display optimization to depth 3 and exact mapped context. It does not extend eligibility for combined final review. Expert checks, changed approvals, held work, corrections, missing mappings, advisory checks and outdated evidence keep the fallback. Approval still reads and verifies the entire stored plan.

Offline snapshots of the targeted lookup smoke and half-day foreground trials had 57 and 55 pending checks. Expanding the shared proof text and comparing each check ID, version, requirement, authority, level, method, expected outcome and complete proof policy with the current contracts found no missing or differing entries. In both trials the offer to combine execution and final review remained unavailable. Plan instructions measured 71487 versus 17104 and 63971 versus 17478 characters. The unchanged tables contained 44929 and 45895 characters respectively. These are replay measurements, not live token savings. Neither ongoing trial enabled the new option.

RELAY_RENDERED_METHOD=1 measures the body of a literal shell command separately from the space added by quoting it. The entire rendered method must fit within 4096 characters and the decoded command within 1600. Output limits, sensitive content checks, and review admission still apply. The authenticated method remains the unmodified command. Longer rendered forms need a traceable inline program. The tracer recognizes literal timeout wrappers and Python bytecode and buffering flags without executing the program.

A live Astra medium read-only test in a disposable project returned an exact random UUID. A 1578-character command rendered to 1634 characters retained its event reference. A 1616-character command ran and returned the UUID but was denied a reference, as intended. The foreground smoke monitor body measured 1570 characters and a reconstruction with double-quoted shell escaping measured 1652. The exact historical shell rendering was not retained. These tests do not establish end-to-end completion.

At 385c25d the fourth foreground smoke trial added only RELAY_CHECK_LOOKUP=1 to the third trial settings. The observer saw 3/3 expected totals by their deadlines. Planning took 402.397 seconds including a correction distinguishing a configured timeout from elapsed runtime. Relay paused with 2/57 required checks accepted after three worker turns. Count this as an autonomous failure. One history request delivered 32077 characters and no individual check lookup was observed. Worker usage alone was 2512703 input and 25952 output tokens across 28 updates. Independent execution inspection used 99639 tokens. The trial had fewer turns and ended differently than the prior timeout, so this is not evidence that targeted retrieval reduced total costs. The most common final gap required two independent methods and isolated controls.

### Shared evidence from two methods

RELAY_DUAL_PROOF=1 adds an experimental shared report for autonomous depth 3 and 4 checks that use worker findings. It separates their IDs from ordinary single-source groups. Full reporting, measured observations and human assessments remain available. The primary and secondary references still go through normal independent qualification per check, including separate controls. No approval or completion rule is changed.

In the fourth foreground smoke trial the first worker put all 19 applicable checks into groups with just one source. In a separate live read-only reporting probe using two IDs and synthetic CSV inputs, the first two attempts had no header convention in the prompt and the third specified it. All three restricted the worker to exactly two commands. One method was inadequate each time. The first proposed passes with a limitation and only one source, the next blocked both and the third grouped one claim while blocking the other. With the convention specified and the command cap removed, the worker inspected the files, ran two checks with good and faulty controls, and returned one group citing @E2 and @E3. This demonstrates reporting only, not a scored task or independent verification of those outcomes. Protocol tests separately exercise acceptance, missing evidence, duplicate references, fabricated events and reused control citations.

At 3627db6 the fifth foreground smoke trial used the previous lookup trial settings plus RELAY_RECEIPT_INDEX, RELAY_RECEIPT_CONTEXT, RELAY_RENDERED_METHOD, RELAY_LIVE_CRITERIA and RELAY_OUTPUT_QUOTE set to 1. The independent observer validated 3/3 totals on schedule. Planning took 240.270 seconds. The initial packet was 61303 characters, with 37658 duplicate criterion characters removed and all 52 initial contracts accounted for. Discovery added two checks. Relay qualified 17/54 after the first turn and 26/54 after the second. It timed out during the third turn, an autonomous failure. Worker usage was 1357912 input and 13554 output tokens across 24 updates. Execution inspectors consumed 94308 tokens. Differences in plans, sampled readings and terminal states preclude attributing the improvement to one option.

The initial monitor got a reference, but two checks mixed an inventory naming a protected folder with unrelated calculations. A separate timeout probe deliberately ran for 390 seconds and was killed. A terminated command cannot serve as a successful test. Subsequent guidance for negative and timing cases under RELAY_RECEIPT_INDEX advises recording the actual status, cause and timing in an observer that succeeds only on the expected outcome. Tests confirm receipt availability for a successful observer and rejection for unexpected outcomes. A usable receipt alone never certifies verification. The dual proof format, privacy guidance and boundary correction also postdate this trial.

At 1a0c4f3, join-checks.json records three matched join trials. Relay produced two correct outputs, one autonomously completed and one timed out at 550 seconds. The third stopped in planning when the critic disputed an accurate original delimiter without seeing the source. Relay used 1,421,017 tokens, 62 requests and 1,247.781 seconds against CLI's 132,042 tokens, 9 requests and 57.825 seconds with three correct outputs. The early stop makes a reduction against join-overlap inconclusive.

Replayed the third trial's pending strategy review with Luna in separate sessions, holding the saved plan fixed. Without sources it cleared on replay (4,864 tokens), so the original objection was intermittent. With verified originals it cleared (4,995 tokens). With only the in-memory reviewer example changed to a pipe delimiter it flagged R002 and described the exact mismatch (5,024 tokens). This tests the reviewer in isolation, with one sample per condition. It does not measure end-to-end completion or savings.

### Reordering checks with identical evidence

An offline packing probe reconstructed three groups of at least six checks from single-evidence shared packets in the join-checks sessions. This is a simulation of a queue for each identical evidence value, not a reconstruction of actual scheduling or a live quality trial. Using the production batch builder with automatic limits and no repairs or parallel workers, the 23-check group stayed at 6 packets (92,359 payload characters), the 25-check group went from 7 to 6 (99,916 to 91,684), and the 6-check group stayed at 1 (14,561). All original jobs remained present. Instructions, model tokens and runtime are outside this measurement.

The planner for review batches compares the original queue with largest-first ordering within contiguous identical evidence runs only. It retains the original unless both the number of packets drops and their total size does not increase. It skips parallel reviews, repairs, queues above 48, and explicit RELAY_SHARED_BATCH=0. Existing packet constraints, citation validation and individual decisions still apply.

### Scope check before the first proposal

In join-checks all three plans used a second proposal. Two were prompted by unresolved applicability between rules and features. One disputed the baseline delimiter. At c836d70 a [planning-only probe](join-scope-planning.json) with the same options ran the same join fixture with the updated scope guidance and verified reviewer sources. It reached approval without correction or any fixture edits. The planner including the independent reading used 46,615 tokens in 3 requests versus a mean 83,978 in 4 requests previously. Including one inspector request the new total was 53,701 tokens in 117.356 seconds. The detailed proposal alone took 95.591 seconds, producing 19,779 characters from a 31,152-character prompt. No scope correction was triggered, so this run does not measure reuse of individual review items. One planning probe cannot establish causation, implementation quality or end-to-end speed.

### Shorter planning records

With RELAY_PLAN_PACKET=1, initial extended proposals can explicitly select a single whole-quote part with no special review environments, views, rubric or scope definitions. Full rows remain available. The response is expanded before comparison, corrections and validation. Re-encoding the earlier nine-row proposal and restoring it preserved all fields by deep equality while reducing serialized characters from 19,779 to 18,571. Six rows qualified.

The [live planning-only probe](join-packet-planning.json) repeated the [scope trial](join-scope-planning.json) with only this setting added. Both reached approval in four requests without edits. The new proposal used eight short rows out of ten, with 16 examples versus 17 previously. Proposal generation took 95.481 seconds versus 95.591. Total planning consumed 54,969 tokens and 117.425 seconds versus 53,701 and 117.356. No demonstrated live benefit. Leave disabled. These runs did not execute either plan or establish semantic equivalence between independently generated proposals.

### Live correction during execution

Run `node benchmark/live-correction.ts` on Linux with script (util-linux), Node and an authenticated Codex installation. It creates a new temporary project, drives the actual terminal, approves once, waits for the first correct file, then sends a replacement value through live chat during execution. It checks the original objective, byte-identical approval document, explicit revision, decision history, current file, outstanding checks and the reopened checkpoint after exit.

The first harness waited for worker stderr that the interactive client does not forward and missed the correction window. The next trial used the saved approval and observed file as triggers. All 13 checks passed after the in-scope change but immediate exit left /exit in the saved pending queue. After deferring terminal completion, a fresh live run verified both values in sequence, a single approval, the authorized correction, all 13 checks and an empty pending queue after exit. A separate Adaptive regression injects a message during final inspection. This is one live autonomous correction, not a recovery-rate estimate or a 30-requirement trial.

### Thirty independent requirements in one live goal

Run `node benchmark/many-requirements.ts` with an authenticated Codex installation in workspace mode. The driver creates an empty temporary project, sends 30 independent exact-content requirements as one paragraph, checks for distinct binding requirement IDs before a single approval, and compares file names and bytes independently of Relay. It checks the original objective, unchanged approval document, stable IDs, verification coverage and completion in the saved checkpoint. Use `RELAY_FILE_EXAMPLES=1 node benchmark/many-requirements.ts` to try the local proposal when two independent readings agree with all the fully parsed source clauses. Ordinary planning remains available for unresolved or unsupported requirements.

Development measurements from isolated Relay projects using Astra medium, workspace access and read-only Luna review. Times span the planning start through the last inspection end. Counts from native usage records include all roles and cached input. The first and intermediate runs overlapped. These are single trials, not a simultaneous controlled CLI comparison.

| Relay version | Planning seconds | Seconds through inspection | Requests | Tokens | Exact files | Passed checks | Autonomous |
|---|---:|---:|---:|---:|---:|---:|---|
| Before list changes | 254.444 | 590.316 | 18 | 360037 | 30/30 | 61/61 | yes |
| Local proposal, ungrouped | 49.516 | 302.375 | 12 | 501688 | 30/30 | 266/270 | no |
| Local proposal, grouped and distinct predicates | 49.642 | 161.077 | 6 | 155782 | 30/30 | 270/270 | yes |

A separate development attempt was stopped before approval because it compared the permission display wording instead of using the existing workspace-only flag. The intermediate run marked 30 distinct direct checks as duplicates. After rechecking, four short results were compared against display labels. The final run separated the compiled predicates, kept all 240 counterexamples and 30 direct checks and used one discovery review. The separate short-output trace fix postdates the final run and was tested with an authentic observation, a copied label and changed file contents. Grouping and local proposal remain experimental. The default parser can now recognize complete rule lists and preserves the existing individual contract checks.

### Paired 30-requirement comparison

Run `RELAY_FILE_EXAMPLES=1 node benchmark/run.ts many` and repeat with
`RELAY_CONTINUOUS=1` added. Run `node benchmark/report.ts <campaign-directory>`
after each campaign. This supplemental case cannot replace a core task. The
report reopens each Relay checkpoint, reassesses completion and checks that
each exact clause has a distinct mandatory requirement with a passed direct
check. Missing or invalid saved work prevents final certification. External
file checks remain separate.

These campaigns overlapped on one machine using Astra medium, workspace
permissions and a separate read-only Luna inspector for Relay. Both Relay
variants used the experimental list proposal. The standard runner fixed
continuous execution off before that choice became an explicit recorded option.
Values are per-trial means, including cached input and all roles.

| Configuration | Correct | Completed correctly | Tokens | Seconds | Requests |
|---|---:|---:|---:|---:|---:|
| CLI paired with standard | 3/3 | 3/3 | 29578 | 13.51 | 2 |
| [Relay standard](many-standard.json) | 3/3 | 3/3 | 156854 | 167.33 | 6 |
| CLI paired with continuous | 3/3 | 3/3 | 29526 | 13.24 | 2 |
| [Relay continuous](many-continuous.json) | 3/3 | 3/3 | 182734 | 134.26 | 6.67 |

All six Relay sessions reopened with 30 exact matches, 270 passed checks,
zero gaps and no pending messages. Continuous execution averaged 19.8% less
time and 16.5% more tokens than standard reporting. Its third trial made
five worker requests instead of three, with 165713 cached worker input tokens
versus 81860 and 81755. Planner and inspector request counts stayed constant.
Both variants exceeded the 1.5× limits. Three repeats of one task cannot
establish a general speed advantage.

### Shared instructions for automatically observed checks

Run `RELAY_OBSERVATION_GROUPS=1 RELAY_CONTINUOUS=1 RELAY_FILE_EXAMPLES=1 node benchmark/run.ts many`.
This optional worker format shares the exact method, proof instructions and
repeated edge labels. It keeps IDs and values inline and falls back on mixed
governing rules, numerical limits, previous findings or misaligned methods.
No check is removed from the verification engine. Replaying a saved worker
request recovered all 270 original checks and their method mappings exactly.

| Three runs, means | Correct | Completed correctly | Tokens | Seconds | Requests |
|---|---:|---:|---:|---:|---:|
| Paired CLI | 3/3 | 3/3 | 29451 | 12.56 | 2 |
| [Continuous with shared instructions](many-grouped.json) | 3/3 | 3/3 | 122651 | 127.05 | 6 |

Each reopened checkpoint matched 30 requirements and passed all 270 checks.
The earlier continuous series averaged 182734 tokens and 134.26 seconds.
The difference includes a five-request worker outlier in the earlier series.
Comparing only the earlier two six-request runs (154126 tokens on average)
with the new six-request runs gives a 20.4% reduction. These are separate
development campaigns on one fixture. The new configuration used 4.16×
the paired CLI tokens, 10.12× the time and 3× the requests. Planning averaged
49.08 seconds. The broader target remains unmet.

### Starting the second reading from the preserved request

Run `RELAY_OVERLAP_READINGS=1 RELAY_OBSERVATION_GROUPS=1 RELAY_CONTINUOUS=1 RELAY_FILE_EXAMPLES=1 node benchmark/run.ts many`.
When every clause is independently parseable and there are at least six,
the existing optional overlap mode can start a separate read-only reader
before the first draft returns. The planner still receives both readings
for reconciliation. A short first draft cannot suppress that comparison.
Incomplete parsing keeps the existing decision based on source and draft.

| Mean per trial | Correct and complete | Planning seconds | Total seconds | Tokens | Requests |
|---|---:|---:|---:|---:|---:|
| Paired CLI | 3/3 | — | 12.66 | 29491 | 2 |
| Previous shared instructions | 3/3 | 49.08 | 127.05 | 122651 | 6 |
| [Shared instructions with overlapping readings](many-parallel.json) | 3/3 | 26.89 | 107.01 | 133632 | 6.33 |

The three readings overlapped for 21.497, 21.565 and 21.504 seconds.
All three reopened goals retained 30 exact requirements and 270 passes.
The first worker used four requests and 92334 cached input tokens. The
other workers used three requests each and about 60800 cached input tokens.
All three plans used two requests. Planning took 25.13% of elapsed time,
above the 20% target. The remaining gaps include 4.53× CLI tokens and 8.46×
CLI time. This is a supplemental development comparison on one task.

### Experiment retained outside the runtime — grouping compatible edits

In a disposable checkout of af74bee apply [the experiment](many-batch.patch)
with `git apply benchmark/many-batch.patch`, then repeat the overlapping
readings command above with `RELAY_BATCH_HINT=1`. The extra instruction
suggested grouping compatible edits, keeping independently witnessed reads
and checking the final inventory in the same model turn when feasible.

| Three runs, means | Correct and complete | Tokens | Seconds | Requests |
|---|---:|---:|---:|---:|
| Paired CLI | 3/3 | 29593 | 13.39 | 2 |
| Previous overlapping readings | 3/3 | 133632 | 107.01 | 6.33 |
| [Extra guidance](many-batch.json) | 3/3 | 145178 | 101.57 | 6.67 |

All three checkpoints reopened with 30 exact requirements and 270 passes.
The first worker used two tool calls including a separate final inventory.
The other two used three each. No exact duplicate tool calls were reported.
The 5.1% lower elapsed time came with 8.6% more tokens. This small sample
does not establish a repeatable advantage. The experiment was removed from
the runtime. A final inventory was part of the plan and remains required.

### Planning reliability across ten task categories

The [initial sweep](planning-ten.json) used one planning-only probe per
category. Run with Astra medium and workspace access via

```sh
RELAY_OVERLAP_READINGS=1 RELAY_OBSERVATION_GROUPS=1 RELAY_CONTINUOUS=1 RELAY_FILE_EXAMPLES=1 node benchmark/run.ts --planning-only rename group rotate clamp prefix lookup quota incident catalog peaks
```

Only rename, group, rotate, clamp and incident reached approval. Total
cost was 1,584,367 tokens, 137 requests and 2,797.908 seconds. The peaks
probe included the external scheduled producer, so its original input
changed during planning. This is recorded as fixtureUnchanged=false.
Future planning-only probes leave the feed static. Execution trials still
start the producer. Exchanges record primary planner wall time and text
lengths, excluding independent reader and reviewer prompts. One exchange
can contain multiple model requests.

The [focused rerun](planning-recheck.json) used the same command with
only quota, prefix and lookup after preserving internal example whitespace,
explaining forbidden examples and sharing confirmed empty project context
with the reviewer. A baseline observation cannot authorize a change.

| Task | Before | After | Tokens before → after | Seconds before → after |
|---|---|---|---:|---:|
| quota | stopped | ready | 161129 → 162914 | 456.653 → 467.335 |
| prefix | stopped | ready | 229007 → 172952 | 331.160 → 283.570 |
| lookup | stopped | ready | 145184 → 144796 | 335.964 → 310.166 |

All six starting fixtures were preserved. All three reruns still needed
three primary exchanges. These selected single trials cannot estimate
general reliability, prove causation or establish completion. Catalog and
peaks were not retested here.

Run `node benchmark/price-review.ts` for twelve live read-only Luna reviews
of the [archived pricing batch](price-review.txt). It changes only the edge
label between the correct and deliberately reversed examples, and alternates
guidance order. The [results](price-reviews.jsonl) show 0/3 correct negative
examples accepted before and 3/3 after. Both versions rejected all three
reversed examples. An earlier setup attempt omitted the single-ID output
constraint and failed to return the required ID. It was excluded before
running the twelve trials with the production constraint.

### Explicit confirmations during independent planning corrections

Repeat the focused planning-only command above with `RELAY_PLAN_RETAIN=1`.
The planner can explicitly confirm same-position entries whose targets
are retained and undisputed. Each reference is expanded before review.
Reviewer feedback maps to requirement positions through structured IDs.
A later independent strategy objection can receive a separate repair after
a different readiness issue, still subject to two repairs overall and one
per category. Planner exchange metrics count reconstructed fields, including
requirements and step fields as well as examples and decisions.

| Planning probe | Ready | Requests | Tokens | Seconds | Confirmed fields |
|---|---|---:|---:|---:|---|
| [prefix](planning-retained.json) | yes | 9 | 110725 | 148.675 | no repair |
| [lookup](planning-retained.json) | yes | 8 | 79686 | 165.579 | no repair |
| [quota, initial experiment](planning-retained.json) | no | 26 | 279542 | 538.829 | 54 then 12 |
| [quota, later dispute tracking](planning-retained-later.json) | no | 14 | 155095 | 373.036 | 15 |
| [quota, separate strategy repair](planning-retained-strategy.json) | no | 23 | 216434 | 430.024 | 33 |

All fixtures were unchanged. The last trial explicitly requested full
review items for disputed positions 1 and 2. Its correction took 102.188
seconds and 20444 response characters versus 161.984 seconds and 34127
characters for the first proposal. The reviewer still questioned whether
the checks exposed swapped arguments. These different exchanges are not a
controlled speed comparison. No run demonstrates better end-to-end
efficiency. Retention remains optional. A regression test covers the
distinct earlier readiness and later strategy failures in one review.

### Cross-batch review and live pricing verification

`node benchmark/joint-review.ts` replays the [archived first assignment](joint-review.json)
in fresh read-only Luna sessions and changes the expected argument order as
a negative control. [Twelve reviews](joint-review-results.jsonl) accepted
the original 2/3 times in isolation and 3/3 with the index of joint tests.
Both rejected all three reversed versions. The extra information costs
tokens. With RELAY_STRATEGY_PACKET=1 Relay includes it only when split
reviews have spare room. Assigned checks and proof details remain in place.
One [planning probe](planning-joint.json) reached approval in 226.502s,
72805 tokens and six requests. Only one of its three inspector batches had
room for the index, so the improvement cannot be attributed to it alone.

Run these in addition to the earlier planning-only probes:

```sh
export RELAY_OVERLAP_READINGS=1 RELAY_OBSERVATION_GROUPS=1 RELAY_CONTINUOUS=1 RELAY_FILE_EXAMPLES=1 RELAY_PLAN_RETAIN=1 RELAY_STRATEGY_PACKET=1
node benchmark/run.ts quota
RELAY_SHARED_OBSERVATION=1 RELAY_SHARED_WORKFLOW=1 node benchmark/run.ts quota
```

The second campaign also clarified which successful tests need explicit
reports and enabled the existing grouped report instructions in continuous
mode. Independent checks run the original eight examples and 68 supplemental
cases across all combinations of both flags at units 0–14, one million and
the largest safe integer. Tests catch an interior error missed by the eight
examples, as well as swapped arguments.

| Three runs per configuration | Correct | Completed correctly | Recorded tokens total | Requests | Seconds total |
|---|---:|---:|---:|---:|---:|
| CLI paired with initial run | 3/3 | 3/3 | 146628 | 10 | 55.255 |
| [Relay initial](quota-joint.json) | 3/3 | 0/3 | 1538102 | 61 | 1650.099 |
| CLI paired with shared reports | 3/3 | 3/3 | 176256 | 12 | 62.488 |
| [Relay shared reports](quota-shared.json) | 3/3 | 0/3 | 1368040 | 60 | 1650.148 |

Every Relay trial hit the 550s limit, so elapsed times are lower bounds
on time to completion. Recorded usage cannot include unreported work in
interrupted requests. In initial trial 2 only 19 of 71 checks passed before
follow-up. 38 edge and 12 workflow checks lacked reports. Shared trial 1
repeated a worker turn. Replaying its report showed two different reasons
for the same ID in a group requiring at least two entries. After this trial
series the format permits singleton groups while still rejecting duplicate
IDs. The singleton correction has automated tests only. No timing or
autonomous completion gain has been established.

### Shared workflow actions

[Quota replay](quota-packed.json) used the shared workflow configuration
with shared batches and overlapping reviews enabled. Repeated action lists
were referenced by index only when shorter. In an offline reconstruction
of 44 saved checks, all fields matched. The default packet limit took
8 batches and 123,790 characters versus 9 and 137,838 previously.
The larger optional limit took 4 batches and 84,403 characters.
These counts exclude instruction headers.

Across three live trials each, CLI finished three correct implementations
(176,874 tokens, 12 requests, 62.381 seconds total). Relay produced three
correct implementations but timed out three times (1,536,616 tokens,
56 requests, 1,650.040 seconds). Earlier shared reports took 60 requests
and 1,368,040 tokens. Fewer requests did not translate to cheaper runs.
Planning consumed about 51% of Relay time.

After this benchmark, static tracing resolved the first trial's constant
module path to main.cjs without executing the recorded command. The path
gap affected 36 checks. Only path resolution was replayed, so no additional
checks are counted as passed.

### Conditional measurements

[Three more paired quota trials](quota-measurements.json) at 34f7398
retained the packed workflow options. Both modes delivered three correct
files. Relay timed out three times (1,606,313 tokens and 58 requests versus
176,277 and 12 for CLI, 27.76 times the elapsed time). No speed gain.
Six checks remained unresolved in the first saved attempt. In the second,
a command containing a private directory name was ineligible as evidence.
The third had 63 pending checks at the cutoff.

Subsequent offline replay selected R004, the rule for the 30-cent result,
instead of the first sorted member R003. The same replay selected R008
for the charge cap, which still needs separate treatment for the
above-cap scenario. The named result contradiction checks and primary rule
selection postdate the trials. No live passes are inferred from replay.

### Bounded results and extended planning

Offline replay of the three saved charge-cap scenarios from quota-measurements
used synthetic observations. All three required the before and after fields.
215 cents becoming 200 passed the measurement check, while returning 215
failed. This tests measurement handling only. It does not establish that
a worker observed either value or that the goal completed.

[One planning-only probe](quota-brief.json) used the quota-measurements
options plus RELAY_BRIEF_PLAN=1 and temporarily appended planningAdvice
on extended initial proposals too (in autonomous.ts allow the existing
brief-plan flag to bypass the extended-detail advice omission). The plan
reached approval in 274.145 seconds and 114,340 tokens. The first detailed
proposal used 32,841 characters and a repair added 11,187. Prior planning
times were 221.556, 422.964 and 222.507 seconds. The extra advice was
removed after the probe. This single combined experiment cannot isolate
the effect of either instruction or establish a speed gain.

### Verification warning retest

[Three paired trials](quota-warnings.json) at b26cf1a repeated the
quota-measurements configuration. CLI finished 3/3 in 57.284 seconds,
143,517 tokens and 10 requests. Relay produced three correct files but
timed out 3/3 in 1,650.125 seconds, 1,460,644 recorded tokens and 60
recorded requests. Interrupted requests may have unreported usage.
No worker.unavailable event occurred, so the privacy notice was exercised
only in tests and offline replay. These trials cannot isolate its effect.

Planning consumed 844.272 seconds (51.2%). The gaps from the last worker
usage update containing a tool observation to cutoff were 194.695,
263.169 and 29.857 seconds. The first includes 81.553 seconds of inspection.
The others did not reach independent inspection. These intervals include
any ongoing generation or waiting and are not measurements of pure reporting
time. All 60, 68 and 65 checks respectively were still pending in the
saved checkpoints. No verdict on live clamp verification can be inferred.

### Numerical checks in shared workflow reports

With both shared workflow and shared observation experiments enabled,
combined reports can include measured challenges. Only the run, starting
state, ordered actions and corresponding member outcomes are shared.
Each numerical check must carry its own measurements, observation,
attempt and reason. Two-method checks remain outside this format.

Across the twelve saved quota trials from the shared, packed, measurement
and warning runs, 24 saved numerical workflow reports with measurements
were available. None within a trial shared the same artifact, method,
start and ordered actions. The first warning run also emitted eight
separate numerical workflows with different actions before timeout.
There is no demonstrated saving for these existing reports. Use the
ordinary format for distinct actions even if the command is the same.

### Interrupted model usage

The report checks native task starts, matching turn contexts and ends,
and the presence of response usage within each turn. The per-attempt
`usageAudit` records interrupted turns and turns with zero usage records.
The summary's `partialUsage` counts attempts on either side with missing
or uncertain accounting, including timeouts and errors. Measured totals
remain visible. Do not interpret an aborted turn as one additional billed
request or estimate missing tokens. Incomplete accounting prevents a
cost-limit pass, milestone or campaign certification. Historical reports
without the audit need reprocessing from the original logs.

Reprocessing quota-warnings found two interrupted independent readers
without any usage records in trial one and one interrupted worker in each
of trials two and three. Every other field of each recorded attempt
matched the earlier report. The six completed attempts in a separate
30-file run had matching boundaries and usage records. The audit cannot
detect an entirely missing log or reconstruct unrecorded provider usage.

### Targeted planning corrections

In the two independent-review corrections from quota-warnings, the
disputed positions were 8 and 6. In each, three joint test descriptions
were byte-identical to their prior entries at the same positions and did
not name a disputed requirement. Replacing only those six descriptions
with explicit confirmations produced the same fully expanded plans under
deep equality. The correction responses went from 8,454 to 8,043 and
6,964 to 6,504 characters (5.65% combined reduction). This excludes the
additional schema and instruction cost. It is an offline comparison,
not evidence of a reduction in live tokens or latency.

The existing planning correction experiment now accepts joint test
confirmations only for a targeted review with every requirement retained
and the same list length. Scope repairs still rewrite joint tests.
Decisions on implementation choices remain explicit.

### Read-only planner tool catalog

[Six guide planning probes](planner-tools.json) used the same revision,
model, effort, permissions, initial files and 12,405-character planning
prompt size. Run `node benchmark/run.ts --planning-only guide` with
`RELAY_PLANNER_TOOLS` set in order to standard, local, local, standard,
standard, local. Only the connected read-only planning server requests
fewer tools in local mode. No model instructions are replaced. Execution
uses its own configuration.

| Catalog | Ready | Input tokens | Total tokens | Elapsed seconds |
| --- | ---: | ---: | ---: | ---: |
| Standard | 3/3 | 51,894 | 54,992 | 80.620 |
| Local | 3/3 | 50,070 | 53,022 | 77.319 |

All six fixtures were unchanged and the native usage logs had complete
turns. One local probe still had 17,306 input tokens. The size of one
generated developer message varied between local runs. Do not rely on
the catalog to enforce access or assume a fixed saving. This is a
planning-only sample with a single task. It measures neither deliverable
quality nor end-to-end speed. Standard remains the default.

### Exact proposal experiment

Run `RELAY_SHARED_OBSERVATION=1 RELAY_SHARED_WORKFLOW=1 RELAY_LITERAL_CASES=1 RELAY_FILE_EXAMPLES=1 RELAY_EXACT_PROPOSAL=1 node benchmark/run.ts guide`.
The optional initial planner uses Relay's existing whole-source parser
and requires the model to confirm scope, path, exact bytes and example
verdicts. Nonempty directories, uncertain answers and mismatches fall back
to normal planning. Approval, full review, execution and verification stay
in place. No benchmark names or expected answers enter the planner.

| Three runs | Planner output tokens | Planning seconds | Total seconds | Tokens | Requests | Correct and complete |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Earlier generated cases](guide-examples.json) | 1613 | 47.227 | 123.904 | 237040 | 13 | 3/3 |
| [Exact proposal](guide-proposal.json) | 235 | 21.898 | 87.689 | 165960 | 11 | 3/3 |
| [Paired CLI](guide-proposal.json) | — | — | 28.983 | 86091 | 6 | 3/3 |

All six new attempts had complete usage. All three Relay checkpoints
reopened with ten checks passed and zero gaps. The earlier series is
historical and worker request counts also changed. The 54% reduction in
observed planning time does not establish a general speed gain. Fresh input
remains 107,910 tokens versus 10,540 for CLI. The task misses its cost limit.

### Approved exact execution

Run `RELAY_SHARED_OBSERVATION=1 RELAY_SHARED_WORKFLOW=1 RELAY_LITERAL_CASES=1 RELAY_FILE_EXAMPLES=1 RELAY_EXACT_PROPOSAL=1 RELAY_EXACT_EXECUTION=1 node benchmark/run.ts guide`.

This opt-in experiment retains model planning and approval. For a confirmed
single-file contract in an empty Linux workspace where every pending check
is direct, the existing Codex command runner creates the file exclusively
in workspace-write mode. A separate read-only command captures actual bytes
for the normal verification pipeline. No worker model call is made in this
case. The benchmark only accepts the absence of a worker session when the
option, runtime event, approved checkpoint, time range, actual file and
every saved observation agree. Replaying all three audits with an altered
request, wrong check count or invalid end time rejected all nine variants.

| Three runs | Completed correctly | Total tokens | Uncached input | Seconds | Requests |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Prior model worker](guide-proposal.json) | 3/3 | 165960 | 107910 | 87.689 | 11 |
| [Local execution](guide-local.json) | 3/3 | 42540 | 42303 | 24.149 | 3 |
| [Paired CLI](guide-local.json) | 3/3 | 86124 | 10557 | 30.506 | 6 |

The first development attempt checked for an empty directory inside the
sandbox, where protected mount points were visible. It fell back to model
execution three times (110.859 seconds total). The measured local version
checks the actual workspace before entering the sandbox, retains exclusive
creation inside and checks the resulting inventory again after readback.

All ten checks passed in each reopened session. Recorded total tokens
fell below the paired CLI, but fresh input was 4.01 times CLI. Planning
took 20.682 of 24.149 seconds. The experiment misses both of those targets.
One small task cannot establish general performance.

### Thirty independent literal files

Run the guide-local configuration with task many. Each column covers
three runs. Both Relay versions used the opt-in exact writer. The second
run shared the read-only connection across separate sandbox commands.
Its report predates a type-only annotation on the receipt array.

| Total | many-local.json | many-connection.json | CLI paired with shared connection |
|---|---:|---:|---:|
| Correct | 3/3 | 3/3 | 3/3 |
| Requests | 9 | 9 | 6 |
| Tokens | 78,710 | 78,656 | 88,561 |
| Fresh input | 72,936 | 44,442 | 11,703 |
| Planning seconds | 81.410 | 468.913 | — |
| Worker seconds | 37.609 | 4.959 | — |
| Elapsed seconds including approval | 140.207 | 494.326 | 39.964 |

All reopened Relay runs retained 30 requirements and 270 checks each.
In a separate alternating comparison of 30 read-only cat commands, median
time fell from 10.547 to 1.226 seconds over three samples per method.
The connection change applies only to readbacks. Cache differences and
planning delays cannot be attributed to it. Planning took 415.159,
26.997 and 26.758 seconds in the second series. Keeping all trials,
Relay took 12.37 times CLI time. Even the faster two runs missed the
1.5 times time target. These development results do not establish readiness.

### Paragraph coverage and first-token timing

many-paragraph.json repeats many-connection with the same flags and exact
ordered clause matching. Three runs retained all 810 checks after reload.
The discovery reviewer made zero requests (previously three). Relay used
60,781 tokens vs 88,906 for CLI, six requests each, 92.697 vs 44.869 seconds
including approval. Fresh input was 55,144 vs 11,974. Planning took 83.713
seconds. Total input savings do not imply lower fresh input or cost.

usageAudit.latency records native completed-turn duration and time until
the first token in milliseconds when both are available. Concurrent turns
overlap. Do not sum these to estimate elapsed time. The earlier 415.159s
plan included 392.508s before its primary reader's first token. The logs
cannot distinguish model, service and transport delays during that interval.

### Reading format experiments

Use the paragraph flags plus RELAY_QUOTE_READING=1 for many-quotes.json.
Readers may explicitly reuse an exact quotation as the complete requirement.
Raw responses remain archived. Expanded requirements go through the ordinary
review. Other wording, conditions, visual evidence and missing fields never
get inferred. This option is experimental and off by default.

| Three runs | Paragraph | Quote reuse | CLI paired with reuse |
|---|---:|---:|---:|
| Completed correctly | 3 | 3 | 3 |
| Requests | 6 | 6 | 6 |
| Fresh input | 55,144 | 56,359 | 11,662 |
| Output | 5,637 | 4,092 | 772 |
| Total tokens | 60,781 | 60,451 | 88,480 |
| Planning seconds | 83.713 | 66.225 | — |
| Elapsed seconds including approval | 92.697 | 75.267 | 41.633 |

Quote reuse retained all 810 checks after reload. Less output helped little
with total tokens because the extra instructions increased input. Time
remains 1.81 times CLI and planning accounts for 88% of Relay time.

many-pairs.json records a discarded intermediate design that requested
alternating filenames and contents from both readers. Any disagreement
forced full review. Despite correct file bytes in all three trials, two
timed out at 550 seconds. The 799,630 recorded tokens are a lower bound.
This format was removed and cannot be selected.

### Explicit review numbers

RELAY_REVIEW_NUMBERS=1 requests one integer per reviewed ID for offers
with at least 16 canonical four-digit checks. An ID such as VER-0017 is
reported as 17. Full IDs remain valid for local execution. No counts,
ranges, mixed formats, duplicates or missing checks qualify. Independent
inspection, per-check evidence and comparison with the approved obligation
snapshot still run separately.

Offline replay of the two completed worker messages in quota-warnings
reconstructed 60/60 and 65/65 IDs in order. Compact JSON array lengths
changed from 661 to 172 and 716 to 187 characters. Both underlying goals
timed out. This measures only one field, without live speed or token claims.

### Interrupted continuous steps

Run `node benchmark/recovery.ts --step-crash` to interrupt after the file
appears and a progress marker has been saved. Use `--reported-crash` to
require at least one reported step at the first interruption. Both use a
fresh temporary project, enable continuous execution and kill the second
process at worker startup. The probe checks the approval, plan, thread,
requirements, file identity by change time, and saved final checks.

The active-step trial passed 14 checks. The first reported-step trial
retained the step through two restarts but blocked six of 15 checks for
lack of pre-creation evidence. Relay now records an empty directory only
on fresh approval, bound to the workspace and specification. This proves
initial absence only. A resumed worker and reviewer still need current
evidence. The reported-step rerun retained one reported step through
both restarts and passed 16 checks without rewriting or reapproval.
The generated verification plans differed. These are isolated application
crashes, not proof of machine reboot recovery or a population success rate.

### Recovery in an existing project

Run `node benchmark/recovery.ts --existing-crash` in Linux. The probe
creates two files, requests a word replacement and interrupts the process
after the edit and again at the next worker startup. It checks both saved
comparisons against the original project, both files' final bytes and
change times, one approval and mandatory verification after recovery.

The live trial recovered twice with the same plan, found only marker.txt
changed, preserved keep.txt and passed 8/8 checks. Both resumed workers
received the original comparison. This tests application restarts only.

Relay stores the initial comparison in the authenticated goal on fresh
approval for eligible, fully inventoried workspaces with up to 64 entries in that original version. See the larger-project test below.
It compares paths, modes and content digests, excluding Git metadata.
Incomplete inventories, a different directory or approval, or an oversized
change list suppress this hint. The comparison cannot prove authorship,
temporary changes, command execution or successful verification.

### Larger project recovery

Run `node benchmark/recovery.ts --large-crash` on Linux. Each trial starts
with 102 files and one subdirectory. Relay replaces one word, then the
probe forces two process crashes. Both checkpoints must retain the initial
inventory. The final state must preserve all 101 other files and the
edited file's change time across restarts.

| Development trial | Saved checks | Outcome |
|---|---:|---|
| Expanded inventory | 8/8 | Completed, worker questioned file vs entry counts |
| Separate file and directory counts | 6/7 | Blocked for lack of continuous history |
| File identity observations and planning clarification | 8/8 | Completed with one approval |

Plans differed across trials. These results do not establish a recovery rate.
The last trial also checked both saved comparisons for 101 matching file
identities and one changed identity. The comparison uses device, inode,
change time, modification time and size. A replacement may be detectable
even with identical bytes. Matching metadata cannot prove uninterrupted
preservation. Explicit restrictions on actions still need appropriate evidence.

The live watcher keeps its 64-entry limit. Recovery uses the normal snapshot
limits (up to 1,500 files and 16 MiB total), a bounded directory scan and
a 256 KiB serialized inventory budget. If extra metadata exceeds the
budget, only the paths, modes and content digests are retained when they
fit. Incomplete inventories do not establish project-wide preservation.

### Cross-checking saved results and elapsed time

For every completed Relay trial, the report reopens the authenticated
checkpoint, verifies the original request and source copies, rechecks
the approved document, and compares the saved request hash against the
benchmark prompt. The final gate requires zero pending messages and gaps,
a clear completion decision, and agreement between terminal and reopened
requirement and check totals. Historical summaries without these fields
need regeneration from the original run directories.

Top-level planning, approval, worker and inspection spans must be ordered
and disjoint. Nested diagnostics do not contribute additional elapsed time.
Completed approved runs require one recorded approval interval and closed
spans. Incomplete work still counts to cutoff. CLI time cannot receive an
approval deduction.

An offline replay of guide-local, many-local, many-connection,
many-paragraph, many-quotes, many-pairs and quota-warnings retained 16
completed Relay trials with 3,540 recorded passes. Five timed-out Relay
trials stayed incomplete. These are repeated development experiments on
three inputs, not an independent campaign or a live performance measurement.

### Indexed source citations

Repeat the 30-file paragraph configuration with RELAY_PASSAGE_READING=1.
Both readers still receive the complete request and independently select
individual citations. They can provide full interpretations for contextual
or compound duties. Relay expands numbered references before reconciliation.
Only unique passages from an unrevised inline source qualify. The ordinary
approval, rule comparison and evidence checks still apply.

| Three runs | Previous quote reuse | Indexed citations | Paired CLI |
|---|---:|---:|---:|
| Correct and completed | 3 | 3 | 3 |
| Total tokens | 60,451 | 58,540 | 88,472 |
| Fresh input | 56,359 | 58,090 | 11,658 |
| Output | 4,092 | 450 | 792 |
| Elapsed seconds including approval | 75.267 | 38.106 | 41.079 |
| Planning seconds | 66.225 | 28.849 | — |

In many-passages.json all six reader replies cited every clause in order.
All 810 recorded checks passed after reopening. Each side made six requests.
After excluding 15 ms of approval time Relay took 0.927 times CLI time.
Fresh input was 4.98 times CLI input, and planning consumed 75.7% of Relay
time. These remain failures. This repeated supplemental fixture is outside
the core campaign. Indexed citations remain off by default.

### Planning transport and cached input

Use the paragraph flags, RELAY_PASSAGE_READING=1 and
RELAY_PLANNER_TRANSPORT=sdk for many-sdk.json. Add RELAY_LOCAL_FORMAT=1
for many-format.json, or select guide instead of many for guide-format.json.
The local format switch applies only to initial exact proposals and
indexed primary readings. The independent reader keeps its structured
response. Invalid JSON, duplicate keys and invalid shapes fall back to
structured review. No worker or verification permissions change.

| Three runs | Fresh input | Total tokens | Elapsed seconds including approval | Correct |
|---|---:|---:|---:|---:|
| Many, SDK | 59,777 | 60,227 | 32.097 | 3/3 |
| Many, SDK and local validation | 26,940 | 60,012 | 41.451 | 3/3 |
| Paired CLI for local validation | 11,829 | 88,673 | 40.675 | 3/3 |
| Guide, SDK and local validation | 11,343 | 44,196 | 27.490 | 3/3 |
| Paired CLI for guide | 10,567 | 86,146 | 34.301 | 3/3 |

Each local validation run recorded 10,880 cached input tokens for the
primary planner. Reopening confirmed all 810 checks for many and 30 for
guide. Planning consumed 68% and 85% of elapsed time respectively.
Many still exceeded the fresh-input limit. The earlier guide-local run
used fewer total tokens and less elapsed time despite higher fresh input.
There is no general speed claim. Both switches remain optional.

Run node benchmark/planner-cache.ts for the separate read-only SDK probe
in planner-cache.json. It alternates six independent calls with identical
text and differing schema settings. Only the three calls without enforced
formatting recorded cached input. All three of those responses declined
the proposal because the isolated prompt omitted the worker's access.
No response was approved or executed. Cache behavior can vary.

### Independent reader formatting experiment

`many-reader-format.json` repeats the `many-format.json` configuration with
`RELAY_READER_FORMAT=local`. For parallel independent readings with indexed
passages, Relay checks the returned JSON locally. Invalid format gets one
new isolated schema-constrained reading. Neither session sees the planner's
draft. Both attempts count toward usage.

Totals for three trials creating 30 files each, including approval time:

| Configuration | Uncached input | Cached input | Total tokens | Requests | Seconds |
| --- | ---: | ---: | ---: | ---: | ---: |
| Previous Relay | 26,940 | 32,640 | 60,012 | 6 | 41.45 |
| Experimental Relay | 17,664 | 41,856 | 59,934 | 6 | 32.44 |
| Paired CLI for experimental Relay | 15,346 | 72,478 | 88,683 | 6 | 40.63 |

All deliverables passed. Relay retained 30 requirements and 270 checks
per trial. The 34% decrease in uncached input mostly shifted input to cache.
Total tokens barely changed. Planning still consumed 23.50 seconds across
three trials. Cache availability and worker timing varied, so these runs
cannot establish a general speed improvement. This option remains off by default.

### Numerical report replay

Two completed worker replies from quota-warnings contained 14,485 and
15,760 characters of verification data plus 5,510 and 5,031 characters of
formal observations (Python JSON with default spacing). Neither goal
finished. In an offline transport experiment, flattening numeric probes
into confirmed rows preserved all 15 standalone numeric findings in a
decoder comparison with synthetic check metadata and no receipts. This
tests representation only. Workflows and unmeasured probes were excluded.

| Standalone numeric rows | Original compact JSON | Flattened compact JSON |
| ---: | ---: | ---: |
| 7 | 2,228 | 1,898 |
| 8 | 2,322 | 1,941 |

The new variant alone added at least 479 characters to each serialized
schema before any instructions. The savings of 330 and 381 characters
did not justify shipping it. These are character counts, not billed tokens
or a latency comparison. Keep the existing passes format. Future work
should address the collection of repeated evidence across the report
and formal observations rather than adding another model output shape.

### Ordered worker proof lists

Set RELAY_PROOF_TUPLES=1 to try an alternative to RELAY_WORKER_TABLE
in progressive autonomous handoffs. It uses the same text dictionary,
puts the contract fields in fixed order and writes canonical governing
requirement IDs as numbers within that list only. The original source,
expected results, prior findings, limits and stored records stay intact.
Full context requests retain the long form.

Run `node benchmark/proof-replay.ts < expanded.jsonl` with one complete
expanded check array per line. The replay decodes each selected compact
table independently and compares it with the original input. The December
development archive yielded 171 matching worker tables, including repeat
requests. One two-check table retained the existing representation.
Across the other 170 tables all 4,081 check rows round-tripped exactly.

| Format | Characters including legend |
| --- | ---: |
| Standard | 2,245,983 |
| Indexed | 1,775,577 |
| Ordered lists | 1,571,039 |

This measures serialized check tables, excluding other prompt sections.
It does not establish whether models follow shorter instructions equally
well or reduce actual tokens. Leave disabled pending live comparisons.

Campaign scoring requires the same recorded Relay source revision and
configuration across all attempts. A reviewer’s hidden-task count cannot
exceed the number of distinct prompt hashes absent from the public
development and supplemental suites. Renaming a public task or replacing
its fixture alone does not count. An unfamiliar hash alone cannot establish
independence or secrecy, so the outside assessment remains required.

### Live debugging trials with ordered proofs

Three paired trials per setting on clamp. See clamp-tuples.json and
clamp-scoped.json for the complete settings. Both use ordered proofs.
The scoped setting adds only RELAY_SCOPED_EDIT=1. The workspace permission
is unchanged, but Relay routes writes through a single-file editor and
limits shell commands to read-only access. Times include automated approval
waits of a few milliseconds. No attempts were discarded.

| Mode | Correct | Finished | Requests | Total tokens | Seconds |
| --- | ---: | ---: | ---: | ---: | ---: |
| Relay | 3/3 | 0/3 | 73 | 1,745,580 | 1,193.39 |
| CLI paired with Relay | 3/3 | 3/3 | 9 | 130,836 | 47.03 |
| Relay scoped | 3/3 | 1/3 | 65 | 1,231,106 | 1,005.13 |
| CLI paired with scoped | 3/3 | 3/3 | 9 | 130,803 | 46.16 |

The first three pauses involved missing evidence of temporary file changes.
The scoped runs paused over an unavailable result reference and incomplete
historical dependency evidence respectively. The third scoped completion
retained 28 passing checks after reopening. Planning alone consumed 371.86
and 387.86 seconds. Neither configuration meets the performance target.
There is no matched no-tuples arm here to isolate the encoding effect.

After these runs the scoped writer gained one warning per verification
turn when a successful command is unavailable for citation. The first
scoped retry referenced @E1 after embedding earlier scripts as arguments
to a new command longer than the 1600-character method budget. The warning
does not qualify any new evidence. Its live effect remains unmeasured.

### Live command correlation

clamp-history.json repeats the scoped comparison after the unavailable
receipt warning and live journal matching at 271de2f. All three Relay
outputs passed external tests. One timed out during inspection and two
paused. Relay recorded 100 requests, 2,678,064 tokens and 1,458.80 seconds
versus 9 requests, 132,409 tokens and 49.17 seconds for CLI. The timeout
has incomplete usage. Command matches appeared in live review prompts,
but the results show no autonomous improvement. Do not interpret text
equality as proof of the same execution or of complete history.

An earlier complaint about shell quoting carried into reviews of subsequent
commands. After this comparison, review inputs identify prior findings as
historical and mark strictly recognized adjacent quoted segments of a
literal shell wrapper. Neither annotation supplies a verdict or changes
the authenticated command. The new annotations have regression coverage
but no live comparison yet.

### Earlier findings and live command coverage

Run `node benchmark/retry-review.ts` for twelve isolated Luna reviews of a
single saved comparison. The script never executes archived commands. The
negative control changes only the last actual result, making it conflict
with the expected result and the assertion in the observed method.

In retry-reviews.jsonl, with and without the new context, all three altered
cases returned conflict and all three original cases remained unverified.
The original review required a complete command history. The supplied
recent calls did not establish it. Six annotated requests used 45,201
tokens in 83.12 seconds versus 44,586 in 76.58 seconds without annotations.
This comparison measures raw model responses, not Relay completion.

RELAY_LIVE_METHODS=1 with RELAY_SCOPED_EDIT=1 lets a newly approved
restricted worker supply a bounded view of all journaled calls for method
review. Each command must match an in-process, successful, read-only
observation. Any missing, failed, interrupted, overlapping, private or
truncated evidence keeps the ordinary partial history. No extra commands
or outputs are written to the Relay progress journal. Review inputs can
still appear in the model provider's session logs. Incomplete saved
histories are never reconstructed on restart.

### Live restricted command history

clamp-methods.json used 5005be7 with the scoped clamp settings and
RELAY_LIVE_METHODS=1. All three Relay outputs were correct, one completed
autonomously and two paused. Relay used 89 requests, 1,950,523 tokens and
1,209.90 seconds. CLI used 9 requests, 132,639 tokens and 45.40 seconds.
The scoped comparison without live methods also completed one of three,
with fewer tokens and lower time. These runs do not justify enabling it
by default.

Both pauses involved reviews citing workspace observation 9 alone. After
this run, the optional mode separates actual output keys from an explicit
workspace evidence flag. Relay reconstructs the cited set and still
rejects workspace-only support, including on retries. This subsequent
format change has unit coverage and is not included in the live figures.

### Workspace citation replay

Run `node benchmark/workspace-review.ts`. This replays one archived review
from clamp-methods, without executing embedded commands. The primary
observation was Relay's direct read of the edited file. The supplementary
observation included writer restrictions and kernel events. The negative
control adds a second filename to those events without changing the final
inventory. Each cell has three fresh Luna reviews, scored by checkedVerdict.

| Variant in workspace-reviews.jsonl | Original supported | Extra file supported | Tokens, 6 calls | Seconds |
| --- | ---: | ---: | ---: | ---: |
| 0 original | 0/3 | 0/3 | 42,998 | 63.95 |
| 1 split fields | 1/3 | 0/3 | 43,197 | 67.46 |
| 2 split fields with direct read guidance | 3/3 | 0/3 | 43,245 | 66.65 |

The third variant now runs under RELAY_LIVE_METHODS=1. The file read
establishes what Relay inspected. It cannot certify edit history. A
subsequent decoder check also rejects positive reviews denying use of
workspace evidence while citing it. No trial here measures autonomous
completion, end-to-end time, or savings from avoided retries.

### Live debugging with separated citations

clamp-citations.json repeats the live clamp-methods settings at 3531629.
All three outputs passed external checks. One finished autonomously with
33 checks verified after reopening. Two paused over possible temporary
edits, including uncertainty about sandbox directory events. Relay used
69 requests, 1,387,515 tokens and 1,089.08 seconds. The paired CLI used
9 requests, 131,220 tokens and 45.57 seconds. Autonomous completion did
not improve. Reduced totals in this sample do not establish a speed gain.

After the trials, the optional restricted writer began rechecking that the
target name points to the same device and inode with one link after file
readback. Only fully confirmed writer runs report the in-place write method
to the reviewer. This narrows evidence about the writer, without attributing
directory events or certifying actions by other processes. The live results
above predate the post-write identity check.

### First review guidance experiment

At b12b828, one planning-only probe each for clamp, prefix and lookup, with
identical options except RELAY_FOCUSED_REVIEW. All six usage audits were
complete and fixtures unchanged. Times include retries.

| Report | Ready for approval | Requests | Total tokens | Seconds |
| --- | ---: | ---: | ---: | ---: |
| planning-focus-control.json | 2/3 | 44 | 579806 | 869.00 |
| planning-focus.json | 3/3 | 39 | 508249 | 740.74 |

Lookup alone regressed from 267 to 368 seconds. Both focused clamp and lookup
tried to skip unrequested variants against mandatory targets and received
unrelated link advice. These probes precede the decision feedback fix.
One sample per task cannot establish a stable speedup or implementation quality.

At f968047, planning-decisions.json used the same focused settings. All
fixtures stayed unchanged, usage audits complete. Two plans reached approval
in 124 and 182 seconds. Lookup stopped before approval (380 seconds). It
resolved conflicting status codes by distinguishing the triggering conditions,
then exhausted the repair budget differentiating an attempted action from its
actual effect. Total 37 requests, 443843 tokens, 684.88 seconds. Lower totals
with a failed plan are not an equivalent-quality gain.

At a38a668 the lookup-only probe planning-effects.json reached approval in
186.45 seconds, 8 requests and 82571 tokens. Usage audit complete, fixture
unchanged. This is one fresh sample after changing guidance, not evidence of
a consistent speedup or a completed implementation.

### End-to-end lookup at 7a16cd6

lookup-effects.json uses the focused settings above for three paired trials.
CLI delivered 3/3 correct, 10 requests, 147164 tokens, 55.31 seconds.
Relay delivered 1/3 correct, finished autonomously 0/3, 63 recorded requests,
873231 recorded tokens, 1283.66 seconds. The timeout left one usage trace
incomplete, so Relay usage is a lower bound. The correct artifact timed
out after planning (272s), implementation (158s), inspection (111s) and
the beginning of a follow-up. Two other trials stopped before approval on
workspace baseline and deliverable verification coverage. The successful
single readiness probe did not predict reliable completion. Keep focused
guidance experimental. Do not count this as an acceptance campaign.
