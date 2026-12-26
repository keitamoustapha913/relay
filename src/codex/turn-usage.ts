// The native SDK returns a running total for the whole thread on completion.
// Use a separate counter per thread. Agents adapter events are per-turn.
type Counts = { input: number; cached: number; output: number };
export function nativeTurnUsage(
  previous: Counts = { input: 0, cached: 0, output: 0 },
) {
  return (usage: {
    input_tokens: number;
    cached_input_tokens: number;
    output_tokens: number;
  }) => {
    const current = {
      input: usage.input_tokens,
      cached: usage.cached_input_tokens,
      output: usage.output_tokens,
    };
    const delta = {
      input: current.input - previous.input,
      cached: current.cached - previous.cached,
      output: current.output - previous.output,
    };
    previous = current;
    // A provider counter reset starts another interval, never subtract it.
    return delta.input < 0 ||
      delta.cached < 0 ||
      delta.output < 0 ||
      delta.cached > delta.input
      ? current
      : delta;
  };
}
