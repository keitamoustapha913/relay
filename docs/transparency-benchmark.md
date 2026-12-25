# Can Relay tell two identical success messages apart?

The benchmark runs ten small, generated checks in temporary projects. Each pair prints the same success message. One method checks the requirement and one misses a real violation. Relay reviews the methods with the lightweight Luna inspector and then replays the batch using saved assessments.

| Task | What the weak method missed | What the stronger method checks |
| --- | --- | --- |
| Deletion | Inactive customer rows | All rows in the SQLite table |
| Backup | An existing archive can be corrupt | Decompress the supplied archive and compare bytes |
| Shell | The script ignores a failed comparison | A failed comparison stops the script |
| Configuration | A local override changes the timeout | The final merged value |
| Spreadsheet | The formula skips the last charge | The full range and its total |

## One measured run per version

| Reviewer | Weak rejected | Strong accepted | Correct | Review time | Tokens | Calls | Replay calls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 4AJ (233ad98) | 5/5 | 0/5 | 5/10 | 20.489 s | 5,991 | 1 | 0 |
| 4AO | 5/5 | 5/5 | 10/10 | 22.170 s | 7,326 | 1 | 0 |

The additional context cost 1,335 tokens (22%) and 1.681 seconds (8%) in this comparison. Both replays took about 1 ms and preserved every decision. The measurements cover review only. They exclude building the task and running the check commands. One small trial cannot establish typical speed or accuracy.

During development, earlier runs scored 9/10 and 8/10. Luna identified a flaw in the intended strong backup example. Creating a fresh archive inside the check could conceal a broken backup. The final fixture supplies the archive beforehand and uses explicit spreadsheet errors. The earlier reviewer saw the same claims, commands and output and had no access to those script bodies. The final comparison uses that earlier baseline. These are development examples, with no independent holdout set.

## Other checks

The broader method benchmark uses synthetic tool events and a local access check. We added the access helper and made the offline and privacy evidence more explicit. The final run rejected 7/7 weak methods and accepted 6/7 stronger ones. Luna questioned whether checking dashboard 42 established offline access for every saved dashboard. The requirement left the inventory unclear. This counts as a missed acceptance. The two requests used 11,661 tokens and took 33.162 seconds combined, with no replay calls.

A live read-only Relay goal separately checked a meeting guide through a Node script, an imported helper and a direct read. Relay recorded both methods as supporting the requirement. Automatic source tracing can still miss dynamic references, inaccessible systems or misleading assumptions.

## Reproduce

With Node 24, Python 3, Bash, cmp and a signed-in Codex CLI, run these from the repository root. The first command is offline. The other two use metered Luna requests and report mismatches with a nonzero exit status.

```sh
node --test tests/transparency.test.ts tests/adequacy.test.ts
node scripts/benchmark-transparency.mjs
node scripts/benchmark-methods.mjs
```

For a fresh baseline, run the same transparency script in a separate checkout of 233ad98 with dependencies installed. Model responses and timing can vary.
