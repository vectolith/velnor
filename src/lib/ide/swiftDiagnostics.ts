/** Static checks for Swift source. These are heuristics, not a Swift compiler. */
import { SWIFTUI_MODIFIERS, SWIFTUI_VIEWS } from "./swiftLanguage";

export type SwiftDiagnosticSeverity = "error" | "warning" | "info";

export type SwiftDiagnostic = {
  line: number;
  column: number;
  severity: SwiftDiagnosticSeverity;
  message: string;
  code: string;
};

const PREVIEW_VIEWS = new Set(SWIFTUI_VIEWS);
const KNOWN_MODIFIERS = new Set(SWIFTUI_MODIFIERS);
const EXTRA_MODIFIERS = new Set([
  "navigationTitle", "navigationBarTitleDisplayMode", "toolbar", "sheet", "alert", "onAppear", "onDisappear",
  "task", "environment", "environmentObject", "preferredColorScheme", "listStyle", "scrollContentBackground",
  "textFieldStyle", "toggleStyle", "pickerStyle", "labelStyle", "safeAreaInset", "contentShape", "allowsHitTesting",
  "zIndex", "clipped", "mask", "blendMode", "animation", "transition", "gesture", "onTapGesture", "coordinateSpace",
  "ignoresSafeArea", "padding", "frame", "background", "foregroundStyle", "foregroundColor", "font", "fontWeight",
  "cornerRadius", "clipShape", "opacity", "shadow", "overlay", "border", "scaleEffect", "offset", "rotationEffect",
  "tint", "buttonStyle", "lineLimit", "multilineTextAlignment", "fixedSize", "aspectRatio", "blur", "disabled",
  "help", "accessibilityLabel",
]);
const KNOWN_VIEWS = new Set([...PREVIEW_VIEWS, "ZStack", "Spacer", "Divider", "Group", "NavigationStack", "NavigationLink", "Section", "Form", "Label", "ProgressView", "Rectangle", "RoundedRectangle", "Circle", "Capsule", "Color", "EmptyView", "Grid", "LazyVStack", "LazyVGrid", "GeometryReader", "TabView", "Picker", "DatePicker", "Stepper", "Slider", "Link", "AsyncImage"]);

