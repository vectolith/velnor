import assert from "node:assert/strict";
import test from "node:test";
import { changedFileIds, normalizePath, renameFile, type IdeFile } from "../src/lib/ide/workspace";
import { parsePlist, serializePlist, colorSetContents } from "../src/lib/ide/xcodeProject";
import { updatePlistEntry, addPlistEntry } from "../src/lib/ide/plistForm";
import { applySwiftActions, renderSwiftUI } from "../src/lib/ide/swiftUI";
import { swiftDiagnostics } from "../src/lib/ide/swiftDiagnostics";
import { runnerAvailability, RUNNER_UNAVAILABLE_MESSAGE } from "../src/lib/ide/buildService";
import { saveWorkspace, WORKSPACE_ITEM_PREFIX, listWorkspaces, MAX_RECENT_WORKSPACES, type StorageLike } from "../src/lib/ide/workspaces";
import { createDefaultWorkspace } from "../src/lib/ide/workspace";

function memoryStorage(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key)! : null),
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

test("changedFileIds only reports new, renamed or edited files", () => {
  const files: IdeFile[] = [
    { id: "a", path: "a.txt", content: "one" },
    { id: "b", path: "b.txt", content: "two" },
    { id: "c", path: "c.txt", content: "three" },
  ];
  assert.deepEqual(changedFileIds(files, files.map((file) => ({ ...file }))), []);
  assert.deepEqual(changedFileIds(files, [...files, { id: "d", path: "d.txt", content: "" }]), ["d"]);
  const renamed = renameFile(files, "a", "moved/a.txt");
  assert.deepEqual(changedFileIds(files, renamed), ["a"]);
  const edited = files.map((file) => (file.id === "b" ? { ...file, content: "changed" } : file));
  assert.deepEqual(changedFileIds(files, edited), ["b"]);
});

