# Context and request efficiency · 5AO and 5AP

Relay still uses the original session, including its conversation history, user corrections and context compaction. These changes reduce duplicate material added to the session and avoid unnecessary calls. They do not introduce a separate worker, discard prior messages or grant new permissions.

## 5AO — Context

For a short request with no attachments or revisions, Relay compares the saved request and source manifest with the current values before telling the planner it has the full text. It still validates the outline and keeps passage IDs and cross-references. Other inputs retain the original navigation path.

A first eligible autonomous work turn can omit the display copy of the verification list. Relay verifies the signed-off plan against its saved copy and compares the live checks with all approved criteria. It keeps the original instructions, access, targets, steps, dependencies and restrictions. Missing mappings, revisions, prior results, complex reviews or a changed set of checks retain the full plan or the existing recovery path. The saved plan remains intact.

Within a check list, repeated proof text can use a shared dictionary when that makes the message shorter. The references live within a single prompt. Each check keeps its ID, version, expected outcome and status. Original guidance and on-demand detailed guidance expand the shared text. Regression tests reconstruct the full data from its compact representation.

## 5AP — Request efficiency

The planner receives an empty-directory hint only after Relay checks the working directory. No filenames are sent by this check. The worker is encouraged to group compatible observations and use actual command output across the claims it supports. It can still inspect the workspace, run independent methods or collect missing evidence.

For an inline source with no decimal digits, numeric comparison groups would fail source validation. The planner can still represent written quantities in words and must verify them. Numeric groups remain available for other sources. Combined examples require two or more target positions in the response schema. The separate validator still checks distinct targets, range, authority and meaning.

## Measurements

See [all trials](context-results.csv), [individual turns](context-turns.csv) and [the previous comparison](verification-efficiency.md). The reference version was 5e2df0d. The same prompts, permissions and quality tests were used. All trials used fresh empty directories, the standard Codex CLI 0.180.0 or its SDK, Astra medium, and workspace-write for execution with networking disabled. Planning and Luna inspection ran read-only. Relay used Progressive guidance and one immediate plan approval when ready. Standalone planning tests compare interpretation only.

The CSV includes the initial development trials before the combined-example schema change. Their run IDs start with goal- or plan-. Final Relay trials start with final-. CLI, SDK and ordinary chat controls were run once since they do not use the affected schema. Timings cover session events, excluding launcher startup and shutdown. Individual request usage was counted once, including cached input and inspector usage. Total tokens do not measure cost. Overlapping runs, service latency, different check sets and cache reuse limit conclusions from these samples.

### Two file tasks combined

| Path | Requests | Total tokens | Seconds | File comparison |
|---|---:|---:|---:|---|
| Codex CLI | 5 | 70,858 | 14.90 | Both correct |
| Direct SDK | 5 | 70,957 | 13.17 | Both correct |
| Relay chat | 5 | 70,901 | 14.20 | Both correct |
| Autonomous 5AN, previous run | 29 | 659,305 | 308.52 | Both correct |
| Autonomous 5AP | 15 | 281,066 | 180.86 | Both correct |

Both files matched byte for byte, including the final newline. Autonomous mode used 57.4% fewer tokens and took 41.4% less time than the previous run. It still used 4.0 times the CLI tokens and took 12.1 times as long. Of the 281,066 tokens, 214,715 were cached input, 59,746 fresh input and 6,605 output. Tools ran for 0.57 seconds in total.

| Task | CLI tokens / seconds | Autonomous 5AN tokens / seconds | Autonomous 5AP tokens / seconds | Mandatory checks passed, 5AN → 5AP |
|---|---:|---:|---:|---|
| Notes | 42,543 / 8.52 | 173,936 / 75.72 | 128,260 / 52.48 | 4/4 → 3/3 |
| Guide | 28,315 / 6.38 | 485,369 / 232.80 | 152,806 / 128.38 | 11/11 → 12/12 |

Guide accounted for most of the savings. Understanding and planning took two requests instead of six. Its work prompt shrank from 29,350 to 20,054 characters. The four work requests still used 104,986 tokens, including 95,371 cached tokens. The two independent Luna inspections used 12,469 tokens. Notes did not generate a separate extra-content check this time. The independent byte comparison covered extra content in this experiment. Passing all generated checks does not prove equal coverage across runs.

### Planning only

| Task | CLI tokens / seconds | Relay 5AN tokens / seconds | Relay 5AP tokens / seconds | Both planners |
|---|---:|---:|---:|---|
| Export | 14,089 / 9.51 | 71,140 / 60.73 | 52,558 / 62.82 | Preserved the threshold |
| Eclipse | 14,014 / 6.29 | 69,017 / 43.44 | 32,674 / 45.12 | Kept the diagram optional |

Both planning runs used fewer tokens than 5AN and took slightly longer. These tests checked interpretation only. No export service or eclipse document was built.
