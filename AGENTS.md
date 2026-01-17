# Repository Guidelines

## Project Structure & Module Organization
- `src-tauri/` contains the Rust backend, Tauri configuration, and app capabilities.
  - `src-tauri/src/main.rs` is the main entry and command handlers.
  - `src-tauri/tauri.conf.json` defines windows, build config, and app settings.
  - `src-tauri/capabilities/` holds command permissions.
  - `src-tauri/icons/` stores app and tray icons.
- `web/` contains the frontend UI (static HTML/CSS/JS).
  - `web/index.html`, `web/styles.css`, `web/app.js`.
- `README.md` documents run/build usage.

## Build, Test, and Development Commands
- `cargo tauri dev`: run the desktop app in dev mode.
- `cargo tauri build`: build a production bundle.
- No automated test command is defined yet.

## Coding Style & Naming Conventions
- Rust: 2-space indentation, keep functions small, prefer explicit names.
- JS/CSS/HTML: 2-space indentation; keep CSS variables in `:root`.
- File naming: keep frontend files under `web/`, Rust modules in `src-tauri/src/`.
- Avoid heavy frameworks; this app uses vanilla HTML/CSS/JS.

## Testing Guidelines
- No test framework is currently configured.
- If you add tests, document how to run them in `README.md`.

## Commit & Pull Request Guidelines
- Commit history uses short, descriptive messages (often in Chinese), e.g. `添加持久化功能`, `优化界面显示`.
- Use concise, action-oriented subjects; keep one logical change per commit.
- PRs should include a brief summary, UI screenshots for frontend changes, and any manual test notes.

## Configuration & Security Notes
- Network snapshot permissions are controlled in `src-tauri/capabilities/default.json`.
- If you add new commands, ensure they are listed in capabilities and documented.
