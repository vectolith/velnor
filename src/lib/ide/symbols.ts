/** Lightweight symbol extraction for the outline, breadcrumb and palette. */

export type SymbolKind = "struct" | "class" | "enum" | "protocol" | "extension" | "function" | "method" | "variable" | "type" | "heading" | "key";

export type SourceSymbol = {
  name: string;
  kind: SymbolKind;
  line: number;
  column: number;
  detail: string;
};
