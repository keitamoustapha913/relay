# How Relay verifies a goal

A claim is one outcome that matters. A contract describes what would prove it. New goals record the contract during planning. The normal autonomous approval covers the plan and the checks. Default goals use the same policy with the existing automatic start. Plain chat and goals already approved before this release keep their previous workflow.

Use `/goal review` for the overall decision and `/goal review R001` for a requirement. Look for its CLM number, expected outcome, observations, reason, limitations and open concerns. The matching VER number is the check the worker reports on. One observation can support several claims if it actually demonstrates each one. The plan can contain extra checks for interactions and boundary cases.

## What changes with risk

| Level | What Relay requires |
| --- | --- |
| A1 | A direct, source-linked check with independent review. An example is reading a fixed document. |
| A2 | Evidence of applicable behavior, failure cases, boundaries and interactions. |
| A3 | Two independent methods plus a known correct example and deliberately incorrect examples using the same check in isolation. |
| A4 | A3 plus independent expert assessment of isolation, fault analysis and formal reasoning where feasible. |

The planner can propose more depth. Relay applies a minimum for recognized risks. The builder cannot lower the approved level. Planning and evidence review both use the original wording, with the conditions and exceptions. A requirement offering alternatives can be satisfied by an allowed alternative. A universal restriction applies to all covered paths, including ones discovered later.

Do not run destructive fault tests on real data. A3 and A4 require disposable fixtures. Where a safe test or observation is unavailable, the check stays open. A passing control alone cannot show that the check can detect a mistake.

## How to read a decision

| Decision | Meaning |
| --- | --- |
| SUPPORTED | The evidence satisfies the applicable contract in the observed scope. |
| CONTRADICTED | A supported observation shows a violation. |
| INCONCLUSIVE | Evidence is missing, conflicting or too weak. |
| UNSUPPORTED | A required capability, environment or reviewer is unavailable. |
| STALE | Evidence needs updating for this version or environment. |
| NOT_APPLICABLE | An authorized exclusion explains why the claim does not apply. |

Only supported mandatory claims count toward completion. A failed operation may indicate a broken test. That alone does not establish a defect. A later successful report cannot erase a tracked failure on unchanged files. Changing a file alone cannot close a failure either. Relay needs a fresh review. Repeated verification has one focused recovery per check, with a new opportunity after relevant changes. A blocked method or an exhausted recovery does not confer success.

## Evidence and trust

The collector observes completed Codex command and tool events. The builder can quote a result from its own turn. An invented JSON event in a reply cannot supply the in-memory receipt. Relay keeps method, output and line fingerprints, run identifiers, input versions, environment, findings and cited observations. Raw command lines and full tool output are not copied wholesale to the goal. The session can still include sensitive user messages or file names.

The local account holds a private authentication key under `$XDG_STATE_HOME/relay/verification` (normally `~/.local/state/relay/verification`). Keep this directory private and backed up with the session data. Moving only a session file to a different machine cannot restore trust. A missing key, invalid authentication tag, wrong storage slot or removal of protection from a known slot prevents loading the record. The original files, approval, requirement histories and tracked artifacts also receive separate checks.

This assumes a trusted Relay installation and OS account. An unrestricted process with access to that account can access its files. Use an isolated worker account or VM when running untrusted work. Local authentication cannot prevent someone who controls the account from replacing Relay, or guarantee freshness of a fully restored older system backup. The additional critical reviewer must keep its private signing key outside the worker environment.

For A4, configure `RELAY_VERIFIER_PUBLIC_KEY` before planning. It contains the independent reviewer's Ed25519 public key encoded as base64 SPKI DER. If missing, restart with the setting and request a new plan review. The reviewer's key fingerprint appears in the plan. Inspect the contract, observations and the underlying work independently. Only after agreeing with a specific evaluation should the reviewer sign the ASCII 64-character digest shown in the expert request, using Ed25519. The digest covers the run, bound report and verdict. Submit the base64 signature through `/goal resume expert <digest> <signature>`. This validates the evaluation and cannot waive other missing observations. Never give the worker a private key.

