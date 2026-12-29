import { NextRequest, NextResponse } from "next/server";
import {
  RUNNER_WORKFLOW_FILE,
  RUNNER_UNAVAILABLE_MESSAGE,
  buildCommand,
  runnerAvailability,
  sanitizeBranch,
  workflowInputs,
  type BuildAction,
  type RunnerRequest,
} from "@/lib/ide/buildService";

/**
 * Hosted macOS build runner. The browser cannot run xcodebuild, so a
 * deployment can point this route at a GitHub repository whose Actions run
 * the bundled swift-build.yml workflow on a macOS runner:
 *   VELNOR_BUILD_REPO   - owner/repo that hosts the macOS runner
 *   VELNOR_GITHUB_TOKEN - token with contents:write and actions:write there
 * Without those, the route reports the runner as not available; the IDE keeps
 * working as a browser editor and SwiftUI canvas.
 */

export const runtime = "nodejs";

const MAX_REQUEST_BYTES = 3_000_000;
const MAX_FILES = 40;
const MAX_FILE_BYTES = 512 * 1024;
const ACTIONS: BuildAction[] = ["build", "test", "archive"];

type BuildBody = {
  projectPath?: unknown;
  scheme?: unknown;
  action?: unknown;
  destination?: unknown;
  branch?: unknown;
  files?: unknown;
};

type RepoFile = { path: string; content: string };

function configuredRepo(): string | null {
  const availability = runnerAvailability(process.env);
  return availability.state === "ready" ? availability.repo : null;
}

function githubHeaders(token: string): Record<string, string> {
  return {
    accept: "application/vnd.github+json",
    authorization: "Bearer " + token,
    "content-type": "application/json",
    "x-github-api-version": "2022-11-28",
    "user-agent": "velnor-ide",
  };
}

async function createBranch(repo: string, branch: string, token: string): Promise<{ ok: boolean; status: number; message: string }> {
  const headers = githubHeaders(token);
  const ref = await fetch("https://api.github.com/repos/" + repo + "/git/ref/heads/" + branch, { headers, cache: "no-store" });
  if (ref.ok) return { ok: true, status: 200, message: "branch exists" };
  const repoInfo = await fetch("https://api.github.com/repos/" + repo, { headers, cache: "no-store" });
  if (!repoInfo.ok) return { ok: false, status: repoInfo.status, message: "Could not read the build repository." };
  const info = (await repoInfo.json()) as { default_branch?: string };
  const base = info.default_branch || "main";
  const baseRef = await fetch("https://api.github.com/repos/" + repo + "/git/ref/heads/" + base, { headers, cache: "no-store" });
  if (!baseRef.ok) return { ok: false, status: baseRef.status, message: "Could not read the default branch." };
  const baseData = (await baseRef.json()) as { object?: { sha?: string } };
  const sha = baseData.object?.sha;
  if (!sha) return { ok: false, status: 502, message: "The default branch has no commit to branch from." };
  const created = await fetch("https://api.github.com/repos/" + repo + "/git/refs", {
    method: "POST",
    headers,
    body: JSON.stringify({ ref: "refs/heads/" + branch, sha }),
  });
  if (created.ok) return { ok: true, status: 201, message: "branch created" };
  if (created.status === 422) return { ok: true, status: 422, message: "branch already exists" };
  return { ok: false, status: created.status, message: "Could not create the build branch." };
}

async function pushFiles(repo: string, branch: string, files: RepoFile[], token: string): Promise<{ ok: boolean; status: number; message: string }> {
  const headers = githubHeaders(token);
  for (const file of files) {
    const path = file.path.split("/").map(encodeURIComponent).join("/");
    const existing = await fetch("https://api.github.com/repos/" + repo + "/contents/" + path + "?ref=" + encodeURIComponent(branch), {
      headers,
      cache: "no-store",
    });
    let sha: string | undefined;
    if (existing.ok) {
      const data = (await existing.json()) as { sha?: string };
      sha = data.sha;
    }
    const put = await fetch("https://api.github.com/repos/" + repo + "/contents/" + path, {
      method: "PUT",
      headers,
      body: JSON.stringify({
        message: "velnor: update build workspace " + file.path,
        content: Buffer.from(file.content, "utf8").toString("base64"),
        branch,
        ...(sha ? { sha } : {}),
      }),
    });
    if (!put.ok) return { ok: false, status: put.status, message: "Could not push " + file.path + " to the build branch." };
  }
  return { ok: true, status: 200, message: "files pushed" };
}

function sanitizeFiles(raw: unknown): { files: RepoFile[]; error: string | null } {
  if (raw === undefined) return { files: [], error: null };
  if (!Array.isArray(raw)) return { files: [], error: "files must be a list." };
  if (raw.length > MAX_FILES) return { files: [], error: "Too many files for one build (40 max)." };
  const files: RepoFile[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") return { files: [], error: "Invalid file entry." };
    const record = item as Record<string, unknown>;
    if (typeof record.path !== "string" || typeof record.content !== "string") return { files: [], error: "Invalid file entry." };
    const path = record.path.trim().replace(/^\/+/, "");
    if (!path || path.includes("..") || path.length > 200) return { files: [], error: "Invalid file path." };
    if (Buffer.byteLength(record.content, "utf8") > MAX_FILE_BYTES) return { files: [], error: "A file is larger than 512 KB." };
    files.push({ path, content: record.content });
  }
  return { files, error: null };
}

