import type { IdeLanguage } from "./workspace";

export type ThemeMode = "dark" | "light";

export const THEME_NAMES: Record<ThemeMode, string> = { dark: "velnor-night", light: "velnor-day" };

/** Map the workspace language id to the Monaco language id. */
export function monacoLanguage(language: IdeLanguage): string {
  switch (language) {
    case "html":
      return "html";
    case "css":
      return "css";
    case "javascript":
      return "javascript";
    case "typescript":
      return "typescript";
    case "json":
      return "json";
    case "markdown":
      return "markdown";
    case "python":
      return "python";
    case "php":
      return "php";
    case "java":
      return "java";
    case "c":
      return "c";
    case "cpp":
      return "cpp";
    case "csharp":
      return "csharp";
    case "go":
      return "go";
    case "rust":
      return "rust";
    case "sql":
      return "sql";
    case "yaml":
      return "yaml";
    case "xml":
      return "xml";
    case "shell":
      return "shell";
    case "dockerfile":
      return "dockerfile";
    case "toml":
      return "ini";
    case "swift":
      return "swift";
    case "objectivec":
      return "objective-c";
    case "plist":
      return "xml";
    default:
      return "plaintext";
  }
}

export type TokenRule = { token: string; foreground?: string; fontStyle?: string };

/** Refined dark theme ("velnor-night"): cool graphite with a restrained blue accent. */
export const DARK_THEME_RULES: TokenRule[] = [
  { token: "comment", foreground: "5c6b7f", fontStyle: "italic" },
  { token: "keyword", foreground: "8fb4ff" },
  { token: "keyword.control", foreground: "8fb4ff" },
  { token: "keyword.operator", foreground: "9aa8ba" },
  { token: "storage", foreground: "8fb4ff" },
  { token: "storage.type", foreground: "8fb4ff" },
  { token: "string", foreground: "8fd6b4" },
  { token: "string.escape", foreground: "b6e7cf" },
  { token: "number", foreground: "e8b98a" },
  { token: "constant", foreground: "e8b98a" },
  { token: "constant.numeric", foreground: "e8b98a" },
  { token: "type", foreground: "9fd0e8" },
  { token: "type.identifier", foreground: "9fd0e8" },
  { token: "identifier", foreground: "dbe4f0" },
  { token: "delimiter", foreground: "7f8da0" },
  { token: "delimiter.bracket", foreground: "7f8da0" },
  { token: "operator", foreground: "9aa8ba" },
  { token: "tag", foreground: "8fb4ff" },
  { token: "metatag", foreground: "8fb4ff" },
  { token: "attribute.name", foreground: "9fd0e8" },
  { token: "attribute.value", foreground: "8fd6b4" },
  { token: "variable", foreground: "dbe4f0" },
  { token: "variable.predefined", foreground: "9fd0e8" },
  { token: "annotation", foreground: "c9b6ff" },
  { token: "regexp", foreground: "e8b98a" },
  { token: "invalid", foreground: "ff8293" },
];

export const LIGHT_THEME_RULES: TokenRule[] = [
  { token: "comment", foreground: "7a8699", fontStyle: "italic" },
  { token: "keyword", foreground: "2f5bd0" },
  { token: "keyword.control", foreground: "2f5bd0" },
  { token: "keyword.operator", foreground: "5a6577" },
  { token: "storage", foreground: "2f5bd0" },
  { token: "storage.type", foreground: "2f5bd0" },
  { token: "string", foreground: "1c7a57" },
  { token: "string.escape", foreground: "145c42" },
  { token: "number", foreground: "a45a1f" },
  { token: "constant", foreground: "a45a1f" },
  { token: "constant.numeric", foreground: "a45a1f" },
  { token: "type", foreground: "1f6ea3" },
  { token: "type.identifier", foreground: "1f6ea3" },
  { token: "identifier", foreground: "1c2430" },
  { token: "delimiter", foreground: "6b7686" },
  { token: "delimiter.bracket", foreground: "6b7686" },
  { token: "operator", foreground: "5a6577" },
  { token: "tag", foreground: "2f5bd0" },
  { token: "metatag", foreground: "2f5bd0" },
  { token: "attribute.name", foreground: "1f6ea3" },
  { token: "attribute.value", foreground: "1c7a57" },
  { token: "variable", foreground: "1c2430" },
  { token: "variable.predefined", foreground: "1f6ea3" },
  { token: "annotation", foreground: "6b3fd0" },
  { token: "regexp", foreground: "a45a1f" },
  { token: "invalid", foreground: "c22840" },
];

