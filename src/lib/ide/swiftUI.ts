/**
 * A browser-side SwiftUI preview engine for a documented subset of SwiftUI.
 *
 * It parses the `var body: some View { ... }` view tree (plus @State properties)
 * and renders it to HTML in the GL\u00c6 black-and-white Liquid Glass style. It is a
 * design preview, not a Swift compiler: anything outside the supported subset is
 * reported in `warnings` and rendered as a placeholder.
 */

export type SwiftStateValue = number | string | boolean;
export type SwiftState = Record<string, SwiftStateValue>;

export type SwiftAction = { target: string; op: "=" | "+=" | "-=" | "toggle" | "set"; value?: SwiftStateValue };

export type SwiftValue =
  | { kind: "string"; text: string }
  | { kind: "number"; n: number }
  | { kind: "bool"; b: boolean }
  | { kind: "ident"; path: string }
  | { kind: "call"; call: SwiftExpr }
  | { kind: "array"; items: SwiftValue[] }
  | { kind: "range"; from: number; to: number; inclusive: boolean }
  | { kind: "unknown"; text: string };

export type SwiftExpr = {
  name: string;
  member: boolean;
  args: Array<{ label: string | null; value: SwiftValue }>;
  children: SwiftExpr[];
  modifiers: SwiftExpr[];
  actions: SwiftAction[] | null;
};

export type ParsedSwiftUI = {
  body: SwiftExpr[];
  state: SwiftState;
  stateTypes: Record<string, "number" | "string" | "boolean">;
  warnings: string[];
};

type Tok = { t: "id" | "num" | "str" | "op" | "p" | "eof"; v: string };

const TWO_CHAR_OPS = ["==", "!=", "<=", ">=", "&&", "||", "+=", "-=", "*=", "/=", "->", ".."];

function tokenize(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      i += 1;
      continue;
    }
    if (ch === "/" && src[i + 1] === "/") {
      while (i < n && src[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && src[i + 1] === "*") {
      let depth = 1;
      i += 2;
      while (i < n && depth > 0) {
        if (src[i] === "/" && src[i + 1] === "*") {
          depth += 1;
          i += 2;
          continue;
        }
        if (src[i] === "*" && src[i + 1] === "/") {
          depth -= 1;
          i += 2;
          continue;
        }
        i += 1;
      }
      continue;
    }
    if (ch === '"') {
      const triple = src.slice(i, i + 3) === '"""';
      let j = i + (triple ? 3 : 1);
      let out = "";
      while (j < n) {
        if (triple && src.slice(j, j + 3) === '"""') {
          j += 3;
          break;
        }
        if (!triple && src[j] === '"') {
          j += 1;
          break;
        }
        if (src[j] === "\\") {
          if (src[j + 1] === "(") {
            out += "\\(";
            j += 2;
            let depth = 1;
            while (j < n && depth > 0) {
              if (src[j] === "(") depth += 1;
              if (src[j] === ")") depth -= 1;
              out += src[j];
              j += 1;
            }
            continue;
          }
          out += src[j] + (src[j + 1] ?? "");
          j += 2;
          continue;
        }
        out += src[j];
        j += 1;
      }
      toks.push({ t: "str", v: out });
      i = j;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let j = i;
      while (j < n && /[0-9._]/.test(src[j])) j += 1;
      toks.push({ t: "num", v: src.slice(i, j) });
      i = j;
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i;
      while (j < n && /[A-Za-z0-9_$]/.test(src[j])) j += 1;
      toks.push({ t: "id", v: src.slice(i, j) });
      i = j;
      continue;
    }
    if (ch === "#") {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_]/.test(src[j])) j += 1;
      toks.push({ t: "id", v: src.slice(i, j) });
      i = j;
      continue;
    }
    if (ch === "@") {
      i += 1;
      continue;
    }
    const three = src.slice(i, i + 3);
    if (three === "...") {
      toks.push({ t: "op", v: "..." });
      i += 3;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (TWO_CHAR_OPS.includes(two)) {
      toks.push({ t: "op", v: two });
      i += 2;
      continue;
    }
    if (/[(){}\[\],:.;=+\-*/<>!?&|]/.test(ch)) {
      toks.push({ t: "p", v: ch });
      i += 1;
      continue;
    }
    i += 1;
  }
  toks.push({ t: "eof", v: "" });
  return toks;
}

class SwiftParser {
  private toks: Tok[];
  private pos = 0;
  warnings: string[] = [];

  constructor(source: string) {
    this.toks = tokenize(source);
  }

  private peek(offset = 0): Tok {
    return this.toks[Math.min(this.pos + offset, this.toks.length - 1)];
  }

  private next(): Tok {
    const tok = this.toks[this.pos];
    if (this.pos < this.toks.length - 1) this.pos += 1;
    return tok;
  }

  private isP(value: string): boolean {
    const tok = this.peek();
    return tok.t === "p" && tok.v === value;
  }

  private isId(value: string): boolean {
    const tok = this.peek();
    return tok.t === "id" && tok.v === value;
  }

  parseState(): { state: SwiftState; stateTypes: Record<string, "number" | "string" | "boolean"> } {
    const state: SwiftState = {};
    const stateTypes: Record<string, "number" | "string" | "boolean"> = {};
    const toks = this.toks;
    for (let i = 0; i < toks.length - 1; i += 1) {
      const isStateAttr = toks[i].t === "id" && (toks[i].v === "State" || toks[i].v === "Binding" || toks[i].v === "AppStorage");
      if (!isStateAttr) continue;
      let j = i + 1;
      let name = "";
      let typeName = "";
      while (j < toks.length) {
        const tok = toks[j];
        if (tok.t === "id" && (tok.v === "var" || tok.v === "let")) {
          name = toks[j + 1]?.v ?? "";
          j += 2;
          if (toks[j]?.v === ":") {
            typeName = toks[j + 1]?.v ?? "";
            j += 2;
          }
          break;
        }
        if (tok.t === "p" && (tok.v === ";" || tok.v === "}")) break;
        j += 1;
      }
      if (!name) continue;
      let value: SwiftStateValue = 0;
      let type: "number" | "string" | "boolean" = typeName === "String" ? "string" : typeName === "Bool" ? "boolean" : "number";
      if (toks[j]?.v === "=") {
        const valueTok = toks[j + 1];
        if (valueTok && valueTok.t === "str") {
          value = valueTok.v;
          type = "string";
        } else if (valueTok && valueTok.t === "num") {
          value = Number(valueTok.v);
          type = "number";
        } else if (valueTok && valueTok.t === "p" && valueTok.v === "-" && toks[j + 2]?.t === "num") {
          value = -Number(toks[j + 2].v);
          type = "number";
        } else if (valueTok && valueTok.t === "id" && (valueTok.v === "true" || valueTok.v === "false")) {
          value = valueTok.v === "true";
          type = "boolean";
        }
      }
      state[name] = value;
      stateTypes[name] = type;
    }
    return { state, stateTypes };
  }

