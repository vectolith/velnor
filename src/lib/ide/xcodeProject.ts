/**
 * Xcode-style project model for the browser IDE: detection, templates, a minimal
 * pbxproj generator + validator, Info.plist / entitlements parsing and asset
 * catalog parsing. All of it is pure text processing so it runs anywhere.
 */

export type ProjectFile = { path: string; content: string };

export type PlistType = "string" | "boolean" | "number" | "array" | "raw";

export type PlistEntry = { key: string; type: PlistType; value: string | number | boolean | string[] };

export type AssetColor = { name: string; hex: string };
export type AssetImage = { name: string; kind: "appicon" | "imageset" | "symbol" };
export type AssetCatalog = { path: string; colors: AssetColor[]; images: AssetImage[] };

export type XcodeProjectInfo = {
  kind: "xcode" | "spm" | "web" | "empty";
  name: string;
  projects: string[];
  packages: string[];
  targets: string[];
  schemes: string[];
  assetCatalogs: string[];
  plists: string[];
  entitlements: string[];
  swiftFiles: string[];
  hasInfoPlistEditor: boolean;
};

function baseName(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? path : path.slice(index + 1);
}

function dirName(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? "" : path.slice(0, index);
}

/** Parse an XML property list (dict of scalar values / string arrays). */
export function parsePlist(text: string): { entries: PlistEntry[]; error: string | null } {
  const cleaned = text.replace(/<\?xml[\s\S]*?\?>/g, "").replace(/<!DOCTYPE[\s\S]*?>/g, "").replace(/<!--[\s\S]*?-->/g, "");
  const open = /<dict\s*>/.exec(cleaned);
  if (!open) return { entries: [], error: "No <dict> found in the property list." };
  const entries: PlistEntry[] = [];
  let i = open.index + open[0].length;

  const skipWs = () => {
    while (i < cleaned.length && /\s/.test(cleaned[i])) i += 1;
  };
  const readUntil = (closing: string): string => {
    const end = cleaned.indexOf(closing, i);
    if (end === -1) return "";
    const value = cleaned.slice(i, end);
    i = end + closing.length;
    return value;
  };
  // Find the matching closing tag for a container that starts at `from` (inner content starts there).
  const findClose = (from: number, tag: string): number => {
    let depth = 1;
    let cursor = from;
    const openRe = new RegExp("<" + tag + "(?:\\s[^>]*)?>", "g");
    const closeRe = new RegExp("</" + tag + "\\s*>");
    while (cursor < cleaned.length) {
      openRe.lastIndex = cursor;
      const nextOpen = openRe.exec(cleaned);
      const nextClose = closeRe.exec(cleaned.slice(cursor));
      if (!nextClose) return -1;
      const closeAt = cursor + nextClose.index;
      if (nextOpen && nextOpen.index < closeAt) {
        // Ignore self-closing tags like <dict/>.
        if (!nextOpen[0].endsWith("/<")) {
          if (!nextOpen[0].endsWith("/>")) depth += 1;
        }
        cursor = nextOpen.index + nextOpen[0].length;
        continue;
      }
      depth -= 1;
      if (depth === 0) return closeAt;
      cursor = closeAt + nextClose[0].length;
    }
    return -1;
  };

  let rootClosed = false;
  while (i < cleaned.length) {
    skipWs();
    if (cleaned.startsWith("</dict", i)) {
      rootClosed = true;
      break;
    }
    if (!cleaned.startsWith("<key", i)) {
      // Unexpected token: skip it so a malformed entry cannot loop forever.
      const next = cleaned.indexOf("<key", i + 1);
      if (next === -1) break;
      i = next;
      continue;
    }
    const keyTagEnd = cleaned.indexOf(">", i);
    if (keyTagEnd === -1) return { entries, error: "Unterminated <key> in the property list." };
    i = keyTagEnd + 1;
    const keyMatch = /^\s*<\/key>/.exec(cleaned.slice(i));
    let key = "";
    if (keyMatch) {
      i += keyMatch[0].length;
    } else {
      key = decodeXml(readUntil("</key>")).trim();
    }
    skipWs();
    if (cleaned.startsWith("<key", i) || cleaned.startsWith("</dict", i) || i >= cleaned.length) {
      // A key with no value: stop parsing rather than silently mis-associating the next key.
      if (key) return { entries, error: "The key \"" + key + "\" has no value in the property list." };
      break;
    }
    const tagMatch = /^<([A-Za-z]+)(\s[^>]*?)?(\/?)>/.exec(cleaned.slice(i));
    if (!tagMatch) {
      const next = cleaned.indexOf("<key", i + 1);
      if (next === -1) break;
      i = next;
      continue;
    }
    const tag = tagMatch[1];
    const selfClosing = tagMatch[3] === "/";
    i += tagMatch[0].length;
    if (tag === "string") {
      const value = selfClosing ? "" : decodeXml(readUntil("</string>")).trim();
      entries.push({ key, type: "string", value });
    } else if (tag === "integer" || tag === "real") {
      const raw = selfClosing ? "0" : readUntil("</" + tag + ">").trim();
      entries.push({ key, type: "number", value: Number(raw) || 0 });
    } else if (tag === "true" || tag === "false") {
      entries.push({ key, type: "boolean", value: tag === "true" });
    } else if (tag === "array") {
      const items: string[] = [];
      if (!selfClosing) {
        const closeAt = findClose(i, "array");
        const inner = closeAt === -1 ? cleaned.slice(i) : cleaned.slice(i, closeAt);
        const itemPattern = /<string\s*(?:\/>|>([\s\S]*?)<\/string>)/g;
        let item: RegExpExecArray | null;
        while ((item = itemPattern.exec(inner)) !== null) items.push(decodeXml(item[1] ?? "").trim());
        i = closeAt === -1 ? cleaned.length : closeAt + "</array>".length;
      }
      entries.push({ key, type: "array", value: items });
    } else {
      // Nested dicts, data and dates are preserved verbatim so form edits never drop them.
      let rawXml: string;
      if (selfClosing) {
        rawXml = tagMatch[0];
      } else {
        const closeAt = findClose(i, tag);
        if (closeAt === -1) return { entries, error: "The <" + tag + "> for \"" + key + "\" is never closed." };
        const endAt = closeAt + ("</" + tag + ">").length;
        rawXml = tagMatch[0] + cleaned.slice(i, closeAt) + "</" + tag + ">";
        i = endAt;
      }
      entries.push({ key, type: "raw", value: rawXml.trim() });
    }
  }
  if (!rootClosed) return { entries, error: "The root <dict> is never closed." };
  return { entries, error: null };
}

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/** Serialize entries back to an XML property list document. */
export function serializePlist(entries: PlistEntry[]): string {
  const lines: string[] = [];
  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push('<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">');
  lines.push('<plist version="1.0">');
  lines.push("<dict>");
  for (const entry of entries) {
    const key = entry.key.trim();
    if (!key) continue;
    lines.push("\t<key>" + escapeXml(key) + "</key>");
    if (entry.type === "raw") {
      const raw = String(entry.value).trim();
      for (const line of raw.split("\n")) lines.push(line);
    } else if (entry.type === "boolean") {
      lines.push(entry.value === true ? "\t<true/>" : "\t<false/>");
    } else if (entry.type === "number") {
      const num = Number(entry.value);
      lines.push(Number.isInteger(num) ? "\t<integer>" + String(num) + "</integer>" : "\t<real>" + String(num) + "</real>");
    } else if (entry.type === "array") {
      const items = Array.isArray(entry.value) ? entry.value : [];
      lines.push("\t<array>");
      for (const item of items) lines.push("\t\t<string>" + escapeXml(item) + "</string>");
      lines.push("\t</array>");
    } else {
      lines.push("\t<string>" + escapeXml(String(entry.value)) + "</string>");
    }
  }
  lines.push("</dict>");
  lines.push("</plist>");
  return lines.join("\n") + "\n";
}

