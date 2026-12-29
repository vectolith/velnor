import {
  MAX_FILE_BYTES,
  MAX_WORKSPACE_FILES,
  WorkspaceError,
  createDefaultWorkspace,
  makeFileId,
  normalizePath,
  type IdeFile,
  type Workspace,
} from "./workspace";

export type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

export type WorkspaceMeta = {
  id: string;
  name: string;
  updatedAt: number;
};

export const WORKSPACE_INDEX_KEY = "velnor.workspaces.v1";
export const WORKSPACE_ITEM_PREFIX = "velnor.workspace.v2.";
export const LEGACY_WORKSPACE_KEY = "velnor.ide.workspace.v1";
export const MAX_RECENT_WORKSPACES = 12;

function readIndex(storage: StorageLike): WorkspaceMeta[] {
  try {
    const raw = storage.getItem(WORKSPACE_INDEX_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const list: WorkspaceMeta[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const record = item as Record<string, unknown>;
      if (typeof record.id !== "string" || !/^[a-z0-9-]{1,64}$/i.test(record.id)) continue;
      if (seen.has(record.id)) continue;
      seen.add(record.id);
      list.push({
        id: record.id,
        name: typeof record.name === "string" && record.name.trim() ? record.name.trim().slice(0, 80) : "workspace",
        updatedAt: typeof record.updatedAt === "number" && Number.isFinite(record.updatedAt) ? record.updatedAt : 0,
      });
    }
    return list.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_RECENT_WORKSPACES);
  } catch {
    return [];
  }
}

function writeIndex(storage: StorageLike, list: WorkspaceMeta[]) {
  storage.setItem(WORKSPACE_INDEX_KEY, JSON.stringify(list.slice(0, MAX_RECENT_WORKSPACES)));
}

export function newWorkspaceId(): string {
  const random = Math.random().toString(36).slice(2, 8);
  return "ws-" + Date.now().toString(36) + "-" + random;
}

/** Validate untrusted workspace JSON (from storage or import) into a bounded workspace. */
export function sanitizeWorkspace(raw: unknown): Workspace | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (!Array.isArray(record.files) || record.files.length === 0) return null;
  const files: IdeFile[] = [];
  const seenPaths = new Set<string>();
  const seenIds = new Set<string>();
  for (const candidate of record.files) {
    if (!candidate || typeof candidate !== "object") continue;
    const file = candidate as Record<string, unknown>;
    if (typeof file.path !== "string" || typeof file.content !== "string") continue;
    if (file.content.length > MAX_FILE_BYTES || files.length >= MAX_WORKSPACE_FILES) continue;
    let path: string;
    try {
      path = normalizePath(file.path);
    } catch {
      continue;
    }
    const pathKey = path.toLowerCase();
    if (seenPaths.has(pathKey)) continue;
    let id = typeof file.id === "string" && file.id ? file.id : makeFileId(files);
    if (seenIds.has(id)) id = makeFileId(files);
    seenPaths.add(pathKey);
    seenIds.add(id);
    files.push({ id, path, content: file.content });
  }
  if (!files.length) return null;
  const activeId = typeof record.activeId === "string" && files.some((file) => file.id === record.activeId)
    ? record.activeId
    : files[0].id;
  let entry = "index.html";
  if (typeof record.entry === "string") {
    try {
      entry = normalizePath(record.entry);
    } catch {
      entry = "index.html";
    }
  }
  return { files, entry, activeId };
}

export function listWorkspaces(storage: StorageLike): WorkspaceMeta[] {
  return readIndex(storage);
}

export function readWorkspaceById(storage: StorageLike, id: string): Workspace | null {
  try {
    const raw = storage.getItem(WORKSPACE_ITEM_PREFIX + id);
    if (!raw) return null;
    return sanitizeWorkspace(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** Read the pre-multi-workspace storage key once for migration. */
export function readLegacyWorkspace(storage: StorageLike): Workspace | null {
  try {
    const raw = storage.getItem(LEGACY_WORKSPACE_KEY);
    if (!raw) return null;
    return sanitizeWorkspace(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveWorkspace(storage: StorageLike, meta: WorkspaceMeta, workspace: Workspace): WorkspaceMeta[] {
  try {
    storage.setItem(WORKSPACE_ITEM_PREFIX + meta.id, JSON.stringify(workspace));
  } catch {
    throw new WorkspaceError("Browser storage is full or blocked; the workspace was not saved.");
  }
  const list = readIndex(storage).filter((item) => item.id !== meta.id);
  const all = [{ ...meta, updatedAt: Date.now() }, ...list].sort((a, b) => b.updatedAt - a.updatedAt);
  const next = all.slice(0, MAX_RECENT_WORKSPACES);
  for (const dropped of all.slice(MAX_RECENT_WORKSPACES)) {
    try {
      storage.removeItem(WORKSPACE_ITEM_PREFIX + dropped.id);
    } catch {
      // ignore cleanup failures; the index no longer references it
    }
  }
  try {
    writeIndex(storage, next);
  } catch {
    throw new WorkspaceError("Browser storage is full or blocked; the workspace index was not saved.");
  }
  return next;
}

export function deleteWorkspace(storage: StorageLike, id: string): WorkspaceMeta[] {
  try {
    storage.removeItem(WORKSPACE_ITEM_PREFIX + id);
  } catch {
    // ignore storage errors on delete
  }
  const next = readIndex(storage).filter((item) => item.id !== id);
  writeIndex(storage, next);
  return next;
}

export function workspaceWithDefaults(workspace: Workspace | null): Workspace {
  return workspace ?? createDefaultWorkspace();
}
