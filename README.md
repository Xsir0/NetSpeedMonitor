# Net Speed Monitor (Tauri 2)

A lightweight, high-performance desktop app for real-time network speed monitoring. Supports total throughput or per-interface view, history curves, and customizable refresh intervals.

## Features
- Total or per-interface monitoring
- Rolling history curve (canvas)
- Custom refresh interval and history window
- One-click speed test (download/upload/latency)
- Minimal JS/CSS (no heavy UI frameworks)

## Tech Stack
- Tauri 2.0 (Rust backend + static frontend)
- Rust `sysinfo` for network counters
- Vanilla HTML/CSS/JS

## Run (dev)
1. Install Rust toolchain and the Tauri CLI.
2. From the repo root:

```bash
cargo tauri dev
```

The `tauri.conf.json` uses a simple static server:
`python3 -m http.server 5173 -d web`

If you do not have `python3`, run any static server pointing to `web/` and keep `devUrl` aligned.

## Build
```bash
cargo tauri build
```

## Notes
- Commands are exposed via `src-tauri/src/main.rs` and allowed in `src-tauri/capabilities/default.json`.
- UI logic lives in `web/app.js` and `web/styles.css`.
- Speed test uses Cloudflare speed test endpoints by default; adjust in `src-tauri/src/main.rs` if needed.
