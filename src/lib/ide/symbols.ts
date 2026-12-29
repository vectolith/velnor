/** Lightweight symbol extraction for the outline, breadcrumb and palette. */
import { extractGeneric, extractJson, extractMarkdown } from "./symbolsGeneric";

export type SymbolKind = "struct" | "class" | "enum" | "protocol" | "extension" | "function" | "method" | "variable" | "type" | "heading" | "key";

export type SourceSymbol = {
  name: string;
  kind: SymbolKind;
  line: number;
  column: number;
  detail: string;
};

const SWIFT_DECL = /^\s*(?:@\w+(?:\([^)]*\))?\s+)*(?:(?:public|private|internal|fileprivate|open|final|static|class|override|mutating|nonmutating|convenience|required|lazy|weak|unowned|indirect)\s+)*(struct|class|enum|protocol|extension|func|var|let|typealias)\s+([A-Za-z_]\w*)/;

function swiftKind(keyword: string, inTypeBody: boolean): SymbolKind {
  switch (keyword) {
    case "struct":
      return "struct";
    case "class":
      return "class";
    case "enum":
      return "enum";
    case "protocol":
      return "protocol";
    case "extension":
      return "extension";
    case "func":
      return inTypeBody ? "method" : "function";
    case "typealias":
      return "type";
    default:
      return "variable";
  }
}

function extractSwift(lines: string[]): SourceSymbol[] {
  const out: SourceSymbol[] = [];
  let braceDepth = 0;
  let typeDepth = -1;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const trimmed = line.trim();
    if (!trimmed.startsWith("//")) {
      const match = SWIFT_DECL.exec(line);
      if (match) {
        const keyword = match[1];
        const inTypeBody = typeDepth >= 0 && braceDepth > typeDepth;
        out.push({
          name: match[2],
          kind: swiftKind(keyword, inTypeBody),
          line: index + 1,
          column: Math.max(1, line.indexOf(keyword) + keyword.length + 2),
          detail: trimmed.slice(0, 80),
        });
        if (["struct", "class", "enum", "protocol", "extension"].includes(keyword) && typeDepth < 0) {
          typeDepth = braceDepth;
        }
      }
    }
    for (const ch of line) {
      if (ch === "{") braceDepth += 1;
      else if (ch === "}") {
        braceDepth = Math.max(0, braceDepth - 1);
        if (typeDepth >= 0 && braceDepth <= typeDepth) typeDepth = -1;
      }
    }
  }
  return out;
}

/** Extract declarations for outline, breadcrumb and palette. */
export function extractSymbols(path: string | null, content: string): SourceSymbol[] {
  if (!path) return [];
  const lower = path.toLowerCase();
  const lines = content.split("\n");
  if (lower.endsWith(".swift")) return extractSwift(lines);
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) return extractMarkdown(lines);
  if (lower.endsWith(".json")) return extractJson(lines, content);
  return extractGeneric(lines);
}

/** The nearest declaration at or above the given line. */
export function symbolAtLine(symbols: SourceSymbol[], line: number): SourceSymbol | null {
  let found: SourceSymbol | null = null;
  for (const symbol of symbols) {
    if (symbol.line > line) break;
    found = symbol;
  }
  return found;
}

/** Format a breadcrumb trail for the active line. */
export function breadcrumbFor(symbols: SourceSymbol[], line: number): string[] {
  const current = symbolAtLine(symbols, line);
  if (!current) return [];
  return [current.name];
}