## Protocol cross-check

| Document sections | Implementation and evidence |
| --- | --- |
| 1–3, 5–7 | Reviewed parts become independent claims, combined checks and challenges in verification.ts. contracts.ts derives structured contracts. coverage.ts seals the core before work. autonomous.ts includes the criteria in the approved document. |
| 4, 8–9 | Twelve property types, source wording and method selection in contracts.ts. strategy-review.ts checks risky or compound plans. methods.ts brings governing rules to the evaluator. logic.ts and evaluation.ts handle exact expressions. |
| 10–12 | discovery.ts and inspection.ts reconcile paths. Profile declarations describe observation capabilities, not installed programs. The common event collector uses available command, tool and human observations. Workflow checks require a starting point, ordered actions and linked outcomes. |
| 13–14 | The strategy selects relevant rendered, semantic, geometric, behavioral, operational and experiential observations, environments and rubric questions. Each needs evidence. Human methods require the user's actual message. |
| 15–16, 28 | witness.ts challenges the citation checker. probes.ts exercises real disposable command and file fixtures and an event monitor. High-risk methods require observed positive and negative controls for the actual claim. The sample suite alone cannot qualify an arbitrary program. |
| 17–18 | evidence.ts, witness.ts, transparency.ts, protection.ts and record.ts connect observed output to execution, version, reviewer, configuration and saved state. |
| 19–23 | adequacy.ts checks direct citations, visible methods, contradictory evidence and independent review. adjudication.ts presents six outcomes. completion.ts blocks incomplete acceptance. |
| 24–26 | contracts.ts enforces risk floors. regression.ts tracks changes and unresolved failures. observations.ts bounds recovery. The review cache includes contract, method, inputs, observations and environment. |
| 27, 29–31 | adjudication.ts builds the explanation from the decision and its evidence. Final reconciliation checks the original sources and passages, mandatory checks, current versions, inspection findings, unresolved conflicts and unfinished approved steps. |

A profile describes the observations required from an available tool. Relay does not install a browser, device farm, database or desktop automation system. The plan can name these surfaces, and an available tool must show what it actually observed. A missing tool cannot be replaced with a screenshot or self-reported score. Source scans and file tracking are bounded. Changes outside the observed scope, qualitative misunderstandings and defects absent from the selected examples can still escape detection.

## Reproducing the checks

- `npm test` runs the deterministic regression suite.
- `node scripts/benchmark-protocol.mjs` runs the five isolated dry-run variants with no model request.
- `node scripts/benchmark-protocol.mjs --luna` also reviews four synthetic plans.
- `node scripts/benchmark-qualitative.mjs --protocol` tests contradictory, incomplete and supporting evidence for documents, research, offline recovery and data processing.
- `node scripts/benchmark-acceptance.mjs` builds an isolated goal with a prepared plan, executes a file read, checks it locally when eligible and checks restart, file changes and saved-record tampering.

The last three commands use a signed-in Codex account and consume tokens. Measurements are examples, not latency or accuracy guarantees.

## Phase 5 measurements

These are single runs on Node 24.24.0. The live evaluations used gpt-6-luna. Model tokens include input and output.

| Experiment | Result | Requests | Tokens | Elapsed |
| --- | --- | ---: | ---: | ---: |
| Five command implementations | Correct implementation accepted, all four faults detected with monitoring | 0 | 0 | 138 ms |
| Plan review | 4/4 correct, including a missing glossary and a calculator checking itself | 1 | 4,233 | 6.92 s |
| Document, research, offline recovery and data processing | 12/12 outcomes correct | 1 | 8,925 | 33.91 s |
| Replay of those same cases | Same 12 decisions | 0 | 0 | Not timed |
| Prepared two-claim goal with actual file I/O | Accepted, restored, reopened on edit, rejected after tampering | 1 | 5,258 | 8.89 s for evidence review |

