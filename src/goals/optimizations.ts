// Orthogonal benchmark switches. Neither changes approval or the acceptance gate.
export function enabled(feature: "planning" | "evidence") {
  const mode = process.env.RELAY_OPTIMIZATIONS ?? "both";
  return mode === "both" || mode === feature;
}
