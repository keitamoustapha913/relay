# Planning depth and shared evidence · 5AT and 5AU

Both changes are enabled by default. To compare behavior, set `RELAY_OPTIMIZATIONS` to `reference` (5AS), `planning` (5AT), `evidence` (5AU) or `both`. For example, run `RELAY_OPTIMIZATIONS=planning npm start`. This adds no commands or approval steps.

## Planning

1. **5AT.1** Choose detail using the draft, original wording, risk, references, review needs and existing work. No extra model call makes this choice.
2. **5AT.2** Compact planning allows short records for simple, directly quoted structural requirements. The planner can always use a complete record.
3. **5AT.3** Standard planning requests concise, complete records with explicit test scenarios, surfaces and evidence. Extended planning retains the previous format for more involved work, independent readings, pair and Adaptive modes.
4. **5AT.4** Expand short records before the existing source, coverage, risk and approval checks. Invalid short records go through the existing repair path with the full format. Saved plans retain their normal representation.

## Verification

1. **5AU.1** Share eligible complete reads of the same artifact within a review after checking each observation.
2. **5AU.2** Reuse facts about identical text, including bytes, lines, comparisons and parsed JSON or CSV. Measurements describe the observation only.
3. **5AU.3** Apply each approved check separately, including its scope, method, required evidence and edge cases. A shared observation alone cannot pass another check.
4. **5AU.4** Keep local checks where the expected result can be established independently. Send outstanding cases to Luna. Simple batches can hold up to 18 cases instead of 12 within the existing 16,000-character batching limit.
5. **5AU.5** Allow short positive confirmations with case-specific facts, explanation and citations. One observed line can be cited for every item only with explicit confirmation and a valid reference in that case. Disagreements require the full response. Full evidence validation still runs. Shared facts expire after the evaluation. Existing change, contradiction and prior-failure checks remain in force.
6. **5AU.6** Compare correct and faulty results separately, including missing reviewer access. See the [fixture results](depth-defects.csv).

## Five configurations

[Task totals](depth-results.csv) and [turn breakdown](depth-turns.csv) include cached input, output and Relay's independent reviewer. Total tokens measure traffic, not price. Elapsed seconds span first through last recorded session event per task, excluding launcher startup and shutdown. Times below sum two tasks per column. Some runs overlapped. Each cell represents one run per prompt, with varying service latency, cache reuse and retries.

Codex CLI 0.180.0 and Relay used gpt-6.3-astra medium, empty workspaces, read-only planning and workspace-write execution with networking disabled. Relay used progressive guidance, immediate approval when ready and gpt-6-luna low for independent inspection. CLI received a planning-only instruction on the two interpretation controls.

| Configuration | File requests | File tokens | File seconds | File checks | Planning tokens | Planning seconds |
|---|---:|---:|---:|---:|---:|---:|
| Codex CLI | 5 | 70,881 | 14.66 | Exact files | 28,059 | 13.54 |
| Relay reference | 21 | 441,369 | 258.27 | 15/15 | 84,739 | 94.54 |
| Planning only | 17 | 256,875 | 176.93 | 16/16 | 84,667 | 90.59 |
| Evidence only | 16 | 238,068 | 170.00 | 16/16 | 84,982 | 97.77 |
| Both | 16 | 237,264 | 163.74 | 17/17 | 84,888 | 95.23 |

All five produced identical final file bytes on these prompts. Relay's generated check counts varied, so the common comparison is the files themselves.

- `File notes.txt must contain "Installation".`
- `Create guide.md containing exactly one line that says Run relay --help for commands.`

All five preserved the strict threshold and optional diagram in the planning controls. The Relay reference considered the export plan ready. The three optimized runs asked for project context. These tests did not implement the queue or score an explanation.

- `Implement an export queue. Exports exceeding 10 MB must run in the background.`
- `Write a beginner-friendly explanation of eclipses. A diagram is optional.`

The reference Guide run needed a planning retry and more work after incomplete evidence citations. Notes alone was cheaper and faster on the reference. Combined file traffic fell 46.2% and time fell 36.6% against this reference, but only 2.4% and 12.6% against the [previous 5AS sample](focus-efficiency.md) of 243,012 tokens and 187.34 seconds. Both saved just 804 tokens and 6.26 seconds over evidence alone. Planning controls changed little. The sample cannot establish consistent gains or isolate causality.

## Reliability and development trials

Run `npm test` under each switch. All four passed 515 tests each. Run `node scripts/benchmark-local.mjs` for text, JSON, CSV, command output and API fixtures. Each configuration accepted five correct samples and rejected five faulty ones without model calls. Adding `--edges` without Luna rejected every faulty example but left three correct cases unresolved per configuration. An unavailable reviewer never counted as a pass.

With both changes and `--edges --luna`, the first run scored 9/10. A two-line quotation left the correct API example unresolved. After constraining discovery quotations to a single observed line for multiline evidence, the rerun scored 10/10 using 44,099 tokens. Two faulty examples still had pending discovery work alongside decisive failed checks. These separate trials are labeled livefaults and refined. The main comparison preceded this quotation refinement and defensive input-type checks. Only the dedicated edge suite was repeated live for that refinement.

The dev rows are excluded from the comparison. The first planning-only Guide attempt omitted required scenarios and stopped before approval. The planner now requires nonempty scenario, surface and evidence lists. An intermediate Guide trial passed and a Notes variant differed by a trailing newline while satisfying the containment request. The final planning-only file pair was rerun together.
