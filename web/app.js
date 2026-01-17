const invoke = window.__TAURI__?.core?.invoke;
const tauriEvent = window.__TAURI__?.event;

const SETTINGS_KEY = "net-speed-monitor-settings";
const HISTORY_RETENTION_MS = 10 * 60 * 1000;

const state = {
  intervalMs: 1000,
  historySeconds: 60,
  maxPoints: 60,
  mode: "total",
  selectedInterface: "total",
  lastSnapshot: null,
  interfaces: [],
  historyByKey: new Map(),
  latestByKey: new Map(),
};

const elements = {
  refreshLabel: document.getElementById("refreshLabel"),
  lastUpdate: document.getElementById("lastUpdate"),
  topRx: document.getElementById("topRx"),
  topTx: document.getElementById("topTx"),
  activeIface: document.getElementById("activeIface"),
  ifaceMeta: document.getElementById("ifaceMeta"),
  chart: document.getElementById("chart"),
  peakValue: document.getElementById("peakValue"),
  interfaceList: document.getElementById("interfaceList"),
  interfaceSelect: document.getElementById("interfaceSelect"),
  refreshRange: document.getElementById("refreshRange"),
  historyWindow: document.getElementById("historyWindow"),
  apiStatus: document.getElementById("apiStatus"),
  modeButtons: Array.from(document.querySelectorAll(".seg")),
  speedBtn: document.getElementById("speedBtn"),
  speedStatus: document.getElementById("speedStatus"),
  speedSpinner: document.getElementById("speedSpinner"),
  speedDown: document.getElementById("speedDown"),
  speedUp: document.getElementById("speedUp"),
  speedLatency: document.getElementById("speedLatency"),
  appRoot: document.querySelector(".app"),
};

let timerId = null;
let lastInterfaceSignature = "";

function triggerEntrance() {
  if (!elements.appRoot) return;
  elements.appRoot.classList.remove("visible");
  void elements.appRoot.offsetHeight;
  elements.appRoot.classList.add("visible");
}

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (Number.isFinite(data.intervalMs)) state.intervalMs = data.intervalMs;
    if (Number.isFinite(data.historySeconds)) state.historySeconds = data.historySeconds;
    if (data.mode === "total" || data.mode === "interface") state.mode = data.mode;
    if (typeof data.selectedInterface === "string") state.selectedInterface = data.selectedInterface;
  } catch (error) {
    console.warn("Failed to load settings", error);
  }
}

function saveSettings() {
  const payload = {
    intervalMs: state.intervalMs,
    historySeconds: state.historySeconds,
    mode: state.mode,
    selectedInterface: state.selectedInterface,
  };
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(payload));
  } catch (error) {
    console.warn("Failed to save settings", error);
  }
}

function getTrafficScore(name) {
  const latest = state.latestByKey.get(name);
  if (!latest) return -1;
  return latest.rx + latest.tx;
}

function updateMaxPoints() {
  state.maxPoints = Math.max(6, Math.floor((state.historySeconds * 1000) / state.intervalMs));
}

function ensureHistory(key) {
  if (!state.historyByKey.has(key)) {
    state.historyByKey.set(key, []);
  }
  return state.historyByKey.get(key);
}

function addPoint(key, point) {
  const history = ensureHistory(key);
  history.push(point);
  const cutoff = point.t - HISTORY_RETENTION_MS;
  while (history.length && history[0].t < cutoff) {
    history.shift();
  }
}

function formatRate(value) {
  if (!Number.isFinite(value)) return "--";
  const units = ["B/s", "KB/s", "MB/s", "GB/s"];
  let current = value;
  let unitIndex = 0;
  while (current >= 1024 && unitIndex < units.length - 1) {
    current /= 1024;
    unitIndex += 1;
  }
  return `${current.toFixed(current >= 10 ? 1 : 2)} ${units[unitIndex]}`;
}

function getRateUnit(maxValue) {
  const units = ["B/s", "KB/s", "MB/s", "GB/s"];
  let scale = 1;
  let unitIndex = 0;
  while (maxValue >= 1024 && unitIndex < units.length - 1) {
    maxValue /= 1024;
    scale *= 1024;
    unitIndex += 1;
  }
  return { unit: units[unitIndex], scale };
}

