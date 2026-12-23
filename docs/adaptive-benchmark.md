# Adaptive benchmark

[All 22 measured runs](adaptive-results.csv) include total tokens, the split by model, reused input, elapsed time, turns, completion status and external checks passed.

Adaptive chose Solo on all three original prompts. A direct Astra prompt was fastest on the small fix and modules. Adaptive finished the to-do app in 170.6 seconds with 25 of 27 checks. The regular pair was within 1.3 seconds and used fewer tokens. One run cannot establish a speed advantage.

## What happened when we asked for parallel execution?

We repeated the two-module task with a strategy request appended. A single builder used 129,424 tokens in 82.8 seconds. Two builders overlapped for 27.8 seconds and then handed their work to a builder for the combined checks. This took 84.0 seconds and 221,490 tokens. Both passed all 23 checks. The extra calls used 71% more tokens without a measured speed benefit.

## Method and limitations

- One run per task and mode on December 23–24, 2026. Clean folders, workspace permissions, Node 24, GPT-6.3-Astra and GPT-6-Luna with medium reasoning. Each run used a fresh conversation. The models could use the existing local tools. Approval was supplied automatically for these bounded tasks.
- The two larger tasks used eight modes. The small fix used the direct Astra prompt, /pair, /lean and Adaptive. The two requested strategies are supplemental. Two input formatting errors in the supplemental harness were excluded because they never launched the requested goal.
- Seconds cover the first recorded Codex task start through the final recorded turn, including handoffs and tools. Startup and model selection are excluded. Relay's own timers also include local setup and cleanup. Runs overlapped, so machine and service load varied.
- Tokens sum input and output in the parent and linked workers, including reused input once. Counts matched Relay's /tokens output. Usage differs from billing. The working build received further changes to preflight checks, live messages and recovery during the benchmark.
- Stopped means Relay ended without confirming completion. External checks scored the files as left. The optimized pair goal stopped after creating the to-do page layout. Two checks passed, two failed and 23 could not be reached. The autonomous to-do goal stopped for browser access. The ordinary pair stopped on the module task despite passing all external checks.

## Quality checks

The to-do app ran in offline Chrome with 22 functional checks and five additional checks for draft retention and damaged storage. Tests waited 350 ms after editing for the final scoring pass. Adaptive lost unsaved edits when a different task was toggled or deleted. Visual taste and full accessibility were outside the score.

The module exercise used 23 checks covering quoting and malformed CSV, line endings, range merging and validation, input preservation, the generated verification script and file scope. The small fix used five valid inputs, three invalid inputs and file scope. These scores cover the tested behaviors only.

## Original prompts

### todo

Build a polished, responsive to-do app in a single standalone index.html with inline CSS and JavaScript. It must work offline with no dependencies. Start empty. Allow adding tasks with Enter or a button, reject blank tasks, edit, complete, reopen and delete individual tasks, filter by All, Active and Completed, show the remaining count, clear completed tasks and keep tasks after reload using localStorage. Include an empty state, accessible labels, keyboard controls and a layout that handles long text on phones. Treat task text as plain text. Verify your work. Only create index.html.

### modules

Implement two independent dependency-free ES modules for Node 24, each in its own file. In csv.mjs export parseCSV(text), a strict CSV reader handling quoted commas, escaped quotes, CRLF, embedded newlines, trailing empty fields and a final newline without a phantom record. Empty input returns []. Reject malformed quoting with SyntaxError. In ranges.mjs export mergeRanges(ranges), which validates pairs of safe integers with start <= end, sorts and merges overlapping or adjacent inclusive ranges without mutating input. Throw TypeError for malformed ranges. In verify.mjs import both and run at least four meaningful assertions per module including bad inputs using node:assert/strict. Run node verify.mjs. Only create those three files. Do not install anything.

### bug

Fix the single boundary bug in shipping.mjs. Orders of exactly 5000 cents must qualify for free shipping, as do larger orders. Preserve all other behavior including validation. Check the boundary values and only modify shipping.mjs.

The bug fixture started with this code.

```js
export function shipping(cents) {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new RangeError("Invalid cents");
  return cents > 5000 ? 0 : 399;
}
```
