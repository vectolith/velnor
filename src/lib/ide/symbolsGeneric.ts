import type { SourceSymbol } from "./symbols";

export function extractMarkdown(lines: string[]): SourceSymbol[] {
  const out: SourceSymbol[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (!line.startsWith("#")) continue;
    let level = 0;
    while (level < line.length && line[level] === "#") level += 1;
    if (level === 0 || level > 6) continue;
    const name = line.slice(level).trim();
    if (name) out.push({ name, kind: "heading", line: index + 1, column: 1, detail: "heading level " + level });
  }
  return out;
}

export function extractJson(lines: string[], content: string): SourceSymbol[] {
  const out: SourceSymbol[] = [];
  try {
    const parsed: unknown = JSON.parse(content);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      for (const name of Object.keys(parsed as Record<string, unknown>)) {
        const needle = '\"' + name + '\"';
        const lineIndex = lines.findIndex((line) => line.includes(needle));
        out.push({ name, kind: "key", line: lineIndex >= 0 ? lineIndex + 1 : 1, column: 1, detail: "top-level key" });
        if (out.length >= 120) break;
      }
    }
  } catch {
    // fall through to a plain brace scan
    for (let index = 0; index < lines.length; index += 1) {
      const trimmed = lines[index].trim();
      if (trimmed.startsWith('\"') && trimmed.includes(":")) {
        const end = trimmed.indexOf('\"', 1);
        if (end > 1) out.push({ name: trimmed.slice(1, end), kind: "key", line: index + 1, column: 1, detail: "key" });
      }
      if (out.length >= 120) break;
    }
  }
  return out;
}
