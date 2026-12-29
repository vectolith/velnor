"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  Download,
  Eye,
  FileCheck,
  FilePlus2,
  GitBranch,
  History,
  ListTodo,
  Maximize2,
  Minimize2,
  Moon,
  PanelLeft,
  Play,
  Save,
  Search,
  Settings,
  Sparkles,
  Sun,
  Terminal,
  Upload,
  X,
} from "lucide-react";
import EditorPane, { type CursorInfo, type EditorProblem } from "./EditorPane";
import FileTree from "./FileTree";
import PreviewPane, { type ConsoleLine } from "./PreviewPane";
import SwiftCanvasPane from "./SwiftCanvasPane";
import XcodeNavigator from "./XcodeNavigator";
import SearchPanel from "./SearchPanel";
import RunnerPanel from "./RunnerPanel";
import AiPanel from "./AiPanel";
import TaskPanel from "./TaskPanel";
import PreflightPanel from "./PreflightPanel";
import GitHubPanel from "./GitHubPanel";
import CommandPalette, { type PaletteCommand } from "./CommandPalette";
import { SettingsDialog, ShortcutsDialog, WelcomeDialog, type NewWorkspaceKind } from "./Dialogs";
import {
  WorkspaceError,
  addFile,
  changedFileIds,
  createDefaultWorkspace,
  detectLanguage,
  hasUnsavedChanges,
  languageLabel,
  reconcileEntry,
  removeFile,
  renameFile,
  sortFiles,
  updateContent,
  type IdeFile,
  type Workspace,
} from "@/lib/ide/workspace";
import {
  deleteWorkspace,
  listWorkspaces,
  newWorkspaceId,
  readLegacyWorkspace,
  readWorkspaceById,
  saveWorkspace,
  type WorkspaceMeta,
} from "@/lib/ide/workspaces";
import { createSnapshot, parseSnapshotHistory, restoreSnapshot, retainSnapshots, type WorkspaceSnapshot } from "@/lib/ide/snapshots";
import { createWorkspaceFromBundle, parseWorkspaceBundle } from "@/lib/ide/workspaceImport";
import { buildAssistantWorkspaceContext } from "@/lib/ide/inventory";
import { buildAppTemplate, buildPackageTemplate } from "@/lib/ide/xcodeProject";
import { DEFAULT_EDITOR_SETTINGS, clampEditorSettings, type EditorSettings, type ThemeMode } from "@/lib/ide/editorConfig";
import {
  DEFAULT_PANE_SIZES,
  clampPaneSizes,
  closeTab,
  openTab,
  parsePaneSizes,
  reconcileTabs,
  serializePaneSizes,
  type OpenTabs,
  type PaneKey,
  type PaneSizes,
} from "@/lib/ide/layout";
import { extractSymbols } from "@/lib/ide/symbols";

const KEYS = {
  theme: "velnor.theme.v1",
  settings: "velnor.editor.settings.v1",
  layout: "velnor.layout.v1",
  snapshots: "velnor.ide.snapshots.v1",
};

type Toast = { text: string; tone: "info" | "error" };
type SidebarView = "files" | "xcode" | "search";
type PreviewTab = "html" | "canvas";
type BottomTab = "console" | "problems" | "build";

function freshWorkspace(meta: WorkspaceMeta, ws: Workspace, setState: {
  setWorkspaceId: (id: string) => void;
  setWorkspaceName: (name: string) => void;
  setWorkspace: (ws: Workspace) => void;
  setOpenTabs: (tabs: OpenTabs) => void;
  setSavedFiles: (files: IdeFile[]) => void;
}) {
  setState.setWorkspaceId(meta.id);
  setState.setWorkspaceName(meta.name);
  setState.setWorkspace(ws);
  setState.setOpenTabs({ ids: ws.activeId ? [ws.activeId] : [], activeId: ws.activeId });
  setState.setSavedFiles(ws.files);
}

