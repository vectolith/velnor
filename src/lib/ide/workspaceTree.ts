import { normalizePath, uniquePath, WorkspaceError, type IdeFile } from "./workspace";

export type TreeFolder = {
  kind: "folder";
  name: string;
  path: string;
  children: TreeNode[];
};

export type TreeFile = {
  kind: "file";
  name: string;
  file: IdeFile;
};

export type TreeNode = TreeFolder | TreeFile;

export function baseName(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? path : path.slice(index + 1);
}

export function dirName(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? "" : path.slice(0, index);
}

function compareNodes(a: TreeNode, b: TreeNode): number {
  if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
  return a.name.localeCompare(b.name, "en", { sensitivity: "base" });
}

function sortNodes(nodes: TreeNode[]): TreeNode[] {
  nodes.sort(compareNodes);
  for (const node of nodes) if (node.kind === "folder") sortNodes(node.children);
  return nodes;
}

/** Build a folder tree from flat file paths. Folders are derived from path segments. */
export function buildFileTree(files: IdeFile[]): TreeNode[] {
  const root: TreeNode[] = [];
  const folders = new Map<string, TreeFolder>();
  const ordered = [...files].sort((a, b) => a.path.localeCompare(b.path, "en", { sensitivity: "base" }));
  for (const file of ordered) {
    const parts = file.path.split("/");
    let siblings: TreeNode[] = root;
    let prefix = "";
    for (let i = 0; i < parts.length - 1; i += 1) {
      prefix = prefix ? prefix + "/" + parts[i] : parts[i];
      let folder = folders.get(prefix);
      if (!folder) {
        folder = { kind: "folder", name: parts[i], path: prefix, children: [] };
        folders.set(prefix, folder);
        siblings.push(folder);
      }
      siblings = folder.children;
    }
    siblings.push({ kind: "file", name: parts[parts.length - 1], file });
  }
  return sortNodes(root);
}

export type MoveResult = { files: IdeFile[]; path: string };

/** Move a file into a folder ("" is the workspace root), keeping the name unique. */
export function moveFile(files: IdeFile[], id: string, targetDir: string): MoveResult {
  const file = files.find((candidate) => candidate.id === id);
  if (!file) throw new WorkspaceError("That file is no longer in the workspace.");
  const name = baseName(file.path);
  const trimmed = targetDir.trim();
  const dir = trimmed === "" || trimmed === "/" ? "" : normalizePath(trimmed);
  const desired = dir ? dir + "/" + name : name;
  const path = uniquePath(files, desired, id);
  if (path === file.path) return { files, path };
  return { files: files.map((candidate) => (candidate.id === id ? { ...candidate, path } : candidate)), path };
}

/** Rename a folder: every file under it moves with it. Rejects collisions. */
export function renameFolder(files: IdeFile[], folder: string, nextFolder: string): IdeFile[] {
  const from = normalizePath(folder);
  const to = normalizePath(nextFolder);
  if (from === to) return files;
  const inside = files.filter((file) => file.path.startsWith(from + "/"));
  if (!inside.length) throw new WorkspaceError("That folder has no files.");
  const outside = new Set(
    files.filter((file) => !file.path.startsWith(from + "/")).map((file) => file.path.toLowerCase())
  );
  const moves = new Map<string, string>();
  for (const file of inside) {
    const nextPath = to + file.path.slice(from.length);
    if (outside.has(nextPath.toLowerCase())) {
      throw new WorkspaceError("A file already exists at " + nextPath + ".");
    }
    moves.set(file.id, nextPath);
  }
  return files.map((file) => {
    const moved = moves.get(file.id);
    return moved ? { ...file, path: moved } : file;
  });
}

export function allFolderPaths(files: IdeFile[]): string[] {
  const seen = new Set<string>();
  for (const file of files) {
    const parts = file.path.split("/");
    let prefix = "";
    for (let i = 0; i < parts.length - 1; i += 1) {
      prefix = prefix ? prefix + "/" + parts[i] : parts[i];
      seen.add(prefix);
    }
  }
  return [...seen].sort((a, b) => a.localeCompare(b));
}

export function flattenTree(nodes: TreeNode[]): IdeFile[] {
  const out: IdeFile[] = [];
  const walk = (list: TreeNode[]) => {
    for (const node of list) {
      if (node.kind === "file") out.push(node.file);
      else walk(node.children);
    }
  };
  walk(nodes);
  return out;
}
