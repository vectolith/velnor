import { WorkspaceError, type IdeFile, type Workspace } from "./workspace";

export type SearchOptions = {
  caseSensitive?: boolean;
  regex?: boolean;
  wholeWord?: boolean;
};

export type SearchMatch = {
  fileId: string;
  path: string;
  line: number;
  column: number;
  lineText: string;
  matchStart: number;
  matchEnd: number;
};

export type SearchResult = {
  matches: SearchMatch[];
  total: number;
  truncated: boolean;
  filesWithMatches: number;
  filesSearched: number;
};

export type ReplaceResult = {
  workspace: Workspace;
  replaced: number;
  filesChanged: number;
};

export const MAX_SEARCH_MATCHES = 500;
const MAX_LINE_PREVIEW = 240;

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function buildSearchPattern(query: string, options: SearchOptions = {}): RegExp {
  const source = options.regex ? query : escapeRegExp(query);
  const wrapped = options.wholeWord ? "\\b(?:" + source + ")\\b" : source;
  const flags = "g" + (options.caseSensitive ? "" : "i");
  try {
    return new RegExp(wrapped, flags);
  } catch {
    throw new WorkspaceError("That is not a valid regular expression.");
  }
}

function clipLine(text: string): string {
  return text.length > MAX_LINE_PREVIEW ? text.slice(0, MAX_LINE_PREVIEW) + "\u2026" : text;
}

export function searchWorkspace(files: IdeFile[], query: string, options: SearchOptions = {}): SearchResult {
  if (!query) return { matches: [], total: 0, truncated: false, filesWithMatches: 0, filesSearched: files.length };
  if (query.length > 400) throw new WorkspaceError("Search text is too long.");
  const pattern = buildSearchPattern(query, options);
  const matches: SearchMatch[] = [];
  let total = 0;
  let truncated = false;
  let filesWithMatches = 0;

  for (const file of files) {
    const lines = file.content.split("\n");
    let fileHasMatch = false;
    for (let index = 0; index < lines.length; index += 1) {
      const lineText = lines[index];
      pattern.lastIndex = 0;
      let found: RegExpExecArray | null;
      while ((found = pattern.exec(lineText)) !== null) {
        total += 1;
        fileHasMatch = true;
        if (matches.length < MAX_SEARCH_MATCHES) {
          matches.push({
            fileId: file.id,
            path: file.path,
            line: index + 1,
            column: found.index + 1,
            lineText: clipLine(lineText),
            matchStart: found.index,
            matchEnd: found.index + Math.max(found[0].length, 1),
          });
        } else {
          truncated = true;
          break;
        }
        if (found[0].length === 0) pattern.lastIndex += 1;
        if (pattern.lastIndex > lineText.length) break;
      }
      if (truncated) break;
    }
    if (fileHasMatch) filesWithMatches += 1;
    if (truncated) break;
  }

  return { matches, total, truncated, filesWithMatches, filesSearched: files.length };
}

export function replaceWorkspace(
  workspace: Workspace,
  query: string,
  replacement: string,
  options: SearchOptions = {}
): ReplaceResult {
  if (!query) throw new WorkspaceError("Enter text to replace.");
  const pattern = buildSearchPattern(query, options);
  let replaced = 0;
  let filesChanged = 0;
  const files = workspace.files.map((file) => {
    pattern.lastIndex = 0;
    let count = 0;
    const content = file.content.replace(pattern, (...args: unknown[]) => {
      count += 1;
      if (options.regex) {
        return replacement.replace(/\$(\d)/g, (_all: string, group: string) => {
          const index = Number(group);
          const captured = args[index];
          return typeof captured === "string" ? captured : "";
        });
      }
      return replacement;
    });
    if (count > 0) {
      replaced += count;
      filesChanged += 1;
      return { ...file, content };
    }
    return file;
  });
  return { workspace: { ...workspace, files }, replaced, filesChanged };
}