function formatAxisRate(value, unitInfo) {
  if (!Number.isFinite(value)) return "--";
  const scaled = value / unitInfo.scale;
  const fixed = scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2;
  return `${scaled.toFixed(fixed)} ${unitInfo.unit}`;
}

function formatMbps(value) {
  if (!Number.isFinite(value)) return "--";
  return `${value.toFixed(value >= 100 ? 0 : 1)} Mbps`;
}

function formatLatency(value) {
  if (!Number.isFinite(value)) return "--";
  return `${value.toFixed(value >= 10 ? 0 : 1)} ms`;
}

function formatTime(timestampMs) {
  if (!timestampMs) return "--";
  const date = new Date(timestampMs);
  return date.toLocaleTimeString();
}

function setMode(mode) {
  state.mode = mode;
  elements.modeButtons.forEach((button) => {
    button.classList.toggle("active", button.dataset.mode === mode);
  });

  if (mode === "total") {
    state.selectedInterface = "total";
    elements.interfaceSelect.disabled = true;
  } else {
    elements.interfaceSelect.disabled = false;
    if (!state.interfaces.includes(state.selectedInterface)) {
      state.selectedInterface = state.interfaces[0] || "total";
    }
  }

  render();
  saveSettings();
}

function updateInterfaceSelect() {
  const options = state.interfaces.map((name) => ({
    value: name,
    label: name,
  }));

  elements.interfaceSelect.innerHTML = "";
  options.forEach((option) => {
    const element = document.createElement("option");
    element.value = option.value;
    element.textContent = option.label;
    elements.interfaceSelect.appendChild(element);
  });

  if (state.interfaces.length === 0) {
    elements.interfaceSelect.disabled = true;
  }

  if (state.interfaces.includes(state.selectedInterface)) {
    elements.interfaceSelect.value = state.selectedInterface;
  }
}

function renderInterfaceList() {
  const signature = state.interfaces.join("|");
  if (signature !== lastInterfaceSignature) {
    elements.interfaceList.innerHTML = "";
    const fragment = document.createDocumentFragment();

    if (state.interfaces.length === 0) {
      const empty = document.createElement("div");
      empty.className = "iface-item";
      empty.innerHTML = "<div class=\"iface-title\">No interfaces</div>";
      fragment.appendChild(empty);
    }

    state.interfaces.forEach((name) => {
      const item = document.createElement("div");
      item.className = "iface-item";
      item.dataset.name = name;
      item.innerHTML = `
        <div class="iface-title">${name}</div>
        <div class="iface-meta" data-meta="${name}">--</div>
      `;
      item.addEventListener("click", () => {
        if (state.mode !== "interface") {
          setMode("interface");
        }
        state.selectedInterface = name;
        elements.interfaceSelect.value = name;
        render();
      });
      fragment.appendChild(item);
    });

    elements.interfaceList.appendChild(fragment);
    lastInterfaceSignature = signature;
  }

  Array.from(elements.interfaceList.children).forEach((child) => {
    const active = child.dataset.name === state.selectedInterface && state.mode === "interface";
    child.classList.toggle("active", active);
    const meta = child.querySelector("[data-meta]");
    const latest = state.latestByKey.get(child.dataset.name);
    if (meta && latest) {
      meta.textContent = `RX ${formatRate(latest.rx)} / TX ${formatRate(latest.tx)}`;
    }
  });
}

