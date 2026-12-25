# Qualitative verification results for 4AQ, 4AR, 4AS and 4AU

Relay sends the original rules and numbered tool results before the builder's claim in a single Luna request. The response lists the relevant result numbers and a short observation before the decision. Relay checks those references against the current case, validates the cited rule for objections and rejects inconsistent decisions. Missing proof or conflicting reports keep the check open. A confirmed violation calls for correction.

The builder's account is visible in the same request. This design saves a second call and cannot guarantee a completely blind assessment. A valid reference establishes that the result exists. Luna still has to interpret its relevance and meaning.

## Measurements

| Suite | Correct | Tokens | Review seconds | Requests | Replay requests |
| --- | ---: | ---: | ---: | ---: | ---: |
| Method selection | 14/14 | 12,768 | 40.676 | 2 | 0 |
| Source inspection | 10/10 | 7,812 | 25.138 | 1 | 0 |
| Scope | 6/6 | 6,032 | 16.809 | 1 | 0 |
| Edge cases | 5/5 | 5,881 | 15.452 | 1 | 0 |
| Qualitative evidence | 12/12 | 7,513 | 30.413 | 1 | 0 |
| Total | 47/47 | 40,006 | 128.488 | 6 | 0 |

The first four suites used 32,493 tokens across five requests. Recorded earlier runs used 30,768 tokens across five requests (19,468 for methods and source inspection, 5,724 for scope and 5,576 for edge cases). This is an increase of 1,725 tokens or 5.6%. The edge suite now also checks the kind of decision. The new twelve cases have no previous baseline.

Times sum individual review durations. Some runs overlapped. These are development benchmarks using live Luna responses, synthetic observations and small generated projects. They exclude building an application. One run per reported suite cannot establish general accuracy or stable performance. The table excludes earlier development runs of source inspection, edge cases and qualitative evidence, which used another 21,213 tokens in three requests.

## How the new cases work

Each group keeps the builder's conclusion fixed, varies the tool result and checks the final status through Relay's verification workflow. The cases also check the evidence references, rule citation for objections and unchanged replay.

| Task | Violation | Unverified | Verified |
| --- | --- | --- | --- |
| Directory export | Link discloses an address | Link target inaccessible | No link or address anywhere in the export |
| Research | Both articles rely on a single survey | Source origins unavailable | Two independent primary datasets |
| Offline editing | Editing disabled offline | Only opening tested | Changes saved and reopened offline |
| Data processing | A required record is missing | Withdrawal list unavailable | Only the withdrawn record omitted |

The first run scored 11/12. Relay kept the missing record open as uncertain. The local consistency check treated an objection about coverage as incompatible with a violation. Relay now accepts a coverage objection as a violation only with a definite negative conclusion, a valid requirement citation, supporting observations and no unresolved assumptions. The same cases then scored 12/12.

## Reproduce

With Node 24, Python 3, Bash, cmp and a signed-in Codex CLI, run these metered commands from the repository root.

```sh
node scripts/benchmark-methods.mjs
node scripts/benchmark-transparency.mjs
node scripts/benchmark-methods.mjs --scope
node scripts/benchmark-edge-cases.mjs
node scripts/benchmark-qualitative.mjs
```

For offline regression checks run `npm test`.
