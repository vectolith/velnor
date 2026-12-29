/** Form-editing helpers for Info.plist / entitlements entries. */
import type { PlistEntry, PlistType } from "./xcodeProject";

const KEY_PATTERN = /^[A-Za-z0-9._$-]+$/;

export function validatePlistKey(key: string): string | null {
  const trimmed = key.trim();
  if (!trimmed) return "A key is required.";
  if (trimmed.length > 120) return "That key is too long.";
  if (!KEY_PATTERN.test(trimmed)) return "Keys may use letters, digits, dots, dashes, underscores and $.";
  return null;
}

export function hasPlistKey(entries: PlistEntry[], key: string, ignoreIndex = -1): boolean {
  const target = key.trim();
  return entries.some((entry, index) => index !== ignoreIndex && entry.key === target);
}

export function coercePlistValue(type: PlistType, value: string | number | boolean | string[]): { value: string | number | boolean | string[]; error: string | null } {
  if (type === "boolean") {
    if (typeof value === "boolean") return { value, error: null };
    const text = String(value).trim().toLowerCase();
    if (text === "true" || text === "1" || text === "yes") return { value: true, error: null };
    if (text === "false" || text === "0" || text === "no" || text === "") return { value: false, error: null };
    return { value: false, error: "Use true or false." };
  }
  if (type === "number") {
    const num = typeof value === "number" ? value : Number(String(value).trim());
    if (!Number.isFinite(num)) return { value: 0, error: "That is not a number." };
    return { value: num, error: null };
  }
  if (type === "array") {
    if (Array.isArray(value)) return { value: value.map((item) => String(item)), error: null };
    const items = String(value)
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    return { value: items, error: null };
  }
  return { value: Array.isArray(value) ? value.join(", ") : String(value), error: null };
}

export function addPlistEntry(entries: PlistEntry[], key: string, type: PlistType): { entries: PlistEntry[]; error: string | null } {
  const problem = validatePlistKey(key);
  if (problem) return { entries, error: problem };
  const trimmed = key.trim();
  if (hasPlistKey(entries, trimmed)) return { entries, error: "That key already exists." };
  const initial: PlistEntry = { key: trimmed, type, value: type === "boolean" ? false : type === "number" ? 0 : type === "array" ? [] : "" };
  return { entries: [...entries, initial], error: null };
}

export function updatePlistEntry(entries: PlistEntry[], index: number, patch: { key?: string; type?: PlistType; value?: string | number | boolean | string[] }): { entries: PlistEntry[]; error: string | null } {
  const current = entries[index];
  if (!current) return { entries, error: "That entry no longer exists." };
  const nextKey = patch.key === undefined ? current.key : patch.key.trim();
  const keyProblem = validatePlistKey(nextKey);
  if (keyProblem) return { entries, error: keyProblem };
  if (nextKey !== current.key && hasPlistKey(entries, nextKey, index)) return { entries, error: "That key already exists." };
  const nextType = patch.type ?? current.type;
  const sourceValue = patch.value === undefined ? current.value : patch.value;
  const coerced = coercePlistValue(nextType, sourceValue);
  if (coerced.error) return { entries, error: coerced.error };
  const next = entries.slice();
  next[index] = { key: nextKey, type: nextType, value: coerced.value };
  return { entries: next, error: null };
}

export function removePlistEntry(entries: PlistEntry[], index: number): PlistEntry[] {
  return entries.filter((_, itemIndex) => itemIndex !== index);
}