function renderChart() {
  const ctx = elements.chart.getContext("2d");
  const rect = elements.chart.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  elements.chart.width = rect.width * ratio;
  elements.chart.height = rect.height * ratio;
  ctx.scale(ratio, ratio);

  ctx.clearRect(0, 0, rect.width, rect.height);

  const history = state.historyByKey.get(state.selectedInterface) || [];
  const now = state.lastSnapshot?.timestamp_ms ?? Date.now();
  const cutoff = now - state.historySeconds * 1000;
  const visible = history.filter((point) => point.t >= cutoff);
  const padding = {
    left: 48,
    right: 12,
    top: 12,
    bottom: 18,
  };

  let maxValue = 1;
  for (const point of visible) {
    if (point.rx > maxValue) maxValue = point.rx;
    if (point.tx > maxValue) maxValue = point.tx;
  }
  const axisUnit = getRateUnit(maxValue);

  ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
  ctx.lineWidth = 1;
  const gridLines = 4;
  ctx.fillStyle = "rgba(147, 165, 183, 0.7)";
  ctx.font = "11px Space Grotesk, sans-serif";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  let maxLabelWidth = 0;
  for (let i = 0; i <= gridLines; i += 1) {
    const value = maxValue * (1 - i / gridLines);
    const label = formatAxisRate(value, axisUnit);
    maxLabelWidth = Math.max(maxLabelWidth, ctx.measureText(label).width);
  }
  padding.left = Math.max(padding.left, Math.ceil(maxLabelWidth + 10));
  const plotWidth = rect.width - padding.left - padding.right;
  const plotHeight = rect.height - padding.top - padding.bottom;
  if (plotWidth <= 0 || plotHeight <= 0) {
    return;
  }
  for (let i = 0; i <= gridLines; i += 1) {
    const y = padding.top + (plotHeight / gridLines) * i;
    ctx.beginPath();
    ctx.moveTo(padding.left, y);
    ctx.lineTo(padding.left + plotWidth, y);
    ctx.stroke();

    const value = maxValue * (1 - i / gridLines);
    ctx.fillText(formatAxisRate(value, axisUnit), padding.left - 6, y);
  }

  const drawLine = (selector, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    visible.forEach((point, index) => {
      const x = padding.left + (plotWidth / (visible.length - 1 || 1)) * index;
      const y = padding.top + plotHeight - (point[selector] / maxValue) * plotHeight;
      if (index === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    });
    ctx.stroke();
  };

  drawLine("rx", "rgba(46, 208, 161, 0.9)");
  drawLine("tx", "rgba(244, 168, 69, 0.9)");

  const peak = visible.reduce((acc, point) => Math.max(acc, point.rx, point.tx), 0);
  elements.peakValue.textContent = formatRate(peak);
}

function renderStats() {
  const latest = state.latestByKey.get(state.selectedInterface);
  elements.activeIface.textContent =
    state.mode === "total" ? "Total" : state.selectedInterface || "--";

  if (!latest) {
    elements.ifaceMeta.textContent = "--";
    elements.topRx.textContent = "--";
    elements.topTx.textContent = "--";
    return;
  }

  elements.ifaceMeta.textContent = `RX ${formatRate(latest.rx)} / TX ${formatRate(latest.tx)}`;
  elements.topRx.textContent = formatRate(latest.rx);
  elements.topTx.textContent = formatRate(latest.tx);
}

function render() {
  renderStats();
  renderChart();
  renderInterfaceList();
}

function updateTimers() {
  updateMaxPoints();
  elements.refreshLabel.textContent = `${state.intervalMs} ms`;

  if (timerId) {
    clearInterval(timerId);
  }
  timerId = setInterval(tick, state.intervalMs);
}

async function tick() {
  if (!invoke) {
    elements.apiStatus.textContent = "Tauri API: unavailable (open inside Tauri app)";
    return;
  }

  try {
    const snapshot = await invoke("get_snapshot");
    processSnapshot(snapshot);
  } catch (error) {
    elements.apiStatus.textContent = `Tauri API error: ${error}`;
  }
}

async function runSpeedTest() {
  if (!invoke) {
    elements.speedStatus.textContent = "Tauri API: unavailable";
    return;
  }

  elements.speedBtn.disabled = true;
  if (elements.speedSpinner) {
    elements.speedSpinner.classList.add("active");
  }
  elements.speedStatus.textContent = "Running...";

  try {
    const result = await invoke("speed_test");
    elements.speedDown.textContent = formatMbps(result.download_mbps);
    elements.speedUp.textContent = formatMbps(result.upload_mbps);
    elements.speedLatency.textContent = formatLatency(result.latency_ms);
    elements.speedStatus.textContent = `Done at ${formatTime(Date.now())}`;
  } catch (error) {
    elements.speedStatus.textContent = `Error: ${error}`;
  } finally {
    elements.speedBtn.disabled = false;
    if (elements.speedSpinner) {
      elements.speedSpinner.classList.remove("active");
    }
  }
}

function processSnapshot(snapshot) {
  if (!snapshot) return;
  elements.apiStatus.textContent = "Tauri API: connected";
  elements.lastUpdate.textContent = formatTime(snapshot.timestamp_ms);

  const currentInterfaces = snapshot.interfaces.map((iface) => iface.name);

  if (!state.lastSnapshot) {
    state.lastSnapshot = snapshot;
    state.interfaces = currentInterfaces.slice().sort();
    updateInterfaceSelect();
    return;
  }

  const dt = (snapshot.timestamp_ms - state.lastSnapshot.timestamp_ms) / 1000;
  if (dt <= 0) {
    state.lastSnapshot = snapshot;
    return;
  }

  const prevMap = new Map(
    state.lastSnapshot.interfaces.map((iface) => [iface.name, iface])
  );

  snapshot.interfaces.forEach((iface) => {
    const previous = prevMap.get(iface.name);
    if (!previous) return;
    const rxDelta = Math.max(0, iface.rx_bytes - previous.rx_bytes) / dt;
    const txDelta = Math.max(0, iface.tx_bytes - previous.tx_bytes) / dt;
    addPoint(iface.name, {
      t: snapshot.timestamp_ms,
      rx: rxDelta,
      tx: txDelta,
    });
    state.latestByKey.set(iface.name, {
      rx: rxDelta,
      tx: txDelta,
      t: snapshot.timestamp_ms,
    });
  });

  const totalRxDelta =
    Math.max(0, snapshot.total_rx_bytes - state.lastSnapshot.total_rx_bytes) / dt;
  const totalTxDelta =
    Math.max(0, snapshot.total_tx_bytes - state.lastSnapshot.total_tx_bytes) / dt;

  addPoint("total", {
    t: snapshot.timestamp_ms,
    rx: totalRxDelta,
    tx: totalTxDelta,
  });
  state.latestByKey.set("total", {
    rx: totalRxDelta,
    tx: totalTxDelta,
    t: snapshot.timestamp_ms,
  });

  state.interfaces = currentInterfaces.slice().sort((a, b) => {
    const scoreA = getTrafficScore(a);
    const scoreB = getTrafficScore(b);
    if (scoreA === scoreB) return a.localeCompare(b);
    return scoreB - scoreA;
  });
  updateInterfaceSelect();

  if (state.mode === "interface" && !state.interfaces.includes(state.selectedInterface)) {
    state.selectedInterface = state.interfaces[0] || "total";
  }

  state.lastSnapshot = snapshot;
  render();
}

function setupControls() {
  elements.refreshRange.addEventListener("input", (event) => {
    state.intervalMs = Number(event.target.value);
    updateTimers();
    saveSettings();
  });

  elements.historyWindow.addEventListener("change", (event) => {
    state.historySeconds = Number(event.target.value);
    updateMaxPoints();
    saveSettings();
  });

  elements.interfaceSelect.addEventListener("change", (event) => {
    state.selectedInterface = event.target.value;
    render();
    saveSettings();
  });

  elements.modeButtons.forEach((button) => {
    button.addEventListener("click", () => setMode(button.dataset.mode));
  });

  if (elements.speedBtn) {
    elements.speedBtn.addEventListener("click", runSpeedTest);
  }
}

function start() {
  loadSettings();
  elements.refreshRange.value = String(state.intervalMs);
  elements.historyWindow.value = String(state.historySeconds);
  setMode(state.mode);
  updateMaxPoints();
  updateTimers();
  setupControls();
  triggerEntrance();
  if (tauriEvent?.listen) {
    tauriEvent.listen("app-show", () => triggerEntrance());
  }
  tick();
}

start();
