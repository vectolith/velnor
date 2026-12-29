/** Command palette query parsing and ranking. */

export type PaletteScope = "all" | "commands" | "files" | "symbols" | "line";

export type ParsedPaletteQuery = { scope: PaletteScope; text: string };

/** `>` commands only, `@` symbols, `:` go to line, anything else mixes files and commands. */
export function parsePaletteQuery(raw: string): ParsedPaletteQuery {
  const value = raw ?? "";
  if (value.startsWith(">")) return { scope: "commands", text: value.slice(1).trim() };
  if (value.startsWith("@")) return { scope: "symbols", text: value.slice(1).trim() };
  if (value.startsWith(":")) return { scope: "line", text: value.slice(1).trim() };
  return { scope: "all", text: value.trim() };
}

/** Lower is a better match; -1 means no match. */
export function rankText(candidate: string, query: string): number {
  const text = query.trim().toLowerCase();
  if (!text) return 1;
  const value = candidate.toLowerCase();
  if (value === text) return 0;
  if (value.startsWith(text)) return 1;
  const wordStart = value.split(/[\s/._-]+/).some((part) => part.startsWith(text));
  if (wordStart) return 2;
  const index = value.indexOf(text);
  if (index >= 0) return 2 + index / Math.max(1, value.length) + 0.5;
  let position = 0;
  for (const ch of text) {
    const next = value.indexOf(ch, position);
    if (next === -1) return -1;
    position = next + 1;
  }
  return 9;
}

/** Filter and rank items by label, keeping the original order for equal scores. */
export function matchItems<T extends { label: string }>(items: T[], query: string): T[] {
  const text = query.trim();
  if (!text) return items;
  const scored: Array<{ item: T; score: number; index: number }> = [];
  items.forEach((item, index) => {
    const base = rankText(item.label, text);
    const tail = item.label.includes("/") ? rankText(item.label.split("/").pop() ?? item.label, text) : -1;
    const score = base < 0 ? tail : tail >= 0 ? Math.min(base, tail - 0.25) : base;
    if (score >= 0) scored.push({ item, score, index });
  });
  scored.sort((a, b) => a.score - b.score || a.index - b.index);
  return scored.map((entry) => entry.item);
}

export function parseLineNumber(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < 1 || value > 1_000_000) return null;
  return value;
}