The known-fault suite caught two of four faults using output and exit status, three after comparing file snapshots and four after observing filesystem events. The last fault temporarily changed the file and restored it. Failed monitoring, the wrong run identity and missing capability were separately challenged. These results establish detection for the selected examples only.

The plan and evidence experiments use synthetic cases. The file experiment uses a prepared approval and real file I/O. It isolates verification cost from generating a plan and building the deliverable.

A separate end-to-end autonomous terminal run created a one-line guide in an empty temporary workspace. The first planning test exposed excessive risk classification. A subsequent run produced the right file but left verification open. After correcting the handling of fixed artifacts and repeated evidence, the next run accepted all 11 checks over three requirements and two approved steps. Reloading the signed session retained the decision. Inspection alone used **21,086 tokens in three requests**. That is substantial overhead for one line. The low-cost isolated benchmarks do not predict the total cost of an autonomous goal.

## Verification efficiency in 5Q–5X

Relay uses a complete file observation for eligible low-risk requests of the form
“Create filename.ext containing exactly one line that says …”. The expected name
and text come from the original request. The file may have one final line break
or none. Spaces, punctuation, and extra blank lines matter. Each claim keeps its
own decision, version, evidence references, and recovery checks. A shared
observation never counts as two independent methods.

The local path is deliberately narrow. Relay checks the saved plan, direct tool
receipts, complete workspace snapshot, supported descriptions and file contents.
A different format, unfamiliar evidence, prior failure or higher risk can still
require Luna. An extra changed file, a scope rule or an unresolved finding keeps
independent discovery active. Failed or missing evidence can still block completion.

For other work, Relay shares identical material within a single request and
measures that request before splitting it. Each reply is checked against its
original case. The reader still starts fresh with read-only permissions. The
first discovery review stays separate so it cannot see the builder's judgments.
Use the existing `/goal review` details to see tokens for plan review, evidence,
discovery and disagreements. Local checks consume zero model tokens. Older
saved totals may predate the breakdown.

### Measurements against 9e1ca13

A new autonomous run of the guide task approved once and passed all 11 checks.
It used 8,427 evidence tokens and 4,176 discovery tokens, down from 21,086 to
12,603 (40.2%). This run exposed additional numbered-line and file-size formats.
After adding support, local replays of both plans and reports passed all 11 checks
with zero model requests. These replays used fresh temporary files and reconstructed
tool events from saved output. They do not measure another full autonomous run.

The paired tests below used the same benchmark drivers in both source trees.
Times measure evidence review only. The first row used real file reads and a
prepared plan. The other rows used real Luna calls with simulated tool outputs,
one request per row per version. Correctness requires the expected decision
for each valid, faulty and incomplete example.

| Experiment | Tokens before → after | Seconds before → after | Correct before → after |
| --- | ---: | ---: | ---: |
| Two claims, four file variants combined | 21,380 → 0 | 42.23 → 0.037 | 4/4 → 4/4 |
| Code function | 5,830 → 5,296 | 14.82 → 13.23 | 2/3 → 2/3 |
| API response | 5,637 → 5,185 | 12.04 → 11.42 | 3/3 → 3/3 |
| Frontend interaction | 5,765 → 5,159 | 15.20 → 12.12 | 1/3 → 3/3 |
| Qualitative tasks | 8,808 → 8,171 | 31.35 → 34.94 | 12/12 → 11/12 |

Neither version passed a faulty or incomplete example. In the first comparison
the optimized reader left a valid offline edit unconfirmed because the browser
was unspecified. Both readers also questioned the command-line evidence.
A follow-up named the observation source explicitly and clarified the guidance
on citing collection methods. These runs show sensitivity to evidence wording.

