# Reading a final target assessment

The report compares the paired runs with the [numerical targets](../docs/RELAY_FINAL_TARGET_v1.0.md). The milestone number describes just the submitted sample. The separate `targets` result is a conservative checklist for the full campaign.

* `failed` names a threshold the submitted measurements missed. A two-task pilot will always fail the campaign size checks.
* `missing` lists measurements requiring independent evidence. Missing measurements never count as passes. Inspection time includes both checking results and managing the checks. When the combined time exceeds 15%, the report needs a separate administration measurement.
* `score` counts the weight of each fully demonstrated dimension. The specification provides weights without prescribing partial credit, so a partially measured dimension gets no credit. A low score on a pilot mainly indicates missing evidence.
* `eligible` requires all thresholds, including the zero-weight safety and campaign gates. The score alone never qualifies a release.

The report automatically checks 50 tasks in ten groups, three or more paired trials per task, matching settings, per-task cost limits, timing, requests, token use, external correctness and autonomous completion. Each per-task limit applies to summed Relay cost divided by summed CLI cost for that task. The benchmark groups are distinct from the twelve capability areas, which can overlap. A programming task might also test shell work.

For a separate audited assessment, call `targets(records, audit)` in [targets.ts](targets.ts) with the original measured rows including run identifiers and a flat object keyed by the exact missing names. Supply percentages from 0 to 100, hours for durations, a 0–100 maintainability rating and counts for incidents, experiments and people. For example, `memory.compactions` is the number of confirmed compactions and `memory.compactionRecovery` is the percentage recovered successfully. Use the same version and campaign for every figure. Retain the underlying evidence separately. The function checks the supplied measurements against thresholds. It cannot authenticate reviewer identities, establish blindness or verify the source of manually supplied audit numbers.

Do not count public development tasks as hidden examples. The repeatable development corpus and local defect challenge alone cannot certify a release.
