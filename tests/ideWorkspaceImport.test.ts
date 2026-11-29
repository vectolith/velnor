import test from "node:test";
import assert from "node:assert/strict";
import { createDefaultWorkspace, type IdeFile } from "../src/lib/ide/workspace";
import { createWorkspaceFromBundle, parseWorkspaceBundle, stageWorkspaceImport } from "../src/lib/ide/workspaceImport";

const valid = JSON.stringify({schemaVersion:1,entry:"index.html",files:[{path:"index.html",content:"<html/>"},{path:"app.js",content:""}]});

test("bundle import validates schema, entry and path uniqueness",()=>{
  assert.equal(parseWorkspaceBundle(valid).files.length,2);
  assert.throws(()=>parseWorkspaceBundle("{"),/JSON/);
  assert.throws(()=>parseWorkspaceBundle(JSON.stringify({schemaVersion:1,entry:"missing.html",files:[{path:"index.html",content:""}]})),/entry file/);
  assert.throws(()=>parseWorkspaceBundle(JSON.stringify({schemaVersion:1,entry:"a",files:[{path:"a",content:""},{path:"A",content:""}]})),/duplicate/);
});
test("bundle import rejects traversal, oversized files and invalid records",()=>{
  assert.throws(()=>parseWorkspaceBundle(JSON.stringify({schemaVersion:1,entry:"../x",files:[{path:"../x",content:""}]})),/escape/);
  assert.throws(()=>parseWorkspaceBundle(JSON.stringify({schemaVersion:1,entry:"x",files:[{path:"x",content:"x".repeat(512*1024+1)}]})),/512 KB/);
  assert.throws(()=>parseWorkspaceBundle(JSON.stringify({schemaVersion:1,entry:"x",files:[null]})),/record/);
});
test("import staging is atomic and respects file capacity",()=>{
  const current=createDefaultWorkspace().files;
  const bundle=parseWorkspaceBundle(valid);
  assert.equal(stageWorkspaceImport(current,bundle).length,5);
  const full: IdeFile[]=Array.from({length:39},(_,i)=>({id:String(i),path:"f"+i+".txt",content:""}));
  assert.throws(()=>stageWorkspaceImport(full,bundle),/40-file/);
});

test("legacy schema-less workspace bundles remain importable",()=>{
  const legacy=JSON.stringify({entry:"src/main.html",files:[{path:"src/main.html",content:"<main/>"}]});
  const parsed=parseWorkspaceBundle(legacy);
  const restored=createWorkspaceFromBundle(parsed);
  assert.equal(restored.entry,"src/main.html");
  assert.equal(restored.files[0].path,"src/main.html");
  assert.equal(restored.activeId,restored.files[0].id);
});


test("bundle import rejects unsupported versions and canonical path collisions", () => {
  assert.throws(() => parseWorkspaceBundle(JSON.stringify({ schemaVersion: 2, entry: "index.html", files: [{ path: "index.html", content: "" }] })), /Unsupported/);
  assert.throws(() => parseWorkspaceBundle(JSON.stringify({ schemaVersion: 1, entry: "index.html", files: [{ path: "src/../index.html", content: "" }, { path: "index.html", content: "" }] })), /duplicate/);
});

test("bundle file limit is measured in UTF-8 bytes at the exact boundary", () => {
  const atLimit = "\u00e9".repeat(262_144);
  const accepted = parseWorkspaceBundle(JSON.stringify({ schemaVersion: 1, entry: "index.html", files: [{ path: "index.html", content: atLimit }] }));
  assert.equal(new TextEncoder().encode(accepted.files[0].content).byteLength, 512 * 1024);
  const overLimit = "\u00e9".repeat(262_145);
  assert.throws(() => parseWorkspaceBundle(JSON.stringify({ schemaVersion: 1, entry: "index.html", files: [{ path: "index.html", content: overLimit }] })), /512 KB/);
});

test("bundle aggregate content limit accepts exactly 8 MB and rejects overflow", () => {
  const makeBundle = (count: number) => JSON.stringify({ schemaVersion: 1, entry: "index.html", files: Array.from({ length: count }, (_, i) => ({ path: i === 0 ? "index.html" : "file-" + i + ".txt", content: "x".repeat(512 * 1024) })) });
  assert.equal(parseWorkspaceBundle(makeBundle(16)).files.length, 16);
  assert.throws(() => parseWorkspaceBundle(makeBundle(17)), /8 MB/);
});

test("bundle file-count limit is enforced at 40 files", () => {
  const makeBundle = (count: number) => JSON.stringify({ schemaVersion: 1, entry: "index.html", files: Array.from({ length: count }, (_, i) => ({ path: i === 0 ? "index.html" : "file-" + i + ".txt", content: "" })) });
  assert.equal(parseWorkspaceBundle(makeBundle(40)).files.length, 40);
  assert.throws(() => parseWorkspaceBundle(makeBundle(41)), /40 files/);
});

test("staged imports preserve the source workspace and avoid path collisions", () => {
  const current = createDefaultWorkspace().files;
  const before = structuredClone(current);
  const bundle = parseWorkspaceBundle(JSON.stringify({ schemaVersion: 1, entry: "index.html", files: [{ path: "index.html", content: "<main/>" }, { path: "app.js", content: "console.log(1)" }] }));
  const staged = stageWorkspaceImport(current, bundle);
  assert.deepEqual(current, before);
  assert.equal(staged.length, 5);
  assert.ok(staged.some((file) => file.path === "index-2.html"));
  assert.ok(staged.some((file) => file.path === "app-2.js"));
});

test("workspace restore activates the normalized entry path when it is not first", () => {
  const bundle = parseWorkspaceBundle(JSON.stringify({ schemaVersion: 1, entry: "src/main.html", files: [{ path: "README.md", content: "notes" }, { path: "src/main.html", content: "<main/>" }] }));
  const restored = createWorkspaceFromBundle(bundle);
  assert.equal(restored.entry, "src/main.html");
  assert.equal(restored.activeId, restored.files.find((file) => file.path === "src/main.html")?.id);
});
