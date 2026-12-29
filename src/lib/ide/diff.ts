export type DiffLine = {
  type: "same" | "add" | "del";
  text: string;
  oldLine: number | null;
  newLine: number | null;
};

export type DiffResult = {
  lines: DiffLine[];
  added: number;
  removed: number;
  truncated: boolean;
};

const MAX_DIFF_CELLS = 4_000_000;
export const MAX_DIFF_LINES = 1_500;

function splitLines(text: string): string[] {
  if (text === "") return [];
  return text.replace(/\r\n/g, "\n").split("\n");
}

/** Line-based diff (longest common subsequence) for reviewing proposed file changes. */
export function diffLines(before: string, after: string, maxLines = MAX_DIFF_LINES): DiffResult {
  const oldLines = splitLines(before);
  const newLines = splitLines(after);
  if (oldLines.length > maxLines || newLines.length > maxLines || oldLines.length * newLines.length > MAX_DIFF_CELLS) {
    const lines: DiffLine[] = [];
    let oldLine = 1;
    let newLine = 1;
    for (const text of oldLines) lines.push({ type: "del", text, oldLine: oldLine++, newLine: null });
    for (const text of newLines) lines.push({ type: "add", text, oldLine: null, newLine: newLine++ });
    return { lines, added: newLines.length, removed: oldLines.length, truncated: true };
  }

  const n = oldLines.length;
  const m = newLines.length;
  const table = new Uint32Array((n + 1) * (m + 1));
  const width = m + 1;
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        oldLines[i] === newLines[j]
          ? table[(i + 1) * width + (j + 1)] + 1
          : Math.max(table[(i + 1) * width + j], table[i * width + (j + 1)]);
    }
  }

  const lines: DiffLine[] = [];
  let added = 0;
  let removed = 0;
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (oldLines[i] === newLines[j]) {
      lines.push({ type: "same", text: oldLines[i], oldLine: i + 1, newLine: j + 1 });
      i += 1;
      j += 1;
    } else if (table[(i + 1) * width + j] >= table[i * width + (j + 1)]) {
      lines.push({ type: "del", text: oldLines[i], oldLine: i + 1, newLine: null });
      removed += 1;
      i += 1;
    } else {
      lines.push({ type: "add", text: newLines[j], oldLine: null, newLine: j + 1 });
      added += 1;
      j += 1;
    }
  }
  while (i < n) {
    lines.push({ type: "del", text: oldLines[i], oldLine: i + 1, newLine: null });
    removed += 1;
    i += 1;
  }
  while (j < m) {
    lines.push({ type: "add", text: newLines[j], oldLine: null, newLine: j + 1 });
    added += 1;
    j += 1;
  }
  return { lines, added, removed, truncated: false };
}

export type DiffHunk = { lines: DiffLine[] };

/** Group changed lines with a little surrounding context for compact review cards. */
export function diffHunks(result: DiffResult, context = 2): DiffHunk[] {
  const hunks: DiffHunk[] = [];
  let current: DiffLine[] | null = null;
  let pending: DiffLine[] = [];
  for (const line of result.lines) {
    if (line.type === "same") {
      if (current) {
        pending.push(line);
        if (pending.length > context * 2) {
          current.push(...pending.slice(0, context));
          hunks.push({ lines: current });
          current = null;
          pending = [];
        }
      } else {
        pending.push(line);
        if (pending.length > context) pending.shift();
      }
    } else {
      if (!current) {
        current = [...pending.slice(-context)];
        pending = [];
      } else {
        current.push(...pending);
        pending = [];
      }
      current.push(line);
    }
  }
  if (current) {
    current.push(...pending.slice(0, context));
    hunks.push({ lines: current });
  }
  return hunks;
}
