"use client";

import { useEffect, useMemo, useState } from "react";
import { Hammer } from "lucide-react";
import {
  SIMULATOR_DESTINATIONS,
  buildCommand,
  bundleForRunner,
  destinationFor,
  parseBuildLog,
  type BuildAction,
} from "@/lib/ide/buildService";
import { detectXcodeProject } from "@/lib/ide/xcodeProject";
import type { IdeFile } from "@/lib/ide/workspace";

type RunnerConfig = { configured: boolean; repo: string | null; message: string };
type BuildOutcome = { state: string; message: string; command?: string };

type RunnerPanelProps = {
  files: IdeFile[];
};

export default function RunnerPanel({ files }: RunnerPanelProps) {
  const [config, setConfig] = useState<RunnerConfig | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [action, setAction] = useState<BuildAction>("build");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<BuildOutcome | null>(null);
  const [pastedLog, setPastedLog] = useState("");

  const info = useMemo(() => detectXcodeProject(files), [files]);
  const isPackage = info.kind === "spm";
  const projectPath = isPackage ? info.packages[0] ?? "Package.swift" : info.projects[0] ?? "";
  const scheme = info.schemes[0] ?? info.name;
  const kind: "ios" | "macos" | "package" = isPackage ? "package" : projectPath.toLowerCase().includes("macos") ? "macos" : "ios";
  const [destination, setDestination] = useState("platform=iOS Simulator,name=iPhone 16");

  useEffect(() => {
    let active = true;
    fetch("/api/ide/build")
      .then((response) => response.json())
      .then((payload: RunnerConfig) => {
        if (active) setConfig(payload);
      })
      .catch(() => {
        if (active) setConfigError("Could not read the hosted build runner status.");
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setDestination(destinationFor(kind, action));
  }, [action, kind]);

  const request = { repo: config?.repo ?? "", branch: "velnor-build", projectPath, scheme, action, destination };
  const commandPreview = projectPath ? buildCommand(request) : "";
  const parsedLog = useMemo(() => (pastedLog.trim() ? parseBuildLog(pastedLog) : null), [pastedLog]);
  const canStart = Boolean(config?.configured && projectPath && !busy);

  async function startBuild() {
    if (!canStart) return;
    setBusy(true);
    setOutcome(null);
    try {
      const bundled = bundleForRunner(files.map((file) => ({ path: file.path, content: file.content })));
      const response = await fetch("/api/ide/build", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectPath, scheme, action, destination, files: bundled.files }),
      });
      const payload = (await response.json().catch(() => null)) as (BuildOutcome & { error?: string }) | null;
      if (!response.ok) setOutcome({ state: "error", message: payload?.error ?? "The build request failed (" + response.status + ")." });
      else if (payload) setOutcome(payload);
    } catch {
      setOutcome({ state: "error", message: "Could not reach the build service." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ide-runner">
      {configError ? <p className="ide-runner-note ide-runner-error">{configError}</p> : null}
      {!config && !configError ? <p className="ide-runner-note">Checking for a hosted macOS runner…</p> : null}

      {config && !config.configured ? (
        <div className="ide-runner-unavailable">
          <strong>Hosted macOS builds aren’t available on this deployment.</strong>
          <p>{config.message}</p>
          <p>You can keep editing Swift and preview views in the SwiftUI canvas without a Mac.</p>
        </div>
      ) : null}

      {config?.configured ? (
        <>
          {info.kind === "web" || info.kind === "empty" || !projectPath ? (
            <p className="ide-runner-note">No Xcode or SwiftPM project in this workspace yet. Add one from the Xcode navigator templates to enable the hosted runner.</p>
          ) : (
            <div className="ide-runner-form">
              <span className="ide-runner-project">{info.name} · {projectPath}</span>
              <label>
                Action
                <select className="ide-input" value={action} onChange={(event) => setAction(event.target.value as BuildAction)}>
                  <option value="build">build</option>
                  <option value="test">test</option>
                  <option value="archive">archive</option>
                </select>
              </label>
              {kind !== "package" ? (
                <label>
                  Destination
                  <select className="ide-input" value={destination} onChange={(event) => setDestination(event.target.value)}>
                    {[destination, ...SIMULATOR_DESTINATIONS.filter((item) => item !== destination)].map((item) => (
                      <option key={item} value={item}>{item}</option>
                    ))}
                  </select>
                </label>
              ) : null}
              <button type="button" className="ide-button" data-primary="true" disabled={!canStart} onClick={() => void startBuild()}>
                <Hammer size={13} /> {busy ? "Starting…" : "Start build"}
              </button>
            </div>
          )}
          {commandPreview ? <code className="ide-runner-command">{commandPreview}</code> : null}
        </>
      ) : null}

      {outcome ? (
        <div className="ide-runner-outcome" data-state={outcome.state}>
          <strong>{outcome.state === "dispatched" ? "Dispatched" : outcome.state === "actions_unavailable" ? "Actions unavailable" : outcome.state === "not_available" ? "Not available" : "Build problem"}</strong>
          <p>{outcome.message}</p>
          {outcome.command ? <code>{outcome.command}</code> : null}
        </div>
      ) : null}

      <details className="ide-runner-log">
        <summary>Paste a runner log</summary>
        <textarea className="ide-textarea" value={pastedLog} placeholder="Paste xcodebuild output to parse errors and warnings" onChange={(event) => setPastedLog(event.target.value)} />
        {parsedLog ? (
          <div className="ide-runner-log-lines">
            <span>{parsedLog.errors} error(s), {parsedLog.warnings} warning(s){parsedLog.succeeded ? " · succeeded" : parsedLog.failed ? " · failed" : ""}</span>
            {parsedLog.lines.slice(-60).map((line, index) => (
              <div key={index} className={"ide-console-line is-" + line.level}>
                <span>{line.text}</span>
              </div>
            ))}
          </div>
        ) : null}
      </details>
    </div>
  );
}
