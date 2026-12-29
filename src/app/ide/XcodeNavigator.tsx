"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, FileCode2, FileJson, FilePlus2, FileText, Folder, FolderPlus, Image as ImageIcon, Pencil, Trash2, Wand2 } from "lucide-react";
import { WorkspaceError, addFile, baseNameOfPath, detectLanguage, renameFile, removeFile, type IdeFile } from "@/lib/ide/workspace";
import { buildFileTree, moveFile, renameFolder, dirName, baseName, type TreeFolder, type TreeNode } from "@/lib/ide/workspaceTree";
import {
  CATALOG_CONTENTS,
  TEMPLATE_KINDS,
  buildAppTemplate,
  buildPackageTemplate,
  colorSetContents,
  detectXcodeProject,
  parseAssetCatalogs,
  parsePlist,
  serializePlist,
  type AssetCatalog,
  type PlistEntry,
  type PlistType,
} from "@/lib/ide/xcodeProject";
import { addPlistEntry, removePlistEntry, updatePlistEntry } from "@/lib/ide/plistForm";

const IMAGESET_CONTENTS = JSON.stringify({ images: [], info: { author: "xcode", version: 1 } }, null, 2) + "\n";
type TemplateKind = (typeof TEMPLATE_KINDS)[number]["id"];

type XcodeNavigatorProps = {
  files: IdeFile[];
  activeId: string;
  onSelect: (id: string) => void;
  onReplaceFiles: (files: IdeFile[], preferId?: string) => void;
  notify: (text: string, tone?: "info" | "error") => void;
};

function FileIcon({ path }: { path: string }) {
  const language = detectLanguage(path);
  const lower = path.toLowerCase();
  if (language === "swift") return <FileCode2 size={14} strokeWidth={1.7} />;
  if (language === "json" || lower.endsWith(".plist") || lower.endsWith(".entitlements")) return <FileJson size={14} strokeWidth={1.7} />;
  if (lower.endsWith(".png") || lower.endsWith(".jpg") || lower.endsWith(".svg")) return <ImageIcon size={14} strokeWidth={1.7} />;
  return <FileText size={14} strokeWidth={1.7} />;
}

function starterFor(path: string): string {
  if (path.toLowerCase().endsWith(".swift")) {
    return "import SwiftUI\n\nstruct NewView: View {\n    var body: some View {\n        VStack {\n            Text(\"Hello\")\n        }\n        .padding()\n    }\n}\n";
  }
  return "";
}

