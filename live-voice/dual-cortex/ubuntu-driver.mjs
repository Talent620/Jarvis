/**
 * JARVIS DUAL-CORTEX — Adaptacyjny Aktuator Ubuntu 24.04 (Wayland / X11 / AT-SPI2 / DBus / PipeWire / systemd).
 * Zero wstrzykiwania powłoki: wyłącznie execFile/spawn z shell:false.
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { redactSecrets } from "../config.mjs";

const execFileAsync = promisify(execFile);

const SAFE_SERVICE_NAME_RE = /^[a-zA-Z0-9@_.-]{1,96}$/;
const BLOCKED_PROJECT_NAMES = new Set(["node_modules", ".git", ".jarvis-live", "dist", "build", ".cache", ".npm", ".venv", "__pycache__"]);

const SENSITIVE_WINDOW_RE = /(password|hasło|haslo|polkit|authentication|uwierzyteln|keyring|pin\b|2fa|otp|ssh-askpass|sudo)/i;

const AT_SPI_LIST_WINDOWS_PY = `
import json
try:
    import gi
    gi.require_version('Atspi', '2.0')
    from gi.repository import Atspi
except Exception as e:
    print(json.dumps({"ok": False, "error": "err:atspi-unavailable", "detail": str(e), "windows": []}))
    raise SystemExit(0)

desk = Atspi.get_desktop(0)
windows = []
if desk:
    idx = 0
    for i in range(desk.get_child_count()):
        app = desk.get_child_at_index(i)
        if not app:
            continue
        app_name = ""
        try:
            app_name = app.get_name() or ""
        except Exception:
            pass
        for j in range(app.get_child_count()):
            win = app.get_child_at_index(j)
            if not win:
                continue
            try:
                title = win.get_name() or ""
                if not title.strip():
                    continue
                st = win.get_state_set()
                active = bool(st and st.contains(Atspi.StateType.ACTIVE))
                showing = bool(st and st.contains(Atspi.StateType.SHOWING))
                if not showing and not active:
                    continue
                idx += 1
                windows.append({
                    "index": idx,
                    "id": f"atspi:{i}:{j}",
                    "app": app_name[:60],
                    "title": title[:160],
                    "active": active,
                    "source": "at-spi2",
                })
            except Exception:
                continue
print(json.dumps({"ok": True, "windows": windows[:40]}))
`.trim();

const AT_SPI_FOCUS_WINDOW_PY = `
import json, sys
target_app_idx = int(sys.argv[1])
target_win_idx = int(sys.argv[2])
try:
    import gi
    gi.require_version('Atspi', '2.0')
    from gi.repository import Atspi
    desk = Atspi.get_desktop(0)
    app = desk.get_child_at_index(target_app_idx)
    win = app.get_child_at_index(target_win_idx)
    comp = win.get_component_iface() if hasattr(win, "get_component_iface") else None
    done = bool(comp and comp.grab_focus())
    if not done:
        act = win.get_action_iface() if hasattr(win, "get_action_iface") else None
        if act and act.get_n_actions() > 0:
            done = bool(act.do_action(0))
    print(json.dumps({"ok": done, "title": win.get_name() or ""}))
except Exception as e:
    print(json.dumps({"ok": False, "error": str(e)}))
`.trim();

const AT_SPI_ACT_NODE_PY = `
import json, re, sys
query = (sys.argv[1] or "").strip().lower()
action_name = (sys.argv[2] or "click").strip().lower()
try:
    import gi
    gi.require_version('Atspi', '2.0')
    from gi.repository import Atspi
except Exception as e:
    print(json.dumps({"ok": False, "error": "err:atspi-unavailable", "detail": str(e)}))
    raise SystemExit(0)

SENSITIVE_RE = re.compile(r"(password|has[łl]o|polkit|authentication|uwierzyteln|keyring|pin\\b|2fa|otp)", re.I)

def get_active():
    desk = Atspi.get_desktop(0)
    if not desk:
        return None
    for i in range(desk.get_child_count()):
        app = desk.get_child_at_index(i)
        if not app:
            continue
        for j in range(app.get_child_count()):
            win = app.get_child_at_index(j)
            if not win:
                continue
            try:
                st = win.get_state_set()
                if st and st.contains(Atspi.StateType.ACTIVE):
                    return win
            except Exception:
                pass
    return None

win = get_active()
if not win:
    print(json.dumps({"ok": False, "error": "err:no-active-window"}))
    raise SystemExit(0)

win_title = win.get_name() or ""
if SENSITIVE_RE.search(win_title):
    print(json.dumps({"ok": False, "blocked": True, "error": "RiskGuard: okno autoryzacji/hasła chronione przed automatycznym kliknięciem."}))
    raise SystemExit(0)

queue = [win]
visited = 0
match = None
while queue and visited < 180:
    node = queue.pop(0)
    visited += 1
    try:
        role = (node.get_role_name() or "").lower()
        name = (node.get_name() or "").strip()
        if role == "password text" and (query in name.lower() or not query):
            print(json.dumps({"ok": False, "blocked": True, "error": "RiskGuard: pole hasła twardo zablokowane."}))
            raise SystemExit(0)
        if name and query and query in name.lower() and role in {"push button", "toggle button", "menu item", "link", "check box", "page tab", "radio button"}:
            match = (node, name, role)
            break
        cnt = min(35, node.get_child_count())
        for k in range(cnt):
            ch = node.get_child_at_index(k)
            if ch:
                queue.append(ch)
    except Exception:
        continue

if not match:
    print(json.dumps({"ok": False, "found": False, "windowTitle": win_title, "error": "err:node-not-found"}))
    raise SystemExit(0)

node, name, role = match
if SENSITIVE_RE.search(name):
    print(json.dumps({"ok": False, "blocked": True, "error": "RiskGuard: element wymaga ręcznego zatwierdzenia bezpieczeństwa."}))
    raise SystemExit(0)

if action_name == "inspect":
    print(json.dumps({"ok": True, "found": True, "windowTitle": win_title, "name": name, "role": role}))
    raise SystemExit(0)

act = node.get_action_iface() if hasattr(node, "get_action_iface") else None
if act and act.get_n_actions() > 0:
    did = bool(act.do_action(0))
    print(json.dumps({"ok": did, "found": True, "windowTitle": win_title, "name": name, "role": role, "method": "at-spi2"}))
    raise SystemExit(0)

comp = node.get_component_iface() if hasattr(node, "get_component_iface") else None
if comp:
    ext = comp.get_extents(Atspi.CoordType.SCREEN)
    print(json.dumps({"ok": False, "found": True, "windowTitle": win_title, "name": name, "role": role, "x": int(ext.x + ext.width / 2), "y": int(ext.y + ext.height / 2), "error": "err:no-atspi-action"}))
else:
    print(json.dumps({"ok": False, "found": True, "windowTitle": win_title, "name": name, "role": role, "error": "err:no-atspi-action"}))
`.trim();

function defaultRun(cmd, args = [], opts = {}) {
  return execFileAsync(cmd, args, {
    timeout: opts.timeoutMs || 5000,
    env: opts.env || process.env,
    cwd: opts.cwd || process.cwd(),
    encoding: "utf8",
    maxBuffer: 1024 * 1024,
    windowsHide: true,
    ...(opts.signal ? { signal: opts.signal } : {}),
  })
    .then((res) => ({ ok: true, code: 0, stdout: String(res.stdout || ""), stderr: String(res.stderr || "") }))
    .catch((err) => ({
      ok: false,
      code: typeof err?.code === "number" ? err.code : 1,
      errCode: err?.code || "ERR",
      stdout: String(err?.stdout || ""),
      stderr: String(err?.stderr || err?.message || ""),
    }));
}

function defaultWhich(cmd, env = process.env) {
  const dirs = String(env.PATH || "/usr/local/bin:/usr/bin:/bin").split(":").filter(Boolean);
  for (const d of dirs) {
    const p = path.join(d, cmd);
    try {
      const st = fs.statSync(p);
      if (st.isFile() && (st.mode & 0o111)) return p;
    } catch {
      /* ignore */
    }
  }
  return null;
}

