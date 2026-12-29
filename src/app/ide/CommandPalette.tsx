"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { matchItems, parseLineNumber, parsePaletteQuery } from "@/lib/ide/palette";
import type { SourceSymbol } from "@/lib/ide/symbols";

export type PaletteCommand = {
  id: string;
  label: string;
  hint?: string;
  run: () => void;
};

export type PaletteFile = { id: string; path: string };

type PaletteItem = {
  key: string;
  label: string;
  hint?: string;
  kind: "command" | "file" | "symbol" | "line";
  run: () => void;
};

type CommandPaletteProps = {
  open: boolean;
  initialQuery?: string;
  commands: PaletteCommand[];
  files: PaletteFile[];
  symbols: SourceSymbol[];
  activeFileId: string | null;
  onOpenFile: (id: string, line?: number) => void;
  onGotoLine: (line: number) => void;
  onClose: () => void;
};

const SCOPE_HINTS: Record<string, string> = {
  all: "Type to find files and commands. Use > for commands, @ for symbols, : for a line.",
  commands: "Commands",
  files: "Files",
  symbols: "Symbols in the active file",
  line: "Type a line number",
};

export default function CommandPalette({ open, initialQuery = "", commands, files, symbols, activeFileId, onOpenFile, onGotoLine, onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState(initialQuery);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const parsed = parsePaletteQuery(query);

  const items = useMemo<PaletteItem[]>(() => {
    const commandItems: PaletteItem[] = commands.map((command) => ({
      key: "cmd:" + command.id,
      label: command.label,
      hint: command.hint,
      kind: "command",
      run: command.run,
    }));
    const fileItems: PaletteItem[] = files.map((file) => ({
      key: "file:" + file.id,
      label: file.path,
      hint: "open",
      kind: "file",
      run: () => onOpenFile(file.id),
    }));
    const symbolItems: PaletteItem[] = symbols.map((symbol, index) => ({
      key: "sym:" + index + ":" + symbol.name,
      label: symbol.name,
      hint: symbol.kind + " \u00b7 line " + symbol.line,
      kind: "symbol",
      run: () => {
        if (activeFileId) onOpenFile(activeFileId, symbol.line);
      },
    }));
    if (parsed.scope === "commands") return commandItems;
    if (parsed.scope === "files") return fileItems;
    if (parsed.scope === "symbols") return symbolItems;
    if (parsed.scope === "line") {
      const line = parseLineNumber(parsed.text);
      if (line === null) return [];
      return [{ key: "line:" + line, label: "Go to line " + line, hint: "line", kind: "line", run: () => onGotoLine(line) }];
    }
    return [...fileItems, ...commandItems];
  }, [activeFileId, commands, files, onGotoLine, onOpenFile, parsed.scope, parsed.text, symbols]);

  const matches = useMemo(() => (parsed.scope === "line" ? items : matchItems(items, parsed.text)), [items, parsed.scope, parsed.text]);

  useEffect(() => {
    if (!open) return;
    setQuery(initialQuery);
    setActive(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [open, initialQuery]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActive((value) => Math.min(value + 1, Math.max(matches.length - 1, 0)));
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setActive((value) => Math.max(value - 1, 0));
      }
      if (event.key === "Enter") {
        event.preventDefault();
        const item = matches[active];
        if (item) {
          item.run();
          onClose();
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, matches, onClose, open]);

  if (!open) return null;

  return (
    <div className="ide-palette-backdrop" onMouseDown={onClose}>
      <div className="ide-palette" onMouseDown={(event) => event.stopPropagation()}>
        <input
          ref={inputRef}
          className="ide-palette-input"
          value={query}
          placeholder="Type a command, file, @symbol or :line"
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
        />
        <div className="ide-palette-scope">{SCOPE_HINTS[parsed.scope]}</div>
        <div className="ide-palette-list">
          {matches.length === 0 ? <div className="ide-empty">No matches.</div> : null}
          {matches.map((item, index) => (
            <button
              key={item.key}
              type="button"
              className="ide-palette-item"
              data-active={index === active}
              data-kind={item.kind}
              onMouseEnter={() => setActive(index)}
              onClick={() => {
                item.run();
                onClose();
              }}
            >
              <span className="ide-palette-label">{item.label}</span>
              {item.hint ? <span className="ide-palette-hint">{item.hint}</span> : null}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