function hexFromComponents(value: unknown): string {
  if (!value || typeof value !== "object") return "#ffffff";
  const components = value as Record<string, unknown>;
  const toByte = (part: unknown): string => {
    const num = typeof part === "number" ? part : Number(part);
    if (!Number.isFinite(num)) return "ff";
    return Math.max(0, Math.min(255, Math.round(num * 255))).toString(16).padStart(2, "0");
  };
  const red = toByte(components.red);
  const green = toByte(components.green);
  const blue = toByte(components.blue);
  const alpha = toByte(components.alpha === undefined ? 1 : components.alpha);
  return alpha === "ff" ? "#" + red + green + blue : "#" + red + green + blue + alpha;
}

/** Read every asset catalog (Contents.json files under *.xcassets) in the workspace. */
export function parseAssetCatalogs(files: ProjectFile[]): AssetCatalog[] {
  const catalogs = new Map<string, AssetCatalog>();
  for (const file of files) {
    const lower = file.path.toLowerCase();
    if (!lower.endsWith("/contents.json")) continue;
    const marker = lower.indexOf(".xcassets/");
    if (marker === -1) continue;
    const catalogPath = file.path.slice(0, marker + ".xcassets".length);
    if (!catalogs.has(catalogPath)) catalogs.set(catalogPath, { path: catalogPath, colors: [], images: [] });
    const catalog = catalogs.get(catalogPath)!;
    const folder = dirName(file.path);
    const folderName = baseName(folder);
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(file.content);
    } catch {
      continue;
    }
    if (folderName.endsWith(".colorset")) {
      const name = folderName.replace(/\.colorset$/, "");
      const colors = (parsed as { colors?: Array<{ color?: { components?: unknown }; appearances?: unknown[] }> })?.colors ?? [];
      const base = colors.find((item) => !item.appearances) ?? colors[0];
      catalog.colors.push({ name, hex: hexFromComponents(base?.color?.components) });
    } else if (folderName.endsWith(".appiconset")) {
      catalog.images.push({ name: folderName.replace(/\.appiconset$/, ""), kind: "appicon" });
    } else if (folderName.endsWith(".imageset")) {
      catalog.images.push({ name: folderName.replace(/\.imageset$/, ""), kind: "imageset" });
    } else if (folderName.endsWith(".symbolset")) {
      catalog.images.push({ name: folderName.replace(/\.symbolset$/, ""), kind: "symbol" });
    }
  }
  return [...catalogs.values()].sort((a, b) => a.path.localeCompare(b.path));
}

