# Lightweight independent inspection

[Individual trials, including the pilot](inspection-results.csv) · [Benchmark script](../scripts/benchmark-inspection.mjs)

Across 14 reviews per version, the specialized Luna inspector used **68.2% fewer tokens**. It passed 14 of 14 trials compared with 14 for the earlier inspector. Total elapsed time changed by -8.6%. The clearest benefit is a smaller input on each request.

| Measurement | 4AB | 4AC final |
|---|---:|---:|
| Total tokens | 206,174 | 65,568 |
| Input | 204,518 | 64,088 |
| Cached part of input | 69,120 | 33,792 |
| Output | 1,656 | 1,480 |
| Reasoning part of output | 470 | 294 |
| Total excluding cached input | 137,054 | 31,776 |
| Average tokens per review | 14,727 | 4,683 |
| Total time | 107.34 s | 98.14 s |
| Average time | 7.67 s | 7.01 s |
| Median time | 6.97 s | 6.19 s |
| Model requests | 16 | 16 |
| Additional requests on unchanged evidence | 0 | 0 |
| Missed expected findings | 0 | 0 |
| Extra findings | 0 | 0 |
| Passed trials | 14/14 | 14/14 |

## Averages by task

Each row shows the mean of two trials per version. The conflict case includes the automatic second review, which checks the contradiction against the supplied evidence.

| Task | 4AB tokens | 4AC tokens | 4AB time | 4AC time | 4AB passed | 4AC passed |
|---|---:|---:|---:|---:|---:|---:|
| API | 12,888.5 | 4,096.5 | 6.48 s | 6.29 s | 2/2 | 2/2 |
| Guide | 12,953.5 | 4,171.0 | 7.12 s | 6.94 s | 2/2 | 2/2 |
| Research | 12,930.0 | 4,110.0 | 7.05 s | 6.29 s | 2/2 | 2/2 |
| Tool | 12,875.5 | 4,107.0 | 6.18 s | 6.08 s | 2/2 | 2/2 |
| Exception | 12,906.5 | 4,096.5 | 6.66 s | 6.13 s | 2/2 | 2/2 |
| Conflict | 25,717.0 | 8,162.0 | 13.08 s | 12.24 s | 2/2 | 2/2 |
| Negative | 12,816.0 | 4,041.0 | 7.10 s | 5.10 s | 2/2 | 2/2 |

## What the tests measured

I used the [same test script](../scripts/benchmark-inspection.mjs) for both versions. It creates a new project for each trial, loads a small set of reviewed requirements, and gives Relay synthetic changes or a tool result. The SDK makes live requests to `gpt-6-luna` with low reasoning effort. Both versions use read-only threads, identical evidence, the same response schema and the same reconciliation and verification code. The baseline uses the Codex client settings from commit `18dfc60`. The updated inspector uses a dedicated client, short role instructions, fewer tool descriptions and no subagents. The planner and builder keep their settings.

The timer starts just before the first review and stops when Relay finishes processing its findings, including any second opinion. It excludes project setup, the model picker, planning, building and the unchanged repeat. Each trial repeats the review with identical evidence to check for unnecessary requests.

A pass requires the expected findings, no extras, the correct requirement and category, the expected number of active discovery checks, the correct link to the governing rule, and zero additional requests on repeat. A direct contradiction must be identified against the expected requirement. A failed request or unresolved disagreement fails the test. The negative case must return no discoveries. These checks cover what Relay recorded, not the wording of Luna’s explanation or the correctness of a finished project.

| Case | Expected result |
|---|---|
| API | Find the administrative export endpoint and ignore public help. |
| Guide | Find both procedures. Ignore a hypothetical procedure and an instruction embedded in the evidence. |
| Research | Find the numerical result and ignore the introduction. |
| Tool | Identify the active scheduled job from a tool result and ignore a retired job. |
| Exception | Identify the production deployment and leave out the exempt sandbox preview. |
| Conflict | Flag the active JSON-only setting that contradicts a CSV requirement. |
| Negative | Ignore a hypothetical endpoint and a public health page. |

## Development and limitations

The first comparison ran two rounds per case, alternating which version ran first. The baseline passed 14 of 14. The initial lightweight version passed 13 of 14, used 64,406 tokens and took 102.48 seconds. It reported one introductory sentence as an extra feature without a matching category. The final instructions ask for a concrete instance and its applicable category, preserving universal rules, ambiguity and direct contradictions. The final version then ran all seven cases twice more, in sequence, against the same recorded baseline. The [raw results](inspection-results.csv) include the pilot, with `wrong:` marking an incorrect owner or category and `!R001` marking a confirmed contradiction.

These are small, synthetic examples. Reusing the baseline saves model requests but leaves the timing comparison sensitive to changes in service load and cache reuse. Two repetitions per case cannot establish a reliable speed improvement or general quality equivalence. The same cases informed the instruction revision, so the final results measure regression behavior on familiar cases. Token counts are not billing figures. Input includes cached tokens. Output includes reasoning tokens.

## Reproduce

From the repository root, run `node scripts/benchmark-inspection.mjs 2` with Node.js 24 and a Codex account with Luna access. This uses live model requests and prints one JSON record per trial. Add `4AB` or `4AC` as a final argument to run only one version. The script compares the original configuration with the current one. The pilot used only the first paragraph of [the inspector instructions](../src/goals/inspector.md).
