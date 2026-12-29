import assert from "node:assert/strict";
import test from "node:test";
import { createDefaultWorkspace, type IdeFile, type Workspace } from "../src/lib/ide/workspace";
import { buildFileTree, dirName, moveFile, renameFolder, allFolderPaths, baseName } from "../src/lib/ide/workspaceTree";
import { searchWorkspace, replaceWorkspace, escapeRegExp } from "../src/lib/ide/search";
import { diffLines, diffHunks } from "../src/lib/ide/diff";
import { listWorkspaces, readWorkspaceById, saveWorkspace, deleteWorkspace, sanitizeWorkspace, newWorkspaceId, readLegacyWorkspace, type StorageLike } from "../src/lib/ide/workspaces";
import { clampEditorSettings, themeDefinition, monacoLanguage, THEME_NAMES } from "../src/lib/ide/editorConfig";
import { chordLabel } from "../src/lib/ide/shortcuts";

function memoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (key) => (data.has(key) ? data.get(key)! : null),
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const sampleFiles: IdeFile[] = [
  { id: "a", path: "src/app.ts", content: "const count = 1\nfunction greet(name) { return name }\n" },
  { id: "b", path: "src/utils/format.ts", content: "export const fmt = (v) => v\n" },
  { id: "c", path: "index.html", content: "<h1>Title</h1>\n<p>count</p>\n" },
];

test("buildFileTree groups folders first and keeps files sorted", () => {
  const tree = buildFileTree(sampleFiles);
  assert.equal(tree[0].kind, "folder");
  assert.equal(tree[0].name, "src");
  assert.equal(tree[tree.length - 1].kind, "file");
  const src = tree[0];
  if (src.kind !== "folder") throw new Error("expected folder");
  assert.equal(src.children[0].kind, "folder");
  assert.equal(src.children[0].name, "utils");
  assert.equal(src.children[1].kind, "file");
  assert.equal(src.children[1].name, "app.ts");
});

test("baseName and dirName split paths", () => {
  assert.equal(baseName("src/utils/format.ts"), "format.ts");
  assert.equal(dirName("src/utils/format.ts"), "src/utils");
  assert.equal(dirName("index.html"), "");
});

test("moveFile moves a file into another folder and dedupes", () => {
  const moved = moveFile(sampleFiles, "a", "src/utils");
  assert.equal(moved.path, "src/utils/app.ts");
  assert.notEqual(moved.files, sampleFiles);
  const clash = moveFile([...sampleFiles, { id: "z", path: "src/utils/app.ts", content: "" }], "a", "src/utils");
  assert.equal(clash.path, "src/utils/app-2.ts");
  assert.throws(() => moveFile(sampleFiles, "missing", "src"));
});

test("moveFile to root removes the folder", () => {
  const moved = moveFile(sampleFiles, "a", "");
  assert.equal(moved.path, "app.ts");
});

test("renameFolder moves every file under it and rejects collisions", () => {
  const renamed = renameFolder(sampleFiles, "src/utils", "src/helpers");
  assert.equal(renamed.find((file) => file.id === "b")?.path, "src/helpers/format.ts");
  assert.equal(renamed.find((file) => file.id === "a")?.path, "src/app.ts");
  assert.equal(renameFolder(sampleFiles, "src", "src"), sampleFiles);
  const colliding = [...sampleFiles, { id: "d", path: "lib/format.ts", content: "" }];
  assert.throws(() => renameFolder(colliding, "src/utils", "lib"));
});

test("allFolderPaths lists every derived folder once", () => {
  assert.deepEqual(allFolderPaths(sampleFiles), ["src", "src/utils"]);
});

test("searchWorkspace finds matches with line and column", () => {
  const result = searchWorkspace(sampleFiles, "count");
  assert.equal(result.total, 2);
  assert.equal(result.matches[0].path, "src/app.ts");
  assert.equal(result.matches[0].line, 1);
  assert.equal(result.matches[0].column, 7);
  assert.equal(result.filesWithMatches, 2);
});

