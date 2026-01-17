use serde::Serialize;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use sysinfo::Networks;
use tauri::State;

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

struct NetState(Mutex<Networks>);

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

fn main() {
  tauri::Builder::default()
    .manage(NetState(Mutex::new(Networks::new_with_refreshed_list())))
    .invoke_handler(tauri::generate_handler![get_snapshot])
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