export function swiftDiagnostics(source: string): SwiftDiagnostic[] {
  const diagnostics: SwiftDiagnostic[] = [];
  const lines = source.split("\n");

  const stack: Array<{ ch: string; line: number; column: number }> = [];
  const pairs: Record<string, string> = { ")": "(", "}": "{", "]": "[" };
  const declaredTypes = new Set<string>();
  for (const match of source.matchAll(/\b(?:struct|class|enum|protocol|typealias|actor)\s+([A-Za-z_]\w*)/g)) {
    declaredTypes.add(match[1]);
  }

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    let inString = false;
    let inBlock = false;
    for (let col = 0; col < line.length; col += 1) {
      const ch = line[col];
      const next = line[col + 1];
      if (inBlock) {
        if (ch === "*" && next === "/") {
          inBlock = false;
          col += 1;
        }
        continue;
      }
      if (!inString && ch === "/" && next === "/") break;
      if (!inString && ch === "/" && next === "*") {
        inBlock = true;
        col += 1;
        continue;
      }
      if (ch === "\"") {
        if (inString && line[col - 1] !== "\\") inString = false;
        else if (!inString) inString = true;
        continue;
      }
      if (inString) continue;
      if (ch === "(" || ch === "{" || ch === "[") stack.push({ ch, line: lineIndex + 1, column: col + 1 });
      else if (ch === ")" || ch === "}" || ch === "]") {
        const top = stack.pop();
        if (!top) {
          diagnostics.push({ line: lineIndex + 1, column: col + 1, severity: "error", message: "Unmatched '" + ch + "'.", code: "unmatched-delimiter" });
        } else if (top.ch !== pairs[ch]) {
          diagnostics.push({ line: lineIndex + 1, column: col + 1, severity: "error", message: "Mismatched delimiter near '" + ch + "'.", code: "mismatched-delimiter" });
        }
      }
    }
    const quotes = (line.match(/(^|[^\\])"/g) ?? []).length;
    if (quotes % 2 === 1 && !line.trim().startsWith("//")) {
      diagnostics.push({ line: lineIndex + 1, column: line.length, severity: "error", message: "String literal is not closed on this line.", code: "unterminated-string" });
    }
  }
  for (const open of stack.slice(-4)) {
    diagnostics.push({ line: open.line, column: open.column, severity: "error", message: "'" + open.ch + "' is never closed.", code: "unclosed-delimiter" });
  }

  const declaresView = /:\s*(?:some\s+)?View\b/.test(source) || /\bstruct\s+\w+\s*:\s*View\b/.test(source);
  if (declaresView && !/\bvar\s+body\s*:\s*some\s+View\b/.test(source)) {
    diagnostics.push({ line: 1, column: 1, severity: "warning", message: "This file declares a View but has no `var body: some View`.", code: "missing-body" });
  }

  const stateNames = new Set<string>();
  for (const line of lines) {
    const state = /@State\b[^\n]*?\bvar\s+([A-Za-z_]\w*)/.exec(line);
    if (state) stateNames.add(state[1]);
  }
  for (const name of stateNames) {
    const uses = (source.match(new RegExp("\\b" + name + "\\b", "g")) ?? []).length;
    if (uses <= 1) {
      const lineIndex = lines.findIndex((line) => line.includes(name));
      diagnostics.push({ line: lineIndex + 1, column: 1, severity: "info", message: "@State variable '" + name + "' is never used.", code: "unused-state" });
    }
  }

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    const trimmed = line.trim();
    if (trimmed.startsWith("//")) {
      if (/TODO|FIXME/.test(trimmed)) {
        diagnostics.push({ line: lineIndex + 1, column: 1, severity: "info", message: trimmed.replace(/^\/\/\s*/, ""), code: "todo" });
      }
      continue;
    }
    const modifier = /\.([A-Za-z_]\w*)\s*\(/.exec(line);
    if (modifier) {
      const name = modifier[1];
      if (!KNOWN_MODIFIERS.has(name) && !EXTRA_MODIFIERS.has(name)) {
        diagnostics.push({ line: lineIndex + 1, column: modifier.index + 2, severity: "info", message: "`." + name + "` is not in the preview subset or the modifier list; check spelling.", code: "unknown-modifier" });
      }
    }
    const call = /^\s*(?:return\s+)?([A-Z][A-Za-z0-9_]*)\s*(?:\(|\{)/.exec(line);
    if (call && !KNOWN_VIEWS.has(call[1]) && !declaredTypes.has(call[1]) && !/^(struct|class|enum|protocol|extension|typealias|actor)\b/.test(trimmed)) {
      diagnostics.push({ line: lineIndex + 1, column: 1, severity: "info", message: "'" + call[1] + "' is not a known SwiftUI view in the preview subset.", code: "unknown-view" });
    }
  }

  return diagnostics;
}

export function diagnosticCounts(diagnostics: SwiftDiagnostic[]): { errors: number; warnings: number; infos: number } {
  let errors = 0;
  let warnings = 0;
  let infos = 0;
  for (const diagnostic of diagnostics) {
    if (diagnostic.severity === "error") errors += 1;
    else if (diagnostic.severity === "warning") warnings += 1;
    else infos += 1;
  }
  return { errors, warnings, infos };
}

/** Rename every whole-word occurrence of an identifier (skips comment-only lines). */
export function renameIdentifier(source: string, from: string, to: string): { content: string; count: number } {
  if (!/^[A-Za-z_]\w*$/.test(from) || !/^[A-Za-z_]\w*$/.test(to) || from === to) return { content: source, count: 0 };
  const pattern = new RegExp("\\b" + from + "\\b", "g");
  let count = 0;
  const lines = source.split("\n").map((line) => {
    if (line.trim().startsWith("//")) return line;
    return line.replace(pattern, () => {
      count += 1;
      return to;
    });
  });
  return { content: lines.join("\n"), count };
}

/** Sort the lines of a selected range alphabetically. */
export function sortLines(source: string, startLine: number, endLine: number, descending = false): string {
  const lines = source.split("\n");
  const start = Math.max(0, Math.min(lines.length - 1, startLine - 1));
  const end = Math.max(start, Math.min(lines.length - 1, endLine - 1));
  const slice = lines.slice(start, end + 1).sort((a, b) => a.localeCompare(b));
  if (descending) slice.reverse();
  lines.splice(start, slice.length, ...slice);
  return lines.join("\n");
}