export function IdeShell() {
  const [ready, setReady] = useState(false);
  const [workspaces, setWorkspaces] = useState<WorkspaceMeta[]>([]);
  const [workspaceId, setWorkspaceId] = useState("");
  const [workspaceName, setWorkspaceName] = useState("untitled");
  const [workspace, setWorkspace] = useState<Workspace>(() => createDefaultWorkspace());
  const [openTabs, setOpenTabs] = useState<OpenTabs>({ ids: [], activeId: null });
  const [savedFiles, setSavedFiles] = useState<IdeFile[]>(() => createDefaultWorkspace().files);
  const [theme, setTheme] = useState<ThemeMode>("dark");
  const [settings, setSettings] = useState<EditorSettings>(DEFAULT_EDITOR_SETTINGS);
  const [paneSizes, setPaneSizes] = useState<PaneSizes>(DEFAULT_PANE_SIZES);
  const [focusMode, setFocusMode] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarView, setSidebarView] = useState<SidebarView>("files");
  const [searchNonce, setSearchNonce] = useState(0);
  const [previewOpen, setPreviewOpen] = useState(true);
  const [previewTab, setPreviewTab] = useState<PreviewTab>("html");
  const [aiOpen, setAiOpen] = useState(true);
  const [bottomTab, setBottomTab] = useState<BottomTab | null>("console");
  const [consoleLines, setConsoleLines] = useState<ConsoleLine[]>([]);
  const [consoleFilter, setConsoleFilter] = useState<"all" | "error" | "warn">("all");
  const [problems, setProblems] = useState<EditorProblem[]>([]);
  const [cursor, setCursor] = useState<CursorInfo>({ line: 1, column: 1, selected: 0 });
  const [splitId, setSplitId] = useState<string | null>(null);
  const [reveal, setReveal] = useState<{ line: number; column?: number; nonce: number } | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [githubOpen, setGithubOpen] = useState(false);
  const [tasksOpen, setTasksOpen] = useState(false);
  const [preflightOpen, setPreflightOpen] = useState(false);
  const [token, setToken] = useState("");
  const [snapshots, setSnapshots] = useState<WorkspaceSnapshot[]>([]);
  const [toast, setToast] = useState<Toast | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const importInputRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<{ pane: PaneKey; startX: number; startSizes: PaneSizes } | null>(null);

  const notify = useCallback((text: string, tone: Toast["tone"] = "info") => {
    setToast({ text, tone });
  }, []);

  useEffect(() => {
    const storage = window.localStorage;
    try {
      const list = listWorkspaces(storage);
      if (list.length) {
        const meta = list[0];
        const stored = readWorkspaceById(storage, meta.id) ?? createDefaultWorkspace();
        setWorkspaces(list);
        freshWorkspace(meta, stored, { setWorkspaceId, setWorkspaceName, setWorkspace, setOpenTabs, setSavedFiles });
      } else {
        const legacy = readLegacyWorkspace(storage);
        const ws = legacy ?? createDefaultWorkspace();
        const meta: WorkspaceMeta = { id: newWorkspaceId(), name: legacy ? "workspace" : "untitled", updatedAt: Date.now() };
        const next = saveWorkspace(storage, meta, ws);
        setWorkspaces(next);
        freshWorkspace(meta, ws, { setWorkspaceId, setWorkspaceName, setWorkspace, setOpenTabs, setSavedFiles });
      }
      const storedTheme = storage.getItem(KEYS.theme);
      if (storedTheme === "light" || storedTheme === "dark") setTheme(storedTheme);
      const storedSettings = storage.getItem(KEYS.settings);
      if (storedSettings) {
        try {
          setSettings(clampEditorSettings(JSON.parse(storedSettings) as Partial<EditorSettings>));
        } catch {
          setSettings({ ...DEFAULT_EDITOR_SETTINGS });
        }
      }
      setPaneSizes(parsePaneSizes(storage.getItem(KEYS.layout)));
      const storedSnapshots = storage.getItem(KEYS.snapshots);
      if (storedSnapshots) {
        try {
          setSnapshots(parseSnapshotHistory(storedSnapshots));
        } catch {
          setSnapshots([]);
        }
      }
    } catch {
      notify("Browser storage could not be read; starting with a fresh workspace.", "error");
    }
    setReady(true);
  }, [notify]);

  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(KEYS.theme, theme);
    } catch {
      /* storage full */
    }
  }, [ready, theme]);

  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(KEYS.settings, JSON.stringify(settings));
    } catch {
      /* storage full */
    }
  }, [ready, settings]);

  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(KEYS.layout, serializePaneSizes(paneSizes));
    } catch {
      /* storage full */
    }
  }, [ready, paneSizes]);

  useEffect(() => {
    if (!ready || !workspaceId) return;
    const timer = window.setTimeout(() => {
      try {
        const list = saveWorkspace(window.localStorage, { id: workspaceId, name: workspaceName, updatedAt: Date.now() }, workspace);
        setWorkspaces(list);
      } catch {
        notify("Autosave failed: browser storage is full or blocked.", "error");
      }
    }, 700);
    return () => window.clearTimeout(timer);
  }, [ready, workspace, workspaceId, workspaceName, notify]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    function onMove(event: PointerEvent) {
      const drag = dragRef.current;
      if (!drag) return;
      const dx = event.clientX - drag.startX;
      const delta = drag.pane === "sidebar" ? dx : -dx;
      const next = { ...drag.startSizes };
      next[drag.pane] = drag.startSizes[drag.pane] + delta;
      setPaneSizes(clampPaneSizes(next));
    }
    function onUp() {
      if (!dragRef.current) return;
      dragRef.current = null;
      document.body.style.cursor = "";
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, []);

  const beginResize = useCallback((pane: PaneKey, event: React.PointerEvent) => {
    event.preventDefault();
    dragRef.current = { pane, startX: event.clientX, startSizes: paneSizes };
    document.body.style.cursor = "col-resize";
  }, [paneSizes]);

  const dirtyIds = useMemo(() => new Set(changedFileIds(savedFiles, workspace.files)), [savedFiles, workspace.files]);
  const hasUnsaved = useMemo(() => hasUnsavedChanges(savedFiles, workspace.files), [savedFiles, workspace.files]);
  const fileById = useMemo(() => new Map(workspace.files.map((file) => [file.id, file])), [workspace.files]);
  const active = fileById.get(workspace.activeId) ?? null;
  const splitFile = splitId ? fileById.get(splitId) ?? null : null;
  const orderedFiles = useMemo(() => sortFiles(workspace.files), [workspace.files]);
  const tabFiles = useMemo(
    () => openTabs.ids.map((id) => fileById.get(id)).filter((file): file is IdeFile => Boolean(file)),
    [fileById, openTabs.ids]
  );
  const symbols = useMemo(() => extractSymbols(active?.path ?? null, active?.content ?? ""), [active]);

  const persistNow = useCallback((ws: Workspace, id: string, name: string) => {
    try {
      const list = saveWorkspace(window.localStorage, { id, name, updatedAt: Date.now() }, ws);
      setWorkspaces(list);
      return true;
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not save the workspace.", "error");
      return false;
    }
  }, [notify]);

  const loadWorkspaceState = useCallback((meta: WorkspaceMeta, ws: Workspace) => {
    freshWorkspace(meta, ws, { setWorkspaceId, setWorkspaceName, setWorkspace, setOpenTabs, setSavedFiles });
    setConsoleLines([]);
    setProblems([]);
    setSplitId(null);
  }, []);

  const openWorkspaceById = useCallback((id: string) => {
    if (id === workspaceId) return;
    persistNow(workspace, workspaceId, workspaceName);
    const target = readWorkspaceById(window.localStorage, id);
    const meta = workspaces.find((item) => item.id === id);
    if (!target || !meta) {
      notify("That workspace could not be opened.", "error");
      return;
    }
    loadWorkspaceState(meta, target);
  }, [loadWorkspaceState, notify, persistNow, workspace, workspaceId, workspaceName, workspaces]);

  const createWorkspace = useCallback((kind: NewWorkspaceKind, rawName: string) => {
    try {
      persistNow(workspace, workspaceId, workspaceName);
      const name = rawName.trim() || (kind === "blank" ? "untitled" : kind === "web" ? "web" : "MyApp");
      let files: IdeFile[] = [];
      let entry = "index.html";
      if (kind === "web") {
        const base = createDefaultWorkspace();
        files = base.files;
        entry = base.entry;
      } else if (kind === "blank") {
        files = [{ id: "file-1", path: "main.txt", content: "" }];
        entry = "main.txt";
      } else {
        const template = kind === "package" ? buildPackageTemplate(name) : buildAppTemplate(name, kind);
        let staged: IdeFile[] = [];
        for (const item of template.files) staged = [...staged, addFile(staged, item.path, item.content)];
        files = staged;
        entry = files[0]?.path ?? "index.html";
      }
      const id = newWorkspaceId();
      const ws: Workspace = { files, entry, activeId: files[0]?.id ?? "" };
      const meta: WorkspaceMeta = { id, name, updatedAt: Date.now() };
      const list = saveWorkspace(window.localStorage, meta, ws);
      setWorkspaces(list);
      loadWorkspaceState(meta, ws);
      notify("Created workspace " + name);
    } catch (error) {
      notify(error instanceof WorkspaceError ? error.message : "Could not create that workspace.", "error");
    }
  }, [loadWorkspaceState, notify, persistNow, workspace, workspaceId, workspaceName]);

  const deleteWorkspaceById = useCallback((id: string) => {
    const target = workspaces.find((item) => item.id === id);
    if (!window.confirm("Delete workspace " + (target?.name ?? "") + "? This cannot be undone.")) return;
    const list = deleteWorkspace(window.localStorage, id);
    if (id === workspaceId) {
      if (list.length) {
        const meta = list[0];
        const ws = readWorkspaceById(window.localStorage, meta.id) ?? createDefaultWorkspace();
        loadWorkspaceState(meta, ws);
        setWorkspaces(list);
      } else {
        const ws = createDefaultWorkspace();
        const meta: WorkspaceMeta = { id: newWorkspaceId(), name: "untitled", updatedAt: Date.now() };
        const next = saveWorkspace(window.localStorage, meta, ws);
        loadWorkspaceState(meta, ws);
        setWorkspaces(next);
      }
    } else {
      setWorkspaces(list);
    }
    notify("Deleted workspace.");
  }, [loadWorkspaceState, notify, workspaceId, workspaces]);

  const renameWorkspaceTo = useCallback((name: string) => {
    setWorkspaceName(name);
    persistNow(workspace, workspaceId, name);
    notify("Workspace renamed to " + name);
  }, [notify, persistNow, workspace, workspaceId]);

  const replaceFiles = useCallback((nextFiles: IdeFile[], preferId?: string) => {
    setWorkspace((current) => {
      const existing = new Set(nextFiles.map((file) => file.id));
      const activeId = preferId && existing.has(preferId) ? preferId : existing.has(current.activeId) ? current.activeId : nextFiles[0]?.id ?? "";
      return { ...current, files: nextFiles, activeId, entry: reconcileEntry(current.files, nextFiles, current.entry) };
    });
    setOpenTabs((current) => reconcileTabs(current, nextFiles.map((file) => file.id), preferId ?? null));
  }, []);

  const openFile = useCallback((id: string, line?: number, column?: number) => {
    setWorkspace((current) => (current.activeId === id ? current : { ...current, activeId: id }));
    setOpenTabs((current) => openTab(current, id));
    if (typeof line === "number") setReveal({ line, column: column ?? 1, nonce: Date.now() });
  }, []);

  const closeTabById = useCallback((id: string) => {
    const next = closeTab(openTabs, id);
    setOpenTabs(next);
    if (splitId === id) setSplitId(null);
    if (workspace.activeId === id) {
      const nextId = next.activeId ?? "";
      setWorkspace((current) => ({ ...current, activeId: nextId }));
    }
  }, [openTabs, splitId, workspace.activeId]);

  const updateContentById = useCallback((id: string, value: string) => {
    try {
      setWorkspace((current) => ({ ...current, files: updateContent(current.files, id, value) }));
    } catch (error) {
      notify(error instanceof WorkspaceError ? error.message : "Could not update the file.", "error");
    }
  }, [notify]);

  const save = useCallback(() => {
    const ok = persistNow(workspace, workspaceId, workspaceName);
    if (ok) {
      setSavedFiles(workspace.files);
      notify("Saved " + workspaceName);
    }
  }, [notify, persistNow, workspace, workspaceId, workspaceName]);

  const run = useCallback(() => {
    setConsoleLines([]);
    setReloadKey((value) => value + 1);
    setBottomTab("console");
    setPreviewOpen(true);
    setPreviewTab("html");
  }, []);

  const addNewFile = useCallback(() => {
    const proposed = window.prompt("New file path", "src/main.js");
    if (proposed === null) return;
    try {
      const file = addFile(workspace.files, proposed);
      replaceFiles([...workspace.files, file], file.id);
      setOpenTabs((current) => openTab(current, file.id));
      notify("Created " + file.path);
    } catch (error) {
      notify(error instanceof WorkspaceError ? error.message : "Could not create the file.", "error");
    }
  }, [notify, replaceFiles, workspace.files]);

  const renameActiveFile = useCallback(() => {
    if (!active) {
      notify("Open a file first.", "error");
      return;
    }
    const proposed = window.prompt("Rename " + active.path + " to", active.path);
    if (proposed === null) return;
    try {
      replaceFiles(renameFile(workspace.files, active.id, proposed), active.id);
      notify("Renamed.");
    } catch (error) {
      notify(error instanceof WorkspaceError ? error.message : "Could not rename the file.", "error");
    }
  }, [active, notify, replaceFiles, workspace.files]);

  const deleteActiveFile = useCallback(() => {
    if (!active) {
      notify("Open a file first.", "error");
      return;
    }
    if (workspace.files.length <= 1) {
      notify("A workspace needs at least one file.", "error");
      return;
    }
    if (!window.confirm("Delete " + active.path + "? This cannot be undone.")) return;
    replaceFiles(removeFile(workspace.files, active.id));
    notify("Deleted " + active.path);
  }, [active, notify, replaceFiles, workspace.files]);

  const exportWorkspace = useCallback(() => {
    const bundle = JSON.stringify({ schemaVersion: 1, files: workspace.files.map(({ path, content }) => ({ path, content })), entry: workspace.entry }, null, 2);
    const blob = new Blob([bundle], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "velnor-workspace.json";
    link.click();
    URL.revokeObjectURL(url);
    notify("Exported velnor-workspace.json");
  }, [notify, workspace]);

  const importWorkspaceFiles = useCallback(async (selected: FileList | null) => {
    if (!selected?.length) return;
    try {
      const incoming = await Promise.all(
        Array.from(selected).map(async (file) => {
          const text = await file.text();
          if (file.name.toLowerCase().endsWith(".json")) {
            let parsed: unknown = null;
            try {
              parsed = JSON.parse(text);
            } catch {
              parsed = null;
            }
            if (
              parsed &&
              typeof parsed === "object" &&
              !Array.isArray(parsed) &&
              ((parsed as { schemaVersion?: unknown }).schemaVersion === 1 || (parsed as { schemaVersion?: unknown }).schemaVersion === undefined) &&
              Array.isArray((parsed as { files?: unknown }).files) &&
              typeof (parsed as { entry?: unknown }).entry === "string"
            ) {
              const validated = parseWorkspaceBundle(text);
              return { files: validated.files, entry: validated.entry, bundle: validated };
            }
          }
          return { files: [{ path: file.name, content: text }], entry: null as string | null, bundle: null };
        })
      );
      const backups = incoming.filter((item) => item.bundle);
      if (backups.length) {
        if (incoming.length !== 1) throw new WorkspaceError("Import a workspace backup separately from individual files.");
        const next = createWorkspaceFromBundle(backups[0].bundle!);
        setWorkspace(next);
        setOpenTabs({ ids: next.activeId ? [next.activeId] : [], activeId: next.activeId });
        setSavedFiles(next.files);
        setReloadKey((value) => value + 1);
        persistNow(next, workspaceId, workspaceName);
        notify("Restored workspace backup.");
        return;
      }
      const flattened = incoming.flatMap((bundle) => bundle.files).filter((item) => item.path.trim());
      if (!flattened.length) throw new WorkspaceError("The selected import contains no usable files.");
      let files = [...workspace.files];
      for (const item of flattened) files = [...files, addFile(files, item.path, item.content)];
      const requestedEntry = incoming.find((bundle) => bundle.entry)?.entry;
      const entry = requestedEntry ? requestedEntry : workspace.entry;
      const last = files[files.length - 1];
      const next: Workspace = { ...workspace, files, entry, activeId: last?.id ?? workspace.activeId };
      setWorkspace(next);
      setOpenTabs((current) => (last ? openTab(current, last.id) : current));
      persistNow(next, workspaceId, workspaceName);
      notify("Imported " + flattened.length + " file(s).");
    } catch (error) {
      notify(error instanceof WorkspaceError ? error.message : "Import failed. Check the file format and workspace limits.", "error");
    } finally {
      if (importInputRef.current) importInputRef.current.value = "";
    }
  }, [notify, persistNow, workspace, workspaceId, workspaceName]);

  const insertReply = useCallback((reply: string) => {
    if (!active) {
      notify("Open a file before inserting a reply.", "error");
      return;
    }
    const next = active.content ? active.content.replace(/\s*$/, "\n\n") + reply : reply;
    try {
      setWorkspace((current) => ({ ...current, files: updateContent(current.files, active.id, next) }));
      notify("Inserted into " + active.path);
    } catch (error) {
      notify(error instanceof WorkspaceError ? error.message : "Could not insert the reply.", "error");
    }
  }, [active, notify]);

  const checkpoint = useCallback(() => {
    try {
      const raw = window.localStorage.getItem(KEYS.snapshots);
      const existing = raw ? parseSnapshotHistory(raw) : [];
      const next = createSnapshot(workspace, String(Date.now()), "Checkpoint " + new Date().toLocaleString(), new Date().toISOString());
      const retained = retainSnapshots(existing, next);
      window.localStorage.setItem(KEYS.snapshots, JSON.stringify(retained));
      setSnapshots(retained);
      notify(retained.length < existing.length + 1 ? "Checkpoint created; older checkpoints were trimmed to fit browser storage." : "Workspace checkpoint created.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not create checkpoint.", "error");
    }
  }, [notify, workspace]);

  const restoreCheckpoint = useCallback(() => {
    try {
      const raw = window.localStorage.getItem(KEYS.snapshots);
      const history = raw ? parseSnapshotHistory(raw) : [];
      setSnapshots(history);
      if (!history.length) {
        notify("No checkpoints available.");
        return;
      }
      const choices = history.map((item, index) => index + ": " + item.label + " (" + item.createdAt + ")").join("\n");
      const selected = window.prompt("Choose checkpoint index to restore:\n" + choices, String(history.length - 1));
      if (selected === null) return;
      const index = Number(selected);
      if (!Number.isInteger(index) || index < 0 || index >= history.length) {
        notify("Invalid checkpoint selection.", "error");
        return;
      }
      if (!window.confirm("Restore this checkpoint? Current workspace changes may be overwritten.")) return;
      const restored = restoreSnapshot(history[index]);
      setWorkspace(restored);
      setOpenTabs({ ids: restored.activeId ? [restored.activeId] : [], activeId: restored.activeId });
      persistNow(restored, workspaceId, workspaceName);
      setReloadKey((value) => value + 1);
      notify("Checkpoint restored.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not restore checkpoint.", "error");
    }
  }, [notify, persistNow, workspaceId, workspaceName]);

  const openPalette = useCallback((query: string) => {
    setPaletteQuery(query);
    setPaletteOpen(true);
  }, []);

  const toggleSplit = useCallback(() => {
    if (splitId) {
      setSplitId(null);
      return;
    }
    const candidate = openTabs.ids.find((id) => id !== workspace.activeId) ?? workspace.files.find((file) => file.id !== workspace.activeId)?.id ?? workspace.activeId;
    if (!candidate) {
      notify("Open a second file to split the editor.", "error");
      return;
    }
    setSplitId(candidate);
    setOpenTabs((current) => openTab(current, candidate));
  }, [notify, openTabs.ids, splitId, workspace.activeId, workspace.files]);

  const swapSplit = useCallback(() => {
    if (!splitId) return;
    const previousActive = workspace.activeId;
    const nextSplit = previousActive && fileById.has(previousActive) ? previousActive : null;
    setWorkspace((current) => ({ ...current, activeId: splitId }));
    setSplitId(nextSplit);
    setOpenTabs((current) => openTab(current, splitId));
  }, [fileById, splitId, workspace.activeId]);

  const openSearch = useCallback(() => {
    setSidebarOpen(true);
    setSidebarView("search");
    setSearchNonce((value) => value + 1);
  }, []);

  const commands = useMemo<PaletteCommand[]>(
    () => [
      { id: "run", label: "Run preview", hint: "Cmd+Enter", run },
      { id: "save", label: "Save workspace", hint: "Cmd+S", run: save },
      { id: "new", label: "New file", run: addNewFile },
      { id: "workspaces", label: "Workspaces and templates", run: () => setWelcomeOpen(true) },
      { id: "search", label: "Search across files", hint: "Cmd+Shift+F", run: openSearch },
      { id: "xcode", label: "Open Xcode navigator", run: () => { setSidebarOpen(true); setSidebarView("xcode"); } },
      { id: "rename", label: "Rename current file", hint: "Alt+R", run: renameActiveFile },
      { id: "delete", label: "Delete current file", run: deleteActiveFile },
      { id: "sidebar", label: "Toggle sidebar", hint: "Cmd+B", run: () => setSidebarOpen((value) => !value) },
      { id: "preview", label: "Toggle preview pane", hint: "Cmd+Shift+V", run: () => setPreviewOpen((value) => !value) },
      { id: "canvas", label: "Show SwiftUI canvas", run: () => { setPreviewOpen(true); setPreviewTab("canvas"); } },
      { id: "html", label: "Show HTML preview", run: () => { setPreviewOpen(true); setPreviewTab("html"); } },
      { id: "assistant", label: "Toggle assistant", hint: "Cmd+Shift+A", run: () => setAiOpen((value) => !value) },
      { id: "focus", label: "Toggle focus mode", hint: "Cmd+Shift+M", run: () => setFocusMode((value) => !value) },
      { id: "split", label: "Toggle split editor", run: toggleSplit },
      { id: "swap", label: "Swap split editor", run: swapSplit },
      { id: "theme", label: "Toggle night / day theme", run: () => setTheme((value) => (value === "dark" ? "light" : "dark")) },
      { id: "source", label: "Open source control", run: () => setGithubOpen(true) },
      { id: "tasks", label: "Open task ledger", run: () => { setPreflightOpen(false); setTasksOpen(true); } },
      { id: "preflight", label: "Analyze workspace changes", run: () => { setTasksOpen(false); setPreflightOpen(true); } },
      { id: "build", label: "Open hosted build runner", run: () => setBottomTab("build") },
      { id: "problems", label: "Open problems panel", run: () => setBottomTab("problems") },
      { id: "checkpoint", label: "Create workspace checkpoint", run: checkpoint },
      { id: "restore", label: "Restore workspace checkpoint", run: restoreCheckpoint },
      { id: "export", label: "Export workspace as JSON", run: exportWorkspace },
      { id: "import", label: "Import files", run: () => importInputRef.current?.click() },
      { id: "shortcuts", label: "Keyboard shortcuts", run: () => setShortcutsOpen(true) },
      { id: "settings", label: "Settings", hint: "Cmd+,", run: () => setSettingsOpen(true) },
      { id: "clear", label: "Clear console", run: () => setConsoleLines([]) },
    ],
    [addNewFile, checkpoint, deleteActiveFile, exportWorkspace, openSearch, renameActiveFile, restoreCheckpoint, run, save, swapSplit, toggleSplit]
  );

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      if (event.key === "Escape") {
        if (focusMode) {
          event.preventDefault();
          setFocusMode(false);
        }
        return;
      }
      if (mod && key === "k" && !event.shiftKey) {
        event.preventDefault();
        openPalette("");
      } else if (mod && key === "p" && event.shiftKey) {
        event.preventDefault();
        openPalette(">");
      } else if (mod && key === "p" && !event.shiftKey) {
        event.preventDefault();
        openPalette("");
      } else if (mod && key === "f" && event.shiftKey) {
        event.preventDefault();
        openSearch();
      } else if (mod && key === "s") {
        event.preventDefault();
        save();
      } else if (mod && event.key === "Enter") {
        event.preventDefault();
        run();
      } else if (mod && key === "b" && !event.shiftKey) {
        event.preventDefault();
        setSidebarOpen((value) => !value);
      } else if (mod && key === "a" && event.shiftKey) {
        event.preventDefault();
        setAiOpen((value) => !value);
      } else if (mod && key === "v" && event.shiftKey) {
        event.preventDefault();
        setPreviewOpen((value) => !value);
      } else if (mod && key === "m" && event.shiftKey) {
        event.preventDefault();
        setFocusMode((value) => !value);
      } else if (event.altKey && key === "w") {
        event.preventDefault();
        if (workspace.activeId) closeTabById(workspace.activeId);
      } else if (event.altKey && key === "r") {
        event.preventDefault();
        renameActiveFile();
      } else if (mod && event.key === ",") {
        event.preventDefault();
        setSettingsOpen(true);
      } else if (mod && event.shiftKey && event.key === "?") {
        event.preventDefault();
        setShortcutsOpen(true);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeTabById, focusMode, openPalette, openSearch, renameActiveFile, run, save, workspace.activeId]);

  const filteredConsole = useMemo(() => {
    if (consoleFilter === "all") return consoleLines;
    if (consoleFilter === "error") return consoleLines.filter((line) => line.level === "error");
    return consoleLines.filter((line) => line.level === "error" || line.level === "warn");
  }, [consoleFilter, consoleLines]);

  const errorCount = problems.filter((problem) => problem.severity === "error").length;
  const warningCount = problems.filter((problem) => problem.severity === "warning").length;

  return (
    <div className="ide-root" data-theme={theme} data-focus={focusMode ? "true" : "false"}>
      <header className="ide-topbar">
        <span className="ide-brand">
          <span className="ide-brand-mark" />
          velnor
        </span>
        <nav className="ide-menu-bar" aria-label="Application menus">
          <details className="ide-menu">
            <summary>File <ChevronDown size={12} /></summary>
            <div className="ide-menu-popover">
              <button onClick={addNewFile}><FilePlus2 size={14} /> New file</button>
              <button onClick={() => setWelcomeOpen(true)}>Workspaces…</button>
              <button onClick={() => importInputRef.current?.click()}><Upload size={14} /> Import files</button>
              <button onClick={save}><Save size={14} /> Save workspace <kbd>⌘S</kbd></button>
              <button onClick={renameActiveFile}>Rename file <kbd>⌥R</kbd></button>
              <button onClick={deleteActiveFile}>Delete file</button>
              <button onClick={exportWorkspace}><Download size={14} /> Export workspace</button>
              <button onClick={checkpoint}><History size={14} /> Create checkpoint</button>
              <button onClick={restoreCheckpoint}><History size={14} /> Restore checkpoint</button>
            </div>
          </details>
          <details className="ide-menu">
            <summary>View <ChevronDown size={12} /></summary>
            <div className="ide-menu-popover">
              <button onClick={() => setSidebarOpen((value) => !value)}><PanelLeft size={14} /> Toggle sidebar <kbd>⌘B</kbd></button>
              <button onClick={() => openPalette("")}><Search size={14} /> Command palette <kbd>⌘K</kbd></button>
              <button onClick={openSearch}><Search size={14} /> Search files <kbd>⌘⇧F</kbd></button>
              <button onClick={() => setPreviewOpen((value) => !value)}><Eye size={14} /> Toggle preview <kbd>⌘⇧V</kbd></button>
              <button onClick={() => setAiOpen((value) => !value)}><Sparkles size={14} /> Toggle assistant <kbd>⌘⇧A</kbd></button>
              <button onClick={() => setFocusMode((value) => !value)}>{focusMode ? <Minimize2 size={14} /> : <Maximize2 size={14} />} Focus mode <kbd>⌘⇧M</kbd></button>
              <button onClick={() => setBottomTab("build")}>Hosted build runner</button>
              <button onClick={() => setBottomTab("problems")}>Problems panel</button>
              <button onClick={() => setConsoleLines([])}><Terminal size={14} /> Clear console</button>
            </div>
          </details>
          <details className="ide-menu">
            <summary>Settings <ChevronDown size={12} /></summary>
            <div className="ide-menu-popover">
              <button onClick={() => setSettingsOpen(true)}><Settings size={14} /> Settings…</button>
              <button onClick={() => setShortcutsOpen(true)}>Keyboard shortcuts</button>
              <button onClick={() => setTheme((value) => (value === "dark" ? "light" : "dark"))}>{theme === "dark" ? <Sun size={14} /> : <Moon size={14} />} Toggle theme</button>
            </div>
          </details>
        </nav>
        <span className="ide-path">{active ? active.path : "no file open"}</span>
        {hasUnsaved ? <span className="ide-dirty">unsaved</span> : null}
        <input ref={importInputRef} type="file" multiple hidden accept=".json,.html,.htm,.css,.js,.jsx,.ts,.tsx,.md,.txt,.svg,.xml,.csv,.swift,.plist,.entitlements" onChange={(event) => void importWorkspaceFiles(event.target.files)} />
        <div className="ide-topbar-actions">
          <button type="button" className="ide-icon-button" onClick={() => openPalette("")} aria-label="Command palette" title="Command palette (⌘K)"><Search size={15} /></button>
          <button type="button" className="ide-toggle-button" data-active={focusMode ? "true" : "false"} onClick={() => setFocusMode((value) => !value)} title="Focus mode (⌘⇧M)">{focusMode ? <Minimize2 size={14} /> : <Maximize2 size={14} />} focus</button>
          <button type="button" className="ide-icon-button" onClick={() => setTheme((value) => (value === "dark" ? "light" : "dark"))} aria-label="Toggle theme" title="Toggle night / day">{theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}</button>
          <button type="button" className="ide-run-button" onClick={run}><Play size={13} /> Run</button>
        </div>
      </header>

      <div className="ide-body">
        {!focusMode ? (
          <nav className="ide-activity-rail" aria-label="IDE activity">
            <button type="button" className={"ide-rail-button" + (sidebarOpen && sidebarView === "files" ? " is-active" : "")} onClick={() => { setSidebarOpen(true); setSidebarView("files"); }} aria-label="Explorer" title="Explorer"><PanelLeft size={17} /></button>
            <button type="button" className={"ide-rail-button" + (sidebarOpen && sidebarView === "search" ? " is-active" : "")} onClick={openSearch} aria-label="Search" title="Search across files"><Search size={17} /></button>
            <button type="button" className={"ide-rail-button" + (sidebarOpen && sidebarView === "xcode" ? " is-active" : "")} onClick={() => { setSidebarOpen(true); setSidebarView("xcode"); }} aria-label="Xcode navigator" title="Xcode navigator"><FileCheck size={17} /></button>
            <button type="button" className="ide-rail-button" onClick={() => setGithubOpen(true)} aria-label="Source control and GitHub" title="Source control"><GitBranch size={17} /></button>
            <button type="button" className="ide-rail-button" onClick={() => { setPreflightOpen(false); setTasksOpen(true); }} aria-label="Task ledger" title="Task ledger"><ListTodo size={17} /></button>
            <button type="button" className="ide-rail-button" onClick={() => { setTasksOpen(false); setPreflightOpen(true); }} aria-label="Change preflight" title="Change preflight"><FileCheck size={17} /></button>
            <div className="ide-rail-divider" />
            <button type="button" className="ide-rail-button ide-rail-run" onClick={run} aria-label="Run preview" title="Run preview"><Play size={17} /></button>
            <button type="button" className="ide-rail-button" onClick={() => setBottomTab("build")} aria-label="Hosted build runner" title="Hosted build runner"><Terminal size={17} /></button>
            <div className="ide-rail-spacer" />
            <button type="button" className={"ide-rail-button" + (aiOpen ? " is-active" : "")} onClick={() => setAiOpen((value) => !value)} aria-label="Assistant" title="Assistant"><Sparkles size={17} /></button>
          </nav>
        ) : null}

        {sidebarOpen && !focusMode ? (
          <>
            <aside className="ide-sidebar" style={{ width: paneSizes.sidebar }}>
              <div className="ide-sidebar-tabs">
                <button type="button" data-active={sidebarView === "files" ? "true" : "false"} onClick={() => setSidebarView("files")}>Files</button>
                <button type="button" data-active={sidebarView === "xcode" ? "true" : "false"} onClick={() => setSidebarView("xcode")}>Xcode</button>
                <button type="button" data-active={sidebarView === "search" ? "true" : "false"} onClick={openSearch}>Search</button>
              </div>
              {sidebarView === "files" ? <FileTree files={orderedFiles} activeId={workspace.activeId} onSelect={(id) => openFile(id)} onAdd={addNewFile} /> : null}
              {sidebarView === "xcode" ? <XcodeNavigator files={workspace.files} activeId={workspace.activeId} onSelect={(id) => openFile(id)} onReplaceFiles={replaceFiles} notify={notify} /> : null}
              {sidebarView === "search" ? <SearchPanel files={workspace.files} entry={workspace.entry} activeId={workspace.activeId} focusNonce={searchNonce} onReplaceFiles={(nextFiles) => replaceFiles(nextFiles)} onOpen={(id, line, column) => openFile(id, line, column)} notify={notify} /> : null}
            </aside>
            <div className="ide-resizer" role="separator" aria-orientation="vertical" aria-label="Resize sidebar" onPointerDown={(event) => beginResize("sidebar", event)} />
          </>
        ) : null}

        <main className="ide-main">
          <div className="ide-tabs">
            {tabFiles.map((file) => (
              <div key={file.id} className="ide-tab" data-active={file.id === workspace.activeId ? "true" : "false"}>
                <button type="button" className="ide-tab-open" onClick={() => openFile(file.id)} title={file.path}>
                  {dirtyIds.has(file.id) ? <span className="ide-tab-dirty" aria-label="Unsaved" /> : null}
                  <span>{file.path}</span>
                </button>
                <button type="button" className="ide-tab-close" onClick={() => closeTabById(file.id)} aria-label={"Close " + file.path}><X size={11} /></button>
              </div>
            ))}
            <div className="ide-tabs-spacer" />
            {splitFile ? (
              <button type="button" className="ide-text-button" onClick={swapSplit} title="Swap the two editors">swap</button>
            ) : null}
            <button type="button" className="ide-text-button" onClick={toggleSplit} data-active={splitFile ? "true" : "false"} title="Split editor">{splitFile ? "unsplit" : "split"}</button>
          </div>
          <div className="ide-editor-area" data-split={splitFile ? "true" : "false"}>
            <EditorPane
              path={active?.path ?? null}
              value={active?.content ?? ""}
              theme={theme}
              settings={settings}
              onChange={(value) => { if (active) updateContentById(active.id, value); }}
              onSave={save}
              onCursor={setCursor}
              onProblems={setProblems}
              onNotice={(text) => notify(text)}
              reveal={reveal}
            />
            {splitFile ? (
              <EditorPane
                path={splitFile.path}
                value={splitFile.content}
                theme={theme}
                settings={settings}
                onChange={(value) => updateContentById(splitFile.id, value)}
                onSave={save}
                onClose={() => setSplitId(null)}
              />
            ) : null}
          </div>

          {!focusMode && bottomTab ? (
            <section className="ide-bottom-panel">
              <div className="ide-bottom-tabs">
                <button type="button" data-active={bottomTab === "console" ? "true" : "false"} onClick={() => setBottomTab("console")}><Terminal size={13} /> console</button>
                <button type="button" data-active={bottomTab === "problems" ? "true" : "false"} onClick={() => setBottomTab("problems")}>problems{problems.length ? " (" + problems.length + ")" : ""}</button>
                <button type="button" data-active={bottomTab === "build" ? "true" : "false"} onClick={() => setBottomTab("build")}>build</button>
                <span className="ide-tabs-spacer" />
                {bottomTab === "console" ? (
                  <select className="ide-console-filter" value={consoleFilter} onChange={(event) => setConsoleFilter(event.target.value as "all" | "error" | "warn")} aria-label="Console filter">
                    <option value="all">all levels</option>
                    <option value="warn">warnings + errors</option>
                    <option value="error">errors</option>
                  </select>
                ) : null}
                {bottomTab === "console" ? <button type="button" className="ide-text-button" onClick={() => setConsoleLines([])}>clear</button> : null}
                <button type="button" className="ide-text-button" onClick={() => setBottomTab(null)} aria-label="Hide bottom panel"><X size={12} /></button>
              </div>
              <div className="ide-bottom-body">
                {bottomTab === "console" ? (
                  filteredConsole.length === 0 ? (
                    <p className="ide-console-hint">Press Run to execute {workspace.entry}. Console output appears here.</p>
                  ) : (
                    filteredConsole.map((line, index) => (
                      <div key={index} className={"ide-console-line is-" + line.level}>
                        <span className="ide-console-level">{line.level}</span>
                        <span>{line.text}</span>
                      </div>
                    ))
                  )
                ) : null}
                {bottomTab === "problems" ? (
                  problems.length === 0 ? (
                    <p className="ide-console-hint">No problems in the active file.</p>
                  ) : (
                    problems.map((problem, index) => (
                      <button key={index} type="button" className={"ide-problem-row is-" + problem.severity} onClick={() => setReveal({ line: problem.line, nonce: Date.now() })}>
                        <span>{problem.severity}</span>
                        <span>line {problem.line}</span>
                        <span>{problem.message}</span>
                      </button>
                    ))
                  )
                ) : null}
                {bottomTab === "build" ? <RunnerPanel files={workspace.files} /> : null}
              </div>
            </section>
          ) : null}
        </main>

        {previewOpen && !focusMode ? (
          <>
            <div className="ide-resizer" role="separator" aria-orientation="vertical" aria-label="Resize preview" onPointerDown={(event) => beginResize("preview", event)} />
            <section className="ide-preview-pane" style={{ width: paneSizes.preview }}>
              <div className="ide-pane-head">
                <div className="ide-pane-tabs">
                  <button type="button" data-active={previewTab === "html" ? "true" : "false"} onClick={() => setPreviewTab("html")}>Preview</button>
                  <button type="button" data-active={previewTab === "canvas" ? "true" : "false"} onClick={() => setPreviewTab("canvas")}>Canvas</button>
                </div>
                <button type="button" className="ide-text-button" onClick={() => setPreviewTab(previewTab === "html" ? "canvas" : "html")}>{previewTab === "html" ? "SwiftUI" : "HTML"}</button>
              </div>
              {previewTab === "html" ? (
                <PreviewPane files={workspace.files} reloadKey={reloadKey} onConsole={(line) => setConsoleLines((current) => [...current.slice(-199), line])} />
              ) : (
                <SwiftCanvasPane path={active?.path ?? null} source={active && active.path.toLowerCase().endsWith(".swift") ? active.content : ""} onConsole={(line) => setConsoleLines((current) => [...current.slice(-199), line])} />
              )}
            </section>
          </>
        ) : null}

        {aiOpen && !focusMode ? (
          <>
            <div className="ide-resizer" role="separator" aria-orientation="vertical" aria-label="Resize assistant" onPointerDown={(event) => beginResize("assistant", event)} />
            <div className="ide-assistant-slot" style={{ width: paneSizes.assistant }}>
              <AiPanel
                token={token}
                onTokenChange={setToken}
                contextPath={active ? active.path : null}
                workspaceContext={buildAssistantWorkspaceContext(workspace.files, active?.path)}
                onInsertReply={insertReply}
              />
            </div>
          </>
        ) : null}
      </div>

      <footer className="ide-statusbar">
        <span>{active ? languageLabel(detectLanguage(active.path)) : "No file"}</span>
        {active ? <span>Ln {cursor.line}, Col {cursor.column}</span> : null}
        {cursor.selected > 0 ? <span>{cursor.selected} selected</span> : null}
        {problems.length ? (
          <button type="button" className="ide-status-button" onClick={() => setBottomTab("problems")}>{errorCount} errors, {warningCount} warnings</button>
        ) : null}
        <span className="ide-status-spacer" />
        <button type="button" className="ide-status-button" onClick={() => setWelcomeOpen(true)} title="Workspaces">{workspaceName}</button>
        <span>{hasUnsaved ? "Unsaved changes" : "Saved"}</span>
        <button type="button" className="ide-status-button" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? "night" : "day"}</button>
      </footer>

      {tasksOpen ? <TaskPanel onClose={() => setTasksOpen(false)} /> : null}
      {preflightOpen ? <PreflightPanel workspace={workspace} snapshots={snapshots} onCreateBaseline={checkpoint} onClose={() => setPreflightOpen(false)} /> : null}
      {githubOpen ? (
        <GitHubPanel
          workspaceFiles={workspace.files}
          onClose={() => setGithubOpen(false)}
          onImport={(remoteFiles) => {
            try {
              let staged = [...workspace.files];
              for (const file of remoteFiles) staged = [...staged, addFile(staged, file.path, file.content)];
              replaceFiles(staged, staged[staged.length - 1]?.id);
              notify("Imported repository files.");
            } catch (error) {
              notify(error instanceof WorkspaceError ? error.message : "Repository import failed.", "error");
            }
          }}
        />
      ) : null}

      <WelcomeDialog
        open={welcomeOpen}
        workspaces={workspaces}
        activeId={workspaceId}
        onOpen={(id) => openWorkspaceById(id)}
        onDelete={(id) => deleteWorkspaceById(id)}
        onCreate={(kind, name) => { createWorkspace(kind, name); setWelcomeOpen(false); }}
        onClose={() => setWelcomeOpen(false)}
      />
      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <SettingsDialog
        open={settingsOpen}
        theme={theme}
        onTheme={setTheme}
        settings={settings}
        onSettings={(next) => setSettings(clampEditorSettings(next))}
        workspaceName={workspaceName}
        onRenameWorkspace={renameWorkspaceTo}
        onResetLayout={() => { setPaneSizes({ ...DEFAULT_PANE_SIZES }); notify("Pane layout reset."); }}
        onClose={() => setSettingsOpen(false)}
      />
      <CommandPalette
        open={paletteOpen}
        initialQuery={paletteQuery}
        commands={commands}
        files={workspace.files.map((file) => ({ id: file.id, path: file.path }))}
        symbols={symbols}
        activeFileId={workspace.activeId}
        onOpenFile={(id, line) => openFile(id, line)}
        onGotoLine={(line) => setReveal({ line, nonce: Date.now() })}
        onClose={() => setPaletteOpen(false)}
      />

      {toast ? (
        <div className={"ide-toast" + (toast.tone === "error" ? " is-error" : "")} role="status">
          {toast.text}
        </div>
      ) : null}
      {!ready ? null : null}
    </div>
  );
}

export default IdeShell;