| Explicit source | Tokens before → after | Seconds before → after | Correct before → after |
| --- | ---: | ---: | ---: |
| Code function | 5,718 → 5,350 | 12.79 → 13.86 | 2/3 → 3/3 |
| Frontend interaction | 5,562 → 5,176 | 11.80 → 11.90 | 3/3 → 3/3 |
| Qualitative tasks | 8,925 → 8,098 | 38.78 → 33.35 | 12/12 → 12/12 |

Use `node scripts/benchmark-acceptance.mjs` with `correct`, `typo`, `blank`
or `trailing` to test the real file variants. Use
`node scripts/benchmark-qualitative.mjs --protocol` with `code`, `api`,
`frontend` or no task for the qualitative set. Add `--surface` to name the
simulated collection source. Luna calls are metered. Each comparison is one
sample. Speed and quality can vary, and the measurements exclude planning and
builder costs.

## Local verification for files, commands and data (5Y–5AA)

Relay can check precise, low-risk requirements directly. The expected value
comes from the original request. A builder saying that a check passed cannot
override a different result. These are examples of wording Relay recognizes.

| What to check | Example requirement |
| --- | --- |
| Text | File docs/guide.md must contain "Installation". |
| Markdown | File docs/guide.md must have heading "Install". |
| Original content | File notes.txt must remain unchanged. |
| File copy | File backup.txt must match the original contents of source.txt. |
| Directory | Directory docs must contain files ["a.txt","b.txt"]. |
| Command | Command "node check.mjs" must print "Completed successfully" and exit with code 0. |
| Time limit | Command "node check.mjs" must include "ready" and exit with code 0 within 500 ms. |
| JSON | JSON config.json field app.port must equal 8080 and preserve all other fields. |
| CSV | CSV people.csv column id must be unique. |
| Response | GET http://127.0.0.1:8080/status must return HTTP 200 and JSON field ready equal to true. |

Use one complete sentence per line. The automatic planning hints cover requests
up to 1,200 characters and individual rules up to 300 characters. General
requests still work. Relay uses the usual review process for unsupported
wording, higher risks and judgments such as whether an explanation is clear.

Relay reads eligible workspace files independently. Checks against original
content require a pre-work snapshot. Command checks use the recorded output
and exit code from the same execution. Relay does not rerun a command just to
verify it. A time limit needs an actual duration. For a supported GET request
Relay checks the status and the complete JSON response together. Missing,
truncated or ambiguous evidence cannot earn a local pass. Existing permissions,
approval, independent discovery and edge checks still apply.

### Benchmark results

Run `node scripts/benchmark-local.mjs` with Node 24 and curl. The default run
uses temporary files, a real Node command and a local HTTP server. The driver
wraps the results as simulated tool events for fixed approved claims. The
`--luna` option enables metered model review when local checks cannot decide.
For the baseline, copy the driver to the scripts directory of commit
`43ea6e3` and run it there with `--luna`.

Each row includes a correct example and a faulty one. Both report success.
The old version ran once. Times for the new version are medians of five runs.
Each new run used zero inspector tokens and judged all ten cases correctly.

| Test and planted fault | Previous inspector tokens | Previous time | Local time | Previous correct decisions |
| --- | ---: | ---: | ---: | ---: |
| Missing text | 8,998 | 16.261 s | 34 ms | 2/2 |
| JSON number stored as text | 9,002 | 15.129 s | 16 ms | 2/2 |
| Duplicate CSV ID | 9,063 | 14.876 s | 15 ms | 2/2 |
| Wrong command output | 9,121 | 16.969 s | 61 ms | 0/2 |
| HTTP 200 with incorrect ready flag | 9,286 | 17.329 s | 28 ms | 2/2 |
| Total | 45,470 | 80.564 s | 153 ms | 8/10 |

Both previous command decisions were inconclusive. Neither version accepted
a faulty example. The total is the median of whole runs. This measures
evidence review in isolation and excludes planning, building and discovery.