export function colorSetContents(hex: string): string {
  const clean = hex.trim().replace(/^#/, "");
  const valid = /^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(clean);
  const safe = valid ? clean.toLowerCase() : "ffffff";
  const full = safe.length === 8 ? safe : safe + "ff";
  const red = parseInt(full.slice(0, 2), 16) / 255;
  const green = parseInt(full.slice(2, 4), 16) / 255;
  const blue = parseInt(full.slice(4, 6), 16) / 255;
  const alpha = parseInt(full.slice(6, 8), 16) / 255;
  const round = (num: number) => Math.round(num * 1000) / 1000;
  const payload = {
    colors: [
      {
        color: {
          "color-space": "srgb",
          components: { alpha: String(round(alpha)), blue: String(round(blue)), green: String(round(green)), red: String(round(red)) },
        },
        idiom: "universal",
      },
    ],
    info: { author: "xcode", version: 1 },
  };
  return JSON.stringify(payload, null, 2) + "\n";
}

export const CATALOG_CONTENTS = JSON.stringify({ info: { author: "xcode", version: 1 } }, null, 2) + "\n";

export const APPICON_CONTENTS = JSON.stringify(
  {
    images: [
      { filename: "AppIcon.png", idiom: "universal", platform: "ios", size: "1024x1024" },
    ],
    info: { author: "xcode", version: 1 },
  },
  null,
  2
) + "\n";

export function detectXcodeProject(files: ProjectFile[]): XcodeProjectInfo {
  const projects: string[] = [];
  const packages: string[] = [];
  const targets = new Set<string>();
  const schemes = new Set<string>();
  const assetCatalogs = new Set<string>();
  const plists: string[] = [];
  const entitlements: string[] = [];
  const swiftFiles: string[] = [];
  let name = "";

  for (const file of files) {
    const lower = file.path.toLowerCase();
    if (lower.endsWith(".xcodeproj/project.pbxproj")) {
      const projectDir = file.path.slice(0, file.path.length - "/project.pbxproj".length);
      projects.push(projectDir);
      if (!name) name = baseName(projectDir).replace(/\.xcodeproj$/, "");
      const targetPattern = /isa = PBXNativeTarget;[\s\S]*?name = ("?)([^;"]+)\1;/g;
      let match: RegExpExecArray | null;
      while ((match = targetPattern.exec(file.content)) !== null) {
        const targetName = match[2].trim();
        if (targetName) {
          targets.add(targetName);
          schemes.add(targetName);
        }
      }
    }
    if (baseName(file.path) === "Package.swift") {
      packages.push(file.path);
      if (!name) {
        const pkg = /name:\s*"([^"]+)"/.exec(file.content);
        if (pkg) name = pkg[1];
      }
      const targetPattern = /\.(?:target|executableTarget|testTarget)\(\s*name:\s*"([^"]+)"/g;
      let match: RegExpExecArray | null;
      while ((match = targetPattern.exec(file.content)) !== null) targets.add(match[1]);
    }
    if (lower.endsWith(".xcassets/contents.json")) assetCatalogs.add(file.path.slice(0, file.path.length - "/Contents.json".length));
    if (lower.endsWith(".plist")) plists.push(file.path);
    if (lower.endsWith(".entitlements")) entitlements.push(file.path);
    if (lower.endsWith(".swift")) swiftFiles.push(file.path);
  }

  const kind: XcodeProjectInfo["kind"] = projects.length || packages.length ? (projects.length ? "xcode" : "spm") : swiftFiles.length ? "spm" : files.some((file) => file.path.toLowerCase().endsWith(".html")) ? "web" : "empty";
  return {
    kind,
    name: name || "App",
    projects,
    packages,
    targets: [...targets].sort(),
    schemes: [...schemes].sort(),
    assetCatalogs: [...assetCatalogs].sort(),
    plists,
    entitlements,
    swiftFiles: swiftFiles.sort(),
    hasInfoPlistEditor: plists.length + entitlements.length > 0,
  };
}

