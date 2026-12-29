import type * as Monaco from "monaco-editor";
import { THEME_NAMES, themeDefinition, type ThemeMode } from "./editorConfig";
import { swiftCompletionCandidates, swiftMonarchDefinition } from "./swiftLanguage";
import type { SwiftDiagnostic } from "./swiftDiagnostics";

const SWIFT_CONFIGURATION: Monaco.languages.LanguageConfiguration = {
  comments: { lineComment: "//", blockComment: ["/*", "*/"] },
  brackets: [
    ["{", "}"],
    ["[", "]"],
    ["(", ")"],
  ],
  autoClosingPairs: [
    { open: "{", close: "}" },
    { open: "[", close: "]" },
    { open: "(", close: ")" },
    { open: '"', close: '"' },
  ],
  surroundingPairs: [
    { open: "{", close: "}" },
    { open: "[", close: "]" },
    { open: "(", close: ")" },
    { open: '"', close: '"' },
  ],
  indentationRules: {
    increaseIndentPattern: /^.*(\{[^}"']*|\([^)"']*|\[[^\]"']*)$/,
    decreaseIndentPattern: /^\s*[}\]]/,
  },
};

let configured = false;

/** Register the Velnor themes, Swift language, snippets and completions once per page. */
export function ensureMonacoSetup(monaco: typeof Monaco): void {
  if (configured) return;
  configured = true;

  monaco.editor.defineTheme(THEME_NAMES.dark, themeDefinition("dark"));
  monaco.editor.defineTheme(THEME_NAMES.light, themeDefinition("light"));

  if (!monaco.languages.getLanguages().some((language) => language.id === "swift")) {
    monaco.languages.register({ id: "swift", extensions: [".swift"] });
  }
  monaco.languages.setMonarchTokensProvider("swift", swiftMonarchDefinition as unknown as Monaco.languages.IMonarchLanguage);
  monaco.languages.setLanguageConfiguration("swift", SWIFT_CONFIGURATION);

  monaco.languages.registerCompletionItemProvider("swift", {
    triggerCharacters: [".", "$"],
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };
      const suggestions: Monaco.languages.CompletionItem[] = swiftCompletionCandidates().map((candidate) => {
        const kind =
          candidate.kind === "keyword"
            ? monaco.languages.CompletionItemKind.Keyword
            : candidate.kind === "view"
              ? monaco.languages.CompletionItemKind.Class
              : candidate.kind === "modifier"
                ? monaco.languages.CompletionItemKind.Method
                : monaco.languages.CompletionItemKind.Snippet;
        const isSnippet = /\$\{?\d/.test(candidate.insertText) || candidate.insertText.includes("$0");
        return {
          label: candidate.label,
          kind,
          detail: candidate.detail,
          insertText: candidate.insertText,
          insertTextRules: isSnippet ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet : undefined,
          range,
        };
      });
      return { suggestions };
    },
  });
}

export function applyMonacoTheme(monaco: typeof Monaco, mode: ThemeMode): void {
  monaco.editor.setTheme(THEME_NAMES[mode]);
}

/** Map Swift diagnostics to Monaco marker data. */
export function toMonacoMarkers(monaco: typeof Monaco, diagnostics: SwiftDiagnostic[]): Monaco.editor.IMarkerData[] {
  return diagnostics.map((diagnostic) => ({
    severity:
      diagnostic.severity === "error"
        ? monaco.MarkerSeverity.Error
        : diagnostic.severity === "warning"
          ? monaco.MarkerSeverity.Warning
          : monaco.MarkerSeverity.Info,
    message: diagnostic.message + " (" + diagnostic.code + ")",
    startLineNumber: Math.max(1, diagnostic.line),
    startColumn: Math.max(1, diagnostic.column),
    endLineNumber: Math.max(1, diagnostic.line),
    endColumn: Math.max(1, diagnostic.column) + 1,
  }));
}

export function plistMarkers(monaco: typeof Monaco, error: string): Monaco.editor.IMarkerData[] {
  return [
    {
      severity: monaco.MarkerSeverity.Error,
      message: error,
      startLineNumber: 1,
      startColumn: 1,
      endLineNumber: 1,
      endColumn: 2,
    },
  ];
}
