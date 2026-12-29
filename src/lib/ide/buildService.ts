/**
 * Hosted build service adapter.
 *
 * The browser cannot run xcodebuild or the iOS Simulator. The closest real
 * thing is a hosted macOS runner: GitHub Actions with a macOS runner executes
 * `xcodebuild` (or `swift build`/`swift test`) on a branch this IDE pushes the
 * workspace to. This module holds the pure pieces: workspace bundling for the
 * runner, workflow inputs, status derivation and log parsing.
 */

export type BuildAction = "build" | "test" | "archive";

export type RunnerRequest = {
  repo: string;
  branch: string;
  projectPath: string;
  scheme: string;
  action: BuildAction;
  destination: string;
};

export type RunnerAvailability =
  | { state: "ready"; repo: string }
  | { state: "not_connected"; message: string }
  | { state: "no_repo"; message: string }
  | { state: "actions_unavailable"; repo: string; message: string };

export const RUNNER_WORKFLOW_FILE = "swift-build.yml";

export const RUNNER_UNAVAILABLE_MESSAGE = "Hosted macOS builds are not configured on this deployment. SwiftUI previews still run in the browser canvas.";

/** Whether this deployment can dispatch hosted macOS builds, from its environment. */
export function runnerAvailability(env: Record<string, string | undefined>): RunnerAvailability {
  const repo = (env.VELNOR_BUILD_REPO || "").trim();
  if (!repo) return { state: "no_repo", message: RUNNER_UNAVAILABLE_MESSAGE };
  if (!isValidRepo(repo)) return { state: "no_repo", message: "VELNOR_BUILD_REPO must be an owner/repository pair. " + RUNNER_UNAVAILABLE_MESSAGE };
  if (!(env.VELNOR_GITHUB_TOKEN || "").trim()) return { state: "not_connected", message: "Hosted macOS builds need VELNOR_GITHUB_TOKEN. " + RUNNER_UNAVAILABLE_MESSAGE };
  return { state: "ready", repo };
}

export function isValidRepo(value: string): boolean {
  return /^[\w.-]+\/[\w.-]+$/.test(value.trim());
}

export function sanitizeBranch(value: string): string {
  const cleaned = value.trim().replace(/[^A-Za-z0-9._\/-]/g, "-").replace(/\.\./g, "-").slice(0, 100);
  return cleaned || "velnor-build";
}

/** Destination strings accepted by xcodebuild. */
export const SIMULATOR_DESTINATIONS = [
  "platform=iOS Simulator,name=iPhone 16",
  "platform=iOS Simulator,name=iPhone 16 Pro",
  "platform=iOS Simulator,name=iPad Pro 13-inch (M4)",
  "platform=macOS",
  "generic/platform=iOS Simulator",
  "generic/platform=iOS",
];

export function destinationFor(kind: "ios" | "macos" | "package", action: BuildAction): string {
  if (kind === "package") return action === "test" ? "swift test" : "swift build";
  if (kind === "macos") return "platform=macOS";
  return "platform=iOS Simulator,name=iPhone 16";
}

/** Build the xcodebuild command the hosted runner should execute. */
export function buildCommand(request: RunnerRequest): string {
  const projectPath = request.projectPath.trim();
  const scheme = request.scheme.trim() || "App";
  const destination = request.destination.trim() || "platform=iOS Simulator,name=iPhone 16";
  if (projectPath.toLowerCase().endsWith("package.swift")) {
    return request.action === "test" ? "swift test" : "swift build";
  }
  const container = projectPath.endsWith(".xcodeproj") || projectPath.endsWith(".xcworkspace")
    ? "-" + (projectPath.endsWith(".xcworkspace") ? "workspace" : "project") + " \"" + projectPath + "\""
    : "-project \"" + projectPath + "\"";
  const verb = request.action === "test" ? "test" : request.action === "archive" ? "archive" : "build";
  const destinationFlag = verb === "archive" ? "-destination \"generic/platform=" + (destination.includes("macOS") ? "macOS" : "iOS") + "\"" : "-destination \"" + destination + "\"";
  return "xcodebuild " + container + " -scheme \"" + scheme + "\" " + destinationFlag + " " + verb + " CODE_SIGNING_ALLOWED=NO";
}

