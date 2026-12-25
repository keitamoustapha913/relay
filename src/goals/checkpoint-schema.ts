export const fields = ["current", "verified", "decisions", "remaining", "next"] as const;
export const checkpointSchema = {
  type: "object",
  additionalProperties: false,
  required: ["status", ...fields],
  properties: {
    status: { type: "string", enum: ["continue", "blocked", "done"] },
    ...Object.fromEntries(fields.map((key) => [key, { type: "string" }])),
  },
};