  parseBody(): SwiftExpr[] {
    const toks = this.toks;
    let bodyStart = -1;
    let fallbackBodyStart = -1;
    for (let i = 0; i < toks.length - 3; i += 1) {
      if (toks[i].t === "id" && toks[i].v === "var" && toks[i + 1].t === "id" && toks[i + 1].v === "body") {
        if (fallbackBodyStart < 0) fallbackBodyStart = i + 2;
        // Prefer `var body: some View` over an App's `var body: some Scene`.
        let typeIndex = i + 3;
        if (toks[typeIndex]?.v === ":") typeIndex += 1;
        if (toks[typeIndex]?.t === "id" && toks[typeIndex]?.v === "some") typeIndex += 1;
        const isView = toks[typeIndex]?.t === "id" && toks[typeIndex]?.v === "View";
        if (isView) {
          bodyStart = i + 2;
          break;
        }
      }
    }
    if (bodyStart < 0) bodyStart = fallbackBodyStart;
    if (bodyStart < 0) return [];
    this.pos = bodyStart;
    while (this.peek().t !== "eof" && !this.isP("{")) this.next();
    if (!this.isP("{")) return [];
    this.next();
    const views = this.parseViewList();
    if (this.isP("}")) this.next();
    return views;
  }

  private parseViewList(): SwiftExpr[] {
    const views: SwiftExpr[] = [];
    while (this.peek().t !== "eof" && !this.isP("}")) {
      const before = this.pos;
      const expr = this.parseExpression();
      if (expr) views.push(expr);
      if (this.pos === before) this.next();
      if (this.isP(",") || this.isP(";")) this.next();
    }
    return views;
  }

  private parseExpression(): SwiftExpr | null {
    const node = this.parseCallLike(false);
    if (!node) return null;
    let guardCount = 0;
    while (this.isP(".") && this.peek(1).t === "id" && guardCount < 64) {
      guardCount += 1;
      this.next();
      const name = this.next().v;
      const modifier: SwiftExpr = { name, member: true, args: [], children: [], modifiers: [], actions: null };
      if (this.isP("(")) this.parseArgs(modifier);
      if (this.isP("{")) this.parseClosureInto(modifier);
      node.modifiers.push(modifier);
    }
    return node;
  }

  private parseCallLike(member: boolean): SwiftExpr | null {
    const tok = this.peek();
    if (tok.t === "id") {
      this.next();
      const node: SwiftExpr = { name: tok.v, member, args: [], children: [], modifiers: [], actions: null };
      if (this.isP("(")) this.parseArgs(node);
      if (this.isP("{")) this.parseClosureInto(node);
      return node;
    }
    return null;
  }

  private parseArgs(node: SwiftExpr) {
    this.next();
    while (this.peek().t !== "eof" && !this.isP(")")) {
      let label: string | null = null;
      if (this.peek().t === "id" && this.peek(1).t === "p" && this.peek(1).v === ":") {
        label = this.next().v;
        this.next();
      }
      const value = this.parseValue();
      node.args.push({ label, value });
      if (this.isP(",")) this.next();
      else if (!this.isP(")")) {
        const before = this.pos;
        this.next();
        if (this.pos === before) break;
      }
    }
    if (this.isP(")")) this.next();
  }

  private parseValue(): SwiftValue {
    const tok = this.peek();
    if (tok.t === "str") {
      this.next();
      return { kind: "string", text: tok.v };
    }
    if (tok.t === "num") {
      this.next();
      return this.maybeRange(Number(tok.v.replace(/_/g, "")));
    }
    if (tok.t === "p" && tok.v === "-" && this.peek(1).t === "num") {
      this.next();
      const num = this.next();
      return { kind: "number", n: -Number(num.v) };
    }
    if (tok.t === "p" && tok.v === "[") {
      this.next();
      const items: SwiftValue[] = [];
      while (this.peek().t !== "eof" && !this.isP("]")) {
        items.push(this.parseValue());
        if (this.isP(",")) this.next();
        else break;
      }
      if (this.isP("]")) this.next();
      return { kind: "array", items };
    }
    if (tok.t === "id" || (tok.t === "p" && tok.v === ".")) {
      const parts: string[] = [];
      if (tok.t === "p") {
        this.next();
        parts.push("");
      }
      while (true) {
        const id = this.peek();
        if (id.t !== "id") break;
        this.next();
        parts.push(id.v);
        if (this.isP(".") && this.peek(1).t === "id") {
          this.next();
          continue;
        }
        break;
      }
      if (this.isP("(")) {
        const call: SwiftExpr = { name: parts.join("."), member: parts.length > 1, args: [], children: [], modifiers: [], actions: null };
        this.parseArgs(call);
        return { kind: "call", call };
      }
      const path = parts.join(".");
      if (path === "true") return { kind: "bool", b: true };
      if (path === "false") return { kind: "bool", b: false };
      return { kind: "ident", path };
    }
    let text = "";
    let depth = 0;
    const start = this.pos;
    while (this.peek().t !== "eof") {
      const cur = this.peek();
      if (depth === 0 && cur.t === "p" && (cur.v === "," || cur.v === ")")) break;
      if (cur.t === "p" && (cur.v === "(" || cur.v === "[")) depth += 1;
      if (cur.t === "p" && (cur.v === ")" || cur.v === "]")) depth -= 1;
      text += cur.v + " ";
      this.next();
    }
    if (this.pos === start) this.next();
    return { kind: "unknown", text: text.trim() };
  }

  private maybeRange(from: number): SwiftValue {
    const tok = this.peek();
    if (tok.t === "op" && (tok.v === ".." || tok.v === "...")) {
      const isHalfOpen = tok.v === "..";
      this.next();
      if (isHalfOpen && this.isP("<")) this.next();
      const endTok = this.peek();
      if (endTok.t === "num") {
        this.next();
        return { kind: "range", from, to: Number(endTok.v), inclusive: !isHalfOpen };
      }
      return { kind: "range", from, to: from, inclusive: false };
    }
    return { kind: "number", n: from };
  }

  private parseClosureInto(node: SwiftExpr) {
    this.next();
    if (this.peek().t === "id" && this.peek(1).t === "id" && this.peek(1).v === "in") {
      this.next();
      this.next();
    } else if (this.peek().t === "id" && this.peek(1).t === "p" && this.peek(1).v === ",") {
      while (this.peek().t !== "eof" && !this.isId("in")) this.next();
      if (this.isId("in")) this.next();
    }
    const start = this.pos;
    const end = this.findClosingBrace(start);
    const actionStatements = this.readActions(start, end);
    if (actionStatements) {
      node.actions = actionStatements;
      this.pos = end + 1;
      return;
    }
    node.children = this.parseViewList();
    if (this.isP("}")) this.next();
  }

  private findClosingBrace(from: number): number {
    let depth = 0;
    for (let i = from; i < this.toks.length; i += 1) {
      const tok = this.toks[i];
      if (tok.t === "eof") return i;
      if (tok.t === "p" && tok.v === "{") depth += 1;
      if (tok.t === "p" && tok.v === "}") {
        if (depth === 0) return i;
        depth -= 1;
      }
    }
    return this.toks.length - 1;
  }

