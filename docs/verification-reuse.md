# Phase 5AJ · Reusing verification

When a single autonomous agent has finished its work, it can compare the result with the approved plan in the same turn. It must describe the work and evidence for each step, identify every check reviewed and report no missing work. This applies across task types. The existing permission settings and approval process stay in force.

Relay compares the checks again after independent inspection. Every step must be mapped, the approved document must still match, and all mandatory checks must pass. Relay still checks for changed files, conflicts and missing evidence. A queued correction, incomplete review, changed obligation or unresolved finding prevents early completion. Higher-risk checks, human review, recovery, partial approval, Pair and Adaptive keep separate review.

A repeated summary can omit the details of an already accepted workflow or edge case. Relay preserves that evidence only when the check is current, the summary matches the accepted observation exactly and there is no new tool activity or supplied receipt. Changed observations, limitations and failures go through normal processing. This rule does not turn a failed or uncertain check into a pass.

## Live comparison

The [earlier measurements](guidance-results.csv) use the Phase 5AH comparison rows. The [new measurements](verification-reuse-results.csv) use the same [four tasks and procedure](guidance-benchmark.md#reproducing-the-comparison), with Codex, Astra medium, Workspace permissions and the standard Luna inspector. Original, Concise and Progressive describe how Relay supplies instructions. All three now use 5AJ.

Each file trial started in an empty directory and received one approval if ready. A pass requires the saved file to meet the prompt independently of Relay's assessment and Relay to report completion. The planning trials test the meaning of the extracted rules only. They do not build a queue or produce an explanation.

A work turn is one Relay request to implement, review or repair work. Each turn can involve several model requests. Usage records count the individual token reports across the file task's sessions, including inspector requests. Planning-only trials use the SDK's completed turns and do not record individual requests. Total tokens include cached input, new input and output. Inspector tokens are included once. Times are elapsed seconds per trial.

## Results

| Guidance | Task | Tokens before → after | Seconds before → after | Work turns before → after | New result |
|---|---|---:|---:|---:|---|
| Original | Notes | 206,895 → 178,521 | 60.0 → 52.5 | 2 → 1 | verified 2/2 |
| Original | Guide | 281,635 → 241,476 | 138.4 → 132.3 | 2 → 1 | verified 10/10 |
| Original | Export plan | 112,815 → 112,635 | 60.0 → 57.7 | — | Rule preserved, project needed |
| Original | Eclipse plan | 85,263 → 85,212 | 45.2 → 45.8 | — | Ready, optional diagram |
| Concise | Notes | 230,106 → 543,244 | 106.7 → 221.9 | 2 → 3 | verified 4/4 |
| Concise | Guide | 120,310 → 135,730 | 104.2 → 110.3 | 0 → 0 | planning rejected |
| Concise | Export plan | 148,046 → 106,364 | 68.7 → 69.2 | — | Rule preserved, project needed |
| Concise | Eclipse plan | 78,591 → 78,757 | 44.1 → 52.3 | — | Ready, optional diagram |
| Progressive | Notes | 198,869 → 174,789 | 94.2 → 90.6 | 2 → 1 | verified 4/4 |
| Progressive | Guide | 469,945 → 464,419 | 226.0 → 242.2 | 3 → 2 | verified 12/12 |
| Progressive | Export plan | 118,466 → 119,826 | 65.4 → 64.8 | — | Rule preserved, project needed |
| Progressive | Eclipse plan | 81,535 → 81,878 | 49.0 → 46.7 | — | Ready, optional diagram |

## What changed

* Progressive used 639,208 tokens across both file tasks, down 4.4% from 668,814. Work turns fell from five to three and usage records from 30 to 28. Elapsed time rose from 320.2 to 332.8 seconds. Fresh input rose from 93,331 to 95,618 tokens. A lower total here does not establish a lower bill.
* Progressive finished Notes in one work turn. The Guide needed a planning retry and an additional work turn. Only 11 of 12 checks passed after the first work turn. The unresolved check concerned the permitted ending immediately after the period. Relay kept it open and collected further evidence. The earlier Guide run had ten checks.
* Original finished each file in one work turn. Together they used 419,997 tokens and 184.8 seconds, down from 488,530 tokens and 198.4 seconds.
* Concise Notes grew from 13 to 25 usage records. The plan included an operational interface check even though the user requested text in a file. The inspector wanted evidence of that interface. The agent opened a viewer and needed another turn to resolve the evidence. This illustrates how an unnecessary obligation introduced during planning can still make verification expensive.
* Concise Guide stopped during planning in both benchmarks. This time Relay rejected the evidence or scope of a relationship for item 2 after one retry. No file was written. These trials cannot measure execution savings.

All three preserved the strict greater-than threshold and requested project context in the empty export workspace. All three kept the diagram optional and the writing quality open to judgment. The planning-only figures illustrate variation in a stage outside this change.

## Limits

One trial per cell, some overlapping, cannot establish typical speed or reliability. The baseline is historical. Main also gained a second backend between benchmarks. These runs used Codex throughout. Generated plans, number of checks, cache reuse and service latency varied. No task-specific shortcuts were added.

During the live runs, we tightened the final approval and obligation comparisons, preserved the original progress note and narrowed duplicate handling to summaries of structured evidence. The live figures include runs started before that hardening. The final code passed all 493 tests in each guidance configuration. Tests include contradictory evidence, changed files, changed checks, edited approval documents, incomplete coverage and new tool activity. The live file tasks are small and cannot establish equivalent quality on every type of work.