test("searchWorkspace options: case, whole word, regex", () => {
  assert.equal(searchWorkspace(sampleFiles, "COUNT").total, 2);
  assert.equal(searchWorkspace(sampleFiles, "COUNT", { caseSensitive: true }).total, 0);
  assert.equal(searchWorkspace(sampleFiles, "count", { wholeWord: true }).total, 2);
  assert.equal(searchWorkspace(sampleFiles, "const|function", { regex: true }).total, 3);
  assert.throws(() => searchWorkspace(sampleFiles, "(", { regex: true }));
  assert.equal(escapeRegExp("a.b*c"), "a\\.b\\*c");
});

test("replaceWorkspace replaces literal and regex matches", () => {
  const workspace: Workspace = { files: sampleFiles, entry: "index.html", activeId: "a" };
  const literal = replaceWorkspace(workspace, "count", "total");
  assert.equal(literal.replaced, 2);
  assert.equal(literal.filesChanged, 2);
  assert.ok(literal.workspace.files[0].content.includes("const total = 1"));
  const regex = replaceWorkspace(workspace, "(greet)\\((\\w+)\\)", "$1($2!)", { regex: true });
  assert.equal(regex.replaced, 1);
  assert.ok(regex.workspace.files[0].content.includes("greet(name!)"));
});

test("diffLines reports added and removed lines", () => {
  const result = diffLines("a\nb\nc", "a\nB\nc\nd");
  assert.equal(result.removed, 1);
  assert.equal(result.added, 2);
  assert.equal(result.lines.filter((line) => line.type === "same").length, 2);
  const hunks = diffHunks(result, 1);
  assert.ok(hunks.length >= 1);
});

test("diffLines handles identical content and empty inputs", () => {
  assert.equal(diffLines("x", "x").added, 0);
  assert.equal(diffLines("", "").lines.length, 0);
  assert.equal(diffLines("", "new").added, 1);
});

test("workspace store lists, saves, reads and deletes workspaces", () => {
  const storage = memoryStorage();
  const workspace = createDefaultWorkspace();
  const meta = { id: newWorkspaceId(), name: "demo", updatedAt: 0 };
  const list = saveWorkspace(storage, meta, workspace);
  assert.equal(list.length, 1);
  assert.equal(list[0].name, "demo");
  const loaded = readWorkspaceById(storage, meta.id);
  assert.equal(loaded?.files.length, 3);
  const next = deleteWorkspace(storage, meta.id);
  assert.equal(next.length, 0);
  assert.equal(readWorkspaceById(storage, meta.id), null);
});

test("sanitizeWorkspace drops duplicates and invalid files", () => {
  const cleaned = sanitizeWorkspace({
    files: [
      { id: "1", path: "a.txt", content: "one" },
      { id: "2", path: "A.TXT", content: "dup" },
      { id: "3", path: "../escape.txt", content: "bad" },
      { id: "4", path: "b.txt", content: "two" },
    ],
    entry: "a.txt",
    activeId: "nope",
  });
  assert.equal(cleaned?.files.length, 2);
  assert.equal(cleaned?.activeId, "1");
  assert.equal(sanitizeWorkspace(null), null);
  assert.equal(sanitizeWorkspace({ files: [] }), null);
});

test("legacy workspace key is readable for migration", () => {
  const storage = memoryStorage();
  storage.setItem("velnor.ide.workspace.v1", JSON.stringify(createDefaultWorkspace()));
  assert.equal(readLegacyWorkspace(storage)?.files.length, 3);
  assert.deepEqual(listWorkspaces(storage), []);
});

test("editor config clamps settings and defines themes", () => {
  const settings = clampEditorSettings({ fontSize: 99, tabSize: 0, wordWrap: true });
  assert.equal(settings.fontSize, 24);
  assert.equal(settings.tabSize, 1);
  assert.equal(settings.wordWrap, true);
  assert.equal(themeDefinition("dark").base, "vs-dark");
  assert.equal(themeDefinition("light").base, "vs");
  assert.ok(themeDefinition("dark").colors["editor.background"]);
  assert.equal(monacoLanguage("swift"), "swift");
  assert.equal(monacoLanguage("plist"), "xml");
  assert.equal(THEME_NAMES.light, "velnor-day");
});

test("chordLabel formats for Apple and other platforms", () => {
  assert.equal(chordLabel(["Mod", "K"], true), "\u2318K");
  assert.equal(chordLabel(["Mod", "Shift", "P"], false), "Ctrl+Shift+P");
});
