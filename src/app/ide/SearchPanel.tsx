"use client";

import { useMemo, useRef, useEffect, useState } from "react";
import { Replace, Search } from "lucide-react";
import { replaceWorkspace, searchWorkspace, type SearchOptions } from "@/lib/ide/search";
import { WorkspaceError, type IdeFile } from "@/lib/ide/workspace";

type SearchPanelProps = {
  files: IdeFile[];
  entry?: string;
  activeId: string;
  focusNonce: number;
  onReplaceFiles: (files: IdeFile[]) => void;
  onOpen: (fileId: string, line: number, column: number) => void;
  notify: (text: string, tone?: "info" | "error") => void;
};

export default function SearchPanel({ files, entry = "index.html", activeId, focusNonce, onReplaceFiles, onOpen, notify }: SearchPanelProps) {
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [regex, setRegex] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusNonce > 0) inputRef.current?.focus();
  }, [focusNonce]);

  const options: SearchOptions = { caseSensitive, wholeWord, regex };

  const outcome = useMemo(() => {
    try {
      return { result: searchWorkspace(files, query, options), error: null as string | null };
    } catch (error) {
      return { result: null, error: error instanceof WorkspaceError ? error.message : "Search failed." };
    }
  }, [caseSensitive, files, query, regex, wholeWord]);

  function replaceAll() {
    if (!query) {
      notify("Enter text to replace.", "error");
      return;
    }
    try {
      const result = replaceWorkspace({ files, entry, activeId }, query, replacement, options);
      if (result.replaced === 0) {
        notify("No matches to replace.");
        return;
      }
      onReplaceFiles(result.workspace.files);
      notify("Replaced " + result.replaced + " match(es) in " + result.filesChanged + " file(s)");
    } catch (error) {
      notify(error instanceof WorkspaceError ? error.message : "Replace failed.", "error");
    }
  }

  return (
    <div className="ide-search-panel">
      <div className="ide-search-field">
        <Search size={13} />
        <input ref={inputRef} className="ide-input" value={query} placeholder="Search across files" onChange={(event) => setQuery(event.target.value)} />
      </div>
      <div className="ide-search-field">
        <Replace size={13} />
        <input className="ide-input" value={replacement} placeholder="Replace with" onChange={(event) => setReplacement(event.target.value)} />
      </div>
      <div className="ide-search-options">
        <label><input type="checkbox" checked={caseSensitive} onChange={(event) => setCaseSensitive(event.target.checked)} /> Aa</label>
        <label><input type="checkbox" checked={wholeWord} onChange={(event) => setWholeWord(event.target.checked)} /> word</label>
        <label><input type="checkbox" checked={regex} onChange={(event) => setRegex(event.target.checked)} /> .*</label>
        <button type="button" className="ide-button" onClick={replaceAll}>Replace all</button>
      </div>
      {outcome.error ? <p className="ide-search-error">{outcome.error}</p> : null}
      {outcome.result ? (
        <p className="ide-search-summary">
          {outcome.result.total === 0 ? (query ? "No matches." : "Type to search.") : outcome.result.total + " match(es) in " + outcome.result.filesWithMatches + " file(s)" + (outcome.result.truncated ? " (showing the first " + outcome.result.matches.length + ")" : "")}
        </p>
      ) : null}
      <div className="ide-search-results">
        {outcome.result?.matches.map((match, index) => (
          <button key={match.fileId + ":" + match.line + ":" + match.column + ":" + index} type="button" className="ide-search-result" onClick={() => onOpen(match.fileId, match.line, match.column)}>
            <span className="ide-search-result-path">{match.path}</span>
            <span className="ide-search-result-line">{match.line}:{match.column} {match.lineText}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