  private readActions(from: number, to: number): SwiftAction[] | null {
    const slice = this.toks.slice(from, to).filter((tok) => tok.t !== "eof");
    if (!slice.length) return null;
    const first = slice[0];
    const second = slice[1];
    if (first.t !== "id" || !second) return null;
    const isAssign = second.t === "op" && (second.v === "=" || second.v === "+=" || second.v === "-=" || second.v === "*=" || second.v === "/=");
    const isToggle = second.t === "p" && second.v === "." && slice[2]?.t === "id" && slice[2].v === "toggle";
    if (!isAssign && !isToggle) return null;
    const actions: SwiftAction[] = [];
    let i = 0;
    while (i < slice.length) {
      const target = slice[i];
      if (target.t !== "id") break;
      const op = slice[i + 1];
      if (op && op.t === "p" && op.v === "." && slice[i + 2]?.t === "id" && slice[i + 2].v === "toggle") {
        actions.push({ target: target.v, op: "toggle" });
        i += 4;
        continue;
      }
      if (op && op.t === "op" && op.v === "=" && slice[i + 2]) {
        const value = slice[i + 2];
        if (value.t === "num") actions.push({ target: target.v, op: "=", value: Number(value.v) });
        else if (value.t === "str") actions.push({ target: target.v, op: "=", value: value.v });
        else if (value.t === "id" && (value.v === "true" || value.v === "false")) actions.push({ target: target.v, op: "=", value: value.v === "true" });
        i += 3;
        continue;
      }
      if (op && op.t === "op" && (op.v === "+=" || op.v === "-=") && slice[i + 2]?.t === "num") {
        actions.push({ target: target.v, op: op.v === "+=" ? "+=" : "-=", value: Number(slice[i + 2].v) });
        i += 3;
        continue;
      }
      i += 1;
    }
    return actions.length ? actions : null;
  }
}

export function parseSwiftUI(source: string): ParsedSwiftUI {
  const parser = new SwiftParser(source);
  const { state, stateTypes } = parser.parseState();
  const body = parser.parseBody();
  return { body, state, stateTypes, warnings: parser.warnings };
}

export function applySwiftActions(actions: SwiftAction[], state: SwiftState): SwiftState {
  const next: SwiftState = { ...state };
  for (const action of actions) {
    const current = next[action.target];
    if (action.op === "toggle") {
      next[action.target] = current === true ? false : true;
    } else if (action.op === "=") {
      if (action.value !== undefined) next[action.target] = action.value;
    } else if (action.op === "set") {
      next[action.target] = action.value ?? "";
    } else if (action.op === "+=" || action.op === "-=") {
      const base = typeof current === "number" ? current : 0;
      const delta = typeof action.value === "number" ? action.value : 0;
      next[action.target] = action.op === "+=" ? base + delta : base - delta;
    }
  }
  return next;
}

type RenderBox = {
  css: Record<string, string>;
  classes: string[];
  background: string | null;
  overlay: string | null;
  header: string | null;
  content: string;
};

type RenderContext = {
  state: SwiftState;
  warnings: Set<string>;
  components: Set<string>;
  actions: SwiftAction[][];
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function evaluateExpression(text: string, state: SwiftState): string {
  const trimmed = text.trim();
  const arithmetic = /^([A-Za-z_]\w*)\s*([+\-])\s*(\d+)$/.exec(trimmed);
  if (arithmetic) {
    const base = state[arithmetic[1]];
    const num = typeof base === "number" ? base : Number(base ?? 0);
    const delta = Number(arithmetic[3]);
    return String(arithmetic[2] === "+" ? num + delta : num - delta);
  }
  const value = state[trimmed];
  if (value === undefined) return trimmed;
  return String(value);
}

function interpolate(text: string, state: SwiftState): string {
  return text.replace(/\\\(([^)]*)\)/g, (_all, expr: string) => evaluateExpression(expr, state));
}

function resolveString(value: SwiftValue | undefined, state: SwiftState, fallback = ""): string {
  if (!value) return fallback;
  if (value.kind === "string") return interpolate(value.text, state);
  if (value.kind === "number") return String(value.n);
  if (value.kind === "bool") return value.b ? "true" : "false";
  if (value.kind === "ident") {
    const name = value.path.replace(/^\$/, "");
    const stateValue = state[name];
    if (stateValue !== undefined) return String(stateValue);
    return name;
  }
  if (value.kind === "unknown") return value.text;
  return fallback;
}