const idBase = "5E1A0000000000000000";
function objectId(counter: number): string {
  return idBase + counter.toString(16).toUpperCase().padStart(4, "0");
}

export type TemplateResult = { name: string; files: ProjectFile[]; scheme: string; kind: "ios" | "macos" | "package" };

function bundleId(projectName: string): string {
  const clean = projectName.replace(/[^A-Za-z0-9]/g, "") || "App";
  return "com.example." + clean;
}

function infoPlist(platform: "ios" | "macos"): string {
  const entries: PlistEntry[] = [
    { key: "CFBundleDevelopmentRegion", type: "string", value: "$(DEVELOPMENT_LANGUAGE)" },
    { key: "CFBundleExecutable", type: "string", value: "$(EXECUTABLE_NAME)" },
    { key: "CFBundleIdentifier", type: "string", value: "$(PRODUCT_BUNDLE_IDENTIFIER)" },
    { key: "CFBundleInfoDictionaryVersion", type: "string", value: "6.0" },
    { key: "CFBundleName", type: "string", value: "$(PRODUCT_NAME)" },
    { key: "CFBundlePackageType", type: "string", value: "APPL" },
    { key: "CFBundleShortVersionString", type: "string", value: "1.0" },
    { key: "CFBundleVersion", type: "string", value: "1" },
  ];
  if (platform === "ios") {
    entries.push({ key: "UILaunchScreen", type: "array", value: [] });
    entries.push({ key: "UIApplicationSceneManifest", type: "array", value: [] });
    entries.push({ key: "UISupportedInterfaceOrientations", type: "array", value: ["UIInterfaceOrientationPortrait"] });
  } else {
    entries.push({ key: "LSMinimumSystemVersion", type: "string", value: "$(MACOSX_DEPLOYMENT_TARGET)" });
  }
  return serializePlist(entries);
}

function macEntitlements(): string {
  const entries: PlistEntry[] = [
    { key: "com.apple.security.app-sandbox", type: "boolean", value: true },
    { key: "com.apple.security.files.user-selected.read-only", type: "boolean", value: true },
  ];
  return serializePlist(entries);
}

function appSource(name: string): string {
  return `import SwiftUI

@main
struct ${name}App: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
        }
    }
}
`;
}

function contentViewSource(): string {
  return `import SwiftUI

struct ContentView: View {
    @State private var count = 0
    @State private var showDetails = false

    var body: some View {
        NavigationStack {
            VStack(spacing: 18) {
                Text("Hello, Velnor")
                    .font(.largeTitle)
                    .fontWeight(.semibold)

                Text("Count: \\(count)")
                    .font(.title3)
                    .foregroundStyle(.secondary)

                HStack(spacing: 12) {
                    Button("Decrement") {
                        count -= 1
                    }
                    .buttonStyle(.bordered)

                    Button("Increment") {
                        count += 1
                    }
                    .buttonStyle(.borderedProminent)
                }

                Toggle("Show details", isOn: $showDetails)

                Text("Built with SwiftUI in Velnor.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)

                Divider()

                HStack {
                    Image(systemName: "star.fill")
                    Spacer()
                    Text("Liquid Glass")
                        .font(.headline)
                }
                .padding(14)
                .background(.ultraThinMaterial)
                .cornerRadius(18)
            }
            .padding(22)
            .navigationTitle("Velnor")
        }
    }
}

#Preview {
    ContentView()
}
`;
}

