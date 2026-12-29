import assert from "node:assert/strict";
import test from "node:test";
import {
  buildAppTemplate,
  buildPackageTemplate,
  buildPbxproj,
  colorSetContents,
  detectXcodeProject,
  parseAssetCatalogs,
  parsePlist,
  serializePlist,
  validatePbxproj,
  TEMPLATE_KINDS,
} from "../src/lib/ide/xcodeProject";
import { buildCommand, describeRun, destinationFor, parseBuildLog, sanitizeBranch, workflowInputs, bundleForRunner, isValidRepo } from "../src/lib/ide/buildService";

test("iOS app template has a valid pbxproj and expected files", () => {
  const template = buildAppTemplate("My App", "ios");
  assert.equal(template.name, "MyApp");
  const paths = template.files.map((file) => file.path);
  assert.ok(paths.includes("MyApp.xcodeproj/project.pbxproj"));
  assert.ok(paths.includes("MyApp/MyAppApp.swift"));
  assert.ok(paths.includes("MyApp/ContentView.swift"));
  assert.ok(paths.includes("MyApp/Info.plist"));
  assert.ok(paths.includes("MyApp/Assets.xcassets/AppIcon.appiconset/Contents.json"));
  const pbx = template.files.find((file) => file.path.endsWith("project.pbxproj"))!;
  const validation = validatePbxproj(pbx.content);
  assert.equal(validation.ok, true, validation.errors.join("; "));
  assert.ok(validation.objectCount > 10);
  assert.ok(pbx.content.includes("IPHONEOS_DEPLOYMENT_TARGET"));
  assert.ok(pbx.content.includes("INFOPLIST_FILE = MyApp/Info.plist;"));
});

test("macOS template adds entitlements and macOS settings", () => {
  const template = buildAppTemplate("Desk", "macos");
  const pbx = template.files.find((file) => file.path.endsWith("project.pbxproj"))!;
  assert.ok(pbx.content.includes("MACOSX_DEPLOYMENT_TARGET"));
  assert.ok(pbx.content.includes("CODE_SIGN_ENTITLEMENTS = Desk/Desk.entitlements;"));
  const entitlements = template.files.find((file) => file.path.endsWith(".entitlements"))!;
  const parsed = parsePlist(entitlements.content);
  assert.equal(parsed.error, null);
  assert.ok(parsed.entries.some((entry) => entry.key === "com.apple.security.app-sandbox" && entry.value === true));
});

test("Swift package template has manifest, source and tests", () => {
  const template = buildPackageTemplate("Greeter");
  assert.equal(template.kind, "package");
  const paths = template.files.map((file) => file.path);
  assert.ok(paths.includes("Package.swift"));
  assert.ok(paths.includes("Sources/Greeter/Greeter.swift"));
  assert.ok(paths.includes("Tests/GreeterTests/GreeterTests.swift"));
  assert.ok(template.files[0].content.includes('name: "Greeter"'));
  assert.equal(TEMPLATE_KINDS.length, 3);
});

test("validatePbxproj catches missing objects and unbalanced braces", () => {
  const broken = buildPbxproj("App", ["App.swift"], [], "ios").replace("rootObject = 5E1A00000000000000000001", "rootObject = 5E1A000000000000000000FF");
  const validation = validatePbxproj(broken);
  assert.equal(validation.ok, false);
  assert.ok(validation.errors.some((error) => error.includes("not defined")));
  assert.equal(validatePbxproj("nope").ok, false);
});

test("parsePlist and serializePlist round-trip entries", () => {
  const xml = serializePlist([
    { key: "CFBundleName", type: "string", value: "Demo" },
    { key: "CFBundleVersion", type: "number", value: 3 },
    { key: "Flag", type: "boolean", value: true },
    { key: "Orientations", type: "array", value: ["Portrait", "Landscape"] },
  ]);
  assert.ok(xml.startsWith("<?xml"));
  const parsed = parsePlist(xml);
  assert.equal(parsed.error, null);
  assert.deepEqual(parsed.entries.map((entry) => entry.key), ["CFBundleName", "CFBundleVersion", "Flag", "Orientations"]);
  assert.equal(parsed.entries[1].value, 3);
  assert.equal(parsed.entries[2].value, true);
  assert.deepEqual(parsed.entries[3].value, ["Portrait", "Landscape"]);
  assert.ok(parsePlist("<plist></plist>").error);
});

