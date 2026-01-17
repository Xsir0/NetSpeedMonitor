use serde::Serialize;
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use sysinfo::Networks;
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::plugin::Builder as PluginBuilder;
use tauri::tray::{TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager, RunEvent, State, WebviewWindow};

#[derive(Serialize)]
struct InterfaceCounters {
  name: String,
  rx_bytes: u64,
  tx_bytes: u64,
}

#[derive(Serialize)]
struct Snapshot {
  timestamp_ms: u128,
  total_rx_bytes: u64,
  total_tx_bytes: u64,
  interfaces: Vec<InterfaceCounters>,
}

#[derive(Serialize)]
struct SpeedTestResult {
  latency_ms: f64,
  download_mbps: f64,
  upload_mbps: f64,
  download_bytes: u64,
  upload_bytes: u64,
}

struct NetState(Mutex<Networks>);

const PING_URL: &str = "https://speed.cloudflare.com/__down?bytes=1";
const DOWNLOAD_URL: &str = "https://speed.cloudflare.com/__down";
const UPLOAD_URL: &str = "https://speed.cloudflare.com/__up";
const SPEED_TEST_MIN_SECONDS: f64 = 10.0;
const DOWNLOAD_CHUNK_BYTES: u64 = 2_000_000;
const UPLOAD_CHUNK_BYTES: usize = 2_000_000;
const TRAY_ID: &str = "main";
const TRAY_INTERVAL_MS: u64 = 1000;
const SHOW_EVENT: &str = "app-show";

fn format_rate(bytes_per_sec: f64) -> String {
  let units = ["B/s", "KB/s", "MB/s", "GB/s"];
  let mut value = bytes_per_sec;
  let mut unit_index = 0;
  while value >= 1024.0 && unit_index < units.len() - 1 {
    value /= 1024.0;
    unit_index += 1;
  }
  let fixed = if value >= 100.0 {
    0
  } else if value >= 10.0 {
    1
  } else {
    2
  };
  format!("{value:.fixed$} {}", units[unit_index])
}

fn show_window(window: &WebviewWindow) {
  let _ = window.show();
  let _ = window.set_focus();
  let _ = window.emit(SHOW_EVENT, ());
}

#[tauri::command]
fn get_snapshot(state: State<'_, NetState>) -> Snapshot {
  let mut networks = state.0.lock().expect("networks lock");
  networks.refresh();

  let mut total_rx = 0u64;
  let mut total_tx = 0u64;
  let mut interfaces = Vec::new();

  for (name, data) in networks.iter() {
    let rx = data.received();
    let tx = data.transmitted();

    total_rx = total_rx.saturating_add(rx);
    total_tx = total_tx.saturating_add(tx);

    interfaces.push(InterfaceCounters {
      name: name.to_string(),
      rx_bytes: rx,
      tx_bytes: tx,
    });
  }

  let timestamp_ms = SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .unwrap_or_default()
    .as_millis();

  Snapshot {
    timestamp_ms,
    total_rx_bytes: total_rx,
    total_tx_bytes: total_tx,
    interfaces,
  }
}