/** Generate a minimal, Xcode-openable project.pbxproj for a single SwiftUI app target. */
export function buildPbxproj(projectName: string, sources: string[], resources: string[], platform: "ios" | "macos"): string {
  const ids = {
    project: objectId(1),
    mainGroup: objectId(2),
    appGroup: objectId(3),
    productsGroup: objectId(4),
    productRef: objectId(5),
    target: objectId(6),
    sourcesPhase: objectId(7),
    frameworksPhase: objectId(8),
    resourcesPhase: objectId(9),
    projectConfigList: objectId(10),
    targetConfigList: objectId(11),
    projectDebug: objectId(12),
    projectRelease: objectId(13),
    targetDebug: objectId(14),
    targetRelease: objectId(15),
  };
  let counter = 32;
  const fileRefs = new Map<string, string>();
  const buildFiles: string[] = [];
  const sourceBuildIds: string[] = [];
  const resourceBuildIds: string[] = [];

  const fileType = (path: string): string => {
    if (path.endsWith(".swift")) return "sourcecode.swift";
    if (path.toLowerCase().endsWith(".xcassets")) return "folder.assetcatalog";
    if (path.endsWith(".plist")) return "text.plist.xml";
    if (path.endsWith(".entitlements")) return "text.plist.entitlements";
    return "file";
  };

  for (const path of sources) {
    const ref = objectId(counter++);
    const build = objectId(counter++);
    fileRefs.set(path, ref);
    buildFiles.push("\t\t" + build + " /* " + path + " in Sources */ = {isa = PBXBuildFile; fileRef = " + ref + " /* " + path + " */; };");
    sourceBuildIds.push(build + " /* " + path + " in Sources */");
  }
  for (const path of resources) {
    const ref = objectId(counter++);
    const build = objectId(counter++);
    fileRefs.set(path, ref);
    buildFiles.push("\t\t" + build + " /* " + path + " in Resources */ = {isa = PBXBuildFile; fileRef = " + ref + " /* " + path + " */; };");
    resourceBuildIds.push(build + " /* " + path + " in Resources */");
  }

  const allFiles = [...sources, ...resources];
  const refLines = allFiles
    .map((path) => {
      const ref = fileRefs.get(path)!;
      return "\t\t" + ref + " /* " + path + " */ = {isa = PBXFileReference; lastKnownFileType = " + fileType(path) + "; path = " + path + "; sourceTree = \"<group>\"; };";
    })
    .join("\n");
  const productLine = "\t\t" + ids.productRef + " /* " + projectName + ".app */ = {isa = PBXFileReference; explicitFileType = wrapper.application; includeInIndex = 0; path = " + projectName + ".app; sourceTree = BUILT_PRODUCTS_DIR; };";
  const groupChildren = allFiles.map((path) => fileRefs.get(path) + " /* " + path + " */").join(", ");
  const deploymentTarget = platform === "ios" ? "IPHONEOS_DEPLOYMENT_TARGET = 17.0;" : "MACOSX_DEPLOYMENT_TARGET = 14.0;";
  const sdk = platform === "ios" ? "SDKROOT = iphoneos;" : "SDKROOT = macosx;";
  const supports = platform === "ios" ? "SUPPORTS_MACCATALYST = NO;\n\t\t\t\tTARGETED_DEVICE_FAMILY = \"1,2\";" : "SUPPORTS_MACCATALYST = NO;";
  const entitlementsSetting = platform === "macos" ? "\n\t\t\t\tCODE_SIGN_ENTITLEMENTS = " + projectName + "/" + projectName + ".entitlements;" : "";
  const plistSetting = "\n\t\t\t\tINFOPLIST_FILE = " + projectName + "/Info.plist;\n\t\t\t\tGENERATE_INFOPLIST_FILE = NO;";
  const appSettings = [
    "ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;",
    "ASSETCATALOG_COMPILER_GLOBAL_ACCENT_COLOR_NAME = AccentColor;",
    "CODE_SIGN_STYLE = Automatic;",
    "CURRENT_PROJECT_VERSION = 1;",
    "MARKETING_VERSION = 1.0;",
    "PRODUCT_BUNDLE_IDENTIFIER = " + bundleId(projectName) + ";",
    "PRODUCT_NAME = \"$(TARGET_NAME)\";",
    "SWIFT_EMIT_LOC_STRINGS = YES;",
    "SWIFT_VERSION = 5.0;",
    deploymentTarget,
    sdk,
    supports,
  ].join("\n\t\t\t\t");

  const commonProjectSettings = [
    "ALWAYS_SEARCH_USER_PATHS = NO;",
    "CLANG_ENABLE_MODULES = YES;",
    "CLANG_ENABLE_OBJC_ARC = YES;",
    "ENABLE_STRICT_OBJC_MSGSEND = YES;",
    "GCC_NO_COMMON_BLOCKS = YES;",
    "SWIFT_VERSION = 5.0;",
    deploymentTarget,
    sdk,
  ].join("\n\t\t\t\t");

  return `// !$*UTF8*$!
{
\tarchiveVersion = 1;
\tclasses = {
\t};
\tobjectVersion = 56;
\tobjects = {

/* Begin PBXBuildFile section */
${buildFiles.join("\n")}
/* End PBXBuildFile section */

/* Begin PBXFileReference section */
${productLine}
${refLines}
/* End PBXFileReference section */

/* Begin PBXFrameworksBuildPhase section */
\t\t${ids.frameworksPhase} /* Frameworks */ = {
\t\t\tisa = PBXFrameworksBuildPhase;
\t\t\tbuildActionMask = 2147483647;
\t\t\tfiles = (
\t\t\t);
\t\t\trunOnlyForDeploymentPostprocessing = 0;
\t\t};
/* End PBXFrameworksBuildPhase section */

/* Begin PBXGroup section */
\t\t${ids.mainGroup} = {
\t\t\tisa = PBXGroup;
\t\t\tchildren = (
\t\t\t\t${ids.appGroup} /* ${projectName} */,
\t\t\t\t${ids.productsGroup} /* Products */,
\t\t\t);
\t\t\tsourceTree = "<group>";
\t\t};
\t\t${ids.appGroup} /* ${projectName} */ = {
\t\t\tisa = PBXGroup;
\t\t\tchildren = (
\t\t\t\t${groupChildren}
\t\t\t);
\t\t\tpath = ${projectName};
\t\t\tsourceTree = "<group>";
\t\t};
\t\t${ids.productsGroup} /* Products */ = {
\t\t\tisa = PBXGroup;
\t\t\tchildren = (
\t\t\t\t${ids.productRef} /* ${projectName}.app */,
\t\t\t);
\t\t\tname = Products;
\t\t\tsourceTree = "<group>";
\t\t};
/* End PBXGroup section */

/* Begin PBXNativeTarget section */
\t\t${ids.target} /* ${projectName} */ = {
\t\t\tisa = PBXNativeTarget;
\t\t\tbuildConfigurationList = ${ids.targetConfigList} /* Build configuration list for PBXNativeTarget "${projectName}" */;
\t\t\tbuildPhases = (
\t\t\t\t${ids.sourcesPhase} /* Sources */,
\t\t\t\t${ids.frameworksPhase} /* Frameworks */,
\t\t\t\t${ids.resourcesPhase} /* Resources */,
\t\t\t);
\t\t\tbuildRules = (
\t\t\t);
\t\t\tdependencies = (
\t\t\t);
\t\t\tname = ${projectName};
\t\t\tproductName = ${projectName};
\t\t\tproductReference = ${ids.productRef} /* ${projectName}.app */;
\t\t\tproductType = "com.apple.product-type.application";
\t\t};
/* End PBXNativeTarget section */

/* Begin PBXProject section */
\t\t${ids.project} /* Project object */ = {
\t\t\tisa = PBXProject;
\t\t\tattributes = {
\t\t\t\tBuildIndependentTargetsInParallel = 1;
\t\t\t\tLastSwiftUpdateCheck = 1520;
\t\t\t\tLastUpgradeCheck = 1520;
\t\t\t\tTargetAttributes = {
\t\t\t\t\t${ids.target} = {
\t\t\t\t\t\tCreatedOnToolsVersion = 15.2;
\t\t\t\t\t};
\t\t\t\t};
\t\t\t};
\t\t\tbuildConfigurationList = ${ids.projectConfigList} /* Build configuration list for PBXProject "${projectName}" */;
\t\t\tcompatibilityVersion = "Xcode 14.0";
\t\t\tdevelopmentRegion = en;
\t\t\thasScannedForEncodings = 0;
\t\t\tknownRegions = (
\t\t\t\ten,
\t\t\t\tBase,
\t\t\t);
\t\t\tmainGroup = ${ids.mainGroup};
\t\t\tproductRefGroup = ${ids.productsGroup} /* Products */;
\t\t\tprojectDirPath = "";
\t\t\tprojectRoot = "";
\t\t\ttargets = (
\t\t\t\t${ids.target} /* ${projectName} */,
\t\t\t);
\t\t};
/* End PBXProject section */

/* Begin PBXResourcesBuildPhase section */
\t\t${ids.resourcesPhase} /* Resources */ = {
\t\t\tisa = PBXResourcesBuildPhase;
\t\t\tbuildActionMask = 2147483647;
\t\t\tfiles = (
\t\t\t\t${resourceBuildIds.join("\n\t\t\t\t")}
\t\t\t);
\t\t\trunOnlyForDeploymentPostprocessing = 0;
\t\t};
/* End PBXResourcesBuildPhase section */

/* Begin PBXSourcesBuildPhase section */
\t\t${ids.sourcesPhase} /* Sources */ = {
\t\t\tisa = PBXSourcesBuildPhase;
\t\t\tbuildActionMask = 2147483647;
\t\t\tfiles = (
\t\t\t\t${sourceBuildIds.join("\n\t\t\t\t")}
\t\t\t);
\t\t\trunOnlyForDeploymentPostprocessing = 0;
\t\t};
/* End PBXSourcesBuildPhase section */

/* Begin XCBuildConfiguration section */
\t\t${ids.projectDebug} /* Debug */ = {
\t\t\tisa = XCBuildConfiguration;
\t\t\tbuildSettings = {
\t\t\t\t${commonProjectSettings}
\t\t\t\tDEBUG_INFORMATION_FORMAT = dwarf;
\t\t\t\tENABLE_TESTABILITY = YES;
\t\t\t\tGCC_OPTIMIZATION_LEVEL = 0;
\t\t\t\tMTL_ENABLE_DEBUG_INFO = INCLUDE_SOURCE;
\t\t\t\tONLY_ACTIVE_ARCH = YES;
\t\t\t\tSWIFT_ACTIVE_COMPILATION_CONDITIONS = "DEBUG $(inherited)";
\t\t\t\tSWIFT_OPTIMIZATION_LEVEL = "-Onone";
\t\t\t};
\t\t\tname = Debug;
\t\t};
\t\t${ids.projectRelease} /* Release */ = {
\t\t\tisa = XCBuildConfiguration;
\t\t\tbuildSettings = {
\t\t\t\t${commonProjectSettings}
\t\t\t\tDEBUG_INFORMATION_FORMAT = "dwarf-with-dsym";
\t\t\t\tENABLE_NS_ASSERTIONS = NO;
\t\t\t\tMTL_ENABLE_DEBUG_INFO = NO;
\t\t\t\tSWIFT_COMPILATION_MODE = wholemodule;
\t\t\t};
\t\t\tname = Release;
\t\t};
\t\t${ids.targetDebug} /* Debug */ = {
\t\t\tisa = XCBuildConfiguration;
\t\t\tbuildSettings = {
\t\t\t\t${appSettings}${plistSetting}${entitlementsSetting}
\t\t\t};
\t\t\tname = Debug;
\t\t};
\t\t${ids.targetRelease} /* Release */ = {
\t\t\tisa = XCBuildConfiguration;
\t\t\tbuildSettings = {
\t\t\t\t${appSettings}${plistSetting}${entitlementsSetting}
\t\t\t};
\t\t\tname = Release;
\t\t};
/* End XCBuildConfiguration section */

/* Begin XCConfigurationList section */
\t\t${ids.projectConfigList} /* Build configuration list for PBXProject "${projectName}" */ = {
\t\t\tisa = XCConfigurationList;
\t\t\tbuildConfigurations = (
\t\t\t\t${ids.projectDebug} /* Debug */,
\t\t\t\t${ids.projectRelease} /* Release */,
\t\t\t);
\t\t\tdefaultConfigurationIsVisible = 0;
\t\t\tdefaultConfigurationName = Release;
\t\t};
\t\t${ids.targetConfigList} /* Build configuration list for PBXNativeTarget "${projectName}" */ = {
\t\t\tisa = XCConfigurationList;
\t\t\tbuildConfigurations = (
\t\t\t\t${ids.targetDebug} /* Debug */,
\t\t\t\t${ids.targetRelease} /* Release */,
\t\t\t);
\t\t\tdefaultConfigurationIsVisible = 0;
\t\t\tdefaultConfigurationName = Release;
\t\t};
/* End XCConfigurationList section */
\t};
\trootObject = ${ids.project} /* Project object */;
}
`;
}

