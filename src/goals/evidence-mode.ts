export function evidenceMode(feature: "ax" | "ay") {
  const mode = process.env.RELAY_EVIDENCE ?? "both";
  return mode === "both" || mode === feature;
}