#[tauri::command]
async fn speed_test() -> Result<SpeedTestResult, String> {
  let client = reqwest::Client::builder()
    .user_agent("net-speed-monitor/0.1")
    .build()
    .map_err(|err| err.to_string())?;

  let latency_ms = {
    let start = Instant::now();
    let response = client
      .get(PING_URL)
      .send()
      .await
      .map_err(|err| format!("ping failed: {err}"))?;
    response
      .bytes()
      .await
      .map_err(|err| format!("ping read failed: {err}"))?;
    start.elapsed().as_secs_f64() * 1000.0
  };

  let (download_mbps, download_bytes) = {
    let start = Instant::now();
    let mut bytes = 0u64;
    while start.elapsed().as_secs_f64() < SPEED_TEST_MIN_SECONDS {
      let mut response = client
        .get(DOWNLOAD_URL)
        .query(&[("bytes", DOWNLOAD_CHUNK_BYTES)])
        .send()
        .await
        .map_err(|err| format!("download failed: {err}"))?;
      while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|err| format!("download read failed: {err}"))?
      {
        bytes = bytes.saturating_add(chunk.len() as u64);
      }
    }
    let elapsed = start.elapsed().as_secs_f64();
    let mbps = if elapsed > 0.0 {
      (bytes as f64 * 8.0 / 1_000_000.0) / elapsed
    } else {
      0.0
    };
    (mbps, bytes)
  };

  let (upload_mbps, upload_bytes) = {
    let payload = vec![0u8; UPLOAD_CHUNK_BYTES];
    let start = Instant::now();
    let mut bytes = 0u64;
    while start.elapsed().as_secs_f64() < SPEED_TEST_MIN_SECONDS {
      let response = client
        .post(UPLOAD_URL)
        .body(payload.clone())
        .send()
        .await
        .map_err(|err| format!("upload failed: {err}"))?;
      response
        .bytes()
        .await
        .map_err(|err| format!("upload read failed: {err}"))?;
      bytes = bytes.saturating_add(UPLOAD_CHUNK_BYTES as u64);
    }
    let elapsed = start.elapsed().as_secs_f64();
    let mbps = if elapsed > 0.0 {
      (bytes as f64 * 8.0 / 1_000_000.0) / elapsed
    } else {
      0.0
    };
    (mbps, bytes)
  };

  Ok(SpeedTestResult {
    latency_ms,
    download_mbps,
    upload_mbps,
    download_bytes,
    upload_bytes,
  })
}

fn main() {
  tauri::Builder::default()
    .manage(NetState(Mutex::new(Networks::new_with_refreshed_list())))
    .on_window_event(|window, event| {
      if let tauri::WindowEvent::CloseRequested { api, .. } = event {
        api.prevent_close();
        let _ = window.hide();
      }
    })
    .plugin(
      PluginBuilder::<tauri::Wry, ()>::new("reopen-window")
        .on_event(|app, event| {
          #[cfg(target_os = "macos")]
          if let RunEvent::Reopen { .. } = event {
            if let Some(window) = app.get_webview_window("main") {
              show_window(&window);
            }
          }
        })
        .build(),
    )
    .setup(|app| {
      let show_item = MenuItemBuilder::with_id("show", "Show").build(app)?;
      let quit_item = MenuItemBuilder::with_id("quit", "Quit").build(app)?;
      let menu = MenuBuilder::new(app)
        .items(&[&show_item, &quit_item])
        .build()?;

      let tray = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .title("RX -- | TX --")
        .tooltip("Net Speed Monitor")
        .on_tray_icon_event(|tray, event| {
          if let TrayIconEvent::DoubleClick { .. } = event {
            if let Some(window) = tray.app_handle().get_webview_window("main") {
              show_window(&window);
            }
          }
        })
        .on_menu_event(|app, event| {
          if event.id() == "show" {
            if let Some(window) = app.get_webview_window("main") {
              show_window(&window);
            }
          } else if event.id() == "quit" {
            app.exit(0);
          }
        });

      tray.build(app)?;

      let handle = app.handle().clone();
      std::thread::spawn(move || {
        let mut networks = Networks::new_with_refreshed_list();
        let mut last_rx = None::<u64>;
        let mut last_tx = None::<u64>;
        let mut last_ts = Instant::now();

        loop {
          networks.refresh();
          let mut total_rx = 0u64;
          let mut total_tx = 0u64;
          for (_, data) in networks.iter() {
            total_rx = total_rx.saturating_add(data.received());
            total_tx = total_tx.saturating_add(data.transmitted());
          }

          let now = Instant::now();
          let dt = now.duration_since(last_ts).as_secs_f64();
          if dt > 0.0 {
            if let (Some(prev_rx), Some(prev_tx)) = (last_rx, last_tx) {
              let rx_rate = (total_rx.saturating_sub(prev_rx)) as f64 / dt;
              let tx_rate = (total_tx.saturating_sub(prev_tx)) as f64 / dt;
              let title = format!("RX {} | TX {}", format_rate(rx_rate), format_rate(tx_rate));
              if let Some(tray) = handle.tray_by_id(TRAY_ID) {
                let _ = tray.set_title(Some(title));
              }
            }
          }

          last_rx = Some(total_rx);
          last_tx = Some(total_tx);
          last_ts = now;
          std::thread::sleep(Duration::from_millis(TRAY_INTERVAL_MS));
        }
      });

      Ok(())
    })
    .invoke_handler(tauri::generate_handler![get_snapshot, speed_test])
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
