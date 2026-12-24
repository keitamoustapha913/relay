import { authentic, protectedSlot, signRecord } from "./protection.ts";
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
  const value = data as {
    specification?: { protocol?: unknown };
    goal?: { specification?: { protocol?: unknown } };
  };
  if (value.specification?.protocol || value.goal?.specification?.protocol || protectedSlot(slot))
    return (
      payload.slice(0, -1) + ',"recordFormat":"relay-auth-1","integrity":"' + signRecord(slot, payload) + '"}'
    );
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
  if (recordFormat === "relay-auth-1") {
    if (!authentic(slot, JSON.stringify(data), integrity)) throw Error(damaged);
  } else if (protectedSlot(slot) || data.specification?.protocol || data.goal?.specification?.protocol)
    throw Error(damaged);
  else if (!legacy && (recordFormat !== format || integrity !== checksum(slot, JSON.stringify(data))))
    throw Error(damaged);
  return { data: data as T, legacy };
}