export const DARK_THEME_COLORS: Record<string, string> = {
  "editor.background": "#0b0f14",
  "editor.foreground": "#dbe4f0",
  "editorLineNumber.foreground": "#3f4a5a",
  "editorLineNumber.activeForeground": "#c8d4e4",
  "editorCursor.foreground": "#8fb4ff",
  "editor.selectionBackground": "#26456e66",
  "editor.inactiveSelectionBackground": "#1b2a3f66",
  "editor.lineHighlightBackground": "#111924",
  "editor.lineHighlightBorder": "#00000000",
  "editorIndentGuide.background1": "#1d2633",
  "editorIndentGuide.activeBackground1": "#324155",
  "editorBracketHighlight.foreground1": "#8fb4ff",
  "editorBracketHighlight.foreground2": "#8fd6b4",
  "editorBracketHighlight.foreground3": "#e8b98a",
  "editorBracketHighlight.foreground4": "#c9b6ff",
  "editorBracketHighlight.foreground5": "#9fd0e8",
  "editorBracketHighlight.foreground6": "#ff8293",
  "editorGutter.background": "#0b0f14",
  "editorWidget.background": "#111923",
  "editorWidget.border": "#263346",
  "editorSuggestWidget.background": "#111923",
  "editorSuggestWidget.selectedBackground": "#1c2b3d",
  "editorSuggestWidget.highlightForeground": "#8fb4ff",
  "editorHoverWidget.background": "#111923",
  "editorHoverWidget.border": "#263346",
  "editorError.foreground": "#ff8293",
  "editorWarning.foreground": "#e8b98a",
  "editorOverviewRuler.border": "#00000000",
  "minimap.background": "#0b0f14",
  "scrollbarSlider.background": "#2a354580",
  "scrollbarSlider.hoverBackground": "#3a4860aa",
  "scrollbarSlider.activeBackground": "#4a5c78cc",
  "editorStickyScroll.background": "#0e141c",
  "editorStickyScrollHover.background": "#152030",
  "list.hoverBackground": "#16202d",
  "list.activeSelectionBackground": "#1b2a3d",
  "input.background": "#0e151f",
  "input.border": "#263346",
  "focusBorder": "#3f6bb8",
};

export const LIGHT_THEME_COLORS: Record<string, string> = {
  "editor.background": "#ffffff",
  "editor.foreground": "#1c2430",
  "editorLineNumber.foreground": "#a3adbb",
  "editorLineNumber.activeForeground": "#3b4757",
  "editorCursor.foreground": "#2f5bd0",
  "editor.selectionBackground": "#bcd0f6a6",
  "editor.inactiveSelectionBackground": "#dce6f8a6",
  "editor.lineHighlightBackground": "#f4f7fc",
  "editor.lineHighlightBorder": "#00000000",
  "editorIndentGuide.background1": "#e6ebf2",
  "editorIndentGuide.activeBackground1": "#c2ccd9",
  "editorBracketHighlight.foreground1": "#2f5bd0",
  "editorBracketHighlight.foreground2": "#1c7a57",
  "editorBracketHighlight.foreground3": "#a45a1f",
  "editorBracketHighlight.foreground4": "#6b3fd0",
  "editorBracketHighlight.foreground5": "#1f6ea3",
  "editorBracketHighlight.foreground6": "#c22840",
  "editorGutter.background": "#ffffff",
  "editorWidget.background": "#ffffff",
  "editorWidget.border": "#d6dee9",
  "editorSuggestWidget.background": "#ffffff",
  "editorSuggestWidget.selectedBackground": "#eaf1fd",
  "editorSuggestWidget.highlightForeground": "#2f5bd0",
  "editorHoverWidget.background": "#ffffff",
  "editorHoverWidget.border": "#d6dee9",
  "editorError.foreground": "#c22840",
  "editorWarning.foreground": "#a45a1f",
  "editorOverviewRuler.border": "#00000000",
  "minimap.background": "#ffffff",
  "scrollbarSlider.background": "#c2ccd966",
  "scrollbarSlider.hoverBackground": "#a9b6c799",
  "scrollbarSlider.activeBackground": "#8f9eb3cc",
  "editorStickyScroll.background": "#f6f8fb",
  "editorStickyScrollHover.background": "#eaf0f8",
  "list.hoverBackground": "#f1f5fa",
  "list.activeSelectionBackground": "#e4edfb",
  "input.background": "#ffffff",
  "input.border": "#d6dee9",
  "focusBorder": "#2f5bd0",
};

export type MonacoThemeDefinition = {
  base: "vs-dark" | "vs";
  inherit: boolean;
  rules: TokenRule[];
  colors: Record<string, string>;
};

export function themeDefinition(mode: ThemeMode): MonacoThemeDefinition {
  return mode === "dark"
    ? { base: "vs-dark", inherit: true, rules: DARK_THEME_RULES, colors: DARK_THEME_COLORS }
    : { base: "vs", inherit: true, rules: LIGHT_THEME_RULES, colors: LIGHT_THEME_COLORS };
}

export type EditorSettings = {
  fontSize: number;
  tabSize: number;
  wordWrap: boolean;
  minimap: boolean;
  stickyScroll: boolean;
  fontLigatures: boolean;
};

export const DEFAULT_EDITOR_SETTINGS: EditorSettings = {
  fontSize: 13,
  tabSize: 2,
  wordWrap: false,
  minimap: true,
  stickyScroll: true,
  fontLigatures: true,
};

export function clampEditorSettings(value: Partial<EditorSettings> | null | undefined): EditorSettings {
  const base = DEFAULT_EDITOR_SETTINGS;
  if (!value || typeof value !== "object") return { ...base };
  const size = typeof value.fontSize === "number" && Number.isFinite(value.fontSize) ? value.fontSize : base.fontSize;
  const tab = typeof value.tabSize === "number" && Number.isFinite(value.tabSize) ? value.tabSize : base.tabSize;
  return {
    fontSize: Math.min(24, Math.max(11, Math.round(size))),
    tabSize: Math.min(8, Math.max(1, Math.round(tab))),
    wordWrap: value.wordWrap === true,
    minimap: value.minimap !== false,
    stickyScroll: value.stickyScroll !== false,
    fontLigatures: value.fontLigatures !== false,
  };
}