export type PbxprojValidation = { ok: boolean; errors: string[]; objectCount: number };

/** Structural validation for the generated pbxproj: balanced delimiters and defined object ids. */
export function validatePbxproj(text: string): PbxprojValidation {
  const errors: string[] = [];
  const objectsMatch = /objects\s*=\s*\{([\s\S]*)\};;\s*rootObject/.exec(text);
  if (!objectsMatch) return { ok: false, errors: ["Missing objects block."], objectCount: 0 };
  const body = objectsMatch[1];
  const defined = new Set<string>();
  const definePattern = /^\t{2}([0-9A-F]{24})\b[^=]*=\s*\{/gm;
  let match: RegExpExecArray | null;
  while ((match = definePattern.exec(body)) !== null) defined.add(match[1]);
  if (defined.size === 0) errors.push("No object definitions were found.");
  const rootMatch = /rootObject\s*=\s*([0-9A-F]{24})/.exec(text);
  if (!rootMatch) errors.push("Missing rootObject.");
  else if (!defined.has(rootMatch[1])) errors.push("rootObject " + rootMatch[1] + " is not defined.");
  const referenced = new Set<string>();
  const refPattern = /\b([0-9A-F]{24})\b/g;
  while ((match = refPattern.exec(body)) !== null) referenced.add(match[1]);
  for (const id of referenced) {
    if (!defined.has(id)) errors.push("Referenced object " + id + " is not defined.");
  }
  let depth = 0;
  let parens = 0;
  for (const ch of text) {
    if (ch === "{") depth += 1;
    if (ch === "}") depth -= 1;
    if (ch === "(") parens += 1;
    if (ch === ")") parens -= 1;
    if (depth < 0 || parens < 0) break;
  }
  if (depth !== 0) errors.push("Braces are unbalanced.");
  if (parens !== 0) errors.push("Parentheses are unbalanced.");
  return { ok: errors.length === 0, errors, objectCount: defined.size };
}

function sanitizeProjectName(raw: string): string {
  const cleaned = raw.trim().replace(/[^A-Za-z0-9 _-]/g, "").replace(/\s+/g, "");
  return cleaned || "App";
}

/** Xcode-style iOS or macOS SwiftUI app project template. */
export function buildAppTemplate(rawName: string, platform: "ios" | "macos"): TemplateResult {
  const name = sanitizeProjectName(rawName);
  const folder = name;
  const sources = [name + "App.swift", "ContentView.swift"];
  const resources = ["Assets.xcassets"];
  const templateFiles: ProjectFile[] = [
    { path: folder + ".xcodeproj/project.pbxproj", content: buildPbxproj(name, sources, resources, platform) },
    { path: folder + "/" + name + "App.swift", content: appSource(name) },
    { path: folder + "/ContentView.swift", content: contentViewSource() },
    { path: folder + "/Assets.xcassets/Contents.json", content: CATALOG_CONTENTS },
    { path: folder + "/Assets.xcassets/AppIcon.appiconset/Contents.json", content: APPICON_CONTENTS },
    { path: folder + "/Assets.xcassets/AccentColor.colorset/Contents.json", content: colorSetContents("#ffffff") },
    { path: folder + "/Info.plist", content: infoPlist(platform) },
  ];
  if (platform === "macos") {
    templateFiles.push({ path: folder + "/" + name + ".entitlements", content: macEntitlements() });
  }
  return { name, files: templateFiles, scheme: name, kind: platform };
}

function packageManifest(name: string): string {
  return `// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "${name}",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [
        .library(name: "${name}", targets: ["${name}"])
    ],
    targets: [
        .target(name: "${name}"),
        .testTarget(name: "${name}Tests", dependencies: ["${name}"])
    ]
)
`;
}

/** Swift Package template (library + test target). */
export function buildPackageTemplate(rawName: string): TemplateResult {
  const name = sanitizeProjectName(rawName);
  return {
    name,
    scheme: name,
    kind: "package",
    files: [
      { path: "Package.swift", content: packageManifest(name) },
      {
        path: "Sources/" + name + "/" + name + ".swift",
        content: "import Foundation\n\npublic struct " + name + " {\n    public init() {}\n\n    public func greet(_ who: String) -> String {\n        \"Hello, \\(who)\"\n    }\n}\n",
      },
      {
        path: "Tests/" + name + "Tests/" + name + "Tests.swift",
        content: "import XCTest\n@testable import " + name + "\n\nfinal class " + name + "Tests: XCTestCase {\n    func testGreet() {\n        XCTAssertEqual(" + name + "().greet(\"Velnor\"), \"Hello, Velnor\")\n    }\n}\n",
      },
    ],
  };
}

export const TEMPLATE_KINDS: Array<{ id: "ios" | "macos" | "package"; label: string; detail: string }> = [
  { id: "ios", label: "iOS App (SwiftUI)", detail: "Xcode project, app target, SwiftUI content view, asset catalog, Info.plist" },
  { id: "macos", label: "macOS App (SwiftUI)", detail: "Xcode project, app target, sandbox entitlements, asset catalog, Info.plist" },
  { id: "package", label: "Swift Package", detail: "SwiftPM library with a test target" },
];
