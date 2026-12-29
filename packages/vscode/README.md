# Creditia AI Blame (VS Code Extension)

Inline AI line-level attribution for **VS Code**, **Cursor**, **Windsurf**, and **Antigravity**, powered locally by `creditia-core blame <path> --json` (or `creditia blame <path> --json`).

All attribution runs locally—no remote APIs or LLMs are called.

## Features

- **Color-coded gutter markers**: Distinguishes AI-authored lines by agent harness (Claude Code, Codex, Cursor, Windsurf, Gemini CLI, OpenCode, Cline, Copilot, etc.) with matching overview ruler marks.
- **Compact active-line annotation**: Displays harness, model, evidence level, and short commit hash next to the active cursor line.
- **Hover provenance tooltip**: Shows harness, model, evidence level, commit hash, date, commit subject, unit/title, and session metadata while respecting `privacy.hideTitles`.
- **Smart caching & cancellation**: Caches whole-file blame JSON by `(HEAD, file, mtime)`, refreshes on save or Git `HEAD` change, and cancels stale CLI processes when rapidly switching tabs.
- **Non-intrusive fallback**: Never shows modal error popups in non-Git folders or when `creditia` is not installed; updates the status bar with actionable configuration guidance instead.
- **Unsaved edits**: Marks modified/shifted lines in dirty buffers as unsaved until saved and committed.

## Commands

- `Creditia: Toggle Attribution` (`creditia.toggleAttribution`)
- `Creditia: Refresh File Attribution` (`creditia.refreshAttribution`)
- `Creditia: Configure Settings` (`creditia.openSettings`)

## Configuration

| Setting | Default | Description |
| --- | --- | --- |
| `creditia.enabled` | `true` | Enable gutter markers, active-line inline label, and hover details |
| `creditia.binaryPath` | `""` | Machine setting only, requires a trusted workspace. Custom path to `creditia-core` or `creditia` (searches `PATH` when empty) |
| `creditia.showGutterMarkers` | `true` | Render color-coded gutter bars for AI-attributed lines |
| `creditia.showInlineAnnotation` | `true` | Render compact inline attribution text on the active line |
| `creditia.showUnattributed` | `false` | Show inline text for unattributed lines |
| `creditia.timeoutMs` | `15000` | Timeout in milliseconds for CLI blame execution |
| `creditia.harnessColors` | `{}` | Optional hex color overrides keyed by harness ID |

## Development

```bash
cd packages/vscode
npm install
npm run typecheck
npm run build
npm test
```
