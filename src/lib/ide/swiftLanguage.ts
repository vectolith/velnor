/** Swift / SwiftUI language support for the Monaco editor: tokenizer, snippets and completions. */

export const SWIFT_KEYWORDS: string[] = [
  "associatedtype", "class", "deinit", "enum", "extension", "fileprivate", "func", "import", "init", "inout",
  "internal", "let", "open", "operator", "private", "protocol", "public", "static", "struct", "subscript", "typealias",
  "var", "break", "case", "continue", "default", "defer", "do", "else", "fallthrough", "for", "guard", "if", "in",
  "repeat", "return", "throw", "switch", "where", "while", "as", "catch", "false", "is", "nil", "rethrows", "super",
  "self", "Self", "throws", "true", "try", "async", "await", "some", "any", "final", "override", "mutating", "lazy",
  "weak", "unowned", "convenience", "required", "dynamic", "indirect", "get", "set", "willSet", "didSet",
];

export const SWIFT_TYPE_KEYWORDS: string[] = [
  "Int", "Double", "Float", "String", "Bool", "Character", "Void", "Any", "AnyObject", "Optional", "Array",
  "Dictionary", "Set", "Result", "Error", "URL", "Date", "Data", "UUID", "CGFloat", "CGSize", "CGPoint", "Color",
  "View", "State", "Binding", "App", "Scene", "WindowGroup", "Preview", "ObservableObject", "Published", "AppStorage",
];

export const SWIFT_BUILTINS: string[] = [
  "print", "Text", "VStack", "HStack", "ZStack", "Spacer", "Divider", "Button", "Image", "Toggle", "TextField",
  "ScrollView", "List", "Section", "Group", "NavigationStack", "NavigationLink", "RoundedRectangle", "Rectangle",
  "Circle", "Capsule", "ProgressView", "ForEach", "EdgeInsets", "ColorScheme", "Font", "Alignment",
];

export const SWIFTUI_VIEWS: string[] = [
  "Text", "Button", "Image", "VStack", "HStack", "ZStack", "Spacer", "Divider", "ScrollView", "List", "Section",
  "Group", "NavigationStack", "NavigationLink", "Toggle", "TextField", "ProgressView", "RoundedRectangle",
  "Rectangle", "Circle", "Capsule", "ForEach", "Form", "Label", "Color",
];

export const SWIFTUI_MODIFIERS: string[] = [
  "padding", "frame", "background", "foregroundStyle", "foregroundColor", "font", "fontWeight", "cornerRadius",
  "clipShape", "opacity", "shadow", "overlay", "border", "scaleEffect", "offset", "rotationEffect", "tint",
  "buttonStyle", "lineLimit", "multilineTextAlignment", "fixedSize", "aspectRatio", "ignoresSafeArea", "blur",
  "disabled", "help", "accessibilityLabel",
];

export const SWIFT_ATTRIBUTES: string[] = [
  "State", "Binding", "StateObject", "ObservedObject", "EnvironmentObject", "Environment", "Published", "AppStorage",
  "ViewBuilder", "main", "available", "discardableResult", "escaping", "autoclosure", "Preview",
];

export type SwiftSnippet = {
  label: string;
  detail: string;
  insertText: string;
  kind: "snippet" | "view" | "modifier";
};

