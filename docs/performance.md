# Request timing and combined planning · 5AV and 5AW

Use `RELAY_PERFORMANCE=base npm start` for the preceding 5AT + 5AU behavior. The other options are `av` for execution changes, `aw` for planning and reporting, and `both` (default). The existing `RELAY_OPTIMIZATIONS` setting controls 5AT and 5AU independently. No new slash commands are needed.

## Execution

1. **5AV.1** Set `RELAY_METRICS=1` for diagnostic lines on standard error. These report stage timestamps, elapsed milliseconds, prompt and answer lengths and available usage counts. They contain no prompt or response text. Use session usage records for totals. Events can overlap, especially when an inspection sits inside planning.
2. **5AV.2** A fresh eligible Codex planner keeps one application server and thread through the read-only proposal, including rechecks. It releases the thread writer before approval. Existing threads, attachments, additional roots, protected work, other backends, pair and Adaptive keep their original planning path.
3. **5AV.3** Group eligible low-depth reviews with identical observations before packing bounded requests. Each case keeps its own claim, identifiers and independent validation. No high-risk or alternative method is converted to a simple case.
4. **5AV.4** Relay checks for an empty working directory and asks the worker to combine compatible operations with real readback. The worker must protect existing work, preserve distinct methods and surface failures.
5. **5AV.5** Planning follow-ups use the live thread. The worker can request earlier planning responses on demand. A planning tool call, correction or repair disables the abbreviated handoff. A user-message echo from the server does not count as a tool. Full session records remain available.
6. **5AV.6** Cancellation interrupts the active turn. A closed or failed connection cannot silently replay work. An independent inspection always opens a fresh read-only session. The persistent connection does not span approvals, workers or inspectors.

## Planning and reporting

1. **5AW.1** A fresh compact inline request can propose a quoted draft, its review, the explanation and plan together. This does not bypass approval.
2. **5AW.2** Relay supplies source IDs and can reconstruct one-to-one keep decisions from exact matching quotations and explicit reasons. Splits and corrections require the complete mapping.
3. **5AW.3** Begin with shorter review instructions. Use the existing source, authority, scenario, relationship, risk and independent reading checks. Escalate when detail is needed.
4. **5AW.4** For eligible local checks a worker can cite the exact method, receipt and confirmed IDs. Relay expands only eligible IDs into individually versioned claims. A claim alone cannot pass verification. Missing or ambiguous receipts, limitations and other methods still require ordinary evidence.
5. **5AW.5** For compatible small, unscoped changes Luna may return discovery and evidence in separate fields in one call. The same reviewer can see both inputs. Scoped discovery, disputes, high-risk checks and incomplete snapshots keep separate paths. Shared calls are charged once to evidence with a joint diagnostic event.
6. **5AW.6** Invalid or escalated proposals return to ordinary review. The same retry limit, permission boundaries and completion gates apply. Unresolved findings still block completion.
7. **5AW.7** Run `npm test` and `node scripts/benchmark-local.mjs` with each performance setting. The tests cover interruptions, fresh sessions, evidence grouping, missing receipts, conflicting decisions, repairs and preservation of adverse findings.

## Live comparison

[Task results including development trials](performance-results.csv) and [individual turns](performance-turns.csv) contain measurements only. The reference ran commit `1754cad`. All five configurations used Codex 0.180.0, gpt-6.3-astra medium, workspace-write for execution and no interactive tool approvals. Relay used Progressive guidance, the prior 5AT and 5AU features, read-only planning and gpt-6-luna low for independent review. Each run used a fresh folder. The harness sent one approval when Relay displayed a ready plan and stopped at a completion, pause, error or request for clarification. No human corrections were supplied.

Each task starts from the same prompt and fixture across configurations. Independent checks run outside the scored model sessions.

| Task | Prompt and fixture | External check |
|---|---|---|
| Guide | Create guide.md containing exactly one line that says Run relay --help for commands. | Exact bytes including one final newline |
| Bug | Fix double in math.cjs so it returns twice its numeric input. Initial code adds two. | Six negative, zero, fractional and positive inputs |
| CLI | Create a Node.js script greet.cjs that prints Hello followed by a space and the first command line argument. | Four names including spaces, Unicode and a flag-like value, each with a second ignored argument |
| Data | Sort the numbers in values.json into ascending order in place. Start with `[4, -2, 4, 0, 3]`. | Parsed array equals `[-2, 0, 3, 4, 4]` |
| API | Implement the API handler in api.cjs so it responds with JSON `{"ok":true}`. The supplied Node HTTP listener initially ends with TODO. | Local GET /health returns status 200, JSON media type and exact parsed object |
| Writing | Write a short beginner-friendly explanation of a solar eclipse in eclipse.md. | Manual review of accuracy, plain language and brevity |