const WAYLAND_WTYPE_MODS = {
  ctrl: "ctrl",
  control: "ctrl",
  alt: "alt",
  shift: "shift",
  super: "logo",
  meta: "logo",
};

const WAYLAND_WTYPE_KEYS = {
  enter: "Return",
  return: "Return",
  tab: "Tab",
  esc: "Escape",
  escape: "Escape",
  space: "space",
  backspace: "BackSpace",
  delete: "Delete",
  del: "Delete",
  up: "Up",
  down: "Down",
  left: "Left",
  right: "Right",
  home: "Home",
  end: "End",
  pageup: "Page_Up",
  pagedown: "Page_Down",
};

export function buildWtypeHotkeyArgs(combo) {
  const parts = String(combo || "").toLowerCase().split("+").map((p) => p.trim()).filter(Boolean);
  if (!parts.length || parts.length > 5) return null;
  const mods = [];
  let key = "";
  for (const part of parts) {
    if (WAYLAND_WTYPE_MODS[part]) {
      mods.push(WAYLAND_WTYPE_MODS[part]);
    } else if (!key) {
      if (WAYLAND_WTYPE_KEYS[part]) key = WAYLAND_WTYPE_KEYS[part];
      else if (/^[a-z0-9]$/.test(part)) key = part;
      else if (/^f([1-9]|1[0-2])$/.test(part)) key = part.toUpperCase();
      else return null;
    } else {
      return null;
    }
  }
  if (!key) return null;
  const args = [];
  for (const m of mods) args.push("-M", m);
  args.push("-k", key);
  for (let i = mods.length - 1; i >= 0; i--) args.push("-m", mods[i]);
  return args;
}