In a separate single autonomous run per version, the goal was
`File notes.txt must contain "Installation".` Both produced the required file.
The previous version used 9,232 inspector tokens in about 107 seconds and
stopped during discovery when a source quote included a trailing newline.
The new version completed in about 91 seconds using 8,852 inspector tokens
for discovery and an edge check. The plans differed, so these runs cannot
establish a typical speed improvement. A subsequent fix accepts a single
trailing line ending after validating the exact source quote.

## Local counterexamples and independent discovery (5AB–5AC)

An edge case describes a way the work might be wrong. Relay can use one
complete observation to check several such cases. Each check keeps its own
decision, evidence link and version. For example, a complete file containing
`Installation` rules out both an empty file and a file containing only
`installation`. A builder reporting success cannot override the actual contents.

This path applies to precise low-risk rules with one governing source.
A fixed file can be checked against its complete rule. Certain permitted
text alternatives can also be evaluated directly. A command or GET result
can rule out an incompatible outcome for the same invocation. A different
input still needs a real observation. Numeric boundary tests, linked workflows,
exceptions, contradictory reports and qualitative judgments retain their
existing evidence requirements and review path.

Relay still scans for changes independently. It can skip a Luna discovery
request when the approved rules explain the entire observed change, the
workspace inventory is complete and all checks have current local evidence.
Examples include a new text file containing only the requested phrase, an
exact file copy and a JSON update that preserves all other fields. An ID
uniqueness check alone cannot account for everything in a CSV file.

The saved review records the approved plan fingerprint, checks, paths and
content fingerprints. It grants no permissions and cannot replace a fresh
comparison. Missing initial inventory after a restart, extra files, changed
permissions, links, unexplained tool output or incomplete evidence prevent
this shortcut. The inventory covers the project working tree and excludes
Git's internal directory. It cannot certify external side effects. Existing
review limits on private and unavailable data still apply.

### Verification benchmark

Run `node scripts/benchmark-local.mjs --edges --luna` to include edge review
and discovery. This uses metered Luna requests. For the previous version,
copy the same script into the scripts directory at commit `222ef3c` with
dependencies installed. Without either flag the original offline benchmark
still runs.

Each row combines a correct and a faulty implementation. The driver prepares
one approved rule and one edge case, collects real file or process output
and wraps it as a tool event. Both reports claim success even for faulty work.
Planning and building are excluded. Results below are one measured comparison,
with the two runs overlapping in time. Model responses and timing vary.

| Case | Previous tokens | Updated tokens | Previous seconds | Updated seconds |
| --- | ---: | ---: | ---: | ---: |
| Text capitalization | 21,274 | 7,960 | 32.849 | 11.845 |
| JSON value type and preserved settings | 17,551 | 8,061 | 30.245 | 12.933 |
| Duplicate CSV ID | 21,523 | 11,888 | 36.124 | 18.004 |
| Wrong command output | 21,534 | 11,928 | 35.709 | 17.256 |
| Incorrect JSON in a successful HTTP response | 21,849 | 12,166 | 35.301 | 18.675 |
| Total | 103,731 | 52,003 | 170.228 | 78.713 |

Inspector requests fell from 24 to 13. Both versions rejected all five bad
implementations. A failed check or an explicit discovery violation counts
as rejection even when the violation retires the original checks. Two
baseline rejections also had unresolved discovery requests. The baseline
accepted three good cases and left the good JSON and command cases undecided.
The updated version accepted all five good cases with no pending reviews.
Only the good text and JSON cases used zero inspector tokens for the entire
review. The updated benchmark followed a fix for a reviewer quoting the
serialized text field. Relay now accepts that form only on an exact match.

Separately, a live autonomous run of `File notes.txt must contain "Installation".`
on the baseline passed three checks in 96.9 seconds with 9,230 inspector tokens.
Two updated runs passed two checks each, using 4,124 and 4,015 inspector tokens
in 85.3 and 90.6 seconds respectively. Extra command output still required
discovery. The generated plans differed. These wall times include planning
and execution, while token counts cover only inspection. No general speed
guarantee follows from this sample.

