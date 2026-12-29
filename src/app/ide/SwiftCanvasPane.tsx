"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink, RotateCw } from "lucide-react";
import { DEVICE_PRESETS, devicePreset } from "@/lib/ide/layout";
import { parsePreviewConsoleMessage } from "@/lib/ide/previewConsole";
import { applySwiftActions, renderSwiftUI, type SwiftRenderResult, type SwiftState } from "@/lib/ide/swiftUI";
import type { ConsoleLine } from "./PreviewPane";

type SwiftCanvasPaneProps = {
  path: string | null;
  source: string;
  onConsole: (line: ConsoleLine) => void;
};

type RenderOutcome = { result: SwiftRenderResult | null; error: string | null };

export default function SwiftCanvasPane({ path, source, onConsole }: SwiftCanvasPaneProps) {
  const [deviceId, setDeviceId] = useState("iphone16");
  const [stateOverride, setStateOverride] = useState<SwiftState>({});
  const [debounced, setDebounced] = useState(source);
  const [nonce, setNonce] = useState(0);
  const [focusIndex, setFocusIndex] = useState<number | null>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const onConsoleRef = useRef(onConsole);
  const renderRef = useRef<RenderOutcome>({ result: null, error: null });
  onConsoleRef.current = onConsole;

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(source), 280);
    return () => window.clearTimeout(timer);
  }, [source]);

  useEffect(() => {
    setStateOverride({});
    setFocusIndex(null);
  }, [path]);

  const outcome = useMemo<RenderOutcome>(() => {
    try {
      return { result: renderSwiftUI(debounced, stateOverride), error: null };
    } catch (error) {
      return { result: null, error: error instanceof Error ? error.message : "The preview engine could not render this file." };
    }
  }, [debounced, stateOverride]);
  renderRef.current = outcome;

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.source !== frameRef.current?.contentWindow) return;
      const data: unknown = event.data;
      const line = parsePreviewConsoleMessage(data, true);
      if (line) {
        onConsoleRef.current(line);
        return;
      }
      if (!data || typeof data !== "object") return;
      const payload = data as { source?: unknown; index?: unknown; value?: unknown };
      if (payload.source !== "velnor-swift-action") return;
      const index = Number(payload.index);
      const result = renderRef.current.result;
      if (!result || !Number.isInteger(index) || index < 0 || index >= result.actions.length) return;
      const actions = payload.value !== undefined
        ? result.actions[index].map((action) => {
            if (action.op !== "set") return action;
            const currentValue = result.state[action.target];
            return { ...action, value: typeof currentValue === "number" ? Number(payload.value) : String(payload.value) };
          })
        : result.actions[index];
      if (payload.value !== undefined) setFocusIndex(index);
      setStateOverride((current) => applySwiftActions(actions, { ...result.state, ...current }));
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const isSwift = Boolean(path && path.toLowerCase().endsWith(".swift"));
  const preset = devicePreset(deviceId);
  const result = outcome.result;
  const missingBody = result ? !result.bodyHtml || result.warnings.some((warning) => warning.startsWith("No `var body")) : true;

  const frameHtml = useMemo(() => {
    if (!result) return "";
    if (focusIndex === null) return result.html;
    const marker = 'data-va="' + focusIndex + '"';
    return result.html.includes(marker) ? result.html.replace(marker, marker + " autofocus") : result.html;
  }, [focusIndex, result]);

  function openInNewTab() {
    if (!result) return;
    const blob = new Blob([result.html], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    window.open(url, "_blank", "noopener");
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  if (!isSwift) {
    return (
      <div className="ide-canvas">
        <div className="ide-empty">Open a .swift file to see its SwiftUI canvas. The canvas renders the view tree in the browser as you type.</div>
      </div>
    );
  }

  return (
    <div className="ide-canvas">
      <div className="ide-canvas-toolbar">
        <div className="ide-device-group">
          {DEVICE_PRESETS.map((item) => (
            <button key={item.id} type="button" className="ide-device-button" data-active={deviceId === item.id ? "true" : "false"} onClick={() => setDeviceId(item.id)}>
              {item.label}
            </button>
          ))}
        </div>
        <div className="ide-canvas-actions">
          <button type="button" className="ide-text-button" onClick={() => setNonce((value) => value + 1)} title="Reload canvas">
            <RotateCw size={13} />
          </button>
          <button type="button" className="ide-text-button" onClick={openInNewTab} title="Open in new tab">
            <ExternalLink size={13} />
          </button>
        </div>
      </div>

      {outcome.error ? <div className="ide-empty">{outcome.error}</div> : null}

      {!outcome.error && result && missingBody ? (
        <div className="ide-canvas-message">
          <strong>This file is not parseable as a SwiftUI view yet.</strong>
          <p>Add a var body: some View block with views from the preview subset, then the canvas will render it here.</p>
          {result.warnings.length ? (
            <ul>
              {result.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {!outcome.error && result && !missingBody ? (
        <div className="ide-canvas-stage">
          <iframe
            key={deviceId + ":" + String(nonce)}
            ref={frameRef}
            className="ide-canvas-frame"
            title="SwiftUI canvas"
            sandbox="allow-scripts"
            srcDoc={frameHtml}
            style={preset.width ? { width: preset.width, height: Math.min(preset.height, 760) } : undefined}
          />
        </div>
      ) : null}

      {result && result.warnings.length > 0 && !missingBody ? (
        <div className="ide-canvas-warnings">
          {result.warnings.slice(0, 4).map((warning) => (
            <span key={warning}>{warning}</span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