test("plist round-trip preserves nested dicts, data and empty strings", () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>Name</key><string>Demo &amp; Co</string>
  <key>Empty</key><string/>
  <key>Count</key><integer>3</integer>
  <key>Flag</key><false/>
  <key>List</key><array><string>A</string><string>B</string></array>
  <key>Manifest</key><dict><key>Scene</key><dict><key>X</key><string>Y</string></dict></dict>
  <key>Blob</key><data>AAAA</data>
</dict></plist>`;
  const parsed = parsePlist(xml);
  assert.equal(parsed.error, null);
  const byKey = Object.fromEntries(parsed.entries.map((entry) => [entry.key, entry]));
  assert.equal(byKey.Name.value, "Demo & Co");
  assert.equal(byKey.Empty.type, "string");
  assert.equal(byKey.Empty.value, "");
  assert.equal(byKey.Flag.value, false);
  assert.equal(byKey.Manifest.type, "raw");
  assert.ok(String(byKey.Manifest.value).includes("<key>Scene</key>"));
  assert.ok(String(byKey.Blob.value).includes("<data>AAAA</data>"));
  const again = parsePlist(serializePlist(parsed.entries));
  assert.deepEqual(again.entries, parsed.entries);
});

test("plist parser reports unterminated values instead of dropping keys", () => {
  const broken = "<plist><dict><key>Name</key></dict></plist>";
  const parsed = parsePlist(broken);
  assert.ok(parsed.error);
  assert.match(parsed.error!, /no value/);
  const unclosed = "<plist><dict><key>Manifest</key><dict><key>X</key><string>Y</string></dict></plist>";
  assert.ok(parsePlist(unclosed).error);
});

test("plist form edits round-trip raw entries and new keys", () => {
  const parsed = parsePlist("<plist><dict><key>Manifest</key><dict><key>X</key><string>Y</string></dict></dict></plist>");
  const edited = updatePlistEntry(parsed.entries, 0, { value: "<dict><key>X</key><string>Z</string></dict>" });
  assert.equal(edited.error, null);
  const added = addPlistEntry(edited.entries, "CFBundleName", "string");
  assert.equal(added.error, null);
  const xml = serializePlist(updatedValue(added.entries, "CFBundleName", "Demo"));
  assert.ok(xml.includes("<string>Z</string>"));
  assert.ok(xml.includes("<key>CFBundleName</key>"));
  assert.equal(parsePlist(xml).error, null);
});

function updatedValue(entries: ReturnType<typeof parsePlist>["entries"], key: string, value: string) {
  const index = entries.findIndex((entry) => entry.key === key);
  const result = updatePlistEntry(entries, index, { value });
  assert.equal(result.error, null);
  return result.entries;
}

test("colorSetContents falls back to white for invalid hex", () => {
  const bad = JSON.parse(colorSetContents("not-a-color"));
  assert.equal(bad.colors[0].color.components.red, "1");
  const good = JSON.parse(colorSetContents("#ff0000"));
  assert.equal(good.colors[0].color.components.red, "1");
  assert.equal(good.colors[0].color.components.green, "0");
});

test("SwiftUI preview picks the View body over an App body and renders interactive controls", () => {
  const source = `import SwiftUI
@main
struct DemoApp: App {
    var body: some Scene { WindowGroup { ContentView() } }
}
struct ContentView: View {
    @State private var name = ""
    @State private var volume = 0.5
    @State private var on = false
    var body: some View {
        VStack {
            Text("Hello").bold().italic().zIndex(2)
            TextField("Your name", text: $name)
            Toggle("On", isOn: $on)
            Slider(value: $volume, in: 0...1)
            Color.red.frame(height: 40)
            LazyVStack { Text("Lazy") }
            LazyVGrid(columns: [1, 2]) { Text("A"); Text("B") }
            Link("Docs", destination: .init(string: "https://example.com"))
            Button("Go") { volume += 0.1 }
        }
        .toolbar { Text("x") }
    }
}
`;
  const rendered = renderSwiftUI(source);
  assert.deepEqual(rendered.warnings, []);
  assert.ok(rendered.bodyHtml.includes('<input class="sw-textfield"'));
  assert.ok(rendered.bodyHtml.includes("background:#cfcfcf"));
  assert.ok(rendered.html.includes('source: "velnor-swift-action"'));
  assert.ok(rendered.html.includes('addEventListener("input"'));
  const ops = rendered.actions.map((actions) => actions[0]);
  assert.ok(ops.some((action) => action.target === "name" && action.op === "set"));
  assert.ok(ops.some((action) => action.target === "on" && action.op === "toggle"));
  assert.ok(ops.some((action) => action.target === "volume" && action.op === "set"));
  const next = applySwiftActions([{ target: "name", op: "set", value: "Ada" }], rendered.state);
  assert.equal(next.name, "Ada");
});

test("Swift diagnostics do not flag the file's own views in #Preview", () => {
  const template = `import SwiftUI

struct ContentView: View {
    var body: some View {
        Text("Hi")
    }
}

#Preview {
    ContentView()
}
`;
  const diagnostics = swiftDiagnostics(template);
  assert.equal(diagnostics.filter((item) => item.code === "unknown-view").length, 0);
});

test("runnerAvailability distinguishes missing repo, missing token and ready", () => {
  assert.equal(runnerAvailability({}).state, "no_repo");
  assert.equal(runnerAvailability({ VELNOR_BUILD_REPO: "bad" }).state, "no_repo");
  const noToken = runnerAvailability({ VELNOR_BUILD_REPO: "vectolith/velnor" });
  assert.equal(noToken.state, "not_connected");
  assert.ok(noToken.message.includes("VELNOR_GITHUB_TOKEN"));
  const ready = runnerAvailability({ VELNOR_BUILD_REPO: "vectolith/velnor", VELNOR_GITHUB_TOKEN: "x" });
  assert.deepEqual(ready, { state: "ready", repo: "vectolith/velnor" });
  assert.ok(RUNNER_UNAVAILABLE_MESSAGE.includes("SwiftUI previews"));
});

test("saving more than the recent workspace limit evicts old workspace data", () => {
  const storage = memoryStorage();
  const ws = createDefaultWorkspace();
  for (let i = 0; i < MAX_RECENT_WORKSPACES + 3; i += 1) {
    saveWorkspace(storage, { id: "ws-" + i, name: "w" + i, updatedAt: i }, ws);
  }
  const list = listWorkspaces(storage);
  assert.equal(list.length, MAX_RECENT_WORKSPACES);
  assert.ok(storage.map.has(WORKSPACE_ITEM_PREFIX + "ws-0") === false);
  assert.ok(storage.map.has(WORKSPACE_ITEM_PREFIX + "ws-" + (MAX_RECENT_WORKSPACES + 2)));
  assert.equal(normalizePath("/a//b/"), "a/b");
});
