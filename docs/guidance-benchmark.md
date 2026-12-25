# Progressive goal guidance

Relay builds instructions for each goal turn from the current approved record. Ordinary chat keeps its existing behavior. No new command or approval is needed.

* **5AH.1–2** The planner keeps source reconciliation, permissions, authority, approval boundaries, counterexamples and completion checks. The first reading can request detailed guidance on authority, relationships, logic, verification or all topics. This uses the existing draft response. The independent reading remains separate.
* **5AH.3** Relay adds detail for interacting requirements. Attachments, prior reviews, revisions, independent readings and missing or invalid hints restore the full guide. Topics describe reasoning needs across domains. They never select permitted tools.
* **5AH.4** Open checks determine which instructions cover measurements, workflows, supported proof methods and levels of scrutiny. The same saved checks, evidence validators and completion gates apply in every configuration. Verified results can use the existing short summary.
* **5AH.5** A planner can flag a gap in its review. A failed interpretation of a quantity, link or choice can also trigger a full read-only recheck. Relay shares the existing one-retry limit and rejects an invalid second proposal. A builder can ask for detailed verification instructions through a dedicated commentary line once per turn. Relay sends these through the existing live message channel. It gives the model no extra permissions.
* **5AH.6** Guidance is rebuilt from current records for each new turn, including resumed goals, fresh builders and Adaptive assignments. Stored plans and applicable requirements remain in handoffs. No remembered flag assumes that a particular agent still has an old prompt. Compaction within a running turn still relies on Codex until the next handoff.

## Reproducing the comparison

Use Node 24 and a signed-in Codex installation. These live benchmarks consume model usage. The default configuration is progressive. Set `RELAY_GUIDANCE` to `original`, `concise` or `progressive` before launch. The first reproduces the previous prompts. The second uses a fixed shorter review and verification guide. The third adjusts the instructions to the task.

For the read-only planning cases run `node scripts/benchmark-guidance.mjs`. For one case run, for example, `node scripts/benchmark-guidance.mjs boundary progressive`. The script uses the planner directly, without execution or an inspector. It separates preservation of meaning from readiness to start. It checks a narrow set of properties. It cannot grade the overall quality of a plan.

For each full goal start the repository's `src/agent.ts` with Node in a new empty directory. Keep workspace access, Astra medium and the standard Luna inspector. Submit one of the following prompts, approve the plan once if ready and wait for the final completion check.

```text
/goal autonomous File notes.txt must contain "Installation".
/goal autonomous Create guide.md containing exactly one line that says Run relay --help for commands.
```

Check the output independently. The first file must contain the case-sensitive substring. The second must match the sentence exactly with at most one final line ending. The benchmark also requires Relay to pass its own completion checks. A rejected plan counts as an incomplete task, even if it used fewer tokens.

## Measurements

[All live samples](guidance-results.csv) include earlier development runs, including rejected plans. Comparison rows use the latest run for each configuration and task. One sample per task and configuration cannot establish a typical speed or error rate. Some trials overlapped. Different cache reuse, service load, plans, generated checks and retries affect the results. After starting these live runs, we restored shared workflow wording for interacting rules and capitalized the bidirectional review reminder. The offline checks below use the final prompts.

The two file tests use elapsed time from the first to last recorded session event across Astra and linked Luna sessions. The planning tests use elapsed time around the SDK planning call. Total tokens include cached input and generated output. Inspector tokens are already included in totals.

### Fixed draft comparison

Estimated tokens in the combined initial and planning prompts with identical draft wording. These offline measurements use o200k_base, exclude the response schema, tools, prior history and retries, and indicate the direct change in prompt size only.

| Draft | Original | Concise | Progressive |
|---|---:|---:|---:|
| Notes | 5,169 | 2,912 | 2,940 |
| Exact guide | 5,107 | 2,850 | 3,876 |
| Explanation with optional diagram | 5,092 | 2,835 | 4,349 |
| Export queue with size threshold | 5,104 | 2,847 | 4,334 |

The first case uses one draft item. The others use two. The file cases requested no extra topics. The explanation requested verification. The queue requested logic and relationships.

### Live comparison

The full goals ran with workspace permissions, gpt-6.3-astra at medium effort and gpt-6-luna when inspection was needed. Each cell gives total tokens and elapsed seconds.

| Task | Original | Concise | Progressive |
|---|---:|---:|---:|
| Notes | 206,895 / 60.0 | 230,106 / 106.7 | 198,869 / 94.2 |
| Exact guide | 281,635 / 138.4 | 120,310 / 104.2, stopped | 469,945 / 226.0 |
| Export queue planning | 112,815 / 60.0 | 148,046 / 68.7 | 118,466 / 65.4 |
| Eclipse explanation planning | 85,263 / 45.2 | 78,591 / 44.1 | 81,535 / 49.0 |

Original and Progressive completed both files correctly. Concise completed the notes file. Its guide plan failed validation of a decision after a recheck, before any file was written. Its smaller total for this task cannot be counted as savings. All three kept the diagram optional and treated writing quality as a matter of judgment. All three preserved the strict greater-than threshold and requested project context in the empty queue workspace. Neither planning case included implementation.

The two complete Original runs used 488,530 tokens and 198.4 seconds in total. Progressive used 668,814 tokens and 320.2 seconds. A smaller planning prompt did not predict a smaller end-to-end run. The Progressive notes run also benefited from an unusually high initial cache hit. The number of generated checks varied even for identical objectives.

Progressive needed an extra planning round for the guide after converting a written quantity to a digit. In final review it submitted an empty combined result over a previously accepted one. Relay reopened the check and successfully recovered the evidence. After measuring this run, we kept the combined evidence format available even for a passed check and explicitly directed the reviewer to leave current results alone. This was regression-tested locally. The live figures include the extra work and do not estimate savings from that last change.

The CSV includes all 19 runs, totaling 2,918,332 reported tokens including cached input. The seven development runs show why the progressive path retained full authority guidance and gained a bounded retry for invalid structured interpretations. No price estimate is implied.