/** Tab-stop snippet bodies (${1:name}) inserted by the completion provider. */
export const SWIFT_SNIPPETS: SwiftSnippet[] = [
  { label: "structView", detail: "SwiftUI View struct", kind: "snippet", insertText: "struct ${1:Name}View: View {\n    var body: some View {\n        $0\n    }\n}" },
  { label: "vstack", detail: "VStack container", kind: "view", insertText: "VStack(spacing: ${1:12}) {\n    $0\n}" },
  { label: "hstack", detail: "HStack container", kind: "view", insertText: "HStack(spacing: ${1:12}) {\n    $0\n}" },
  { label: "zstack", detail: "ZStack container", kind: "view", insertText: "ZStack {\n    $0\n}" },
  { label: "text", detail: "Text label", kind: "view", insertText: "Text(\"${1:Hello}\")" },
  { label: "button", detail: "Button with action", kind: "view", insertText: "Button(\"${1:Continue}\") {\n    ${2:count += 1}\n}" },
  { label: "state", detail: "@State property", kind: "snippet", insertText: "@State private var ${1:count}: Int = ${2:0}" },
  { label: "foreach", detail: "ForEach over a range", kind: "view", insertText: "ForEach(0..<${1:5}) { index in\n    $0\n}" },
  { label: "list", detail: "List container", kind: "view", insertText: "List {\n    $0\n}" },
  { label: "navigation", detail: "NavigationStack", kind: "view", insertText: "NavigationStack {\n    $0\n}.navigationTitle(\"${1:Title}\")" },
  { label: "toggle", detail: "Toggle bound to @State", kind: "view", insertText: "Toggle(\"${1:Enabled}\", isOn: $${2:isOn})" },
  { label: "textfield", detail: "TextField bound to @State", kind: "view", insertText: "TextField(\"${1:Name}\", text: $${2:name})" },
  { label: "image", detail: "SF Symbol image", kind: "view", insertText: "Image(systemName: \"${1:star.fill}\")" },
  { label: "functions", detail: "Swift function", kind: "snippet", insertText: "func ${1:name}(${2:value}: ${3:Int}) -> ${4:Void} {\n    $0\n}" },
  { label: "guardlet", detail: "guard let binding", kind: "snippet", insertText: "guard let ${1:value} = ${2:optional} else {\n    return\n}" },
  { label: "preview", detail: "#Preview macro", kind: "snippet", insertText: "#Preview {\n    ${1:ContentView}()\n}" },
];

export type SwiftCompletionCandidate = {
  label: string;
  kind: "keyword" | "view" | "modifier" | "snippet";
  insertText: string;
  detail: string;
};

export function swiftCompletionCandidates(): SwiftCompletionCandidate[] {
  const out: SwiftCompletionCandidate[] = [];
  for (const keyword of SWIFT_KEYWORDS) out.push({ label: keyword, kind: "keyword", insertText: keyword, detail: "Swift keyword" });
  for (const view of SWIFTUI_VIEWS) out.push({ label: view, kind: "view", insertText: view + "(" + "$0" + ")", detail: "SwiftUI view" });
  for (const modifier of SWIFTUI_MODIFIERS) out.push({ label: modifier, kind: "modifier", insertText: modifier + "($0)", detail: "SwiftUI modifier" });
  for (const snippet of SWIFT_SNIPPETS) out.push({ label: snippet.label, kind: "snippet", insertText: snippet.insertText, detail: snippet.detail });
  return out;
}

/** Monarch tokenizer registered for the "swift" language id. */
export const swiftMonarchDefinition: Record<string, unknown> = {
  defaultToken: "",
  tokenPostfix: ".swift",
  keywords: SWIFT_KEYWORDS,
  typeKeywords: SWIFT_TYPE_KEYWORDS,
  builtins: SWIFT_BUILTINS,
  attributes: SWIFT_ATTRIBUTES,
  symbols: /[=><!~?:&|+\-*/^%]+/,
  escapes: /\\(?:[abfnrtv\\"']|x[0-9A-Fa-f]{1,4}|u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8})/,
  tokenizer: {
    root: [
      [/@[A-Za-z_][A-Za-z0-9_]*/, "annotation"],
      [/\/\/.*$/, "comment"],
      [/\/\*/, "comment", "@comment"],
      [/"""/, "string", "@multilineString"],
      [/"/, "string", "@string"],
      [/`[A-Za-z_][A-Za-z0-9_]*`/, "identifier"],
      [/[A-Z][A-Za-z0-9_]*/, "type.identifier"],
      [/[A-Za-z_][A-Za-z0-9_]*/, { cases: { "@keywords": "keyword", "@builtins": "variable.predefined", "@default": "identifier" } }],
      [/0x[0-9a-fA-F]+/, "number"],
      [/\b\d+(\.\d+)?([eE][+-]?\d+)?\b/, "number"],
      [/[{}()\[\]]/, "@brackets"],
      [/[=><!~?:&|+\-*/^%]+/, "operator"],
      [/[;,.]/, "delimiter"],
    ],
    comment: [
      [/[^/*]+/, "comment"],
      [/\/\*/, "comment", "@push"],
      [/\*\//, "comment", "@pop"],
      [/[/*]/, "comment"],
    ],
    string: [
      [/[^\\"]+/, "string"],
      [/@escapes/, "string.escape"],
      [/\\./, "string.escape.invalid"],
      [/"/, "string", "@pop"],
    ],
    multilineString: [
      [/[^\\"]+/, "string"],
      [/@escapes/, "string.escape"],
      [/"""/, "string", "@pop"],
      [/"/, "string"],
    ],
  },
};
