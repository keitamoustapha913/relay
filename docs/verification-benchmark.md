# Verification method benchmark

The table below records the earlier benchmark. See the [updated run](transparency-benchmark.md) for the revised access, offline and privacy examples.

Run `node scripts/benchmark-methods.mjs` from the repository with Node 24 and a signed-in Codex CLI. This uses metered Luna requests. Run `node --test tests/adequacy.test.ts` for offline regression checks.

The benchmark sends synthetic tool events through Relay’s evidence handling, requirement checks, live lightweight Luna reviewer and final assessment. The access case tests the decision to exclude a feature. The other six test mandatory checks. It compares two methods for the same target, then replays each batch against its saved review cache. It exits unsuccessfully on an incorrect decision, a missing counterexample for a weak method, a changed replay decision or a new replay request.

| Task | Weak method rejected | Stronger method accepted |
| --- | --- | --- |
| Deletion | Look at visible rows | Query primary and replica storage by record ID |
| Backup | Check for the archive | Restore into empty storage and compare the entire source snapshot |
| Offline use | List cached files | Restart without networking and open the saved dashboard |
| Monthly report | Confirm the report exists | Independently scan the full ledger with explicit month boundaries, reconcile daily totals and compare all IDs and amounts |
| Privacy | Search for email addresses | Examine every page, image and metadata field for all three specified categories |
| File preservation | Read the exit code | Compare all original paths and content hashes before and after |
| Administrative access | Check whether the address contains an admin label | Inspect effective permissions and exercise anonymous and non-admin access |

## Observed results

The first run rejected all seven weak methods and accepted six stronger ones. Luna pointed out that two lists could match even if both missed the last day of the month. That run used 10,642 tokens across two requests. The revised report fixture specifies the independent date range and reconciles all 31 daily totals. The acceptance criteria stayed the same.

| Revised batch | Expected decisions | Luna calls | Total tokens | Elapsed | Extra calls on replay |
| --- | ---: | ---: | ---: | ---: | ---: |
| Weak methods | 7/7 rejected with counterexamples | 1 | 5,253 | 15.638 s | 0 |
| Direct methods | 7/7 accepted | 1 | 5,385 | 12.186 s | 0 |

These are single runs of gpt-6-luna at low reasoning effort. The times cover the review stage. Tokens include input and output. The benchmark exercises judgment on supplied evidence. It does not execute seven real applications, prove consistent speed or measure the cost of building them. A separate read-only Codex smoke test used a real file and observed command output to verify the two named contacts in a meeting guide.

The offline tests use controlled reviewer responses to isolate the decision rules. They cover changed test files, saved goals, mixed worker results, coverage gaps, blocked work, invalid responses, retries, counterexamples and recovery across the five goal modes. Older ledger tests use previously reviewed fixtures so they can continue to exercise propagation and evidence history independently.

## Phase 4AP results

The same offline case that failed in [4AO](transparency-benchmark.md) passed. The application started with the network disabled, dashboard 42 became ready and its three cards opened with their saved values. Listing cached files alone still failed. These are synthetic observations reviewed by a live Luna model. No real dashboard was built or launched.

| Benchmark | 4AO correct | 4AP correct | 4AO tokens | 4AP tokens | 4AO time | 4AP time | Calls per version |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Methods | 13/14 | 14/14 | 11,661 | 12,119 | 33.162 s | 37.160 s | 2 |
| Source inspection | 10/10 | 10/10 | 7,326 | 7,349 | 22.170 s | 20.953 s | 1 |

The two existing suites used 481 more tokens combined (2.5%). Replaying unchanged results made zero additional calls. Times are summed review durations. The table compares individual measured runs with the recorded 4AO baseline. It excludes development iterations and the new scope test. Timing and model decisions can vary.

During development, Luna sometimes treated a route's source as sufficient evidence for an access exclusion. Relay now requires a performed check and prevents an incidental source excerpt from independently removing a rule. The benchmark also previously treated the word “unavailable” anywhere in an explanation as an inspector failure, including “network unavailable.” It now checks the actual failure flag. The original 4AO dashboard rejection was a real scope objection.

### Same evidence with a different requirement

Run `node scripts/benchmark-methods.mjs --scope` for the additional metered test. Each pair uses the same synthetic tool output and identifies its own requirement in the report. One Luna request scored 6/6 in 14.945 seconds using 5,724 tokens. Replay used zero requests.

| Evidence | Accepted | Rejected for incomplete coverage |
| --- | --- | --- |
| Dashboard 42 opened offline | The saved dashboard | Every saved dashboard |
| Signed contract C7 contained a date | The signed contract | Each signed contract |
| January tax matched the approved rate | The January invoice | All monthly invoices |

The test requires each rejection to cite the correct rule. Relay can validate the citation and enforce the evidence checks locally. Interpreting what a rule means still depends on Luna.