export async function GET() {
  const repo = configuredRepo();
  return NextResponse.json({
    service: "Velnor hosted build runner",
    configured: Boolean(repo),
    repo,
    workflow: RUNNER_WORKFLOW_FILE,
    message: repo
      ? "Hosted macOS builds run on GitHub Actions in " + repo + "."
      : (() => {
          const availability = runnerAvailability(process.env);
          return availability.state === "ready" ? RUNNER_UNAVAILABLE_MESSAGE : availability.message;
        })(),
  });
}

export async function POST(req: NextRequest) {
  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (declaredLength > MAX_REQUEST_BYTES) {
    return NextResponse.json({ error: "Request body is too large." }, { status: 413 });
  }
  let body: BuildBody;
  try {
    body = (await req.json()) as BuildBody;
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }

  const repo = configuredRepo();
  if (!repo) {
    const availability = runnerAvailability(process.env);
    return NextResponse.json({
      state: "not_available",
      message: availability.state === "ready" ? RUNNER_UNAVAILABLE_MESSAGE : availability.message,
    });
  }

  const projectPath = typeof body.projectPath === "string" ? body.projectPath.trim() : "";
  const scheme = typeof body.scheme === "string" ? body.scheme.trim() : "";
  const action = typeof body.action === "string" && ACTIONS.includes(body.action as BuildAction) ? (body.action as BuildAction) : null;
  const destination = typeof body.destination === "string" ? body.destination.trim() : "";
  if (!projectPath || projectPath.length > 200 || projectPath.includes("..")) {
    return NextResponse.json({ error: "projectPath is required." }, { status: 400 });
  }
  if (!scheme || scheme.length > 120) {
    return NextResponse.json({ error: "scheme is required." }, { status: 400 });
  }
  if (!action) {
    return NextResponse.json({ error: "action must be build, test or archive." }, { status: 400 });
  }
  if (!destination || destination.length > 160) {
    return NextResponse.json({ error: "destination is required." }, { status: 400 });
  }
  const sanitized = sanitizeFiles(body.files);
  if (sanitized.error) return NextResponse.json({ error: sanitized.error }, { status: 400 });

  const token = process.env.VELNOR_GITHUB_TOKEN as string;
  const branch = sanitizeBranch(typeof body.branch === "string" && body.branch.trim() ? body.branch : "velnor-build");
  const request: RunnerRequest = { repo, branch, projectPath, scheme, action, destination };

  const headers = githubHeaders(token);
  const branchResult = await createBranch(repo, branch, token);
  if (!branchResult.ok) {
    return NextResponse.json({ state: "error", message: branchResult.message + " (HTTP " + branchResult.status + ")" });
  }
  if (sanitized.files.length) {
    const pushed = await pushFiles(repo, branch, sanitized.files, token);
    if (!pushed.ok) {
      const inaccessible = pushed.status === 403 || pushed.status === 404;
      return NextResponse.json({
        state: inaccessible ? "actions_unavailable" : "error",
        message: inaccessible
          ? "The build repository rejected the workspace push (HTTP " + pushed.status + "). The runner token needs contents:write permission and Actions enabled."
          : pushed.message + " (HTTP " + pushed.status + ")",
      });
    }
  }

  let dispatch: Response;
  try {
    dispatch = await fetch("https://api.github.com/repos/" + repo + "/actions/workflows/" + RUNNER_WORKFLOW_FILE + "/dispatches", {
      method: "POST",
      headers,
      body: JSON.stringify({ ref: branch, inputs: workflowInputs(request) }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    return NextResponse.json({ state: "error", message: "GitHub Actions did not answer. Try again shortly." });
  }
  if (!dispatch.ok) {
    let detail = "";
    try {
      const payload = (await dispatch.json()) as { message?: string };
      detail = typeof payload.message === "string" ? payload.message : "";
    } catch {
      detail = "";
    }
    const unavailable = dispatch.status === 403 || dispatch.status === 404 || dispatch.status === 422;
    return NextResponse.json({
      state: unavailable ? "actions_unavailable" : "error",
      message: unavailable
        ? "GitHub Actions cannot run the hosted macOS build right now" + (detail ? ": " + detail : " (Actions disabled or billing limit on the build repository).") + " The browser editor and SwiftUI canvas still work."
        : "The build could not be dispatched (HTTP " + dispatch.status + ")" + (detail ? ": " + detail : "."),
    });
  }

  return NextResponse.json({
    state: "dispatched",
    repo,
    branch,
    command: buildCommand(request),
    message: "Build started on the hosted macOS runner (branch " + branch + ").",
  });
}
