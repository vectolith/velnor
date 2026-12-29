import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_PANE_SIZES,
  DEVICE_PRESETS,
  clampPaneSize,
  clampPaneSizes,
  closeTab,
  devicePreset,
  openTab,
  parsePaneSizes,
  reconcileTabs,
  resizePaneSizes,
  serializePaneSizes,
} from "../src/lib/ide/layout";
import { breadcrumbFor, extractSymbols, symbolAtLine } from "../src/lib/ide/symbols";
import { matchItems, parseLineNumber, parsePaletteQuery, rankText } from "../src/lib/ide/palette";
import { addPlistEntry, coercePlistValue, removePlistEntry, updatePlistEntry, validatePlistKey } from "../src/lib/ide/plistForm";
import type { PlistEntry } from "../src/lib/ide/xcodeProject";

test("pane sizes clamp and resize", () => {
  assert.equal(clampPaneSize("sidebar", 10), 180);
  assert.equal(clampPaneSize("sidebar", 9999), 460);
  assert.equal(clampPaneSize("preview", Number.NaN), DEFAULT_PANE_SIZES.preview);
  const next = resizePaneSizes(DEFAULT_PANE_SIZES, "sidebar", 100);
  assert.equal(next.sidebar, 370);
  assert.equal(next.preview, DEFAULT_PANE_SIZES.preview);
  assert.deepEqual(parsePaneSizes(serializePaneSizes({ sidebar: 9999, preview: 10, assistant: 300 })), { sidebar: 460, preview: 260, assistant: 300 });
  assert.deepEqual(parsePaneSizes("garbage"), DEFAULT_PANE_SIZES);
  assert.deepEqual(clampPaneSizes(null), DEFAULT_PANE_SIZES);
});

test("open tabs, close tabs and reconcile against the workspace", () => {
  let tabs = openTab({ ids: [], activeId: null }, "a");
  tabs = openTab(tabs, "b");
  tabs = openTab(tabs, "a");
  assert.deepEqual(tabs, { ids: ["a", "b"], activeId: "a" });
  assert.deepEqual(closeTab(tabs, "a"), { ids: ["b"], activeId: "b" });
  assert.deepEqual(closeTab(tabs, "b"), { ids: ["a"], activeId: "a" });
  assert.deepEqual(closeTab(tabs, "missing"), tabs);
  assert.deepEqual(reconcileTabs(tabs, ["b"], "b"), { ids: ["b"], activeId: "b" });
  assert.deepEqual(reconcileTabs(tabs, [], null), { ids: [], activeId: null });
});

test("device presets resolve with a fallback", () => {
  assert.equal(DEVICE_PRESETS.length, 4);
  assert.equal(devicePreset("ipad").width, 820);
  assert.equal(devicePreset("unknown").id, "iphone16");
});

test("swift symbols: declarations, methods and breadcrumb", () => {
  const src = `import SwiftUI

struct ContentView: View {
    @State private var count = 0
    var body: some View {
        VStack {
            Text("Hi")
        }
    }
    func reset() {
        count = 0
    }
}

func helper() {}
`;
  const symbols = extractSymbols("ContentView.swift", src);
  const names = symbols.map((symbol) => symbol.name + ":" + symbol.kind);
  assert.ok(names.includes("ContentView:struct"));
  assert.ok(names.includes("count:variable"));
  assert.ok(names.includes("body:variable"));
  assert.ok(names.includes("reset:method"));
  assert.ok(names.includes("helper:function"));
  assert.equal(symbolAtLine(symbols, 4)?.name, "count");
  assert.deepEqual(breadcrumbFor(symbols, 7), ["body"]);
});

test("symbols for JavaScript, Markdown and JSON", () => {
  const js = extractSymbols("a.ts", "export function hello() {}\nconst x = 1\nclass Foo {}\n");
  assert.deepEqual(js.map((symbol) => symbol.name), ["hello", "x", "Foo"]);
  const md = extractSymbols("README.md", "# Title\ntext\n## Section\n");
  assert.deepEqual(md.map((symbol) => symbol.name + ":" + symbol.kind), ["Title:heading", "Section:heading"]);
  const json = extractSymbols("package.json", JSON.stringify({ name: "demo", version: "1.0.0" }, null, 2));
  assert.deepEqual(json.map((symbol) => symbol.name), ["name", "version"]);
  assert.deepEqual(extractSymbols(null, "anything"), []);
});

test("palette parses prefixes and ranks matches", () => {
  assert.deepEqual(parsePaletteQuery("> save"), { scope: "commands", text: "save" });
  assert.deepEqual(parsePaletteQuery("@ body"), { scope: "symbols", text: "body" });
  assert.deepEqual(parsePaletteQuery(": 42"), { scope: "line", text: "42" });
  assert.deepEqual(parsePaletteQuery(" index.html "), { scope: "all", text: "index.html" });
  assert.equal(rankText("Save workspace", "save"), 1);
  assert.equal(rankText("Format document", "fmt"), 9);
  assert.equal(rankText("open file", "zzz"), -1);
  const items = [{ label: "Save workspace" }, { label: "Toggle sidebar" }, { label: "Sidebar focus" }];
  assert.deepEqual(matchItems(items, "side").map((item) => item.label), ["Sidebar focus", "Toggle sidebar"]);
  assert.equal(parseLineNumber("42"), 42);
  assert.equal(parseLineNumber("0"), null);
  assert.equal(parseLineNumber("x"), null);
});

test("plist form editing validates keys and types", () => {
  assert.equal(validatePlistKey(""), "A key is required.");
  assert.ok(validatePlistKey("Bad Key"));
  assert.equal(validatePlistKey("CFBundleName"), null);
  let entries: PlistEntry[] = [{ key: "A", type: "string", value: "x" }];
  const added = addPlistEntry(entries, "B", "boolean");
  assert.equal(added.error, null);
  entries = added.entries;
  assert.equal(entries.length, 2);
  assert.equal(addPlistEntry(entries, "B", "string").error, "That key already exists.");
  const updated = updatePlistEntry(entries, 1, { value: "true" });
  assert.equal(updated.error, null);
  assert.equal(updated.entries[1].value, true);
  assert.equal(updatePlistEntry(entries, 0, { type: "number", value: "abc" }).error, "That is not a number.");
  assert.deepEqual(coercePlistValue("array", "a\n b\n").value, ["a", "b"]);
  assert.equal(removePlistEntry(entries, 0).length, 1);
});
