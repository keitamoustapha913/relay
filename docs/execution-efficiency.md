# Planning and execution efficiency

Phases 5BC and 5BD are selectable on main. Relay retains 5BB by default because fewer requests in the combined experiment did not translate into more completed tasks. These settings apply to autonomous goals using progressive guidance. No new slash commands or approvals are required.

| Launch command | Behavior |
|---|---|
| `npm start` | Previous behavior, equivalent to `RELAY_EFFICIENCY=base` |
| `RELAY_EFFICIENCY=bc npm start` | Shorter planning and reports |
| `RELAY_EFFICIENCY=bd npm start` | Request and conversation management |
| `RELAY_EFFICIENCY=both npm start` | Both phases together |

## 5BC changes

1. Ask for the shortest plan that explains the complete result, material decisions, tests and integrated check. Preserve the existing risk and scope checks.
2. Use shorter guidance for eligible initial readings with a small number of attached files and no flagged advanced topics. Preserve the source comparison. Expand on a retry. During a disputed strategy review, a reviewer can receive safe original examples to distinguish an existing interface from a new user obligation.
3. On the existing correction turn, the model can explicitly retain an unchanged requirement at its original position. It can separately reconfirm the previous steps, overview, understanding and mappings.
4. TypeScript reconstructs those fields and the full versioned verification records. The original source, the current plan and real tool receipts remain authoritative.
5. The worker can share one observation across individual successful findings. Each check needs its own outcome. Qualitative edge checks still require an attempt and justification. Workflow, measurement, failure, uncertainty and second-method reports retain the full paths.
6. Ask for a fresh review of the revised proposal even when fields were retained. Detect potential conflicts between a test and the available observation methods and require nonempty strategy scenarios, evidence and surfaces on correction. Revalidate before approval.
7. Measure the planning prompts, model output, retained fields, worker reports and independent delivery results.

## 5BD changes

1. `RELAY_METRICS=1` records numeric observations, distinct method/output pairs and file change events between usage updates. Worker checkpoints also report newly passed checks and current gaps. These are indicators of progress. A new tool result alone cannot prove a check.
2. Request compatible observations in one tool call, with separately identifiable results. Keep dependent actions and distinct methods separate. The model decides which operations can run together.
3. Supply up to 4,096 bytes of complete, small, nonprivate saved workspace text to the planner after checking the original records and content digests. Current behavior still needs current evidence. Preserve independently verified results and request only missing proof.
4. Choose whether to reuse the parent or start a linked worker. The estimate uses the observed context, cached fraction, rough handoff size, a 14,000-token startup allowance and up to an 80% cache discount. These are experimental estimates, not pricing. Low space or missing usage favors a fresh worker. A linked worker keeps its own history until reset.
5. During recovery, identify the open check IDs, versions, states and proof needed. Explicitly preserve passes unless changed or contradicted.
6. An exhausted recovery with identical unknowns and no new receipts, observations, discoveries or messages invokes the existing completion gate. It cannot remove a check or grant a pass. Existing retry budgets, evidence authenticity and independent reviews remain in force.
7. Compare requests, tokens, time, external correctness and autonomous completion separately.

## Main experiment

