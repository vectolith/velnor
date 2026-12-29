"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { SHORTCUT_GROUPS, chordLabel } from "@/lib/ide/shortcuts";
import { TEMPLATE_KINDS } from "@/lib/ide/xcodeProject";
import type { WorkspaceMeta } from "@/lib/ide/workspaces";
import type { EditorSettings, ThemeMode } from "@/lib/ide/editorConfig";

export type NewWorkspaceKind = "blank" | "web" | "ios" | "macos" | "package";

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);
  return (
    <div className="ide-modal-backdrop" onMouseDown={onClose}>
      <div className="ide-modal" data-wide={wide ? "true" : "false"} role="dialog" aria-label={title} onMouseDown={(event) => event.stopPropagation()}>
        <header>
          <span>{title}</span>
          <button type="button" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </header>
        <div className="ide-modal-body">{children}</div>
      </div>
    </div>
  );
}

type WelcomeDialogProps = {
  open: boolean;
  workspaces: WorkspaceMeta[];
  activeId: string | null;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  onCreate: (kind: NewWorkspaceKind, name: string) => void;
  onClose: () => void;
};

const NEW_KINDS: Array<{ id: NewWorkspaceKind; label: string; detail: string }> = [
  { id: "blank", label: "Blank workspace", detail: "An empty file to start from" },
  { id: "web", label: "Web starter", detail: "index.html, styles.css and app.js with live preview" },
  ...TEMPLATE_KINDS.map((item) => ({ id: item.id as NewWorkspaceKind, label: item.label, detail: item.detail })),
];

export function WelcomeDialog({ open, workspaces, activeId, onOpen, onDelete, onCreate, onClose }: WelcomeDialogProps) {
  const [kind, setKind] = useState<NewWorkspaceKind>("web");
  const [name, setName] = useState("");
  if (!open) return null;
  return (
    <Modal title="Velnor workspaces" onClose={onClose} wide>
      <div className="ide-welcome">
        <section className="ide-welcome-col">
          <h3>Start a project</h3>
          <div className="ide-template-grid">
            {NEW_KINDS.map((item) => (
              <button key={item.id} type="button" className="ide-template-card" data-active={kind === item.id ? "true" : "false"} onClick={() => setKind(item.id)}>
                <strong>{item.label}</strong>
                <span>{item.detail}</span>
              </button>
            ))}
          </div>
          <form
            className="ide-welcome-new"
            onSubmit={(event) => {
              event.preventDefault();
              onCreate(kind, name.trim());
              setName("");
            }}
          >
            <input className="ide-input" value={name} placeholder={kind === "package" ? "Package name" : "Project name"} onChange={(event) => setName(event.target.value)} />
            <button className="ide-button" type="submit" data-primary="true">
              Create
            </button>
          </form>
        </section>
        <section className="ide-welcome-col">
          <h3>Recent workspaces</h3>
          {workspaces.length === 0 ? <p className="ide-welcome-hint">No saved workspaces yet.</p> : null}
          <ul className="ide-welcome-list">
            {workspaces.map((item) => (
              <li key={item.id} data-active={item.id === activeId ? "true" : "false"}>
                <button
                  type="button"
                  className="ide-welcome-open"
                  onClick={() => {
                    onOpen(item.id);
                    onClose();
                  }}
                >
                  <strong>{item.name}</strong>
                  <span>{new Date(item.updatedAt).toLocaleString()}</span>
                </button>
                <button
                  type="button"
                  className="ide-welcome-delete"
                  aria-label={"Delete " + item.name}
                  onClick={() => onDelete(item.id)}
                >
                  <X size={13} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Modal>
  );
}

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  const isApple = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || "");
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose} wide>
      <div className="ide-shortcuts">
        {SHORTCUT_GROUPS.map((group) => (
          <section key={group.title}>
            <h3>{group.title}</h3>
            <ul>
              {group.items.map((item) => (
                <li key={item.label}>
                  <span>{item.label}</span>
                  <kbd>{chordLabel(item.keys, isApple)}</kbd>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  );
}

type SettingsDialogProps = {
  open: boolean;
  theme: ThemeMode;
  onTheme: (theme: ThemeMode) => void;
  settings: EditorSettings;
  onSettings: (settings: EditorSettings) => void;
  workspaceName: string;
  onRenameWorkspace: (name: string) => void;
  onResetLayout: () => void;
  onClose: () => void;
};

export function SettingsDialog({ open, theme, onTheme, settings, onSettings, workspaceName, onRenameWorkspace, onResetLayout, onClose }: SettingsDialogProps) {
  const [name, setName] = useState(workspaceName);
  useEffect(() => {
    setName(workspaceName);
  }, [workspaceName, open]);
  if (!open) return null;
  const patch = (next: Partial<EditorSettings>) => onSettings({ ...settings, ...next });
  return (
    <Modal title="Settings" onClose={onClose}>
      <div className="ide-settings">
        <label className="ide-setting-row">
          <span>Theme</span>
          <select className="ide-input" value={theme} onChange={(event) => onTheme(event.target.value === "light" ? "light" : "dark")}>
            <option value="dark">Velnor Night</option>
            <option value="light">Velnor Day</option>
          </select>
        </label>
        <label className="ide-setting-row">
          <span>Font size ({settings.fontSize}px)</span>
          <input type="range" min={11} max={22} value={settings.fontSize} onChange={(event) => patch({ fontSize: Number(event.target.value) })} />
        </label>
        <label className="ide-setting-row">
          <span>Tab size</span>
          <select className="ide-input" value={settings.tabSize} onChange={(event) => patch({ tabSize: Number(event.target.value) })}>
            {[2, 4, 8].map((size) => (
              <option key={size} value={size}>
                {size} spaces
              </option>
            ))}
          </select>
        </label>
        <label className="ide-setting-check"><input type="checkbox" checked={settings.wordWrap} onChange={(event) => patch({ wordWrap: event.target.checked })} /><span>Word wrap</span></label>
        <label className="ide-setting-check"><input type="checkbox" checked={settings.minimap} onChange={(event) => patch({ minimap: event.target.checked })} /><span>Minimap</span></label>
        <label className="ide-setting-check"><input type="checkbox" checked={settings.stickyScroll} onChange={(event) => patch({ stickyScroll: event.target.checked })} /><span>Sticky scroll</span></label>
        <label className="ide-setting-check"><input type="checkbox" checked={settings.fontLigatures} onChange={(event) => patch({ fontLigatures: event.target.checked })} /><span>Font ligatures</span></label>
        <label className="ide-setting-row">
          <span>Workspace name</span>
          <input className="ide-input" value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <div className="ide-settings-actions">
          <button type="button" className="ide-button" onClick={() => onRenameWorkspace(name.trim() || workspaceName)}>Rename workspace</button>
          <button type="button" className="ide-button" onClick={onResetLayout}>Reset pane layout</button>
        </div>
      </div>
    </Modal>
  );
}