## Routine observations and evidence reuse (5AD–5AE)

Relay compares supported command results with its own view of the project.
For example, it checks the byte and newline counts from `wc`, selected
`stat` fields and file fingerprints from `sha256sum`. The current file,
command, location, permission context and output must agree. A missing-file
message before creation can be explained by a complete starting inventory
and a later verified file. A message saying “Saved” cannot establish a pass.
Only narrowly recognized operations qualify. No shell text is evaluated.

These rules work across project types. They do not interpret arbitrary shell
scripts, database queries, test summaries or network responses. Changed files
and unsupported results remain available for independent review. If the
sequence is known, the reviewer receives the relative order of tool results
and subsequent file versions. Historical effects still matter.

Repeated identical direct reads in one turn can share the latest authenticated
receipt. They cannot count as two independent methods. With current evidence
for every required result, the builder gets a shorter review listing each
target and observation. It must still compare them with the approved plan.
Invalidated checks, failed methods, incomplete scans and new requirements
retain the ordinary verification path. Relay can send one reminder per turn
after consecutive identical reads or failures. The model controls its commands.
The reminder does not veto required repetitions or grant additional access.

### Diagnostics benchmark

Run `node scripts/benchmark-local.mjs --routine --luna` with Node 24, GNU
coreutils and curl. Model requests are metered. To repeat the baseline, copy
the script into the scripts directory at commit `29517de`. The same driver
runs both versions against real outputs wrapped as tool events. Each task
includes a correct implementation and one defect. Both report success.
The first four pairs each include four additional diagnostics per case,
including a repeat. The HTTP pair has none and serves as a control.
This measures evidence and discovery, excluding the cost of building.

| Case pair | Previous tokens | Updated tokens | Previous seconds | Updated seconds |
| --- | ---: | ---: | ---: | ---: |
| Text file | 7,986 | 7,958 | 11.337 | 13.720 |
| JSON configuration | 12,213 | 8,028 | 19.018 | 12.731 |
| CSV records | 8,101 | 11,933 | 13.165 | 21.721 |
| Command output | 16,396 | 11,943 | 27.713 | 19.202 |
| HTTP response | 12,118 | 12,165 | 17.430 | 18.071 |
| Total | 56,814 | 52,027 | 88.663 | 85.445 |

In this single comparison, inspector calls fell from 14 to 13. Both versions
rejected all five defects. Two baseline rejections had unfinished discovery,
and the baseline incorrectly rejected the working command. The new version
made ten correct decisions with no pending reviews. The correct text and
JSON tasks used zero inspector tokens. Finishing the review of failed cases
can cost more. The changes do not demonstrate consistent speed gains.
The comparison preceded follow-up improvements to handling earlier absence
messages, serialized quotes and review timing.

### Live autonomous comparison

The same prompt, `File notes.txt must contain "Installation".`, ran in fresh
temporary folders with workspace permissions and one approval. Both the
baseline and final build produced the correct file and passed both checks.
These totals include cached input. The first three rows group the main
Astra thread's recorded requests by stage. Luna ran separately.

| Activity | Previous tokens | Updated tokens |
| --- | ---: | ---: |
| Reading and planning | 77,506 | 77,591 |
| Builder work | 74,647 | 102,463 |
| Final review | 86,752 | 28,536 |
| Independent inspection | 4,022 | 0 |
| Total | 242,927 | 208,590 |

Time fell from 75.49 to 69.87 seconds. The updated builder made an extra
request during implementation. Final review used one request and no tools,
down from three requests and two tool calls. The initial absence and the
verified new file were both accounted for locally. The plans and tool choices
varied, so this is a single comparison and not a prediction of cost savings.

Three interim development runs used 240,491, 213,176 and 309,402 total
tokens respectively. The first passed. Two paused despite a correct file.
One uncovered an exact serialized quote including the filename. The other
treated an earlier absence as a current violation. Both cases now have
regression tests. Unsupported diagnostics can still require model review.
