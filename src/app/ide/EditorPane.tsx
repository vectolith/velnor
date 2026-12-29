"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { OnMount } from "@monaco-editor/react";
import { ChevronRight, ListTree, X } from "lucide-react";
import { detectLanguage } from "@/lib/ide/workspace";
import { THEME_NAMES, monacoLanguage, type EditorSettings, type ThemeMode } from "@/lib/ide/editorConfig";
import { applyMonacoTheme, ensureMonacoSetup, plistMarkers, toMonacoMarkers } from "@/lib/ide/monacoSetup";
import { renameIdentifier, sortLines, swiftDiagnostics } from "@/lib/ide/swiftDiagnostics";
import { parsePlist } from "@/lib/ide/xcodeProject";
import { breadcrumbFor, extractSymbols } from "@/lib/ide/symbols";

const MonacoEditor = dynamic(() => import("@monaco-editor/react"), {
  ssr: false,
  loading: () => <div className="ide-empty">Loading editor…</div>,
});

export type EditorProblem = { line: number; severity: "error" | "warning" | "info"; message: string };
export type CursorInfo = { line: number; column: number; selected: number };

type EditorPaneProps = {
  path: string | null;
  value: string;
  theme: ThemeMode;
  settings: EditorSettings;
  onChange: (value: string) => void;
  onSave: () => void;
  onCursor?: (info: CursorInfo) => void;
  onProblems?: (problems: EditorProblem[]) => void;
  onNotice?: (text: string) => void;
  onClose?: () => void;
  reveal?: { line: number; column?: number; nonce: number } | null;
};