export default function XcodeNavigator({ files, activeId, onSelect, onReplaceFiles, notify }: XcodeNavigatorProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [plistPath, setPlistPath] = useState<string | null>(null);
  const [plistEntries, setPlistEntries] = useState<PlistEntry[]>([]);
  const [assetsOpen, setAssetsOpen] = useState(true);

  const tree = useMemo(() => buildFileTree(files), [files]);
  const info = useMemo(() => detectXcodeProject(files), [files]);
  const catalogs = useMemo(() => parseAssetCatalogs(files), [files]);

  function fail(error: unknown, fallback: string) {
    notify(error instanceof WorkspaceError ? error.message : fallback, "error");
  }

  function toggleFolder(path: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  function newFile() {
    const proposed = window.prompt("New file path", "Sources/NewFile.swift");
    if (proposed === null) return;
    try {
      const file = addFile(files, proposed, starterFor(proposed));
      onReplaceFiles([...files, file], file.id);
      notify("Created " + file.path);
    } catch (error) {
      fail(error, "Could not create the file.");
    }
  }

  function newFolder() {
    const proposed = window.prompt("New folder path", "Sources");
    if (proposed === null) return;
    try {
      const file = addFile(files, proposed.replace(/\/+$/, "") + "/.gitkeep", "");
      onReplaceFiles([...files, file], file.id);
      notify("Created folder " + proposed);
    } catch (error) {
      fail(error, "Could not create the folder.");
    }
  }

  function renameById(id: string) {
    const file = files.find((item) => item.id === id);
    if (!file) return;
    const proposed = window.prompt("Rename " + file.path + " to", file.path);
    if (proposed === null) return;
    try {
      const next = renameFile(files, id, proposed);
      onReplaceFiles(next, id);
      if (plistPath === file.path) setPlistPath(null);
      notify("Renamed.");
    } catch (error) {
      fail(error, "Could not rename the file.");
    }
  }

  function moveById(id: string) {
    const file = files.find((item) => item.id === id);
    if (!file) return;
    const proposed = window.prompt("Move " + file.path + " into folder (blank for workspace root)", dirName(file.path));
    if (proposed === null) return;
    try {
      const result = moveFile(files, id, proposed);
      onReplaceFiles(result.files, id);
      notify("Moved to " + result.path);
    } catch (error) {
      fail(error, "Could not move the file.");
    }
  }

  function deleteById(id: string) {
    const file = files.find((item) => item.id === id);
    if (!file) return;
    if (files.length <= 1) {
      notify("A workspace needs at least one file.", "error");
      return;
    }
    if (!window.confirm("Delete " + file.path + "? This cannot be undone.")) return;
    const next = removeFile(files, id);
    onReplaceFiles(next);
    if (plistPath === file.path) setPlistPath(null);
    notify("Deleted " + file.path);
  }

  function renameFolderByPath(folder: string) {
    const proposed = window.prompt("Rename folder " + folder + " to", folder);
    if (proposed === null) return;
    try {
      const next = renameFolder(files, folder, proposed);
      onReplaceFiles(next);
      notify("Renamed folder.");
    } catch (error) {
      fail(error, "Could not rename the folder.");
    }
  }

  function createFromTemplate(kind: TemplateKind, rawName: string) {
    const name = rawName.trim();
    if (!name) return;
    try {
      const template = kind === "package" ? buildPackageTemplate(name) : buildAppTemplate(name, kind);
      let staged = [...files];
      let lastId: string | undefined;
      for (const item of template.files) {
        const created = addFile(staged, item.path, item.content);
        staged = [...staged, created];
        lastId = created.id;
      }
      onReplaceFiles(staged, lastId);
      setTemplatesOpen(false);
      notify("Added " + template.name + " template (" + template.files.length + " files)");
    } catch (error) {
      fail(error, "Could not apply that template.");
    }
  }

  function openPlist(path: string) {
    const file = files.find((item) => item.path === path);
    if (!file) return;
    const parsed = parsePlist(file.content);
    if (parsed.error) {
      notify(parsed.error, "error");
      onSelect(file.id);
      return;
    }
    setPlistPath(path);
    setPlistEntries(parsed.entries);
  }

  function writePlist(path: string, entries: PlistEntry[]) {
    const next = files.map((file) => (file.path === path ? { ...file, content: serializePlist(entries) } : file));
    const target = next.find((file) => file.path === path);
    onReplaceFiles(next, target?.id);
  }

  function changeEntry(index: number, patch: { key?: string; type?: PlistType; value?: string | number | boolean | string[] }) {
    if (!plistPath) return;
    const result = updatePlistEntry(plistEntries, index, patch);
    if (result.error) {
      notify(result.error, "error");
      return;
    }
    setPlistEntries(result.entries);
    writePlist(plistPath, result.entries);
  }

  function addEntry() {
    if (!plistPath) return;
    const key = window.prompt("New key name");
    if (!key) return;
    const result = addPlistEntry(plistEntries, key, "string");
    if (result.error) {
      notify(result.error, "error");
      return;
    }
    setPlistEntries(result.entries);
    writePlist(plistPath, result.entries);
  }

  function dropEntry(index: number) {
    if (!plistPath) return;
    const entries = removePlistEntry(plistEntries, index);
    setPlistEntries(entries);
    writePlist(plistPath, entries);
  }

  function addAsset(catalog: AssetCatalog, kind: "color" | "imageset" | "appiconset") {
    const name = window.prompt(kind === "color" ? "Color set name" : "Image set name");
    if (!name || !name.trim()) return;
    try {
      if (kind === "color") {
        const hex = window.prompt("Hex color", "#ffffff") || "#ffffff";
        const file = addFile(files, catalog.path + "/" + name.trim() + ".colorset/Contents.json", colorSetContents(hex));
        onReplaceFiles([...files, file], file.id);
      } else {
        const suffix = kind === "appiconset" ? ".appiconset" : ".imageset";
        const contents = kind === "appiconset" ? CATALOG_CONTENTS : IMAGESET_CONTENTS;
        const file = addFile(files, catalog.path + "/" + name.trim() + suffix + "/Contents.json", contents);
        onReplaceFiles([...files, file], file.id);
      }
      notify("Added " + name.trim());
    } catch (error) {
      fail(error, "Could not add that asset.");
    }
  }

  function renderTree(nodes: TreeNode[], depth: number) {
    return nodes.map((node) => {
      if (node.kind === "folder") {
        const isCollapsed = collapsed.has(node.path);
        return (
          <div key={"folder:" + node.path} className="ide-tree-folder">
            <div className="ide-tree-row" style={{ paddingLeft: 8 + depth * 12 }}>
              <button type="button" className="ide-tree-toggle" onClick={() => toggleFolder(node.path)} aria-label={isCollapsed ? "Expand folder" : "Collapse folder"}>
                {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
              </button>
              <Folder size={14} strokeWidth={1.7} />
              <span className="ide-tree-name">{node.name}</span>
              <span className="ide-tree-actions">
                <button type="button" onClick={() => renameFolderByPath(node.path)} title="Rename folder" aria-label={"Rename " + node.name}>
                  <Pencil size={12} />
                </button>
              </span>
            </div>
            {isCollapsed ? null : renderTree(node.children, depth + 1)}
          </div>
        );
      }
      const file = node.file;
      return (
        <div key={file.id} className="ide-tree-row ide-tree-file" data-active={file.id === activeId ? "true" : "false"} style={{ paddingLeft: 8 + depth * 12 + 14 }}>
          <button type="button" className="ide-tree-open" onClick={() => onSelect(file.id)} title={file.path}>
            <FileIcon path={file.path} />
            <span className="ide-tree-name">{file.name}</span>
          </button>
          <span className="ide-tree-actions">
            <button type="button" onClick={() => renameById(file.id)} title="Rename file" aria-label={"Rename " + file.path}>
              <Pencil size={12} />
            </button>
            <button type="button" onClick={() => moveById(file.id)} title="Move file" aria-label={"Move " + file.path}>
              <Folder size={12} />
            </button>
            <button type="button" onClick={() => deleteById(file.id)} title="Delete file" aria-label={"Delete " + file.path}>
              <Trash2 size={12} />
            </button>
          </span>
        </div>
      );
    });
  }

  return (
    <div className="ide-xcode">
      <div className="ide-xcode-toolbar">
        <button type="button" className="ide-text-button" onClick={newFile} title="New file">
          <FilePlus2 size={13} /> file
        </button>
        <button type="button" className="ide-text-button" onClick={newFolder} title="New folder">
          <FolderPlus size={13} /> folder
        </button>
        <button type="button" className="ide-text-button" data-active={templatesOpen ? "true" : "false"} onClick={() => setTemplatesOpen((open) => !open)} title="Templates">
          <Wand2 size={13} /> templates
        </button>
      </div>

      {templatesOpen ? (
        <div className="ide-template-list">
          {TEMPLATE_KINDS.map((kind) => (
            <button
              key={kind.id}
              type="button"
              className="ide-template-option"
              onClick={() => {
                const name = window.prompt(kind.label + " name", "MyApp");
                if (name) createFromTemplate(kind.id, name);
              }}
            >
              <strong>{kind.label}</strong>
              <span>{kind.detail}</span>
            </button>
          ))}
        </div>
      ) : null}

      <div className="ide-file-tree-list">{renderTree(tree, 0)}</div>

      {info.plists.length + info.entitlements.length > 0 ? (
        <section className="ide-xcode-section">
          <h4>Property lists</h4>
          <div className="ide-xcode-links">
            {[...info.plists, ...info.entitlements].map((path) => (
              <button key={path} type="button" className="ide-xcode-link" data-active={plistPath === path ? "true" : "false"} onClick={() => (plistPath === path ? setPlistPath(null) : openPlist(path))}>
                {baseName(path)}
              </button>
            ))}
          </div>
          {plistPath ? (
            <div className="ide-plist-form">
              <div className="ide-plist-head">
                <span>{plistPath}</span>
                <button type="button" className="ide-text-button" onClick={addEntry}>
                  + key
                </button>
              </div>
              {plistEntries.map((entry, index) => (
                <div key={index} className="ide-plist-row">
                  <input className="ide-input" value={entry.key} onChange={(event) => changeEntry(index, { key: event.target.value })} aria-label="Key" />
                  <select className="ide-input" value={entry.type} onChange={(event) => changeEntry(index, { type: event.target.value as PlistType, value: event.target.value === "boolean" ? false : event.target.value === "number" ? 0 : event.target.value === "array" ? [] : "" })} aria-label="Type">
                    <option value="string">string</option>
                    <option value="number">number</option>
                    <option value="boolean">bool</option>
                    <option value="array">array</option>
                  </select>
                  {entry.type === "boolean" ? (
                    <input type="checkbox" checked={entry.value === true} onChange={(event) => changeEntry(index, { value: event.target.checked })} />
                  ) : entry.type === "array" ? (
                    <textarea className="ide-input ide-plist-value" value={Array.isArray(entry.value) ? entry.value.join("\n") : ""} onChange={(event) => changeEntry(index, { value: event.target.value })} aria-label="Array items" />
                  ) : (
                    <input className="ide-input ide-plist-value" value={String(entry.value)} onChange={(event) => changeEntry(index, { value: event.target.value })} aria-label="Value" />
                  )}
                  <button type="button" onClick={() => dropEntry(index)} aria-label={"Delete " + entry.key}>
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {catalogs.length > 0 ? (
        <section className="ide-xcode-section">
          <button type="button" className="ide-xcode-section-toggle" onClick={() => setAssetsOpen((open) => !open)}>
            {assetsOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />} Asset catalogs
          </button>
          {assetsOpen
            ? catalogs.map((catalog) => (
                <div key={catalog.path} className="ide-asset-catalog">
                  <div className="ide-asset-head">
                    <span>{baseName(catalog.path)}</span>
                    <span className="ide-asset-actions">
                      <button type="button" className="ide-text-button" onClick={() => addAsset(catalog, "color")}>+ color</button>
                      <button type="button" className="ide-text-button" onClick={() => addAsset(catalog, "imageset")}>+ image</button>
                    </span>
                  </div>
                  <div className="ide-asset-list">
                    {catalog.colors.map((color) => (
                      <span key={"c:" + color.name} className="ide-asset-chip">
                        <span className="ide-asset-swatch" style={{ background: color.hex }} />
                        {color.name}
                      </span>
                    ))}
                    {catalog.images.map((image) => (
                      <span key={"i:" + image.name + image.kind} className="ide-asset-chip">
                        <ImageIcon size={12} /> {image.name}{image.kind === "appicon" ? " (app icon)" : ""}
                      </span>
                    ))}
                    {catalog.colors.length + catalog.images.length === 0 ? <span className="ide-outline-empty">No assets yet.</span> : null}
                  </div>
                </div>
              ))
            : null}
        </section>
      ) : null}
    </div>
  );
}
