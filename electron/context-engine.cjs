"use strict";

// === JARVIS Live Desktop Context Engine ===
// Gathers a fast, parallel situational snapshot of the local desktop without calling cloud LLMs ($0).
// Every failing probe degrades gracefully so snapshot capture never throws.

const { execFile } = require("node:child_process");
const os = require("node:os");

function defaultExec(cmd, args, timeoutMs = 1200) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        resolve({ ok: false, code: err.code || "ERR", stdout: String(stdout || ""), stderr: String(stderr || err.message || "") });
        return;
      }
      resolve({ ok: true, code: 0, stdout: String(stdout || ""), stderr: String(stderr || "") });
    });
  });
}

async function fetchJsonQuick(url, fetchImpl, timeoutMs = 1000) {
  if (typeof fetchImpl !== "function") return null;
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(url, ctrl ? { signal: ctrl.signal } : undefined);
    if (!res || !res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function detectDisplaySession(env = process.env, platform = process.platform) {
  if (platform === "win32") return "windows";
  if (platform === "darwin") return "macos";
  if (String(env?.XDG_SESSION_TYPE || "").toLowerCase() === "wayland" || env?.WAYLAND_DISPLAY) return "wayland";
  if (String(env?.XDG_SESSION_TYPE || "").toLowerCase() === "x11" || env?.DISPLAY) return "x11";
  return "unknown";
}

function createContextEngine(opts = {}) {
  const pilot = opts.pilot || null;
  const tmux = opts.tmux || null;
  const linuxVolumeStatus = opts.linuxVolumeStatus || null;
  const browserBridge = opts.browserBridge || null;
  const env = opts.env || process.env;
  const platform = opts.platform || process.platform;
  const exec = opts.exec || defaultExec;
  const fetchImpl = opts.fetchImpl || (typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : null);
  const ollamaUrl = String(opts.ollamaUrl || env.OLLAMA_HOST || "http://127.0.0.1:11434").replace(/\/+$/, "");
  const agentPort = Number(opts.agentPort || env.JARVIS_LIVE_PORT || 3230) || 3230;
  const homeDir = opts.homeDir || os.homedir() || "/";

  async function probeDiskFreePercent() {
    if (platform === "win32") return null;
    const res = await exec("df", ["-P", homeDir], 1200);
    if (!res.ok || !res.stdout) return null;
    const lines = String(res.stdout).trim().split(/\r?\n/);
    if (lines.length < 2) return null;
    const m = lines[lines.length - 1].match(/(\d{1,3})%/);
    if (!m) return null;
    const used = Number(m[1]);
    return Number.isFinite(used) ? Math.max(0, Math.min(100, 100 - used)) : null;
  }

  async function probeOllama() {
    const [tags, ps] = await Promise.all([
      fetchJsonQuick(`${ollamaUrl}/api/tags`, fetchImpl, 1000),
      fetchJsonQuick(`${ollamaUrl}/api/ps`, fetchImpl, 900),
    ]);
    if (!tags && !ps) {
      return { status: "offline", modelsCount: 0, activeModels: [] };
    }
    const models = Array.isArray(tags?.models) ? tags.models : [];
    const running = Array.isArray(ps?.models)
      ? ps.models.map((m) => String(m?.name || m?.model || "")).filter(Boolean)
      : [];
    return {
      status: "online",
      modelsCount: models.length,
      activeModels: running,
    };
  }

  async function probeJarvisAgent() {
    const health = await fetchJsonQuick(`http://127.0.0.1:${agentPort}/health`, fetchImpl, 800);
    return health && (health.ok === true || health.status === "ok" || health.status === "ready")
      ? "online"
      : "offline";
  }

  async function probeGnomeAndPortal(session) {
    if (platform !== "linux") {
      return { gnomeBridge: "not_applicable", xdgPortal: "not_applicable", activeWorkspace: null, workspaceCount: null };
    }
    const portalTask = exec("pgrep", ["-x", "xdg-desktop-portal"], 900);
    const bridgeTask =
      session === "wayland"
        ? exec("gdbus", ["call", "--session", "--dest", "org.jarvis.GnomeBridge", "--object-path", "/org/jarvis/GnomeBridge", "--method", "org.jarvis.GnomeBridge.GetWorkspaces"], 900)
        : exec("wmctrl", ["-d"], 900);

    const [portalRes, wsRes] = await Promise.all([portalTask, bridgeTask]);
    let activeWorkspace = null;
    let workspaceCount = null;
    let gnomeBridge = session === "wayland" ? "unavailable" : "not_applicable";

    if (session === "wayland" && wsRes.ok && wsRes.stdout) {
      gnomeBridge = "available";
      const mJson = String(wsRes.stdout).match(/\{[^}]+\}/);
      if (mJson) {
        try {
          const parsed = JSON.parse(mJson[0].replace(/'/g, "\""));
          if (typeof parsed.active === "number") activeWorkspace = parsed.active;
          if (typeof parsed.count === "number") workspaceCount = parsed.count;
        } catch {
          /* ignore */
        }
      }
    } else if (session !== "wayland" && wsRes.ok && wsRes.stdout) {
      const lines = String(wsRes.stdout).trim().split(/\r?\n/).filter(Boolean);
      workspaceCount = lines.length;
      const activeLine = lines.find((l) => /^\d+\s+\*/.test(l.trim()));
      if (activeLine) activeWorkspace = Number(activeLine.trim().split(/\s+/)[0]);
    }

    return {
      xdgPortal: portalRes.ok ? "available" : "missing",
      gnomeBridge,
      activeWorkspace,
      workspaceCount,
    };
  }

  async function captureSnapshot() {
    const session = detectDisplaySession(env, platform);

    const [winRes, monRes, tmuxRes, volRes, ollamaRes, agentRes, diskRes, portalBridgeRes] = await Promise.allSettled([
      pilot?.listWindows ? pilot.listWindows() : Promise.resolve({ ok: false, windows: [] }),
      pilot?.listMonitors ? pilot.listMonitors() : Promise.resolve({ ok: false, monitors: [] }),
      tmux?.listSessions ? tmux.listSessions() : Promise.resolve({ ok: false, status: "UNAVAILABLE", sessions: [] }),
      typeof linuxVolumeStatus === "function" ? linuxVolumeStatus() : Promise.resolve({ ok: false, status: "UNAVAILABLE" }),
      probeOllama(),
      probeJarvisAgent(),
      probeDiskFreePercent(),
      probeGnomeAndPortal(session),
    ]);

    const winVal = winRes.status === "fulfilled" ? winRes.value : {};
    const windows = Array.isArray(winVal?.windows) ? winVal.windows : [];
    const activeWin = windows.find((w) => w && w.active) || windows[0] || null;

    const monVal = monRes.status === "fulfilled" ? monRes.value : {};
    const monitors = Array.isArray(monVal?.monitors) ? monVal.monitors : [];

    const tmuxVal = tmuxRes.status === "fulfilled" ? tmuxRes.value : { ok: false, sessions: [] };
    const terminalSessions = Array.isArray(tmuxVal?.sessions) ? tmuxVal.sessions : [];

    const volVal = volRes.status === "fulfilled" ? volRes.value : { ok: false, status: "UNAVAILABLE" };
    const ollama = ollamaRes.status === "fulfilled" ? ollamaRes.value : { status: "offline", modelsCount: 0, activeModels: [] };
    const jarvisAgent = agentRes.status === "fulfilled" ? agentRes.value : "offline";
    const diskFreePercent = diskRes.status === "fulfilled" ? diskRes.value : null;
    const pb = portalBridgeRes.status === "fulfilled"
      ? portalBridgeRes.value
      : { gnomeBridge: "not_applicable", xdgPortal: "not_applicable", activeWorkspace: null, workspaceCount: null };

    let browser = { connected: false, activeUrl: null, activeTitle: null };
    if (browserBridge) {
      try {
        const bs = typeof browserBridge.getStatus === "function"
          ? await browserBridge.getStatus()
          : typeof browserBridge.command === "function"
            ? await browserBridge.command({ action: "status" })
            : null;
        if (bs) {
          browser = {
            connected: Boolean(bs?.connected),
            activeUrl: bs?.currentTab?.url || null,
            activeTitle: bs?.currentTab?.title || null,
          };
        }
      } catch {
        /* ignore */
      }
    }

    return {
      ok: true,
      session,
      platform,
      activeWindow: activeWin ? { id: String(activeWin.id || ""), title: String(activeWin.title || "") } : null,
      windowsCount: windows.length,
      monitors,
      monitorCount: monitors.length,
      activeWorkspace: pb.activeWorkspace,
      workspaceCount: pb.workspaceCount,
      terminalSessions,
      tmuxAvailable: tmuxVal?.status !== "UNAVAILABLE" && tmuxVal?.error !== "err:tmux-not-installed",
      audio: volVal?.ok
        ? { available: true, backend: volVal.backend || "unknown", percent: volVal.percent ?? null, muted: Boolean(volVal.muted) }
        : { available: false, backend: volVal?.backend || "none", percent: null, muted: null },
      browser,
      ollama,
      jarvisAgent,
      gnomeBridge: pb.gnomeBridge,
      xdgPortal: pb.xdgPortal,
      diskFreePercent,
      capturedAt: Date.now(),
    };
  }

  return { captureSnapshot };
}

module.exports = {
  createContextEngine,
  detectDisplaySession,
};
