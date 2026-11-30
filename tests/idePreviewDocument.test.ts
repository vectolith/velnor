import test from "node:test";
import assert from "node:assert/strict";
import { buildPreviewDocument, createDefaultWorkspace, WorkspaceError } from "../src/lib/ide/workspace";

test("generated preview CSP denies network, navigation, embedding, forms, and plugins", () => {
  const document = buildPreviewDocument(createDefaultWorkspace().files);
  const csp = document.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
  assert.ok(csp, "generated preview must include a CSP meta element");
  const policy = csp[1];

  for (const directive of [
    "default-src 'none'",
    "connect-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-src 'none'",
  ]) {
    assert.ok(policy.includes(directive), "CSP must include " + directive);
  }

  assert.ok(policy.includes("img-src data: blob:"));
  assert.ok(policy.includes("media-src data: blob:"));
  assert.ok(policy.includes("font-src data:"));
  assert.ok(policy.includes("script-src 'unsafe-inline'"));
  assert.ok(policy.includes("style-src 'unsafe-inline'"));
  assert.doesNotMatch(policy, /unsafe-eval|https?:|wss?:|\*\s*(?:;|$)/i);
});

test("external workspace scripts are inlined with closing-script sequences escaped", () => {
  const workspace = createDefaultWorkspace();
  const app = workspace.files.find((file) => file.path === "app.js");
  assert.ok(app);
  app.content = 'const marker = "</script><script>window.__owned = true</script>";';

  const document = buildPreviewDocument(workspace.files);
  assert.ok(document.includes(String.raw`const marker = "<\/script><script>window.__owned = true<\/script>";`));
  assert.equal((document.match(/<\/script>/gi) ?? []).length, 2, "payload must not create an additional HTML script terminator");
});

test("preview document builder fails closed when no HTML entry exists", () => {
  assert.throws(() => buildPreviewDocument([]), WorkspaceError);
});
