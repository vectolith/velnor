"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink, RotateCw } from "lucide-react";
import { buildPreviewDocument, WorkspaceError, type IdeFile } from "@/lib/ide/workspace";
import { parsePreviewConsoleMessage } from "@/lib/ide/previewConsole";

export type ConsoleLine = { level: string; text: string };

type PreviewPaneProps = {
  files: IdeFile[];
  reloadKey: number;
  onConsole: (line: ConsoleLine) => void;
};

const WIDTHS: Array<{ id: string; label: string; width: number | null }> = [
  { id: "full", label: "Full", width: null },
  { id: "tablet", label: "Tablet", width: 768 },
  { id: "phone", label: "Phone", width: 390 },
];

export default function PreviewPane({ files, reloadKey, onConsole }: PreviewPaneProps) {
  const [nonce, setNonce] = useState(0);
  const [widthId, setWidthId] = useState("full");
  const onConsoleRef = useRef(onConsole);
  const frameRef = useRef<HTMLIFrameElement>(null);
  onConsoleRef.current = onConsole;

  const document = useMemo(() => {
    try {
      return { html: buildPreviewDocument(files), error: null as string | null };
    } catch (error) {
      const message = error instanceof WorkspaceError ? error.message : "The preview could not be built.";
      return { html: "", error: message };
    }
  }, [files]);

  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      const line = parsePreviewConsoleMessage(event.data, event.source === frameRef.current?.contentWindow);
      if (!line) return;
      onConsoleRef.current(line);
    }
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  function openInNewTab() {
    if (!document.html) return;
    const blob = new Blob([document.html], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    window.open(url, "_blank", "noopener");
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  const width = WIDTHS.find((item) => item.id === widthId)?.width ?? null;

  return (
    <div className="ide-preview">
      <div className="ide-canvas-toolbar">
        <div className="ide-device-group">
          {WIDTHS.map((item) => (
            <button key={item.id} type="button" className="ide-device-button" data-active={widthId === item.id ? "true" : "false"} onClick={() => setWidthId(item.id)}>
              {item.label}
            </button>
          ))}
        </div>
        <div className="ide-canvas-actions">
          <button type="button" className="ide-text-button" onClick={() => setNonce((value) => value + 1)} title="Reload preview">
            <RotateCw size={13} />
          </button>
          <button type="button" className="ide-text-button" onClick={openInNewTab} title="Open preview in new tab">
            <ExternalLink size={13} />
          </button>
        </div>
      </div>
      {document.error ? (
        <div className="ide-empty">{document.error}</div>
      ) : (
        <div className="ide-preview-stage">
          <iframe
            key={String(reloadKey) + ":" + String(nonce) + ":" + widthId}
            className="ide-preview-frame"
            title="Workspace preview"
            ref={frameRef}
            sandbox="allow-scripts"
            srcDoc={document.html}
            style={width ? { width, maxWidth: "100%" } : undefined}
          />
        </div>
      )}
    </div>
  );
}