export default function EditorPane({ path, value, theme, settings, onChange, onSave, onCursor, onProblems, onNotice, onClose, reveal }: EditorPaneProps) {
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
  const monacoRef = useRef<Parameters<OnMount>[1] | null>(null);
  const callbacksRef = useRef({ onChange, onSave, onCursor, onProblems, onNotice, theme });
  const [cursorLine, setCursorLine] = useState(1);
  const [outlineOpen, setOutlineOpen] = useState(false);

  callbacksRef.current = { onChange, onSave, onCursor, onProblems, onNotice, theme };

  const symbols = useMemo(() => extractSymbols(path, value), [path, value]);
  const crumbs = useMemo(() => breadcrumbFor(symbols, cursorLine), [symbols, cursorLine]);

  const reportCursor = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const position = editor.getPosition();
    const selection = editor.getSelection();
    const model = editor.getModel();
    if (!position) return;
    setCursorLine(position.lineNumber);
    let selected = 0;
    if (selection && model) selected = model.getValueInRange(selection).length;
    callbacksRef.current.onCursor?.({ line: position.lineNumber, column: position.column, selected });
  }, []);

  const runRename = useCallback(() => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    const position = editor?.getPosition();
    if (!editor || !model || !position) return;
    const word = model.getWordAtPosition(position);
    if (!word) {
      callbacksRef.current.onNotice?.("Put the cursor on an identifier to rename it.");
      return;
    }
    const next = window.prompt("Rename " + word.word + " to", word.word);
    if (next === null || next.trim() === "" || next.trim() === word.word) return;
    const result = renameIdentifier(model.getValue(), word.word, next.trim());
    if (result.count === 0) return;
    editor.executeEdits("velnor.rename", [{ range: model.getFullModelRange(), text: result.content }]);
    callbacksRef.current.onNotice?.("Renamed " + result.count + " occurrence(s)");
  }, []);

  const runFormat = useCallback(() => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    if (!editor || !model) return;
    const selection = editor.getSelection();
    const startLine = selection && !selection.isEmpty() ? selection.startLineNumber : 1;
    const endLine = selection && !selection.isEmpty() ? selection.endLineNumber : model.getLineCount();
    const before = model.getValue();
    const after = sortLines(before, startLine, endLine);
    if (after === before) {
      callbacksRef.current.onNotice?.("Lines are already sorted in that range.");
      return;
    }
    editor.executeEdits("velnor.format", [{ range: model.getFullModelRange(), text: after }]);
    callbacksRef.current.onNotice?.("Sorted lines " + startLine + "-" + endLine);
  }, []);

  const handleMount: OnMount = useCallback((editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    ensureMonacoSetup(monaco);
    applyMonacoTheme(monaco, callbacksRef.current.theme);
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => callbacksRef.current.onSave());
    editor.addAction({ id: "velnor.renameSymbol", label: "Rename symbol", keybindings: [monaco.KeyCode.F2], run: () => runRename() });
    editor.addAction({
      id: "velnor.formatDocument",
      label: "Sort lines (format document)",
      keybindings: [monaco.KeyMod.Shift | monaco.KeyMod.Alt | monaco.KeyCode.KeyF],
      run: () => runFormat(),
    });
    editor.onDidChangeCursorPosition(() => reportCursor());
    editor.onDidChangeCursorSelection(() => reportCursor());
    reportCursor();
  }, [reportCursor, runFormat, runRename]);

  useEffect(() => {
    const monaco = monacoRef.current;
    if (monaco) applyMonacoTheme(monaco, theme);
  }, [theme]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.updateOptions({
      fontSize: settings.fontSize,
      tabSize: settings.tabSize,
      wordWrap: settings.wordWrap ? "on" : "off",
      minimap: { enabled: settings.minimap },
      stickyScroll: { enabled: settings.stickyScroll },
      fontLigatures: settings.fontLigatures,
    });
  }, [settings]);

  useEffect(() => {
    const monaco = monacoRef.current;
    const editor = editorRef.current;
    if (!monaco || !editor) return;
    const timer = window.setTimeout(() => {
      const model = editor.getModel();
      if (!model) return;
      const language = path ? detectLanguage(path) : "plaintext";
      let problems: EditorProblem[] = [];
      if (language === "swift") {
        const diagnostics = swiftDiagnostics(value);
        monaco.editor.setModelMarkers(model, "velnor", toMonacoMarkers(monaco, diagnostics));
        problems = diagnostics.map((item) => ({ line: item.line, severity: item.severity, message: item.message }));
      } else if (language === "plist") {
        const parsed = parsePlist(value);
        if (parsed.error) {
          monaco.editor.setModelMarkers(model, "velnor", plistMarkers(monaco, parsed.error));
          problems = [{ line: 1, severity: "error", message: parsed.error }];
        } else {
          monaco.editor.setModelMarkers(model, "velnor", []);
        }
      } else {
        monaco.editor.setModelMarkers(model, "velnor", []);
      }
      callbacksRef.current.onProblems?.(problems);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [path, value]);

  useEffect(() => {
    if (!reveal) return;
    const editor = editorRef.current;
    if (!editor) return;
    editor.revealLineInCenter(reveal.line);
    editor.setPosition({ lineNumber: reveal.line, column: Math.max(1, reveal.column ?? 1) });
    editor.focus();
  }, [reveal]);

  if (!path) {
    return <div className="ide-empty">Pick a file to start editing.</div>;
  }

  const language = detectLanguage(path);

  return (
    <div className="ide-editor-wrap">
      <div className="ide-breadcrumb">
        <span className="ide-breadcrumb-path">{path}</span>
        {crumbs.map((crumb) => (
          <span key={crumb} className="ide-breadcrumb-crumb">
            <ChevronRight size={12} />
            {crumb}
          </span>
        ))}
        <div className="ide-editor-tools">
          <button type="button" className="ide-text-button" onClick={() => setOutlineOpen((open) => !open)} title="Outline">
            <ListTree size={13} /> outline
          </button>
          <button type="button" className="ide-text-button" onClick={runFormat} title="Sort lines in the selection or file">
            sort
          </button>
          <button type="button" className="ide-text-button" onClick={runRename} title="Rename symbol (F2)">
            rename
          </button>
          {onClose ? (
            <button type="button" className="ide-text-button" onClick={onClose} aria-label="Close split editor" title="Close split">
              <X size={13} />
            </button>
          ) : null}
        </div>
      </div>
      {outlineOpen ? (
        <div className="ide-outline">
          {symbols.length === 0 ? <span className="ide-outline-empty">No symbols found in this file.</span> : null}
          {symbols.map((symbol, index) => (
            <button
              key={symbol.name + ":" + symbol.line + ":" + index}
              type="button"
              className="ide-outline-item"
              onClick={() => {
                const editor = editorRef.current;
                if (!editor) return;
                editor.revealLineInCenter(symbol.line);
                editor.setPosition({ lineNumber: symbol.line, column: 1 });
                editor.focus();
              }}
            >
              <span className="ide-outline-kind">{symbol.kind}</span>
              <span>{symbol.name}</span>
              <span className="ide-outline-line">{symbol.line}</span>
            </button>
          ))}
        </div>
      ) : null}
      <div className="ide-editor">
        <MonacoEditor
          path={path}
          language={monacoLanguage(language)}
          value={value}
          theme={THEME_NAMES[theme]}
          onChange={(next) => callbacksRef.current.onChange(next ?? "")}
          onMount={handleMount}
          options={{
            fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
            fontSize: settings.fontSize,
            minimap: { enabled: settings.minimap },
            lineNumbersMinChars: 4,
            scrollBeyondLastLine: false,
            smoothScrolling: true,
            tabSize: settings.tabSize,
            automaticLayout: true,
            renderLineHighlight: "all",
            stickyScroll: { enabled: settings.stickyScroll },
            fontLigatures: settings.fontLigatures,
            wordWrap: settings.wordWrap ? "on" : "off",
            quickSuggestions: { other: true, comments: false, strings: false },
            suggestOnTriggerCharacters: true,
            snippetSuggestions: "top",
            padding: { top: 8, bottom: 8 },
          }}
        />
      </div>
    </div>
  );
}