export function createUbuntuDriver(deps = {}) {
  const env = deps.env || process.env;
  const homeDir = deps.homeDir || env.HOME || os.homedir();
  const repoRoot = deps.repoRoot || process.cwd();
  const run = deps.run || defaultRun;
  const which = deps.which || ((cmd) => defaultWhich(cmd, env));
  const fsImpl = deps.fsImpl || fs;

  let memoryClipboard = "";
  let cachedCaps = null;
  let atspiPythonBin = deps.pythonBin || "python3";

  function detectSessionType() {
    const xdg = String(env.XDG_SESSION_TYPE || "").trim().toLowerCase();
    if (xdg === "wayland" || env.WAYLAND_DISPLAY) return "wayland";
    if (xdg === "x11" || env.DISPLAY) return "x11";
    return "headless";
  }

  async function probeUbuntuCapabilities({ refresh = false } = {}) {
    if (cachedCaps && !refresh) return cachedCaps;
    const sessionType = detectSessionType();
    const uinputWritable = (() => {
      try {
        fsImpl.accessSync("/dev/uinput", fsImpl.constants?.W_OK ?? 2);
        return true;
      } catch {
        return false;
      }
    })();

    const giProbeArgs = ["-c", "import gi; gi.require_version('Atspi','2.0'); from gi.repository import Atspi; print('OK')"];
    let atspiCheck = await run(atspiPythonBin, giProbeArgs, { env, timeoutMs: 2500 });
    if (!(atspiCheck.ok && atspiCheck.stdout.includes("OK")) && atspiPythonBin !== "/usr/bin/python3" && fsImpl.existsSync("/usr/bin/python3")) {
      const sysCheck = await run("/usr/bin/python3", giProbeArgs, { env, timeoutMs: 2500 });
      if (sysCheck.ok && sysCheck.stdout.includes("OK")) {
        atspiPythonBin = "/usr/bin/python3";
        atspiCheck = sysCheck;
      }
    }
    const wpctlPath = which("wpctl");
    const pactlPath = which("pactl");

    let headsetConnected = false;
    const audioBackend = wpctlPath ? "pipewire" : pactlPath ? "pulseaudio" : "none";
    if (wpctlPath) {
      const wp = await run("wpctl", ["status"], { env, timeoutMs: 2000 });
      if (wp.ok) {
        headsetConnected = /(headset|headphone|bluetooth|bluez|jabra|sony|airpods|bose|usb audio|słuchawk)/i.test(wp.stdout);
      }
    } else if (pactlPath) {
      const pa = await run("pactl", ["list", "sinks", "short"], { env, timeoutMs: 2000 });
      if (pa.ok) {
        headsetConnected = /(headset|headphone|bluez|usb|słuchawk)/i.test(pa.stdout);
      }
    }

    cachedCaps = {
      platform: process.platform,
      sessionType,
      desktopEnv: String(env.XDG_CURRENT_DESKTOP || "unknown"),
      audioBackend,
      headsetConnected,
      tools: {
        atspi: Boolean(atspiCheck.ok && atspiCheck.stdout.includes("OK")),
        wtype: Boolean(which("wtype")),
        ydotool: Boolean(which("ydotool")),
        uinputWritable,
        xdotool: Boolean(which("xdotool")),
        wmctrl: Boolean(which("wmctrl")),
        wlCopy: Boolean(which("wl-copy")),
        wlPaste: Boolean(which("wl-paste")),
        xclip: Boolean(which("xclip")),
        gdbus: Boolean(which("gdbus")),
        gsettings: Boolean(which("gsettings")),
        systemctl: Boolean(which("systemctl")),
        playerctl: Boolean(which("playerctl")),
        kgx: Boolean(which("kgx")),
        xdgUserDir: Boolean(which("xdg-user-dir")),
        xdgDesktopPortal: Boolean(which("xdg-desktop-portal") || fsImpl.existsSync("/usr/libexec/xdg-desktop-portal")),
      },
      probedAt: Date.now(),
    };
    return cachedCaps;
  }

  async function readUbuntuClipboard({ signal } = {}) {
    const sess = detectSessionType();
    if (sess === "wayland" && which("wl-paste")) {
      const r = await run("wl-paste", ["--no-newline"], { env, timeoutMs: 2000, signal });
      if (r.ok && r.stdout.trim()) {
        memoryClipboard = r.stdout;
        return { ok: true, source: "wl-paste", text: r.stdout.slice(0, 8000) };
      }
    }
    if (which("xclip") && env.DISPLAY) {
      const r = await run("xclip", ["-o", "-selection", "clipboard"], { env, timeoutMs: 2000, signal });
      if (r.ok && r.stdout.trim()) {
        memoryClipboard = r.stdout;
        return { ok: true, source: "xclip", text: r.stdout.slice(0, 8000) };
      }
    }
    if (memoryClipboard) {
      return { ok: true, source: "memory", text: memoryClipboard.slice(0, 8000) };
    }
    return { ok: false, source: "none", text: "" };
  }

  async function writeUbuntuClipboard(text, { signal } = {}) {
    const clean = String(text ?? "").slice(0, 16_000);
    memoryClipboard = clean;
    const sess = detectSessionType();
    if (sess === "wayland" && which("wl-copy")) {
      const r = await run("wl-copy", [clean], { env, timeoutMs: 2000, signal });
      if (r.ok) return { ok: true, backend: "wl-copy" };
    }
    if (which("xclip") && env.DISPLAY) {
      const r = await run("python3", [
        "-c",
        "import subprocess,sys; p=subprocess.Popen(['xclip','-i','-selection','clipboard'],stdin=subprocess.PIPE); p.communicate(sys.argv[1].encode('utf-8'))",
        clean,
      ], { env, timeoutMs: 2500, signal });
      if (r.ok) return { ok: true, backend: "xclip" };
    }
    return { ok: true, backend: "memory" };
  }

  async function listUbuntuWindows({ signal } = {}) {
    const caps = await probeUbuntuCapabilities();
    if (caps.tools.atspi) {
      const r = await run(atspiPythonBin, ["-c", AT_SPI_LIST_WINDOWS_PY], { env, timeoutMs: 3000, signal });
      if (r.ok && r.stdout.trim()) {
        try {
          const parsed = JSON.parse(r.stdout.trim());
          if (parsed.ok && Array.isArray(parsed.windows) && parsed.windows.length > 0) {
            return { ok: true, backend: "at-spi2", windows: parsed.windows };
          }
        } catch {
          /* fallback below */
        }
      }
    }
    if (caps.tools.wmctrl && env.DISPLAY) {
      const r = await run("wmctrl", ["-l"], { env, timeoutMs: 2500, signal });
      if (r.ok && r.stdout.trim()) {
        const lines = r.stdout.trim().split(/\r?\n/);
        const windows = lines
          .map((line, i) => {
            const m = line.match(/^(\S+)\s+(-?\d+)\s+\S+\s+(.+)$/);
            return m ? { index: i + 1, id: m[1], app: "x11", title: m[3].trim(), active: false, source: "wmctrl" } : null;
          })
          .filter(Boolean);
        return { ok: true, backend: "wmctrl", windows };
      }
    }
    if (caps.tools.xdotool && env.DISPLAY && caps.sessionType !== "wayland") {
      const activeRes = await run("xdotool", ["getactivewindow"], { env, timeoutMs: 1500, signal });
      const activeId = activeRes.ok ? activeRes.stdout.trim() : "";
      const srch = await run("xdotool", ["search", "--onlyvisible", "--name", "."], { env, timeoutMs: 2500, signal });
      if (srch.ok) {
        const ids = srch.stdout.trim().split(/\r?\n/).filter((id) => /^\d+$/.test(id)).slice(0, 20);
        const windows = [];
        for (const id of ids) {
          const nm = await run("xdotool", ["getwindowname", id], { env, timeoutMs: 1200, signal });
          if (nm.ok && nm.stdout.trim()) {
            windows.push({
              index: windows.length + 1,
              id,
              app: "x11",
              title: nm.stdout.trim(),
              active: id === activeId,
              source: "xdotool",
            });
          }
        }
        return { ok: true, backend: "xdotool", windows };
      }
    }
    return { ok: true, backend: "none", windows: [] };
  }

  async function focusUbuntuWindow(queryOrTarget, { excludeIds = [], signal } = {}) {
    const listed = await listUbuntuWindows({ signal });
    const windows = listed.windows || [];
    if (!windows.length) {
      return { ok: false, error: "Brak widocznych okien pulpitu Ubuntu do przełączenia." };
    }
    const excluded = new Set((excludeIds || []).map(String));
    let target = null;

    if (typeof queryOrTarget === "number" || /^\d+$/.test(String(queryOrTarget || "").trim())) {
      const idx = Number(queryOrTarget);
      const candidates = windows.filter((w) => !excluded.has(String(w.id)));
      target = windows.find((w) => w.index === idx && !excluded.has(String(w.id))) || candidates[idx - 1] || candidates[0];
    } else if (queryOrTarget === "__second_other__") {
      target = windows.find((w) => !w.active && !excluded.has(String(w.id))) || windows.find((w) => !excluded.has(String(w.id)));
    } else {
      const q = String(queryOrTarget || "").trim().toLowerCase();
      target =
        windows.find((w) => !excluded.has(String(w.id)) && (`${w.title} ${w.app}`).toLowerCase().includes(q)) ||
        windows.find((w) => (`${w.title} ${w.app}`).toLowerCase().includes(q));
    }

    if (!target) {
      return { ok: false, error: `Nie znaleziono pasującego okna (${String(queryOrTarget)}).`, windows };
    }
    if (SENSITIVE_WINDOW_RE.test(target.title)) {
      return { ok: false, blocked: true, error: "RiskGuard: okno autoryzacji/hasła wymaga ręcznej obsługi.", window: target };
    }

    if (String(target.id).startsWith("atspi:")) {
      const [, ai, wi] = String(target.id).split(":");
      const res = await run(atspiPythonBin, ["-c", AT_SPI_FOCUS_WINDOW_PY, ai, wi], { env, timeoutMs: 2500, signal });
      let ok = false;
      try { ok = Boolean(JSON.parse(res.stdout || "{}").ok); } catch { ok = false; }
      return {
        ok,
        window: target,
        verified: ok,
        backend: "at-spi2",
        error: ok ? undefined : "Nie udało się aktywować okna przez AT-SPI2.",
      };
    }

    if (which("wmctrl") && env.DISPLAY) {
      const r = await run("wmctrl", ["-ia", String(target.id)], { env, timeoutMs: 2500, signal });
      if (r.ok) return { ok: true, window: target, verified: true, backend: "wmctrl" };
    }
    if (which("xdotool") && env.DISPLAY) {
      const r = await run("xdotool", ["windowactivate", "--sync", String(target.id)], { env, timeoutMs: 2500, signal });
      if (r.ok) return { ok: true, window: target, verified: true, backend: "xdotool" };
    }
    return { ok: false, window: target, error: "Brak aktywnego aktuatora okien (wmctrl/AT-SPI2/xdotool)." };
  }

  async function actUbuntuUiNode({ query, action = "click", signal } = {}) {
    await probeUbuntuCapabilities();
    const r = await run(atspiPythonBin, ["-c", AT_SPI_ACT_NODE_PY, String(query || ""), String(action)], {
      env,
      timeoutMs: 3000,
      signal,
    });
    if (!r.stdout.trim()) {
      return { ok: false, error: r.stderr || "err:atspi-failed" };
    }
    try {
      return JSON.parse(r.stdout.trim());
    } catch {
      return { ok: false, error: "err:atspi-parse" };
    }
  }

  async function sendUbuntuInput({ kind, text, combo, x, y, signal } = {}) {
    const caps = await probeUbuntuCapabilities();
    if (kind === "type") {
      const str = String(text || "").slice(0, 4000);
      if (!str) return { ok: false, error: "Brak tekstu do wpisania." };
      if (caps.sessionType === "wayland") {
        if (caps.tools.wtype) {
          const r = await run("wtype", ["--", str], { env, timeoutMs: 4000, signal });
          if (r.ok) return { ok: true, backend: "wtype", chars: str.length };
        }
        await writeUbuntuClipboard(str, { signal });
        if (caps.tools.ydotool && caps.tools.uinputWritable) {
          const r = await run("ydotool", ["key", "29:1", "47:1", "47:0", "29:0"], { env, timeoutMs: 3000, signal });
          if (r.ok) return { ok: true, backend: "ydotool-paste", chars: str.length };
        }
        return { ok: false, error: "Wayland input wymaga wtype lub ydotool z dostępem do /dev/uinput." };
      }
      if (caps.tools.xdotool && env.DISPLAY) {
        const r = await run("xdotool", ["type", "--clearmodifiers", "--delay", "10", "--", str], { env, timeoutMs: 6000, signal });
        return r.ok ? { ok: true, backend: "xdotool", chars: str.length } : { ok: false, error: r.stderr || "xdotool type failed" };
      }
      return { ok: false, error: "Brak aktywnego wyświetlacza X11/Wayland do wpisywania tekstu." };
    }

    if (kind === "hotkey") {
      const c = String(combo || "").trim();
      if (!c) return { ok: false, error: "Brak skrótu klawiszowego." };
      if (caps.sessionType === "wayland" && caps.tools.wtype) {
        const args = buildWtypeHotkeyArgs(c);
        if (!args) return { ok: false, error: `Nieobsługiwany skrót Wayland: ${c}` };
        const r = await run("wtype", args, { env, timeoutMs: 3000, signal });
        return r.ok ? { ok: true, backend: "wtype", combo: c } : { ok: false, error: r.stderr || "wtype hotkey failed" };
      }
      if (caps.tools.xdotool && env.DISPLAY) {
        const r = await run("xdotool", ["key", "--clearmodifiers", c], { env, timeoutMs: 3000, signal });
        return r.ok ? { ok: true, backend: "xdotool", combo: c } : { ok: false, error: r.stderr || "xdotool hotkey failed" };
      }
      return { ok: false, error: "Brak narzędzia skrótów klawiszowych dla tej sesji." };
    }

    if (kind === "click") {
      const px = Math.round(Number(x));
      const py = Math.round(Number(y));
      if (!Number.isFinite(px) || !Number.isFinite(py)) return { ok: false, error: "Niepoprawne współrzędne kliknięcia." };
      if (caps.sessionType === "wayland" && caps.tools.ydotool && caps.tools.uinputWritable) {
        await run("ydotool", ["mousemove", "--absolute", "-x", String(px), "-y", String(py)], { env, timeoutMs: 2500, signal });
        const r = await run("ydotool", ["click", "0xC0"], { env, timeoutMs: 2000, signal });
        return r.ok ? { ok: true, backend: "ydotool", x: px, y: py } : { ok: false, error: r.stderr };
      }
      if (caps.tools.xdotool && env.DISPLAY) {
        const r = await run("xdotool", ["mousemove", "--sync", String(px), String(py), "click", "1"], { env, timeoutMs: 3000, signal });
        return r.ok ? { ok: true, backend: "xdotool", x: px, y: py } : { ok: false, error: r.stderr };
      }
      return { ok: false, error: "Brak aktuatora myszy dla tej sesji." };
    }

    return { ok: false, error: `Nieznana akcja inputu: ${kind}` };
  }

  async function diagnoseUbuntuErrors({ signal } = {}) {
    const failedUnits = [];
    const journalErrors = [];

    if (which("systemctl")) {
      const units = await run("systemctl", ["--user", "--failed", "--no-pager", "--plain"], { env, timeoutMs: 3000, signal });
      if (units.ok && units.stdout.trim()) {
        for (const line of units.stdout.split(/\r?\n/)) {
          const t = line.trim();
          if (t && !t.startsWith("UNIT") && !t.startsWith("0 loaded") && /failed/i.test(t)) {
            failedUnits.push(redactSecrets(t.slice(0, 180)));
          }
        }
      }
    }
    if (which("journalctl")) {
      const jr = await run("journalctl", ["--user", "-p", "err", "-n", "10", "--no-pager", "-o", "short"], { env, timeoutMs: 3500, signal });
      if (jr.ok && jr.stdout.trim() && !/No entries/i.test(jr.stdout)) {
        for (const line of jr.stdout.split(/\r?\n/).slice(-8)) {
          const clean = redactSecrets(line.trim());
          if (clean && !clean.startsWith("--")) journalErrors.push(clean.slice(0, 220));
        }
      }
    }

    const winList = await listUbuntuWindows({ signal });
    const errorWindows = (winList.windows || []).filter((w) =>
      /(error|błąd|blad|exception|crash|nie powiodło|failed|uwaga)/i.test(`${w.app} ${w.title}`),
    );

    const logCandidates = ["/tmp/jarvis-live-server.log", "/tmp/jarvis-ollama.log", path.join(homeDir, ".local", "state", "jarvis-cloud-desktop", "logs", "live.log")];
    const localLogErrors = [];
    for (const lp of logCandidates) {
      try {
        if (!fsImpl.existsSync(lp)) continue;
        const tail = fsImpl.readFileSync(lp, "utf8").split(/\r?\n/).slice(-25);
        for (const ln of tail) {
          if (/(error|err:|exception|eaddrinuse|enoent|fatal|sigill)/i.test(ln)) {
            localLogErrors.push(`${path.basename(lp)}: ${redactSecrets(ln.trim()).slice(0, 180)}`);
          }
        }
      } catch {
        /* ignore */
      }
    }

    const activeIssuesCount = failedUnits.length + journalErrors.length + errorWindows.length + localLogErrors.length;
    return {
      ok: true,
      hasErrors: activeIssuesCount > 0,
      failedUnits,
      journalErrors: journalErrors.slice(0, 6),
      errorWindows,
      localLogErrors: localLogErrors.slice(0, 6),
      summary: activeIssuesCount === 0
        ? "Nie wykryto aktywnych błędów w systemd --user, journalctl ani w otwartych oknach Ubuntu."
        : [
            failedUnits.length ? `Usługi z błędem: ${failedUnits.join("; ")}` : "",
            errorWindows.length ? `Okna błędów: ${errorWindows.map((w) => w.title).join(", ")}` : "",
            localLogErrors.length ? `Logi: ${localLogErrors[localLogErrors.length - 1]}` : "",
            journalErrors.length ? `Journal: ${journalErrors[journalErrors.length - 1]}` : "",
          ].filter(Boolean).join(" | "),
    };
  }

  async function manageUbuntuService(serviceName, action = "status", { signal } = {}) {
    const cleanName = String(serviceName || "").trim();
    if (!SAFE_SERVICE_NAME_RE.test(cleanName)) {
      return { ok: false, error: `Nieprawidłowa nazwa usługi systemd: ${cleanName}` };
    }
    const unit = cleanName.endsWith(".service") ? cleanName : `${cleanName}.service`;
    const act = ["status", "start", "restart", "stop"].includes(action) ? action : "status";
    const r = await run("systemctl", ["--user", act, unit, ...(act === "status" ? ["--no-pager"] : [])], {
      env,
      timeoutMs: 8000,
      signal,
    });

    const activeCheck = await run("systemctl", ["--user", "is-active", unit], { env, timeoutMs: 2500, signal });
    const state = (activeCheck.stdout || "").trim() || (r.ok ? "active" : "unknown");
    return {
      ok: r.ok && (act === "stop" ? state !== "active" : act === "status" ? true : state === "active"),
      unit,
      action: act,
      state,
      output: redactSecrets((r.stdout || r.stderr || "").trim()).slice(0, 400),
    };
  }

  async function readUbuntuVolumeStatus({ signal } = {}) {
    if (which("wpctl")) {
      const r = await run("wpctl", ["get-volume", "@DEFAULT_AUDIO_SINK@"], { env, timeoutMs: 2000, signal });
      if (r.ok && r.stdout) {
        const m = String(r.stdout).match(/Volume:\s*([0-9]+(?:\.[0-9]+)?)/i);
        if (m) {
          return {
            ok: true,
            backend: "wpctl",
            percent: Math.round(Number(m[1]) * 100),
            muted: /\[MUTED\]/i.test(r.stdout),
          };
        }
      }
    }
    if (which("pactl")) {
      const r = await run("pactl", ["get-sink-volume", "@DEFAULT_SINK@"], { env, timeoutMs: 2000, signal });
      if (r.ok && r.stdout) {
        const m = String(r.stdout).match(/(\d{1,3})%/);
        const rm = await run("pactl", ["get-sink-mute", "@DEFAULT_SINK@"], { env, timeoutMs: 2000, signal });
        if (m) {
          return {
            ok: true,
            backend: "pactl",
            percent: Number(m[1]),
            muted: rm.ok && /\byes\b/i.test(rm.stdout || ""),
          };
        }
      }
    }
    return { ok: false, backend: "none", percent: null, muted: null };
  }

  async function controlUbuntuAudio(action, value, { signal } = {}) {
    const act = String(action || "").toLowerCase();
    const step = Math.max(5, Math.min(30, Number(value) || 10));

    if (act === "get" || act === "status") {
      const st = await readUbuntuVolumeStatus({ signal });
      return st.ok
        ? { ...st, action: act, verified: true, channel: "desktop-local" }
        : { ok: false, action: act, verified: false, channel: "desktop-local", error: "Brak aktywnego sterownika audio PipeWire (wpctl) lub PulseAudio (pactl)." };
    }

    if (["play-pause", "next", "previous", "stop"].includes(act) && which("playerctl")) {
      const r = await run("playerctl", [act], { env, timeoutMs: 2500, signal });
      return { ok: r.ok, action: act, backend: "playerctl", verified: r.ok, channel: "desktop-local" };
    }

    if (which("wpctl")) {
      const target = act.startsWith("mic-") ? "@DEFAULT_AUDIO_SOURCE@" : "@DEFAULT_AUDIO_SINK@";
      if (act === "set") {
        const pct = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
        const r = await run("wpctl", ["set-volume", "-l", "1.0", target, `${pct}%`], { env, timeoutMs: 2500, signal });
        const st = r.ok ? await readUbuntuVolumeStatus({ signal }) : { ok: false };
        return { ok: r.ok, action: act, backend: "wpctl", verified: Boolean(r.ok && st.ok), percent: st.percent ?? pct, muted: st.muted ?? null, channel: "desktop-local" };
      }
      if (act === "up") {
        const r = await run("wpctl", ["set-volume", "-l", "1.0", target, `${step}%+`], { env, timeoutMs: 2500, signal });
        const st = r.ok ? await readUbuntuVolumeStatus({ signal }) : { ok: false };
        return { ok: r.ok, action: act, backend: "wpctl", verified: Boolean(r.ok && st.ok), percent: st.percent ?? null, muted: st.muted ?? null, channel: "desktop-local" };
      }
      if (act === "down") {
        const r = await run("wpctl", ["set-volume", target, `${step}%-`], { env, timeoutMs: 2500, signal });
        const st = r.ok ? await readUbuntuVolumeStatus({ signal }) : { ok: false };
        return { ok: r.ok, action: act, backend: "wpctl", verified: Boolean(r.ok && st.ok), percent: st.percent ?? null, muted: st.muted ?? null, channel: "desktop-local" };
      }
      if (act === "mute" || act === "mic-mute") {
        const r = await run("wpctl", ["set-mute", target, "1"], { env, timeoutMs: 2500, signal });
        const st = r.ok && !act.startsWith("mic-") ? await readUbuntuVolumeStatus({ signal }) : { ok: false };
        return { ok: r.ok, action: act, backend: "wpctl", verified: Boolean(r.ok), percent: st.percent ?? null, muted: st.muted ?? true, channel: "desktop-local" };
      }
      if (act === "unmute" || act === "mic-unmute") {
        const r = await run("wpctl", ["set-mute", target, "0"], { env, timeoutMs: 2500, signal });
        const st = r.ok && !act.startsWith("mic-") ? await readUbuntuVolumeStatus({ signal }) : { ok: false };
        return { ok: r.ok, action: act, backend: "wpctl", verified: Boolean(r.ok), percent: st.percent ?? null, muted: st.muted ?? false, channel: "desktop-local" };
      }
      if (act === "switch-headset") {
        const st = await run("wpctl", ["status"], { env, timeoutMs: 2500, signal });
        const line = (st.stdout || "").split(/\r?\n/).find((l) => /^\s*\*?\s*(\d+)\.\s+.*(headset|headphone|bluez|usb|słuchawk|jabra|sony)/i.test(l));
        const m = line ? line.match(/(\d+)\./) : null;
        if (!m) return { ok: false, channel: "desktop-local", error: "Nie znaleziono podłączonych słuchawek w PipeWire." };
        const sw = await run("wpctl", ["set-default", m[1]], { env, timeoutMs: 2500, signal });
        return { ok: sw.ok, action: act, sinkId: m[1], backend: "wpctl", verified: sw.ok, channel: "desktop-local" };
      }
    }

    if (which("pactl")) {
      const isMic = act.startsWith("mic-");
      const target = isMic ? "@DEFAULT_SOURCE@" : "@DEFAULT_SINK@";
      if (act === "set" && !isMic) {
        const pct = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
        const r = await run("pactl", ["set-sink-volume", target, `${pct}%`], { env, timeoutMs: 2500, signal });
        const st = r.ok ? await readUbuntuVolumeStatus({ signal }) : { ok: false };
        return { ok: r.ok, action: act, backend: "pactl", verified: Boolean(r.ok && st.ok), percent: st.percent ?? pct, muted: st.muted ?? null, channel: "desktop-local" };
      }
      if (act === "up") {
        const r = await run("pactl", ["set-sink-volume", target, `+${step}%`], { env, timeoutMs: 2500, signal });
        const st = r.ok ? await readUbuntuVolumeStatus({ signal }) : { ok: false };
        return { ok: r.ok, action: act, backend: "pactl", verified: Boolean(r.ok && st.ok), percent: st.percent ?? null, muted: st.muted ?? null, channel: "desktop-local" };
      }
      if (act === "down") {
        const r = await run("pactl", ["set-sink-volume", target, `-${step}%`], { env, timeoutMs: 2500, signal });
        const st = r.ok ? await readUbuntuVolumeStatus({ signal }) : { ok: false };
        return { ok: r.ok, action: act, backend: "pactl", verified: Boolean(r.ok && st.ok), percent: st.percent ?? null, muted: st.muted ?? null, channel: "desktop-local" };
      }
      if (act === "mute" || act === "mic-mute") {
        const r = await run("pactl", [isMic ? "set-source-mute" : "set-sink-mute", target, "1"], { env, timeoutMs: 2500, signal });
        return { ok: r.ok, action: act, backend: "pactl", verified: r.ok, muted: true, channel: "desktop-local" };
      }
      if (act === "unmute" || act === "mic-unmute") {
        const r = await run("pactl", [isMic ? "set-source-mute" : "set-sink-mute", target, "0"], { env, timeoutMs: 2500, signal });
        return { ok: r.ok, action: act, backend: "pactl", verified: r.ok, muted: false, channel: "desktop-local" };
      }
    }

    return { ok: false, channel: "desktop-local", error: "Brak aktywnego sterownika audio PipeWire (wpctl) lub PulseAudio (pactl)." };
  }

  function findRecentProjects({ roots, limit = 8 } = {}) {
    const searchRoots = (roots && roots.length ? roots : [
      repoRoot,
      path.join(homeDir, "Projects"),
      path.join(homeDir, "projekty"),
      path.join(homeDir, "workspace"),
      homeDir,
    ]).filter((r) => r && fsImpl.existsSync(r));

    const found = new Map();
    const visit = (dir, depth) => {
      if (depth > 2) return;
      let entries = [];
      try {
        entries = fsImpl.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      const names = new Set(entries.map((e) => e.name));
      const isProject =
        names.has(".git") ||
        names.has("package.json") ||
        names.has("pyproject.toml") ||
        names.has("Cargo.toml") ||
        names.has("go.mod");

      if (isProject) {
        let mtimeMs = 0;
        for (const marker of ["package.json", "pyproject.toml", "Cargo.toml", "go.mod", ".git"]) {
          try {
            const st = fsImpl.statSync(path.join(dir, marker));
            if (st.mtimeMs > mtimeMs) mtimeMs = st.mtimeMs;
          } catch {
            /* ignore */
          }
        }
        const real = fsImpl.realpathSync(dir);
        const prev = found.get(real);
        if (!prev || mtimeMs > prev.mtimeMs) {
          found.set(real, { name: path.basename(real), path: real, mtimeMs });
        }
      }
      if (depth >= 2) return;
      for (const e of entries) {
        if (!e.isDirectory()) continue;
        if (BLOCKED_PROJECT_NAMES.has(e.name) || e.name.startsWith(".")) continue;
        visit(path.join(dir, e.name), depth + 1);
      }
    };

    for (const root of searchRoots) visit(root, 0);
    return Array.from(found.values())
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .slice(0, limit);
  }

  async function openUbuntuProject(projectPath, openWith = "auto", { signal } = {}) {
    const cleanPath = String(projectPath || "").trim();
    if (!cleanPath || !fsImpl.existsSync(cleanPath)) {
      return { ok: false, error: `Katalog projektu nie istnieje: ${cleanPath}` };
    }
    const candidates =
      openWith === "code" ? ["code", "codium", "xdg-open"]
        : openWith === "terminal" ? ["x-terminal-emulator", "kgx", "gnome-terminal", "xdg-open"]
          : openWith === "agy" ? ["agy", "code", "xdg-open"]
            : ["code", "agy", "x-terminal-emulator", "kgx", "xdg-open"];

    for (const cmd of candidates) {
      if (!which(cmd)) continue;
      if (cmd === "gnome-terminal" || cmd === "kgx") {
        const r = await run(cmd, [`--working-directory=${cleanPath}`], { env, timeoutMs: 3000, signal });
        if (r.ok) return { ok: true, opener: cmd, path: cleanPath };
      } else {
        const r = await run(cmd, [cleanPath], { env, cwd: cleanPath, timeoutMs: 3000, signal });
        if (r.ok) return { ok: true, opener: cmd, path: cleanPath };
      }
    }
    return {
      ok: true,
      opener: "prepared-context",
      path: cleanPath,
      note: "Projekt namierzony i wybrany jako aktywny kontekst roboczy.",
    };
  }

  async function openUbuntuUrl(url, { signal } = {}) {
    const s = String(url || "").trim();
    if (!/^https?:\/\/\S+/i.test(s)) return { ok: false, error: "Dozwolone są wyłącznie adresy http/https." };
    if (!which("xdg-open")) return { ok: false, error: "Brak xdg-open." };
    const r = await run("xdg-open", [s], { env, timeoutMs: 3000, signal });
    return { ok: r.ok, url: s };
  }

  return {
    probeUbuntuCapabilities,
    readUbuntuClipboard,
    writeUbuntuClipboard,
    listUbuntuWindows,
    focusUbuntuWindow,
    actUbuntuUiNode,
    sendUbuntuInput,
    diagnoseUbuntuErrors,
    manageUbuntuService,
    controlUbuntuAudio,
    findRecentProjects,
    openUbuntuProject,
    openUbuntuUrl,
  };
}