The [six tasks and checks](performance.md#live-comparison) use separate directories. Each setting ran once per task. The control used commit `4012762`. Codex CLI 0.180.0 and Relay used gpt-6.3-astra at medium effort and workspace write access. Independent Relay inspections used gpt-6-luna at low effort with read-only access. Relay received one automated approval for a ready plan and no further guidance. Jobs overlapped, with up to six control jobs and nine experimental jobs. Time sums individual launch-to-decision durations. Concurrent service load and different model decisions can affect timing.

| Setting | Requests | Total tokens | Uncached input | Seconds | Correct outputs | Finished |
|---|---:|---:|---:|---:|---:|---:|
| Codex CLI | 18 | 258,047 | 21,390 | 82.23 | 6/6 | 6/6 |
| 5BB | 62 | 1,041,422 | 318,481 | 852.03 | 5/6 | 3/6 |
| 5BC | 68 | 1,148,517 | 344,426 | 982.18 | 5/6 | 2/6 |
| 5BD | 83 | 1,808,675 | 310,935 | 1,130.28 | 6/6 | 4/6 |
| Both | 55 | 1,018,828 | 243,139 | 893.95 | 3/6 | 2/6 |

The combined run saved 7 requests and 22,594 tokens and took 41.92 seconds longer than 5BB. It stopped before implementing the API handler, data sort and beginner explanation. The greeting script passed the independent test but Relay paused for evidence. The function correction and guide passed both assessments. The CLI finish column counts a normal CLI return. Relay requires its own completion checks. Correctness uses independent output checks, including manual assessment of the eclipse explanations.

### Where time went

| Relay setting | Planning including plan review | Work and reporting | Independent inspection |
|---|---:|---:|---:|
| 5BB | 401.82 s | 303.57 s | 143.76 s |
| 5BC | 466.87 s | 301.61 s | 209.68 s |
| 5BD | 385.20 s | 473.91 s | 267.41 s |
| Both | 501.75 s | 209.56 s | 178.47 s |

The remaining seconds include startup and transitions. Combined planning used 25 requests, including eight independent reviews. Four correction turns retained 13 fields in total. The worker used 40 compact findings. Its five routing decisions included one fresh start. The new identical-gap guard did not trigger in this sample. Its effect on real workload frequency remains unmeasured.

Only the guide, function and greeting script produced independently correct outputs under every setting. On these three tasks 5BB used 32 requests, 557,002 tokens and 414.62 seconds with one autonomous completion. Combined used 39 requests, 769,741 tokens and 550.57 seconds with two autonomous completions. Early stops explain why the full-run totals can suggest greater efficiency.

[Task results](efficiency-bd-results.csv) include all first attempts. [Turns](efficiency-bd-turns.csv) group by model and sandbox, with all Luna turns labeled inspect. [Requests](efficiency-bd-requests.csv) separate planning critics by timestamp. Intervals include model, tool and transport time. [Stage measurements](efficiency-bd-stages.csv) use Relay timers. Planning character counts cover the main planner's text and exclude tool output, images, schemas and critic messages. Total tokens include cached input. No prompts or raw tool content are included in these exports.

## Follow-up validation

The main table contains the first 30 attempts. The [six supplemental runs](efficiency-bd-followups.csv) test planning corrections and do not replace any primary attempt. The original jobs started during development. Follow-up fixes also prevent replaying a checkpoint in a parent thread that already contains it and refine diagnostics. A full repeated comparison of the final build is still needed.

- The first combined sorting plan selected a test method unable to exercise behavior. Compatibility guidance was added during a correction, using the existing capability profiles. The 5BC repeat passed, but the combined repeat produced an invalid plan with empty test scenarios. The extended correction schema now enforces the same nonempty fields as the compact path. The next combined trial passed all 11 checks in 145.75 seconds.
- The API reviewer disputed the planned test interface. Initially an earlier source error could use up the first attempt before an independent review occurred, preventing the reviewer from seeing the starting example. The combined follow-up stopped before approval. The correction path now supplies eligible examples even if this is the first independent strategy review. The final request trace contained the original handler and the plan progressed to implementation.
- Both follow-up implementations passed an independent localhost HTTP request checking status, response content type and complete JSON. This external check cannot override Relay's own evidence requirements.

All four switch settings passed 554 automated tests each and accepted five correct local examples while rejecting five faulty ones. Run `npm test` and `node scripts/benchmark-local.mjs` with the desired setting to repeat these checks.

The 5BC API follow-up finished all 13 checks in 329.36 seconds. The final combined API follow-up used 21 requests and 585,041 tokens over 338.33 seconds. It paused after three work turns because the evidence still did not establish the required behavior to Relay. The supplemental trials confirm specific fixes and remaining limitations. They do not establish an overall speed gain.
