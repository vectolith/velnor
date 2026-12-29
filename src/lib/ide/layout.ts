/** Pure UI state helpers for the Velnor shell: pane sizes, tabs and device frames. */

export type PaneKey = "sidebar" | "preview" | "assistant";

export type PaneSizes = Record<PaneKey, number>;

export const PANE_LIMITS: Record<PaneKey, { min: number; max: number }> = {
  sidebar: { min: 180, max: 460 },
  preview: { min: 260, max: 1000 },
  assistant: { min: 260, max: 560 },
};

export const DEFAULT_PANE_SIZES: PaneSizes = { sidebar: 270, preview: 470, assistant: 340 };

export function clampPaneSize(pane: PaneKey, value: number): number {
  const limits = PANE_LIMITS[pane];
  if (!Number.isFinite(value)) return DEFAULT_PANE_SIZES[pane];
  return Math.min(limits.max, Math.max(limits.min, Math.round(value)));
}

export function resizePaneSizes(current: PaneSizes, pane: PaneKey, delta: number): PaneSizes {
  return { ...current, [pane]: clampPaneSize(pane, current[pane] + delta) };
}

export function clampPaneSizes(value: Partial<PaneSizes> | null | undefined): PaneSizes {
  if (!value || typeof value !== "object") return { ...DEFAULT_PANE_SIZES };
  return {
    sidebar: clampPaneSize("sidebar", typeof value.sidebar === "number" ? value.sidebar : DEFAULT_PANE_SIZES.sidebar),
    preview: clampPaneSize("preview", typeof value.preview === "number" ? value.preview : DEFAULT_PANE_SIZES.preview),
    assistant: clampPaneSize("assistant", typeof value.assistant === "number" ? value.assistant : DEFAULT_PANE_SIZES.assistant),
  };
}

export function parsePaneSizes(raw: string | null): PaneSizes {
  if (!raw) return { ...DEFAULT_PANE_SIZES };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { ...DEFAULT_PANE_SIZES };
    return clampPaneSizes(parsed as Partial<PaneSizes>);
  } catch {
    return { ...DEFAULT_PANE_SIZES };
  }
}

export function serializePaneSizes(sizes: PaneSizes): string {
  return JSON.stringify(clampPaneSizes(sizes));
}

export type OpenTabs = { ids: string[]; activeId: string | null };

export const EMPTY_TABS: OpenTabs = { ids: [], activeId: null };

export function openTab(tabs: OpenTabs, id: string): OpenTabs {
  const ids = tabs.ids.includes(id) ? tabs.ids : [...tabs.ids, id];
  return { ids, activeId: id };
}
export function closeTab(tabs: OpenTabs, id: string): OpenTabs {
  const index = tabs.ids.indexOf(id);
  if (index === -1) return tabs;
  const ids = tabs.ids.filter((item) => item !== id);
  if (tabs.activeId !== id) return { ids, activeId: tabs.activeId };
  const next = ids[index] ?? ids[index - 1] ?? null;
  return { ids, activeId: next };
}
export function reconcileTabs(tabs: OpenTabs, existingIds: string[], fallbackId?: string | null): OpenTabs {
  const existing = new Set(existingIds);
  const ids = tabs.ids.filter((id) => existing.has(id));
  let activeId = tabs.activeId && existing.has(tabs.activeId) ? tabs.activeId : null;
  if (!activeId) activeId = fallbackId && existing.has(fallbackId) ? fallbackId : ids[0] ?? null;
  return { ids, activeId };
}

export type DevicePreset = {
  id: string;
  label: string;
  width: number;
  height: number;
};

export const DEVICE_PRESETS: DevicePreset[] = [
  { id: "iphone16", label: "iPhone 16", width: 393, height: 852 },
  { id: "iphone16promax", label: "iPhone 16 Pro Max", width: 440, height: 956 },
  { id: "ipad", label: "iPad", width: 820, height: 1180 },
  { id: "responsive", label: "Responsive", width: 0, height: 0 },
];

export function devicePreset(id: string): DevicePreset {
  return DEVICE_PRESETS.find((preset) => preset.id === id) ?? DEVICE_PRESETS[0];
}
