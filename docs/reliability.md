# Planning reliability and completion review

The default combines 5AZ and 5BA. Use `RELAY_RELIABILITY=base npm start` to compare with the previous behavior. The other settings are `az`, `ba` and `both`. This setting is independent of evidence capture, planning depth and permissions. No new slash commands are needed.

## Planning

1. **5AZ.1** Invalid changes proposed by a model use the existing bounded planning correction. A damaged saved history or relationship record still stops review.
2. **5AZ.2** New autonomous plans constrain the history list to zero entries. Draft labels belong to the comparison between readings. Saved requirement IDs belong to revisions.
3. **5AZ.3** If a response repeats an initial draft mapping as a history entry, Relay can remove the duplicate locally. The source, target and explicit keep decision must agree. Ambiguous changes need review.
4. **5AZ.4** The planner uses the existing subject, action, object and relationship fields to distinguish a deliverable, its properties, the requested action, its destination and the verification method. A property of a specific result can link directly to it. Class-wide requirements retain scope checks.
5. **5AZ.5** The existing recheck revisits uncertain scope against source wording. The model resolves routine choices and records them. Missing labels cannot authorize exclusions. The independent plan reviewer receives only eligible IDs and can be asked once for omitted IDs.
6. **5AZ.6** The live trials record whether a plan reached approval. Regression tests cover initial drafts, conflicting mappings, saved history, local properties, global rules and omitted plan reviews.

## Completion

1. **5BA.1** Relay preserves source indexing limits in the review. Only the ordinary line-only outline warning on a verified work product can be informational. Missing references, large-document limits and actual reading gaps retain their existing checks.
2. **5BA.2** The original request must name the changed file. A current passing check for that request must directly observe the same file version as independent inspection. An incomplete scan, open finding, stale file or missing proof prevents this exception.
3. **5BA.3** If the file supplies a requirement, its exact quotation must account for the original bytes, allowing a final line ending. Every check for that requirement needs direct current evidence. Exact background citations remain context. Relay verifies saved originals and rechecks the live file before completion.
4. **5BA.4** Reviews with identifiable check IDs are validated separately against their observations. Compact confirmations require positive primary evidence. The full response format remains available for limitations and contradictions.
5. **5BA.5** Relay can request a full review of just the missing or malformed entries once. It keeps valid decisions, including failures. Duplicate decisions, disputed violations and unassignable batches cannot certify a pass. A transport outage still stops automatic retries.
6. **5BA.6** The regression suite checks that stale artifacts, partial quotations, conflicting IDs and unsupported claims cannot earn approval. The local benchmark pairs correct and faulty examples for files, JSON, CSV, command output and API responses.

## Benchmark method

The [six prompts, fixtures and independent checks](performance.md#live-comparison) match the previous run. The fresh baseline used commit `d47feea`. Codex CLI 0.180.0 and Relay used gpt-6.3-astra medium, workspace write access for execution and no interactive tool approvals. Relay used progressive guidance, all earlier optimizations and gpt-6-luna low as an independent reader. Each task had a new directory. A ready plan received one automatic approval and no further human help.

[Task results](reliability-results.csv) include the initial 30 attempts and three additional runs. [Model turns](reliability-turns.csv) contain the usage breakdown. The main sample uses the later attempts for the AZ-only API task after constraining strategy review IDs and both BA-enabled data tasks after adding full-source evidence handling. The earlier attempts remain labeled development. Other runs overlapped these refinements. The benchmark measures one attempt per task per setting, with concurrent service load and different plans. The final regression tests cover all settings on the same code.

Time sums individual task durations from launch to terminal decision. Token counts sum distinct model usage records including cached inputs and inspector calls. Correct means the independently checked deliverable met the benchmark. Finished means Relay cleared its completion checks or the CLI exited normally. Codex CLI has no equivalent Relay approval gate. Planning stops and pauses stay in the totals.

## Results with the affected trials rerun

| Setting | Model requests | Tokens | Summed seconds | Ready plans | Correct outputs | Finished |
|---|---:|---:|---:|---:|---:|---:|
| Codex CLI | 18 | 258,013 | 85.18 | N/A | 6/6 | 6/6 |
| Previous Relay | 76 | 1,645,810 | 1,169.70 | 5/6 | 5/6 | 1/6 |
| 5AZ | 89 | 1,886,914 | 1,097.88 | 6/6 | 6/6 | 1/6 |
| 5BA | 80 | 1,693,105 | 1,078.01 | 4/6 | 4/6 | 1/6 |
| 5AZ + 5BA | 75 | 1,557,278 | 1,039.81 | 6/6 | 6/6 | 4/6 |

## Original attempts for comparison

| Setting | Model requests | Tokens | Summed seconds | Ready plans | Correct outputs | Finished |
|---|---:|---:|---:|---:|---:|---:|
| Codex CLI | 18 | 258,013 | 85.18 | N/A | 6/6 | 6/6 |
| Previous Relay | 76 | 1,645,810 | 1,169.70 | 5/6 | 5/6 | 1/6 |
| 5AZ | 77 | 1,551,245 | 992.95 | 5/6 | 5/6 | 1/6 |
| 5BA | 78 | 1,636,589 | 1,042.93 | 4/6 | 4/6 | 1/6 |
| 5AZ + 5BA | 78 | 1,675,145 | 1,111.57 | 6/6 | 6/6 | 3/6 |

## Interpretation

With the reruns, the combined setting used 5.4% fewer total tokens and 11.1% less summed time than the fresh baseline. Fresh input rose from 337,012 to 341,625 tokens. The difference in total usage largely reflects cached input. On the first attempts the combined setting used 1.8% more tokens than the baseline. These figures do not establish consistent speed or cost savings.

The combined setting spent 349,738 tokens on planning, 1,067,793 on execution and 139,747 on inspection. It finished the guide, bug correction, number sorting and explanation. The greeting script passed all four external examples, but Relay could not link several findings to complete tool results. The HTTP handler passed the independent HTTP test, but Relay found its verification command too complex to establish several claims. Both remained paused.

All four Relay settings passed 537 automated tests each. Each also accepted five correct local examples and rejected the five faulty counterparts. These checks cover known failure modes and do not guarantee general quality equivalence.
