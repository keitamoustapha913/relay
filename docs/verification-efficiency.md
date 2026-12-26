# Verification relevance and retries · 5AK–5AN

These changes apply automatically. They introduce no new command or approval.

* **5AK** asks the planner to select the least costly observations that can detect the specified defects. Compatible checks may share a result. Required independent methods, counterexamples and risk levels remain in force.
* **5AL** distinguishes the user’s deliverable from the tools used to inspect it. During initial planning, Relay can remove an unsupported operational or semantic interface tag from a low-risk structural or existence check confined to static observations. It records that decision in the requirement’s formalization notes. Source wording, check IDs and risk floors remain intact. Interface cues, mixed observation methods, visual judgment, high risk, special environments, attached specifications, revisions and previously reviewed records keep the conservative path. This is a narrow consistency check. Arbitrary invented requirements still depend on the planner and semantic review recognizing the mismatch.
* **5AM** allows the evidence collector to read common terminal styling and viewer output. It keeps a text transcript with an explicit limitation, checks it for secrets and rejects unsupported controls. It cannot certify exact command bytes, prove absence, or act as a signed witness. A transcript alone cannot establish what an interface looked like.
* **5AN** routes unresolved evidence from an otherwise complete eligible review straight to the existing focused recovery budget. It does not declare success when proof is missing. A bounded reminder catches identical reads even when other reads come between them. Changes and corrections reset that history. Tools remain available. Inspector responses are constrained to the available evidence numbers, and each number still has to belong to the correct check.

## Method

The [measurements](verification-efficiency.csv) and [turn breakdown](verification-efficiency-turns.csv) use unique Codex response records. Totals include cached input and inspector usage. Clock time spans the first and last session events, excluding process launch and shutdown. It includes model processing, waits between turns, inspection and tools. Active turn times alone omit the gaps. Runs overlapped, caching differed and there was one final sample per combination. These figures cannot establish a typical speedup, a bill or general quality equivalence.

The baseline was Relay at a82ad8f using Progressive guidance. The comparison used fresh empty directories, the standard Codex CLI 0.180.0 bundled with Relay, the direct Codex SDK, ordinary Relay chat, and Progressive autonomous goals. Each primary session used gpt-6.3-astra with medium reasoning and approval policy never. File work used workspace-write with networking disabled. Planning and independent inspection used read-only access. Autonomous plans received one immediate approval. The standard inspector used gpt-6-luna with low reasoning.

The two file prompts were identical across paths.

1. File notes.txt must contain "Installation".
2. Create guide.md containing exactly one line that says Run relay --help for commands.

The two planning objectives were “Implement an export queue. Exports exceeding 10 MB must run in the background.” and “Write a beginner-friendly explanation of eclipses. A diagram is optional.” The CLI was instructed to plan only, identify requirements, optional elements and essential clarifications. Relay used its structured planner. Both preserved the strict threshold and optional diagram. Relay asked for the missing project in the export workspace. No export implementation or finished explanation was graded.

The planning script now reads the latest cumulative thread total. Both planning totals matched the sum of the individual request records. The earlier planning script overcounted by adding cumulative totals across turns.

## Observations

The earlier guide attempt on a82ad8f wrote the right bytes and stopped at 0/11 checks because the plan imposed an unrelated interactive viewer requirement. We replayed the saved viewer output locally. The collector could recover the quoted status line after handling terminal formatting, while the result stayed ineligible for byte-exact verification or exclusions.

During development, the first new Guide trial completed 11/11 after one focused retry. The inspector cited fact 0 for six checks, although their output numbering started at 1. This run used 417,634 tokens in 243.7 seconds. We constrained the inspector’s available fact numbers, retained the independent validation and repeated the Guide trial from scratch. The CSV keeps both trials. The other file and planning runs used no viewer-specific cleanup. The Guide trials still needed a planning retry for the written quantity “one”. The validator retained the original wording requirement.

The final Guide trial also needed one focused retry, for a different reason. The worker quoted a derived summary instead of a directly collected command result. Relay kept six accepted checks, asked for direct evidence for the other five and finished with 11/11. The retry cost 88,612 Astra tokens. The guide used more tokens than the development trial, so these runs cannot isolate savings from the citation constraint alone. In the turn CSV, guide-development identifies that earlier run, goal-guide the final run, and unprefixed task names the CLI.

### Both file tasks combined

| Path | Requests | Total tokens | Seconds | Outcome |
|---|---:|---:|---:|---|
| Codex CLI | 5 | 70,872 | 14.2 | Both correct |
| Direct SDK | 5 | 70,947 | 15.5 | Both correct |
| Relay chat | 4 | 56,708 | 12.2 | Both correct |
| Autonomous before | 42 | 1,274,257 | 446.0 | Correct files, Guide blocked |
| Autonomous after | 29 | 659,305 | 308.5 | Correct files, both verified |

### Planning only

| Path | Requests | Total tokens | Seconds | Outcome |
|---|---:|---:|---:|---|
| CLI export | 1 | 14,071 | 7.1 | Threshold preserved |
| Relay export | 4 | 71,140 | 60.7 | Threshold preserved |
| CLI eclipse | 1 | 13,113 | 6.4 | Diagram optional |
| Relay eclipse | 4 | 69,017 | 43.4 | Diagram optional |

All file outputs were byte-identical across paths for each prompt, including one final newline. The final autonomous trials used 48.3% fewer tokens and 30.8% less elapsed time than the earlier pair of autonomous trials. The biggest change was the Guide. Notes went from 174,797 to 173,936 tokens. The final autonomous runs still used 9.3 times the CLI's total tokens. Of the autonomous total, 553,261 were cached input. Direct tool execution accounted for 1.5 seconds. The remaining time includes processing, generation, inspection and transitions between turns.