test("asset catalog parsing reads colors and images", () => {
  const catalogs = parseAssetCatalogs([
    { path: "App/Assets.xcassets/Contents.json", content: "{}" },
    { path: "App/Assets.xcassets/AccentColor.colorset/Contents.json", content: colorSetContents("#80ff00") },
    { path: "App/Assets.xcassets/AppIcon.appiconset/Contents.json", content: "{}" },
    { path: "App/Assets.xcassets/Logo.imageset/Contents.json", content: "{}" },
  ]);
  assert.equal(catalogs.length, 1);
  assert.ok(catalogs[0].colors.some((color) => color.name === "AccentColor" && color.hex === "#80ff00"));
  assert.ok(catalogs[0].images.some((image) => image.name === "AppIcon" && image.kind === "appicon"));
  assert.ok(catalogs[0].images.some((image) => image.name === "Logo" && image.kind === "imageset"));
});

test("detectXcodeProject recognises an xcode template and a package", () => {
  const info = detectXcodeProject(buildAppTemplate("Pulse", "ios").files);
  assert.equal(info.kind, "xcode");
  assert.equal(info.name, "Pulse");
  assert.deepEqual(info.targets, ["Pulse"]);
  assert.ok(info.swiftFiles.length === 2);
  assert.ok(info.hasInfoPlistEditor);
  const pkg = detectXcodeProject(buildPackageTemplate("Kit").files);
  assert.equal(pkg.kind, "spm");
  assert.ok(pkg.targets.includes("Kit"));
  assert.equal(detectXcodeProject([{ path: "index.html", content: "" }]).kind, "web");
});

test("buildService builds xcodebuild commands and destinations", () => {
  const command = buildCommand({
    repo: "vectolith/velnor",
    branch: "velnor-build/demo",
    projectPath: "Pulse.xcodeproj",
    scheme: "Pulse",
    action: "test",
    destination: "platform=iOS Simulator,name=iPhone 16",
  });
  assert.ok(command.startsWith("xcodebuild -project \"Pulse.xcodeproj\""));
  assert.ok(command.includes("-scheme \"Pulse\""));
  assert.ok(command.includes("test"));
  assert.ok(command.includes("CODE_SIGNING_ALLOWED=NO"));
  const pkg = buildCommand({ repo: "a/b", branch: "x", projectPath: "Package.swift", scheme: "Kit", action: "test", destination: "" });
  assert.equal(pkg, "swift test");
  assert.equal(destinationFor("package", "build"), "swift build");
  assert.ok(destinationFor("ios", "build").includes("iOS Simulator"));
  assert.equal(destinationFor("macos", "archive"), "platform=macOS");
  const inputs = workflowInputs({ repo: "a/b", branch: "x", projectPath: "A.xcodeproj", scheme: "A", action: "build", destination: "platform=macOS" });
  assert.equal(inputs.action, "build");
  assert.equal(isValidRepo("vectolith/velnor"), true);
  assert.equal(isValidRepo("not a repo"), false);
  assert.equal(sanitizeBranch("my branch!!/x").includes(" "), false);
  assert.equal(sanitizeBranch(""), "velnor-build");
});

test("describeRun maps workflow conclusions", () => {
  assert.equal(describeRun({ id: 1, status: "completed", conclusion: "success", htmlUrl: "", name: "x", createdAt: "" }).ok, true);
  assert.equal(describeRun({ id: 1, status: "completed", conclusion: "failure", htmlUrl: "", name: "x", createdAt: "" }).label, "Build failed");
  assert.equal(describeRun({ id: 1, status: "in_progress", conclusion: null, htmlUrl: "", name: "x", createdAt: "" }).done, false);
});

test("parseBuildLog classifies errors, warnings and success", () => {
  const parsed = parseBuildLog("Compiling\n/path/File.swift:3:5: error: cannot find 'foo' in scope\n/path/File.swift:9:1: warning: unused variable\n** BUILD FAILED **\n");
  assert.equal(parsed.failed, true);
  assert.equal(parsed.errors, 2);
  assert.equal(parsed.warnings, 1);
  assert.equal(parsed.lines[0].level, "info");
  const ok = parseBuildLog("** BUILD SUCCEEDED **");
  assert.equal(ok.succeeded, true);
});

test("bundleForRunner skips binary files", () => {
  const bundled = bundleForRunner([{ path: "a.swift", content: "" }, { path: "icon.png", content: "" }]);
  assert.equal(bundled.files.length, 1);
  assert.deepEqual(bundled.skipped, ["icon.png"]);
});
