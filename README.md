# Net Speed Monitor

<img src="src-tauri/icons/icon.png" alt="Net Speed Monitor Logo" width="200" />

A lightweight, high-performance desktop app for real-time network speed monitoring. Supports total throughput or per-interface view, history curves, and customizable refresh intervals.

## Screenshots
### Main dashboard
- ![Main dashboard](docs/screenshots/main.png)
### History fullscreen
- ![History fullscreen view](docs/screenshots/history-fullscreen.png)
### System Tray
- ![Tray/menu bar view](docs/screenshots/tray.png)

## Features
- Total or per-interface monitoring
- Rolling history curve (canvas)
- Custom refresh interval and history window
- One-click speed test (download/upload/latency)
- Minimal JS/CSS (no heavy UI frameworks)
- Menu bar stats (RX/TX)
- Drag to scrub history, fullscreen history view

## Tech Stack
- Tauri 2.0 (Rust backend + static frontend)
- Rust `sysinfo` for network counters
- Vanilla HTML/CSS/JS

## Requirements
- macOS (primary target)
- Rust toolchain + Tauri CLI

## Run (dev)
1. Install Rust toolchain and the Tauri CLI.
2. From the repo root:

```bash
cargo tauri dev
```

## Build
```bash
cargo tauri build
```

## Notes
- Commands are exposed via `src-tauri/src/main.rs` and allowed in `src-tauri/capabilities/default.json`.
- UI logic lives in `web/app.js` and `web/styles.css`.
- Speed test uses Cloudflare speed test endpoints by default; adjust in `src-tauri/src/main.rs` if needed.

## License
MIT License. See `LICENSE`.
