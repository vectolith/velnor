export type ShortcutItem = { keys: string[]; label: string };
export type ShortcutGroup = { title: string; items: ShortcutItem[] };

/** Keyboard map shown in the shortcuts panel. "Mod" is \u2318 on Apple platforms and Ctrl elsewhere. */
export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: "Navigation",
    items: [
      { keys: ["Mod", "K"], label: "Command palette" },
      { keys: ["Mod", "P"], label: "Quick open files" },
      { keys: ["Mod", "Shift", "P"], label: "Command palette (commands only)" },
      { keys: ["@", "or", ":"], label: "In the palette: symbols (@) or go to line (:)" },
      { keys: ["Mod", "Shift", "F"], label: "Search across files" },
    ],
  },
  {
    title: "Workspace",
    items: [
      { keys: ["Mod", "S"], label: "Save workspace" },
      { keys: ["Mod", "Enter"], label: "Refresh the preview" },
      { keys: ["Mod", "B"], label: "Toggle sidebar" },
      { keys: ["Mod", "Shift", "A"], label: "Toggle assistant" },
      { keys: ["Mod", "Shift", "V"], label: "Toggle preview pane" },
      { keys: ["Mod", "Shift", "M"], label: "Toggle focus mode" },
      { keys: ["Alt", "W"], label: "Close the active tab" },
      { keys: ["Alt", "R"], label: "Rename the active file" },
    ],
  },
  {
    title: "Editor",
    items: [
      { keys: ["Mod", "F"], label: "Find and replace in the editor" },
      { keys: ["Mod", "D"], label: "Select the next occurrence (multi-cursor)" },
      { keys: ["Alt", "Click"], label: "Add a cursor" },
      { keys: ["F2"], label: "Rename symbol (language service)" },
      { keys: ["Shift", "Alt", "F"], label: "Format document" },
      { keys: ["Esc"], label: "Leave focus mode or close a dialog" },
    ],
  },
];

/** Format a chord for the current platform. */
export function chordLabel(keys: string[], isApple: boolean): string {
  return keys
    .filter((key) => key !== "or")
    .map((key) => {
      if (key === "Mod") return isApple ? "\u2318" : "Ctrl";
      if (key === "Alt") return isApple ? "\u2325" : "Alt";
      if (key === "Shift") return isApple ? "\u21e7" : "Shift";
      if (key === "Enter") return "\u21b5";
      return key;
    })
    .join(isApple ? "" : "+");
}

/** Human-readable chord for menus and tooltips. */
export function shortcutHint(mod: string, key: string, isApple: boolean): string {
  return chordLabel(mod ? mod.split("+").concat(key) : [key], isApple);
}