/** GitHub Actions workflow_dispatch inputs for the hosted macOS runner. */
export function workflowInputs(request: RunnerRequest): Record<string, string> {
  return {
    project_path: request.projectPath,
    scheme: request.scheme,
    action: request.action,
    destination: request.destination,
  };
}

export type LogLevel = "info" | "warning" | "error" | "success";

export type ParsedLogLine = { level: LogLevel; text: string };

/** Parse xcodebuild / swift output into highlighted log lines and a summary. */
export function parseBuildLog(log: string): { lines: ParsedLogLine[]; errors: number; warnings: number; succeeded: boolean; failed: boolean } {
  const lines: ParsedLogLine[] = [];
  let errors = 0;
  let warnings = 0;
  let succeeded = false;
  let failed = false;
  for (const raw of log.split("\n")) {
    const text = raw.replace(/\r$/, "");
    if (!text.trim()) continue;
    let level: LogLevel = "info";
    if (/\berror:|\*\* BUILD FAILED \*\*|fatal error:|Testing failed:/.test(text)) {
      level = "error";
      errors += 1;
      if (/\*\* BUILD FAILED \*\*|Testing failed:/.test(text)) failed = true;
    } else if (/\bwarning:/.test(text)) {
      level = "warning";
      warnings += 1;
    } else if (/\*\* (BUILD|TEST|ARCHIVE) SUCCEEDED \*\*|Test Suite 'All tests' passed/.test(text)) {
      level = "success";
      if (/\*\* (BUILD|TEST|ARCHIVE) SUCCEEDED \*\*/.test(text)) succeeded = true;
    }
    lines.push({ level, text: text.slice(0, 4000) });
  }
  if (lines.length > 2000) lines.splice(0, lines.length - 2000);
  return { lines, errors, warnings, succeeded, failed };
}

export type RunConclusion = "success" | "failure" | "cancelled" | "skipped" | "pending" | "unknown";

export type WorkflowRunSummary = {
  id: number;
  status: string;
  conclusion: string | null;
  htmlUrl: string;
  name: string;
  createdAt: string;
};

/** Interpret a GitHub workflow run for the build UI. */
export function describeRun(run: WorkflowRunSummary): { done: boolean; ok: boolean; label: string; conclusion: RunConclusion } {
  if (run.status !== "completed") {
    const label = run.status === "queued" ? "Queued on the hosted runner\u2026" : "Running on the hosted runner\u2026";
    return { done: false, ok: false, label, conclusion: "pending" };
  }
  const conclusion = (run.conclusion ?? "unknown") as RunConclusion;
  if (conclusion === "success") return { done: true, ok: true, label: "Build succeeded", conclusion };
  if (conclusion === "cancelled") return { done: true, ok: false, label: "Build cancelled", conclusion };
  if (conclusion === "skipped") return { done: true, ok: false, label: "Build was skipped", conclusion };
  if (conclusion === "failure") return { done: true, ok: false, label: "Build failed", conclusion };
  return { done: true, ok: false, label: "Build finished with an unknown result", conclusion: "unknown" };
}

/** Files the hosted runner needs pushed to its branch. */
export function bundleForRunner(files: Array<{ path: string; content: string }>, maxFiles = 40): { files: Array<{ path: string; content: string }>; skipped: string[] } {
  const keep: Array<{ path: string; content: string }> = [];
  const skipped: string[] = [];
  for (const file of files) {
    if (keep.length >= maxFiles || /\.(png|jpg|jpeg|gif|webp|ico|zip|pdf)$/i.test(file.path)) {
      skipped.push(file.path);
      continue;
    }
    keep.push({ path: file.path, content: file.content });
  }
  return { files: keep, skipped };
}