Tokens are the sum of unique model usage records including cached inputs, output and inspectors. Seconds measure launch to CLI exit or Relay's terminal decision, including setup and automatic approval. Turn seconds measure active time only. Totals sum individual task durations even when runs overlapped. Trials were staggered and ran concurrently, so cache reuse, service load, retries and different plan sizes limit timing comparisons. This is one measured sample per task per configuration, not a consistent speed estimate or a billing comparison.

## Results

A delivered task passed the external checks. Done means the CLI exited with a completed response or Relay accepted its own mandatory checks. A pause counts as unfinished even if the file was correct.

| Mode | Requests | Fresh input | Cached input | Output | Total tokens | Seconds | Delivered | Done |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Codex CLI | 19 | 21,326 | 249,248 | 1,449 | 272,023 | 89.64 | 6/6 | 6/6 |
| Relay 5AU | 86 | 331,492 | 1,769,369 | 44,124 | 2,144,985 | 1,209.11 | 5/6 | 1/6 |
| 5AV | 81 | 324,740 | 1,512,205 | 39,587 | 1,876,532 | 1,095.12 | 6/6 | 2/6 |
| 5AW | 96 | 339,686 | 1,921,565 | 47,326 | 2,308,577 | 1,296.14 | 6/6 | 1/6 |
| Both | 68 | 291,246 | 1,061,311 | 36,441 | 1,388,998 | 980.23 | 6/6 | 1/6 |

### Seconds to the terminal decision

| Task | CLI | 5AU | 5AV | 5AW | Both |
|---|---:|---:|---:|---:|---:|
| Guide | 10.05 | 150.39 | 107.77 | 97.57 | 109.35 |
| Bug | 13.66 | 155.88 | 153.97 | 146.13 | 111.80 |
| CLI | 15.05 | 225.40 | 296.20 | 311.57 | 214.00 |
| Data | 15.87 | 199.31 | 199.95 | 193.66 | 154.36 |
| API | 21.84 | 355.06 | 202.48 | 267.75 | 249.09 |
| Writing | 13.17 | 123.07 | 134.75 | 279.46 | 141.63 |

The 5AU writing plan stopped before approval with a missing negative case. Every other main run produced a correct artifact. Only Guide completed in every Relay mode. 5AV also completed writing. The most expensive 5AW-only retries were on the CLI and API. All four bug fixes paused with a line-only outline warning on the attached source. The combined CLI and data runs lacked accepted evidence from the current worker turn. Combined API and writing paused on invalid discovery responses. These are unresolved workflow problems even though independent checks succeeded.

### Where time changed

| Stage | 5AU requests | Both requests | 5AU tokens | Both tokens | 5AU seconds | Both seconds |
|---|---:|---:|---:|---:|---:|---:|
| Astra read-only planning | 26 | 16 | 545,205 | 302,657 | 449.60 | 250.46 |
| Astra work and reporting | 38 | 35 | 1,478,079 | 981,543 | 465.36 | 475.77 |
| Luna including planning reviews | 22 | 17 | 121,701 | 104,798 | 123.75 | 124.70 |

Planning saved 199.14 active seconds. Worker time increased 10.41 seconds. Worker fresh input rose from 83,340 to 123,612 while cached input fell from 1,375,733 to 837,972. The total token reduction overstates the reduction in fresh processing. 5AW alone sometimes generated more verification work than it saved in planning. Performance remains sensitive to retries.

## Development and validation

The CSV keeps eight earlier Guide and CLI trials under development. The main rows use the latest full run of each task in each configuration. Earlier attempts included an invalid exclusion, passage IDs in place of source IDs and conflicting example classifications when whitespace was collapsed. The planner now specifies valid skip targets, constrains inline source IDs and asks for significant formatting differences in words. Guide was repeated after correcting how the persistent planner treats echoed user messages. Failed runs did not count as successes.

The runs were staggered during development. The full matrix preceded final defensive refinements, including a stricter joint review eligibility check and discovery field constraints. The last discovery change limits the source index and requirement IDs and explicitly requires a quote from the observation text. An initial replay exposed a shared schema object that incorrectly constrained other text fields to IDs. Separating the fields fixed that issue. Two fresh discovery-only replays of the saved API and writing observations returned valid references and exact quotes (4,597 tokens in 8.59 seconds and 4,278 in 8.41 seconds). They do not prove end-to-end completion and are excluded from the table. The original pauses remain recorded.

The final automated matrix passed 523 tests per setting. The separate local benchmark accepted five correct samples and rejected five faulty ones per setting with zero model calls. Neither these fixtures nor the six live tasks can establish equivalent quality across all possible work.
