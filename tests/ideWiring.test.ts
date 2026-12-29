import assert from "node:assert/strict";
import test from "node:test";
import { changedFileIds, hasUnsavedChanges, reconcileEntry, renameFile, type IdeFile } from "../src/lib/ide/workspace";
import { renameFolder } from "../src/lib/ide/workspaceTree";
import { closeTab, openTab } from "../src/lib/ide/layout";
import { parsePlist, serializePlist } from "../src/lib/ide/xcodeProject";

const files: IdeFile[] = [
  { id: "a", path: "index.html", content: "<h1>hi</h1>" },
  { id: "b", path: "Sources/App.swift", content: "import SwiftUI\n" },
  { id: "c", path: "Sources/Info.plist", content: "<plist/>" },
];

test("entry path follows a renamed entry file", () => {
  const renamed = renameFile(files, "a", "home.html");
  assert.equal(reconcileEntry(files, renamed, "index.html"), "home.html");
});

test("entry path falls back to an html file then the first file when the entry is deleted", () => {
  const withoutEntry = files.filter((file) => file.id !== "a");
  assert.equal(reconcileEntry(files, withoutEntry, "index.html"), "Sources/App.swift");
  const withHtml: IdeFile[] = [
    { id: "x", path: "about.html", content: "" },
    { id: "y", path: "main.txt", content: "" },
  ];
  assert.equal(reconcileEntry(files, withHtml, "index.html"), "about.html");
});

test("entry path is kept when it still exists", () => {
  assert.equal(reconcileEntry(files, files, "index.html"), "index.html");
});

test("unsaved state comes from a real snapshot diff, not blanket edits", () => {
  assert.equal(hasUnsavedChanges(files, files.map((file) => ({ ...file }))), false);
  const edited = files.map((file) => (file.id === "b" ? { ...file, content: "import SwiftUI\n// edit\n" } : file));
  assert.deepEqual(changedFileIds(files, edited), ["b"]);
  assert.equal(hasUnsavedChanges(files, edited), true);
  assert.equal(hasUnsavedChanges(files, files.slice(0, 2)), true);
});

test("renaming a folder moves every file inside and rejects collisions", () => {
  const moved = renameFolder(files, "Sources", "App");
  assert.deepEqual(moved.map((file) => file.path), ["index.html", "App/App.swift", "App/Info.plist"]);
  assert.throws(() => renameFolder([...files, { id: "d", path: "App/App.swift", content: "" }], "Sources", "App"), /already exists/);
});

test("closing the last tab leaves no active tab", () => {
  const tabs = openTab({ ids: [], activeId: null }, "a");
  assert.deepEqual(closeTab(tabs, "a"), { ids: [], activeId: null });
});

test("raw plist XML edits round-trip through parse and serialize", () => {
  const raw = '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>CFBundleName</key><string>MyApp</string><key>UIFileSharingEnabled</key><true/></dict></plist>\n';
  const parsed = parsePlist(raw);
  assert.equal(parsed.error, null);
  assert.equal(parsed.entries.length, 2);
  const serialized = serializePlist(parsed.entries);
  const again = parsePlist(serialized);
  assert.equal(again.error, null);
  assert.deepEqual(again.entries.map((entry) => entry.key), ["CFBundleName", "UIFileSharingEnabled"]);
});
