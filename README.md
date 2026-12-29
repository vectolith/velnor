# Velnor IDE

A browser IDE for web and Apple-platform SwiftUI work: Monaco editor, live HTML preview, a SwiftUI canvas that renders the view tree in the browser, an Xcode-style navigator (project templates, Info.plist/entitlements forms, asset catalogs), and an optional hosted macOS build runner.

The root path redirects to `/ide`. The IDE deploys to Cloudflare Workers (`velnor.vectolith.workers.dev`) or any Node.js host.

## What it does

- Resizable shell: activity rail, sidebar (files / Xcode / search), editor with tabs and split view, preview/canvas pane, assistant, bottom console/problems/build panel, status bar, focus mode, night and day themes
- Monaco wired to the `velnor-night` / `velnor-day` themes, Swift and Objective-C highlighting, plist (XML) editing, Swift snippets and completions, diagnostics markers, outline and breadcrumb, rename (F2), sort-lines format (Shift+Alt+F)
- SwiftUI canvas: renders a `var body: some View` subset to a live styled preview with interactive state actions, device presets and an honest message when a file has no parseable view body
- Xcode navigator: iOS/macOS SwiftUI app and SwiftPM templates, project `pbxproj` generation, Info.plist/entitlements form editor, asset catalog browser, new file/folder, rename, move and delete
- HTML/CSS/JS preview with console levels, error overlay, device widths and open-in-new-tab
- Command palette (Cmd/Ctrl+K) with commands, files, `@` symbols and `:line`; search across files with replace; keyboard shortcuts dialog
- Multi-workspace storage in the browser with welcome/recent dialog, JSON export/import, checkpoints and a task/preflight ledger
- Assistant panel for any OpenAI-compatible endpoint with your own key

## Hosted macOS builds

The browser cannot run `xcodebuild`. The Build panel calls `/api/ide/build`, which dispatches `.github/workflows/swift-build.yml` on a GitHub Actions macOS runner when the deployment sets:

| Variable | Purpose |
| --- | --- |
| `VELNOR_BUILD_REPO` | `owner/repo` that hosts the runner workflow |
| `VELNOR_GITHUB_TOKEN` | Token with `contents:write` and `actions:write` on that repo |

Without them the panel states the runner is not available; the editor and SwiftUI canvas keep working.

## Run it

```bash
npm install
npm run dev      # http://localhost:3000/ide
```

Production:

```bash
npm run build
npm run start    # or: docker build -t velnor . && docker run -p 8080:8080 velnor
```

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `VELNOR_AI_API_KEY` | unset | Model key used when the browser does not paste one |
| `VELNOR_AI_BASE_URL` | `https://api.openai.com/v1` | OpenAI-compatible chat-completions base URL |
| `VELNOR_AI_MODEL` | `gpt-4o-mini` | Model name sent to the endpoint |

## Security

- Workspace content is stored in browser local storage. Provider tokens are kept in memory for the current tab session.
- Configure HTTPS, secrets management, edge rate limits and trustworthy proxy IP handling in production. Proxy IP headers are ignored by the assistant rate limiter unless `VELNOR_TRUST_PROXY_HEADERS=true`.
- The assistant endpoint's in-memory rate limit is process-local.
- Preview code runs in a sandboxed iframe.

Read [SECURITY.md](SECURITY.md) for vulnerability reporting and [docs/SECURITY-READINESS.md](docs/SECURITY-READINESS.md) for deployment limits.

## Verify

```bash
npm test          # node:test unit suite
npm run typecheck # tsc --noEmit
npm run build     # next build
npm run verify    # checks a running server on :3000
```

## Layout

```
src/app/ide/        IdeShell, EditorPane, FileTree, XcodeNavigator, SwiftCanvasPane, PreviewPane, SearchPanel, RunnerPanel, Dialogs, CommandPalette, AiPanel, TaskPanel, PreflightPanel, GitHubPanel
src/app/api/ide/    chat-completions proxy and hosted build runner route
src/lib/ide/        workspace model, Monaco setup, Swift language/diagnostics, SwiftUI preview engine, Xcode project model, shell layout and palette helpers
src/app/ide/shell.css   shell styles and the day theme
scripts/verify-ide.mjs   production smoke check
.github/workflows/swift-build.yml   hosted macOS runner workflow
```

## Cloudflare Workers deployment

The IDE Worker is named `velnor` and runs at **https://velnor.vectolith.workers.dev**. Cloudflare Workers Builds deploys it on every push to `main` (build `npm run cf:build`, deploy `npx wrangler deploy`), so no repository secrets are needed. CI (`.github/workflows/ci.yml`) runs the unit tests, typecheck, production build, server verify and the OpenNext/Wrangler checks on every push and pull request.