function resolveNumber(value: SwiftValue | undefined, fallback: number): number {
  if (!value) return fallback;
  if (value.kind === "number") return value.n;
  if (value.kind === "ident") {
    const parsed = Number(value.path);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

const SEMANTIC_COLORS: Record<string, string> = {
  white: "#ffffff",
  black: "#000000",
  gray: "#9aa0a8",
  primary: "var(--ink)",
  secondary: "var(--muted)",
  clear: "transparent",
  accentColor: "#ffffff",
  red: "#cfcfcf",
  blue: "#bfbfbf",
  green: "#c9c9c9",
  orange: "#d6d6d6",
  yellow: "#e0e0e0",
  purple: "#c4c4c4",
  pink: "#d4d4d4",
  indigo: "#b8b8b8",
  teal: "#c2c2c2",
  brown: "#b0b0b0",
  mint: "#cbcbcb",
};

function colorOf(value: SwiftValue | undefined, fallback: string): string {
  if (!value) return fallback;
  if (value.kind === "ident") {
    const raw = value.path.replace(/^\./, "");
    const last = raw.split(".").pop() ?? raw;
    if (SEMANTIC_COLORS[last]) return SEMANTIC_COLORS[last];
    return fallback;
  }
  if (value.kind === "string") return value.text;
  return fallback;
}

const FONTS: Record<string, { size: number; weight: number; family?: string; lineHeight?: string }> = {
  largeTitle: { size: 34, weight: 700, lineHeight: "1.15" },
  title: { size: 28, weight: 700, lineHeight: "1.2" },
  title2: { size: 22, weight: 700 },
  title3: { size: 20, weight: 600 },
  headline: { size: 17, weight: 600 },
  body: { size: 17, weight: 400 },
  callout: { size: 16, weight: 400 },
  subheadline: { size: 15, weight: 400 },
  footnote: { size: 13, weight: 400 },
  caption: { size: 12, weight: 400 },
  caption2: { size: 11, weight: 400 },
  monospaced: { size: 15, weight: 400, family: "ui-monospace, SFMono-Regular, Menlo, monospace" },
  monospacedDigit: { size: 15, weight: 400, family: "ui-monospace, SFMono-Regular, Menlo, monospace" },
};

const FONT_WEIGHTS: Record<string, number> = {
  ultraLight: 100,
  thin: 200,
  light: 300,
  regular: 400,
  medium: 500,
  semibold: 600,
  bold: 700,
  heavy: 800,
  black: 900,
};

const SYMBOL_GLYPHS: Record<string, string> = {
  "star.fill": "\u2605",
  "star": "\u2606",
  "heart.fill": "\u2665",
  "heart": "\u2661",
  "checkmark": "\u2713",
  "plus": "+",
  "xmark": "\u2715",
  "person.fill": "\u25cf",
  "gear": "\u2699",
  "bell.fill": "\u266a",
  "magnifyingglass": "\u2315",
  "chevron.right": "\u203a",
  "chevron.left": "\u2039",
  "arrow.right": "\u2192",
  "arrow.left": "\u2190",
  "house.fill": "\u2302",
  "square.and.arrow.up": "\u21a5",
};

/** SF Symbol names the preview can draw; anything else renders a placeholder square. */
export function swiftSymbolNames(): string[] {
  return Object.keys(SYMBOL_GLYPHS);
}

function alignmentToFlex(value: SwiftValue | undefined, axis: "row" | "column", fallback: string): string {
  if (!value) return fallback;
  const raw = value.kind === "ident" ? value.path.split(".").pop() ?? "" : "";
  if (axis === "column") {
    if (raw === "leading") return "flex-start";
    if (raw === "trailing") return "flex-end";
    if (raw === "center") return "center";
    return fallback;
  }
  if (raw === "top") return "flex-start";
  if (raw === "bottom") return "flex-end";
  if (raw === "center") return "center";
  return fallback;
}

function argValue(expr: SwiftExpr, label: string): SwiftValue | undefined {
  return expr.args.find((arg) => arg.label === label)?.value;
}

function firstPositional(expr: SwiftExpr): SwiftValue | undefined {
  return expr.args.find((arg) => arg.label === null)?.value;
}

function isInteraction(expr: SwiftExpr): boolean {
  return expr.actions !== null && expr.actions.length > 0;
}

function cssString(css: Record<string, string>): string {
  return Object.entries(css)
    .map(([key, value]) => key + ":" + value)
    .join(";");
}

function applyModifiers(box: RenderBox, modifiers: SwiftExpr[], ctx: RenderContext) {
  for (const mod of modifiers) {
    const name = mod.name;
    switch (name) {
      case "padding": {
        const positional = firstPositional(mod);
        if (!mod.args.length) {
          box.css.padding = "16px";
        } else if (positional && positional.kind === "number") {
          box.css.padding = positional.n + "px";
        } else {
          const edge = mod.args.find((arg) => arg.value.kind === "ident")?.value;
          const edgeName = edge && edge.kind === "ident" ? edge.path.split(".").pop() ?? "" : "";
          const amount = mod.args.find((arg) => arg.value.kind === "number")?.value;
          const px = amount && amount.kind === "number" ? amount.n : 16;
          if (edgeName === "horizontal") box.css.padding = "0 " + px + "px";
          else if (edgeName === "vertical") box.css.padding = px + "px 0";
          else if (edgeName === "top") box.css.paddingTop = px + "px";
          else if (edgeName === "bottom") box.css.paddingBottom = px + "px";
          else if (edgeName === "leading") box.css.paddingLeft = px + "px";
          else if (edgeName === "trailing") box.css.paddingRight = px + "px";
          else box.css.padding = px + "px";
        }
        break;
      }
      case "frame": {
        for (const arg of mod.args) {
          const amount = arg.value.kind === "number" ? arg.value.n + "px" : null;
          if (!amount) continue;
          if (arg.label === "width") box.css.width = amount;
          else if (arg.label === "height") box.css.height = amount;
          else if (arg.label === "minWidth") box.css.minWidth = amount;
          else if (arg.label === "maxWidth") box.css.maxWidth = amount;
          else if (arg.label === "minHeight") box.css.minHeight = amount;
          else if (arg.label === "maxHeight") box.css.maxHeight = amount;
          else if (arg.label === null) {
            box.css.width = amount;
            box.css.height = amount;
          }
        }
        if (mod.args.some((arg) => arg.label === "maxWidth" && arg.value.kind === "ident")) {
          box.css.maxWidth = "100%";
        }
        break;
      }
      case "background": {
        if (mod.children.length) {
          box.background = renderViews(mod.children, ctx);
        } else {
          const value = firstPositional(mod);
          if (value && value.kind === "ident" && /material/i.test(value.path)) {
            box.classes.push("sw-material");
          } else {
            box.css.background = colorOf(value, "rgba(255,255,255,0.08)");
          }
        }
        break;
      }
      case "foregroundStyle":
      case "foregroundColor": {
        box.css.color = colorOf(firstPositional(mod), "var(--ink)");
        break;
      }
      case "font": {
        const value = firstPositional(mod);
        if (value && value.kind === "ident") {
          const key = value.path.split(".").pop() ?? "";
          const font = FONTS[key];
          if (font) {
            box.css.fontSize = font.size + "px";
            box.css.fontWeight = String(font.weight);
            if (font.lineHeight) box.css.lineHeight = font.lineHeight;
            if (font.family) box.css.fontFamily = font.family;
          }
        } else if (value && value.kind === "call" && value.call.name.split(".").pop() === "system") {
          const size = resolveNumber(argValue(value.call, "size"), 17);
          const weightValue = argValue(value.call, "weight");
          const weightName = weightValue && weightValue.kind === "ident" ? weightValue.path.split(".").pop() ?? "" : "";
          const design = argValue(value.call, "design");
          const designName = design && design.kind === "ident" ? design.path.split(".").pop() ?? "" : "";
          box.css.fontSize = size + "px";
          box.css.fontWeight = String(FONT_WEIGHTS[weightName] ?? 400);
          if (designName === "monospaced") box.css.fontFamily = "ui-monospace, SFMono-Regular, Menlo, monospace";
          if (designName === "rounded") box.css.fontFamily = "ui-rounded, 'SF Pro Rounded', system-ui, sans-serif";
        }
        break;
      }
      case "fontWeight": {
        const value = firstPositional(mod);
        const key = value && value.kind === "ident" ? value.path.split(".").pop() ?? "" : "";
        if (FONT_WEIGHTS[key]) box.css.fontWeight = String(FONT_WEIGHTS[key]);
        break;
      }
      case "cornerRadius": {
        const radius = resolveNumber(firstPositional(mod), 12);
        box.css.borderRadius = radius + "px";
        break;
      }
      case "clipShape": {
        const value = firstPositional(mod);
        if (value && value.kind === "call") {
          const shape = value.call.name.split(".").pop() ?? "";
          if (shape === "Circle") box.css.borderRadius = "50%";
          else if (shape === "Capsule") box.css.borderRadius = "999px";
          else if (shape === "RoundedRectangle") box.css.borderRadius = resolveNumber(argValue(value.call, "cornerRadius"), 16) + "px";
        }
        break;
      }
      case "opacity": {
        box.css.opacity = String(Math.max(0, Math.min(1, resolveNumber(firstPositional(mod), 1))));
        break;
      }
      case "shadow": {
        const radius = resolveNumber(argValue(mod, "radius") ?? firstPositional(mod), 8);
        box.css.boxShadow = "0 " + Math.round(radius * 0.5) + "px " + Math.round(radius * 2) + "px rgba(0,0,0,0.35)";
        break;
      }
      case "overlay": {
        if (mod.children.length) box.overlay = renderViews(mod.children, ctx);
        break;
      }
      case "border": {
        const color = colorOf(firstPositional(mod), "rgba(255,255,255,0.18)");
        const width = mod.args.find((arg) => arg.value.kind === "number")?.value;
        box.css.border = (width && width.kind === "number" ? width.n : 1) + "px solid " + color;
        break;
      }
      case "scaleEffect": {
        const scale = resolveNumber(firstPositional(mod), 1);
        box.css.transform = (box.css.transform ? box.css.transform + " " : "") + "scale(" + scale + ")";
        break;
      }
      case "offset": {
        const x = resolveNumber(argValue(mod, "x"), 0);
        const y = resolveNumber(argValue(mod, "y"), 0);
        box.css.transform = (box.css.transform ? box.css.transform + " " : "") + "translate(" + x + "px," + y + "px)";
        break;
      }
      case "rotationEffect": {
        const value = firstPositional(mod);
        if (value && value.kind === "call") {
          const degrees = resolveNumber(argValue(value.call, "degrees") ?? firstPositional(value.call), 0);
          box.css.transform = (box.css.transform ? box.css.transform + " " : "") + "rotate(" + degrees + "deg)";
        }
        break;
      }
      case "tint": {
        box.css.color = colorOf(firstPositional(mod), "var(--ink)");
        break;
      }
      case "buttonStyle": {
        const value = firstPositional(mod);
        const style = value && value.kind === "ident" ? value.path.split(".").pop() || "bordered" : "bordered";
        box.classes.push("sw-btn-" + style);
        break;
      }
      case "lineLimit": {
        const limit = resolveNumber(firstPositional(mod), 1);
        box.css.overflow = "hidden";
        box.css.display = "-webkit-box";
        box.css["-webkit-line-clamp"] = String(Math.max(1, Math.round(limit)));
        box.css["-webkit-box-orient"] = "vertical";
        break;
      }
      case "multilineTextAlignment": {
        const value = firstPositional(mod);
        const align = value && value.kind === "ident" ? value.path.split(".").pop() ?? "" : "leading";
        box.css.textAlign = align === "center" ? "center" : align === "trailing" ? "right" : "left";
        break;
      }
      case "fixedSize": {
        box.css.whiteSpace = "nowrap";
        box.css.flexShrink = "0";
        break;
      }
      case "navigationTitle": {
        const title = resolveString(firstPositional(mod), ctx.state, "");
        box.header = '<div class="sw-nav-title">' + escapeHtml(title) + "</div>";
        break;
      }
      case "bold": {
        const currentWeight = Number(box.css.fontWeight ?? "400");
        box.css.fontWeight = String(Number.isFinite(currentWeight) ? Math.max(currentWeight, 700) : 700);
        break;
      }
      case "italic": {
        box.css.fontStyle = "italic";
        break;
      }
      case "underline": {
        box.css.textDecoration = (box.css.textDecoration ? box.css.textDecoration + " " : "") + "underline";
        break;
      }
      case "strikethrough": {
        box.css.textDecoration = (box.css.textDecoration ? box.css.textDecoration + " " : "") + "line-through";
        break;
      }
      case "monospaced": {
        box.css.fontFamily = "ui-monospace, SFMono-Regular, Menlo, monospace";
        break;
      }
      case "zIndex": {
        const z = resolveNumber(firstPositional(mod), 0);
        box.css.zIndex = String(z);
        break;
      }
      case "textCase": {
        const value = firstPositional(mod);
        const style = value && value.kind === "ident" ? value.path.split(".").pop() ?? "" : "";
        if (style === "uppercase") box.css.textTransform = "uppercase";
        else if (style === "lowercase") box.css.textTransform = "lowercase";
        break;
      }
      case "tracking": {
        const tracking = resolveNumber(firstPositional(mod), 0);
        box.css.letterSpacing = tracking + "px";
        break;
      }
      case "hidden": {
        const hiddenArg = firstPositional(mod);
        if (!(hiddenArg && hiddenArg.kind === "bool" && hiddenArg.b === false)) box.css.display = "none";
        break;
      }
      case "ignoresSafeArea":
      case "help":
      case "accessibilityLabel":
      case "accessibilityIdentifier":
      case "aspectRatio":
      case "blur":
      case "toolbar":
      case "navigationBarTitleDisplayMode":
      case "listStyle":
      case "scrollContentBackground":
      case "textFieldStyle":
      case "toggleStyle":
      case "pickerStyle":
      case "labelStyle":
      case "contentShape":
      case "allowsHitTesting":
      case "clipped":
      case "mask":
      case "animation":
      case "transition":
      case "onAppear":
      case "onDisappear":
      case "task":
      case "onTapGesture":
      case "onChange":
      case "onSubmit":
      case "preferredColorScheme":
      case "environment":
      case "environmentObject":
      case "safeAreaInset":
      case "refreshable":
      case "focused":
      case "textInputAutocapitalization":
      case "autocorrectionDisabled":
      case "keyboardType":
      case "scrollDisabled":
      case "badge":
      case "sheet":
      case "alert":
      case "confirmationDialog":
      case "fullScreenCover":
        break;
      case "disabled": {
        box.css.opacity = "0.45";
        box.classes.push("sw-disabled");
        break;
      }
      default:
        ctx.warnings.add("Modifier ." + name + " is not part of the preview subset.");
    }
  }
}

function wrapBox(box: RenderBox): string {
  const style = cssString(box.css);
  const className = ["sw-node", ...box.classes].join(" ");
  const styleAttr = style ? ' style="' + style + '"' : "";
  if (!box.background && !box.overlay && !box.header) {
    return '<div class="' + className + '"' + styleAttr + ">" + box.content + "</div>";
  }
  const parts: string[] = [];
  if (box.header) parts.push(box.header);
  if (box.background) parts.push('<div class="sw-layer sw-layer-bg">' + box.background + "</div>");
  parts.push(box.content);
  if (box.overlay) parts.push('<div class="sw-layer sw-layer-fg">' + box.overlay + "</div>");
  return '<div class="' + className + ' sw-positioned"' + styleAttr + ">" + parts.join("") + "</div>";
}

function renderStack(expr: SwiftExpr, ctx: RenderContext, direction: "row" | "column"): RenderBox {
  const box: RenderBox = { css: {}, classes: ["sw-stack"], background: null, overlay: null, header: null, content: "" };
  const spacing = resolveNumber(argValue(expr, "spacing"), 8);
  const alignment = argValue(expr, "alignment");
  box.css.display = "flex";
  box.css.flexDirection = direction;
  box.css.gap = spacing + "px";
  box.css.alignItems =
    direction === "column"
      ? alignmentToFlex(alignment, "column", "center")
      : alignmentToFlex(alignment, "row", "center");
  box.content = renderViews(expr.children, ctx);
  return box;
}

function renderNode(expr: SwiftExpr, ctx: RenderContext): string {
  const box: RenderBox = { css: {}, classes: [], background: null, overlay: null, header: null, content: "" };
  const name = expr.name;
  let actionIndex = -1;

  if (name === "VStack") {
    Object.assign(box, renderStack(expr, ctx, "column"));
  } else if (name === "HStack") {
    Object.assign(box, renderStack(expr, ctx, "row"));
  } else if (name === "ZStack") {
    const inner = renderStack(expr, ctx, "column");
    box.css.display = "grid";
    box.css.justifyItems = inner.css.alignItems;
    box.css.alignItems = inner.css.alignItems;
    ctx.components.add("ZStack");
    box.content = expr.children
      .map((child) => '<div style="grid-area:1/1;display:flex">' + renderNode(child, ctx) + "</div>")
      .join("");
  } else if (name === "Spacer") {
    const length = resolveNumber(argValue(expr, "minLength"), 8);
    box.css.flex = "1 1 auto";
    box.css.minWidth = length + "px";
    box.css.minHeight = length + "px";
    box.css.alignSelf = "stretch";
  } else if (name === "Divider") {
    box.css.height = "1px";
    box.css.alignSelf = "stretch";
    box.css.background = "var(--hairline)";
    box.css.margin = "4px 0";
  } else if (name === "Group") {
    box.css.display = "flex";
    box.css.flexDirection = "column";
    box.css.gap = "8px";
    box.content = renderViews(expr.children, ctx);
  } else if (name === "ScrollView") {
    box.css.display = "flex";
    box.css.flexDirection = "column";
    box.css.gap = "10px";
    box.css.overflow = "auto";
    box.css.maxHeight = "420px";
    box.content = renderViews(expr.children, ctx);
  } else if (name === "List") {
    ctx.components.add("List");
    box.classes.push("sw-list");
    box.content = expr.children
      .map((child) => '<div class="sw-list-row">' + renderNode(child, ctx) + "</div>")
      .join("");
  } else if (name === "Section") {
    ctx.components.add("Section");
    const headerText = resolveString(firstPositional(expr), ctx.state, "");
    box.classes.push("sw-section");
    box.content =
      (headerText ? '<div class="sw-section-head">' + escapeHtml(headerText) + "</div>" : "") +
      '<div class="sw-list">' +
      expr.children.map((child) => '<div class="sw-list-row">' + renderNode(child, ctx) + "</div>").join("") +
      "</div>";
  } else if (name === "NavigationStack") {
    ctx.components.add("NavigationStack");
    box.classes.push("sw-nav");
    box.content = renderViews(expr.children, ctx);
  } else if (name === "Text") {
    ctx.components.add("Text");
    box.css.fontSize = "17px";
    box.css.lineHeight = "1.4";
    box.css.whiteSpace = "pre-wrap";
    box.content = escapeHtml(resolveString(firstPositional(expr), ctx.state, ""));
  } else if (name === "Button") {
    ctx.components.add("Button");
    const label = resolveString(firstPositional(expr), ctx.state, "Button");
    if (isInteraction(expr)) {
      actionIndex = ctx.actions.length;
      ctx.actions.push(expr.actions ?? []);
    }
    box.classes.push("sw-button");
    box.css.display = "inline-flex";
    box.css.alignItems = "center";
    box.css.justifyContent = "center";
    box.css.gap = "8px";
    box.css.padding = "12px 18px";
    box.css.borderRadius = "999px";
    box.css.background = "rgba(255,255,255,0.1)";
    box.css.border = "1px solid rgba(255,255,255,0.18)";
    box.css.color = "var(--ink)";
    box.css.fontSize = "15px";
    box.css.fontWeight = "600";
    box.content = escapeHtml(label) + (expr.children.length ? renderViews(expr.children, ctx) : "");
  } else if (name === "Toggle") {
    ctx.components.add("Toggle");
    const label = resolveString(firstPositional(expr), ctx.state, "");
    const binding = argValue(expr, "isOn");
    const target = binding && binding.kind === "ident" ? binding.path.replace(/^\$/, "") : "";
    const on = target ? ctx.state[target] === true : false;
    if (target) {
      actionIndex = ctx.actions.length;
      ctx.actions.push([{ target, op: "toggle" }]);
    }
    box.classes.push("sw-toggle");
    box.css.display = "flex";
    box.css.alignItems = "center";
    box.css.justifyContent = "space-between";
    box.css.gap = "12px";
    box.css.width = "100%";
    box.content = "<span>" + escapeHtml(label) + '</span><span class="sw-switch' + (on ? " is-on" : "") + '"></span>';
  } else if (name === "TextField") {
    ctx.components.add("TextField");
    const placeholder = resolveString(firstPositional(expr), ctx.state, "");
    const binding = argValue(expr, "text");
    const target = binding && binding.kind === "ident" ? binding.path.replace(/^\$/, "") : "";
    const value = target && ctx.state[target] !== undefined ? String(ctx.state[target]) : "";
    if (target) {
      actionIndex = ctx.actions.length;
      ctx.actions.push([{ target, op: "set", value }]);
    }
    box.classes.push("sw-textfield-wrap");
    box.content =
      '<input class="sw-textfield" type="text" placeholder="' + escapeHtml(placeholder) + '" value="' + escapeHtml(value) + '"' + (target ? "" : " readonly") + " />";
  } else if (name === "Image") {
    ctx.components.add("Image");
    const symbolValue = argValue(expr, "systemName") ?? firstPositional(expr);
    const symbol = symbolValue && symbolValue.kind === "string" ? symbolValue.text : "";
    const glyph = SYMBOL_GLYPHS[symbol] ?? "\u25fb";
    box.classes.push("sw-image");
    box.css.fontSize = "22px";
    box.css.lineHeight = "1";
    box.content = '<span title="' + escapeHtml(symbol) + '" aria-label="' + escapeHtml(symbol) + '">' + glyph + "</span>";
  } else if (name === "ProgressView") {
    ctx.components.add("ProgressView");
    const progress = firstPositional(expr);
    if (progress && progress.kind === "number") {
      const pct = Math.max(0, Math.min(1, progress.n));
      box.classes.push("sw-progress");
      box.content = '<div class="sw-progress-fill" style="width:' + Math.round(pct * 100) + '%"></div>';
    } else {
      box.classes.push("sw-spinner");
    }
  } else if (name === "RoundedRectangle" || name === "Rectangle" || name === "Circle" || name === "Capsule") {
    ctx.components.add(name);
    box.classes.push("sw-shape");
    box.css.background = "rgba(255,255,255,0.08)";
    box.css.border = "1px solid var(--hairline)";
    box.css.minHeight = "48px";
    if (name === "Circle") {
      box.css.borderRadius = "50%";
      box.css.aspectRatio = "1 / 1";
    } else if (name === "Capsule") {
      box.css.borderRadius = "999px";
    } else if (name === "RoundedRectangle") {
      box.css.borderRadius = resolveNumber(argValue(expr, "cornerRadius"), 16) + "px";
    } else {
      box.css.borderRadius = "4px";
    }
    box.content = renderViews(expr.children, ctx);
  } else if (name === "Color" || name.startsWith("Color.")) {
    ctx.components.add("Color");
    let colorPath = name;
    if (name === "Color" && expr.modifiers.length && !expr.modifiers[0].args.length && !expr.modifiers[0].children.length) {
      // `Color.red` tokenizes as a Color view with a `.red` modifier.
      colorPath = "Color." + expr.modifiers[0].name;
      expr = { ...expr, modifiers: expr.modifiers.slice(1) };
    }
    box.classes.push("sw-shape");
    box.css.background = colorOf({ kind: "ident", path: colorPath }, "rgba(255,255,255,0.1)");
    box.css.minHeight = "44px";
    box.css.borderRadius = "12px";
    box.css.alignSelf = "stretch";
  } else if (name === "EmptyView") {
    ctx.components.add("EmptyView");
  } else if (name === "LazyVStack" || name === "LazyHStack") {
    ctx.components.add(name);
    Object.assign(box, renderStack(expr, ctx, name === "LazyHStack" ? "row" : "column"));
  } else if (name === "LazyVGrid") {
    ctx.components.add("LazyVGrid");
    const columnsValue = argValue(expr, "columns");
    const count = columnsValue && columnsValue.kind === "array" && columnsValue.items.length ? columnsValue.items.length : 2;
    box.css.display = "grid";
    box.css.gridTemplateColumns = "repeat(" + Math.max(1, Math.min(6, count)) + ", minmax(0, 1fr))";
    box.css.gap = "10px";
    box.content = expr.children.map((child) => renderNode(child, ctx)).join("");
  } else if (name === "Link") {
    ctx.components.add("Link");
    const label = resolveString(firstPositional(expr), ctx.state, "Link");
    box.classes.push("sw-link");
    box.content = escapeHtml(label) + '<span class="sw-link-chevron">\u2197</span>';
  } else if (name === "Picker") {
    ctx.components.add("Picker");
    const label = resolveString(firstPositional(expr), ctx.state, "");
    box.classes.push("sw-picker");
    box.css.display = "flex";
    box.css.alignItems = "center";
    box.css.justifyContent = "space-between";
    box.css.gap = "12px";
    box.content = "<span>" + escapeHtml(label) + '</span><span class="sw-picker-value">\u2039 \u203a</span>';
  } else if (name === "Slider") {
    ctx.components.add("Slider");
    const binding = argValue(expr, "value");
    const target = binding && binding.kind === "ident" ? binding.path.replace(/^\$/, "") : "";
    const current = target && typeof ctx.state[target] === "number" ? (ctx.state[target] as number) : 0;
    const range = argValue(expr, "in") ?? firstPositional(expr);
    const low = range && range.kind === "range" ? range.from : 0;
    const high = range && range.kind === "range" ? range.to : 1;
    if (target) {
      actionIndex = ctx.actions.length;
      ctx.actions.push([{ target, op: "set", value: current }]);
    }
    box.classes.push("sw-slider");
    box.content = '<input type="range" min="' + low + '" max="' + high + '" step="' + (high - low > 10 ? 1 : 0.05) + '" value="' + current + '"' + (target ? "" : " disabled") + ' />';
  } else if (name === "Stepper") {
    ctx.components.add("Stepper");
    const label = resolveString(firstPositional(expr), ctx.state, "");
    const binding = argValue(expr, "value");
    const target = binding && binding.kind === "ident" ? binding.path.replace(/^\$/, "") : "";
    box.classes.push("sw-stepper");
    box.css.display = "flex";
    box.css.alignItems = "center";
    box.css.justifyContent = "space-between";
    box.css.gap = "12px";
    if (target) {
      actionIndex = ctx.actions.length;
      ctx.actions.push([{ target, op: "+=", value: 1 }]);
    }
    box.content = "<span>" + escapeHtml(label) + '</span><span class="sw-stepper-buttons">\u2212 / +</span>';
  } else if (name === "ForEach") {
    const range = firstPositional(expr);
    if (range && range.kind === "range") {
      const end = range.inclusive ? range.to + 1 : range.to;
      const count = Math.max(0, Math.min(40, end - range.from));
      const parts: string[] = [];
      for (let i = 0; i < count; i += 1) {
        ctx.state["index"] = i;
        parts.push(renderViews(expr.children, ctx));
      }
      delete ctx.state["index"];
      box.css.display = "flex";
      box.css.flexDirection = "column";
      box.css.gap = "8px";
      box.content = parts.join("");
    } else {
      ctx.warnings.add("ForEach is supported for ranges only (0..<n).");
    }
  } else if (name === "Form") {
    box.classes.push("sw-form");
    box.content = renderViews(expr.children, ctx);
  } else if (name === "Label") {
    const title = resolveString(firstPositional(expr), ctx.state, "");
    box.css.display = "inline-flex";
    box.css.alignItems = "center";
    box.css.gap = "8px";
    box.content = escapeHtml(title) + renderViews(expr.children, ctx);
  } else if (name === "NavigationLink") {
    const title = resolveString(firstPositional(expr), ctx.state, "Link");
    box.classes.push("sw-link");
    box.content = escapeHtml(title) + '<span class="sw-link-chevron">\u203a</span>';
  } else {
    ctx.warnings.add("View " + name + " is not part of the SwiftUI preview subset.");
    box.classes.push("sw-placeholder");
    box.content = escapeHtml(name);
  }

  if (expr.modifiers.length) applyModifiers(box, expr.modifiers, ctx);
  const html = wrapBox(box);
  if (actionIndex >= 0) {
    return html.replace('class="sw-node', 'data-va="' + actionIndex + '" class="sw-node');
  }
  return html;
}

function renderViews(views: SwiftExpr[], ctx: RenderContext): string {
  return views.map((view) => renderNode(view, ctx)).join("");
}

const PREVIEW_CSS = `
:root { color-scheme: dark; --ink: #f5f5f7; --muted: rgba(245,245,247,0.62); --hairline: rgba(255,255,255,0.14); }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #05070a; color: var(--ink); }
body { min-height: 100vh; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", ui-sans-serif, system-ui, "Segoe UI", sans-serif; -webkit-font-smoothing: antialiased; }
.sw-canvas { min-height: 100vh; padding: 26px 20px 40px; display: flex; align-items: flex-start; justify-content: center; background: radial-gradient(120% 90% at 50% 0%, #16202c 0%, #05070a 62%); }
.sw-screen { width: 100%; max-width: 430px; border-radius: 34px; padding: 22px; background: linear-gradient(160deg, rgba(255,255,255,0.16), rgba(255,255,255,0.05) 46%, rgba(255,255,255,0.02)); border: 1px solid rgba(255,255,255,0.18); box-shadow: 0 30px 80px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.28); backdrop-filter: blur(26px) saturate(160%); display: flex; flex-direction: column; gap: 14px; }
.sw-node { min-width: 0; }
.sw-positioned { position: relative; }
.sw-layer { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; overflow: hidden; border-radius: inherit; }
.sw-layer-bg { z-index: 0; }
.sw-layer-fg { z-index: 2; pointer-events: none; }
.sw-list { display: flex; flex-direction: column; border-radius: 18px; overflow: hidden; background: rgba(255,255,255,0.05); border: 1px solid var(--hairline); }
.sw-list-row { padding: 13px 15px; border-bottom: 1px solid rgba(255,255,255,0.08); }
.sw-list-row:last-child { border-bottom: 0; }
.sw-section { display: flex; flex-direction: column; gap: 8px; }
.sw-section-head { font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); padding-left: 4px; }
.sw-nav .sw-nav-title { font-size: 26px; font-weight: 700; letter-spacing: -0.01em; margin-bottom: 6px; }
.sw-text { color: var(--ink); }
.sw-button { transition: transform .12s ease, background .12s ease; cursor: pointer; }
.sw-button:hover { background: rgba(255,255,255,0.16); }
.sw-button:active { transform: scale(0.97); }
.sw-btn-borderedProminent { background: #ffffff !important; color: #05070a !important; border-color: #ffffff !important; }
.sw-btn-plain { background: transparent !important; border-color: transparent !important; padding-left: 4px !important; padding-right: 4px !important; }
.sw-toggle { cursor: pointer; user-select: none; }
.sw-toggle .sw-switch { width: 46px; height: 28px; border-radius: 999px; background: rgba(255,255,255,0.16); position: relative; flex: none; display: inline-block; border: 1px solid rgba(255,255,255,0.2); }
.sw-toggle .sw-switch::after { content: ""; position: absolute; top: 2px; left: 2px; width: 22px; height: 22px; border-radius: 50%; background: #ffffff; transition: transform .16s ease; }
.sw-toggle .sw-switch.is-on { background: rgba(255,255,255,0.55); }
.sw-toggle .sw-switch.is-on::after { transform: translateX(18px); }
.sw-interactive { cursor: pointer; user-select: none; }
.sw-textfield { width: 100%; height: 42px; padding: 0 14px; border-radius: 14px; border: 1px solid var(--hairline); background: rgba(255,255,255,0.07); color: var(--ink); font: inherit; font-size: 15px; outline: none; }
.sw-textfield::placeholder { color: var(--muted); }
.sw-spinner { width: 22px; height: 22px; border-radius: 50%; border: 2px solid rgba(255,255,255,0.2); border-top-color: #ffffff; animation: sw-spin 0.8s linear infinite; }
@keyframes sw-spin { to { transform: rotate(360deg); } }
.sw-progress { height: 6px; width: 100%; border-radius: 999px; background: rgba(255,255,255,0.12); overflow: hidden; }
.sw-progress-fill { height: 100%; background: #ffffff; border-radius: inherit; }
.sw-placeholder { border: 1px dashed rgba(255,255,255,0.3); border-radius: 12px; padding: 10px 12px; font: 12px ui-monospace, Menlo, monospace; color: var(--muted); }
.sw-link { display: inline-flex; align-items: center; gap: 6px; color: var(--ink); cursor: pointer; }
.sw-link-chevron { color: var(--muted); }
.sw-material { background: rgba(255,255,255,0.09); backdrop-filter: blur(22px) saturate(160%); border: 1px solid var(--hairline); }
.sw-form { display: flex; flex-direction: column; gap: 12px; }
.sw-picker, .sw-stepper { padding: 10px 14px; border-radius: 14px; border: 1px solid var(--hairline); background: rgba(255,255,255,0.05); font-size: 15px; width: 100%; }
.sw-picker-value, .sw-stepper-buttons { color: var(--muted); letter-spacing: 0.08em; }
.sw-slider { width: 100%; }
.sw-slider input[type="range"] { width: 100%; accent-color: #ffffff; }
`;

const PREVIEW_SCRIPT = `<script>
(function () {
  var send = function (level, args) {
    try {
      parent.postMessage({ source: "velnor-ide-console", level: level, text: Array.prototype.map.call(args, function (v) { if (typeof v === "string") return v; try { return JSON.stringify(v); } catch (e) { return String(v); } }).join(" ") }, "*");
    } catch (e) {}
  };
  document.addEventListener("click", function (event) {
    var target = event.target && event.target.closest ? event.target.closest("[data-va]") : null;
    if (!target) return;
    if (target.tagName === "INPUT" && (target.type === "text" || target.type === "range")) return;
    try { parent.postMessage({ source: "velnor-swift-action", index: Number(target.getAttribute("data-va")) }, "*"); } catch (e) {}
  });
  document.addEventListener("input", function (event) {
    var target = event.target && event.target.closest ? event.target.closest("[data-va]") : null;
    if (!target) return;
    var value = target.type === "range" ? Number(target.value) : String(target.value);
    try { parent.postMessage({ source: "velnor-swift-action", index: Number(target.getAttribute("data-va")), value: value }, "*"); } catch (e) {}
  });
  ["log", "info", "warn", "error", "debug"].forEach(function (level) {
    var original = console[level] ? console[level].bind(console) : function () {};
    console[level] = function () { send(level, arguments); original.apply(console, arguments); };
  });
  window.addEventListener("error", function (event) { send("error", [event.message + (event.lineno ? " (line " + event.lineno + ")" : "")]); });
})();
</script>`;

export type SwiftRenderResult = {
  html: string;
  bodyHtml: string;
  state: SwiftState;
  warnings: string[];
  components: string[];
  actions: SwiftAction[][];
};

/** Render a SwiftUI source file into a self-contained HTML preview document. */
export function renderSwiftUI(source: string, stateOverride?: SwiftState): SwiftRenderResult {
  const parsed = parseSwiftUI(source);
  const ctx: RenderContext = {
    state: { ...parsed.state, ...(stateOverride ?? {}) },
    warnings: new Set(parsed.warnings),
    components: new Set(),
    actions: [],
  };
  const bodyHtml = renderViews(parsed.body, ctx);
  const warnings = [...ctx.warnings];
  if (!parsed.body.length) warnings.push("No `var body: some View { ... }` was found.");
  const content =
    '<div class="sw-canvas"><div class="sw-screen">' +
    (bodyHtml || '<div class="sw-placeholder">Nothing to preview</div>') +
    "</div></div>";
  const html =
    '<!doctype html><html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><style>' +
    PREVIEW_CSS +
    "</style></head><body>" +
    content +
    PREVIEW_SCRIPT +
    "</body></html>";
  return {
    html,
    bodyHtml,
    state: ctx.state,
    warnings,
    components: [...ctx.components],
    actions: ctx.actions,
  };
}
