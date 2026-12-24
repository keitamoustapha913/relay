import { createHash } from "node:crypto";

// A checksum detects accidental edits and incomplete writes. Keep it in the
// same atomic rename as the payload, bound to this session or recovery slot.
const format = "relay-record-1";
const checksum = (slot: string, json: string) =>
  createHash("sha256")
    .update(JSON.stringify([format, slot]))
    .update(json)
    .digest("hex");
export const damaged =
  "The saved record has changed or is incomplete. Restore a known good copy before continuing.";
export function encodeRecord(slot: string, data: object) {
  const payload = JSON.stringify(data);
  return payload.slice(0, -1) + ',"recordFormat":"' + format + '","integrity":"' + checksum(slot, payload) + '"}';
}
export function decodeRecord<T>(slot: string, text: string) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw Error(damaged);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw Error(damaged);
  const legacy = !("recordFormat" in raw || "integrity" in raw);
  const { recordFormat, integrity, ...data } = raw;
  if (!legacy && (recordFormat !== format || integrity !== checksum(slot, JSON.stringify(data))))
    throw Error(damaged);
  return { data: data as T, legacy };
}
