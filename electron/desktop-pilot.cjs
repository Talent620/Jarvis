// === JARVIS OMNI-PILOT — Płynny aktuator pulpitu (Linux X11 / Wayland ydotool / Windows) ===
// Zapewnia ludzki, płynny ruch kursora (krzywa kubiczna ease-in-out), kliknięcia (lewy/prawy/podwójny/środkowy),
// przewijanie, przeciąganie (drag&drop), listę i przełączanie okien, wpisywanie UTF-8 (polskie znaki)
// oraz natychmiastowy sprzętowy kill-switch (abort). Zero wstrzykiwania powłoki (execFile/spawn shell:false).

const { execFile, spawnSync } = require("child_process");

function defaultRun(cmd, args, opts = {}) {
  const timeoutMs = opts.timeoutMs || 6000;
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, windowsHide: true, env: opts.env || process.env }, (err, stdout, stderr) => {
      if (err) {
        resolve({ ok: false, code: err.code || "err", stdout: String(stdout || ""), stderr: String(stderr || err.message || "") });
        return;
      }
      resolve({ ok: true, code: 0, stdout: String(stdout || ""), stderr: String(stderr || "") });
    });
  });
}

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Pure: wygeneruj płynną trajektorię kursora (cubic ease-in-out z minimalnym organicznym łukiem),
 * żeby ruch myszy wyglądał naturalnie i widowiskowo zamiast nagłego teleportu.
 */
function computeSmoothPath(x0, y0, x1, y1, steps = 16) {
  const n = Math.max(1, Math.min(40, Math.round(steps)));
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 4 || n === 1) return [{ x: Math.round(x1), y: Math.round(y1) }];
  // Delikatny, naturalny łuk (max 14 px), prostopadły do wektora ruchu
  const arc = Math.min(14, dist * 0.045);
  const nx = -dy / dist;
  const ny = dx / dist;
  const pts = [];
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    // Cubic ease-in-out
    const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const bend = Math.sin(Math.PI * t) * arc;
    pts.push({
      x: Math.round(x0 + dx * e + nx * bend),
      y: Math.round(y0 + dy * e + ny * bend),
    });
  }
  pts[pts.length - 1] = { x: Math.round(x1), y: Math.round(y1) };
  return pts;
}

/** Pure: zamień nazwany punkt ekranu (środek, rogi, pasek) na współrzędne pikselowe. */
function resolveNamedPoint(preset, width, height) {
  const w = Math.max(320, Number(width) || 1920);
  const h = Math.max(240, Number(height) || 1080);
  const p = String(preset || "").toLowerCase().trim();
  const map = {
    center: { x: Math.round(w * 0.5), y: Math.round(h * 0.5) },
    "top-left": { x: Math.round(w * 0.06), y: Math.round(h * 0.06) },
    "top-right": { x: Math.round(w * 0.94), y: Math.round(h * 0.06) },
    "bottom-left": { x: Math.round(w * 0.06), y: Math.round(h * 0.94) },
    "bottom-right": { x: Math.round(w * 0.94), y: Math.round(h * 0.94) },
    topbar: { x: Math.round(w * 0.5), y: Math.round(h * 0.025) },
    dock: { x: Math.round(w * 0.5), y: Math.round(h * 0.96) },
    left: { x: Math.round(w * 0.08), y: Math.round(h * 0.5) },
    right: { x: Math.round(w * 0.92), y: Math.round(h * 0.5) },
  };
  return map[p] || null;
}

/** Pure: ogranicz punkt do obszaru ekranu. */
function clampPoint(x, y, width, height) {
  const maxX = Math.max(0, (Number(width) || 1920) - 1);
  const maxY = Math.max(0, (Number(height) || 1080) - 1);
  return {
    x: Math.max(0, Math.min(maxX, Math.round(Number(x) || 0))),
    y: Math.max(0, Math.min(maxY, Math.round(Number(y) || 0))),
  };
}

/** Wszystkie akcje okna obsługiwane przez manageWindow (wspólne dla Electron IPC, narzędzi i MCP). */
const WINDOW_ACTIONS = [
  "focus", "move_monitor", "move_workspace", "minimize", "maximize", "restore",
  "close", "fullscreen", "unfullscreen", "pin_top", "unpin_top",
  "snap_left", "snap_right", "snap_top", "snap_bottom",
  "snap_top_left", "snap_top_right", "snap_bottom_left", "snap_bottom_right",
  "center", "move_resize", "show_desktop",
];

/** Układy wielu okien obsługiwane przez arrangeWindows. */
const WINDOW_LAYOUTS = ["side_by_side", "grid", "columns", "rows", "cascade", "focus", "spread_monitors"];

function normMonitor(monitor) {
  const m = monitor || {};
  return {
    x: Math.round(Number(m.x) || 0),
    y: Math.round(Number(m.y) || 0),
    width: Math.max(320, Math.round(Number(m.width) || 1920)),
    height: Math.max(240, Math.round(Number(m.height) || 1080)),
  };
}

/**
 * Pure: prostokąt docelowy okna dla akcji przyciągania (snap/center/move_resize) w obrębie monitora.
 * Zwraca null dla akcji, które nie zmieniają geometrii.
 */
function computeSnapRect(action, monitor, opts = {}) {
  const mon = normMonitor(monitor);
  const X = mon.x;
  const Y = mon.y;
  const W = mon.width;
  const H = mon.height;
  const halfW = Math.floor(W / 2);
  const halfH = Math.floor(H / 2);
  switch (String(action || "")) {
    case "snap_left": return { x: X, y: Y, width: halfW, height: H };
    case "snap_right": return { x: X + halfW, y: Y, width: W - halfW, height: H };
    case "snap_top": return { x: X, y: Y, width: W, height: halfH };
    case "snap_bottom": return { x: X, y: Y + halfH, width: W, height: H - halfH };
    case "snap_top_left": return { x: X, y: Y, width: halfW, height: halfH };
    case "snap_top_right": return { x: X + halfW, y: Y, width: W - halfW, height: halfH };
    case "snap_bottom_left": return { x: X, y: Y + halfH, width: halfW, height: H - halfH };
    case "snap_bottom_right": return { x: X + halfW, y: Y + halfH, width: W - halfW, height: H - halfH };
    case "center": {
      const w = Math.round(W * 0.7);
      const h = Math.round(H * 0.75);
      return { x: X + Math.round((W - w) / 2), y: Y + Math.round((H - h) / 2), width: w, height: h };
    }
    case "move_resize": {
      const w = Math.max(200, Math.min(W, Math.round(Number(opts.width) || Math.round(W * 0.6))));
      const h = Math.max(150, Math.min(H, Math.round(Number(opts.height) || Math.round(H * 0.6))));
      const rawX = opts.x != null && Number.isFinite(Number(opts.x)) ? Math.round(Number(opts.x)) : X + Math.round((W - w) / 2);
      const rawY = opts.y != null && Number.isFinite(Number(opts.y)) ? Math.round(Number(opts.y)) : Y + Math.round((H - h) / 2);
      return { x: rawX, y: rawY, width: w, height: h };
    }
    default:
      return null;
  }
}

/** Pure: prostokąty dla układu wielu okien na jednym monitorze (side_by_side, grid, columns, rows, cascade). */
function computeLayoutRects(layout, monitor, count) {
  const mon = normMonitor(monitor);
  const n = Math.max(1, Math.min(12, Math.round(Number(count) || 1)));
  const L = String(layout || "grid");
  const out = [];
  if (n === 1) return [{ x: mon.x, y: mon.y, width: mon.width, height: mon.height }];
  if (L === "side_by_side" || L === "columns" || (L === "grid" && n === 2)) {
    const cols = L === "side_by_side" ? Math.min(n, 2) : n;
    const colW = Math.floor(mon.width / cols);
    for (let i = 0; i < Math.min(n, cols); i++) {
      out.push({ x: mon.x + i * colW, y: mon.y, width: i === cols - 1 ? mon.width - colW * (cols - 1) : colW, height: mon.height });
    }
    return out;
  }
  if (L === "rows") {
    const rowH = Math.floor(mon.height / n);
    for (let i = 0; i < n; i++) {
      out.push({ x: mon.x, y: mon.y + i * rowH, width: mon.width, height: i === n - 1 ? mon.height - rowH * (n - 1) : rowH });
    }
    return out;
  }
  if (L === "cascade") {
    const w = Math.round(mon.width * 0.62);
    const h = Math.round(mon.height * 0.62);
    const step = Math.max(28, Math.min(60, Math.floor((mon.height - h) / Math.max(1, n - 1))));
    for (let i = 0; i < n; i++) out.push({ x: mon.x + 30 + i * step, y: mon.y + 30 + i * step, width: w, height: h });
    return out;
  }
  // grid (domyślnie): 3 okna = lewa połowa + prawa góra/dół; 4+ = siatka kolumn × wierszy
  if (n === 3) {
    const halfW = Math.floor(mon.width / 2);
    const halfH = Math.floor(mon.height / 2);
    return [
      { x: mon.x, y: mon.y, width: halfW, height: mon.height },
      { x: mon.x + halfW, y: mon.y, width: mon.width - halfW, height: halfH },
      { x: mon.x + halfW, y: mon.y + halfH, width: mon.width - halfW, height: mon.height - halfH },
    ];
  }
  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  const cw = Math.floor(mon.width / cols);
  const rh = Math.floor(mon.height / rows);
  for (let i = 0; i < n; i++) {
    const c = i % cols;
    const r = Math.floor(i / cols);
    out.push({
      x: mon.x + c * cw,
      y: mon.y + r * rh,
      width: c === cols - 1 ? mon.width - cw * (cols - 1) : cw,
      height: r === rows - 1 ? mon.height - rh * (rows - 1) : rh,
    });
  }
  return out;
}

/** Pure: czy rzeczywista geometria okna jest zgodna z docelową (tolerancja na dekoracje/pasek GNOME). */
function rectMatches(actual, target, tolerance = 90) {
  if (!actual || !target) return false;
  const keys = ["x", "y", "width", "height"];
  return keys.every((k) => Number.isFinite(Number(actual[k])) && Math.abs(Number(actual[k]) - Number(target[k])) <= tolerance);
}

const SENSITIVE_WINDOW_RE = /(password|hasło|haslo|polkit|authentication|uwierzyteln|keyring|ssh-askpass|2fa|otp)/i;

// Linux input-event keycodes (ydotool key) — fallback skrótów na GNOME Wayland, gdzie wtype nie działa.
const LINUX_KEYCODES = {
  ctrl: 29, shift: 42, alt: 56, super: 125, logo: 125,
  enter: 28, escape: 1, tab: 15, space: 57, backspace: 14, delete: 111, print: 99,
  up: 103, down: 108, left: 105, right: 106, home: 102, end: 107, pageup: 104, pagedown: 109,
  f1: 59, f2: 60, f3: 61, f4: 62, f5: 63, f6: 64, f7: 65, f8: 66, f9: 67, f10: 68, f11: 87, f12: 88,
  minus: 12, plus: 13, equal: 13,
  a: 30, b: 48, c: 46, d: 32, e: 18, f: 33, g: 34, h: 35, i: 23, j: 36, k: 37, l: 38, m: 50,
  n: 49, o: 24, p: 25, q: 16, r: 19, s: 31, t: 20, u: 22, v: 47, w: 17, x: 45, y: 21, z: 44,
  1: 2, 2: 3, 3: 4, 4: 5, 5: 6, 6: 7, 7: 8, 8: 9, 9: 10, 0: 11,
};

/**
 * Skróty dostępne dla refleksu głosowego / narzędzia desktop_hotkey bez podawania tytułu okna.
 * Obejmuje edycję, przeglądarkę, zarządzanie oknami i obszarami roboczymi GNOME oraz klawisze F1–F12.
 * Celowo POMIJA skróty zabijające sesję (ctrl+alt+delete, ctrl+alt+backspace) — te wymagają człowieka.
 */
const GLOBAL_HOTKEY_ALLOWLIST = new Set([
  // edycja i aplikacje
  "ctrl+c", "ctrl+v", "ctrl+x", "ctrl+z", "ctrl+y", "ctrl+shift+z", "ctrl+s", "ctrl+shift+s", "ctrl+a",
  "ctrl+t", "ctrl+shift+t", "ctrl+w", "ctrl+shift+w", "ctrl+n", "ctrl+shift+n", "ctrl+o", "ctrl+p", "ctrl+q",
  "ctrl+tab", "ctrl+shift+tab", "ctrl+f", "ctrl+h", "ctrl+l", "ctrl+r", "ctrl+shift+r", "ctrl+d", "ctrl+e", "ctrl+k",
  "ctrl+home", "ctrl+end", "ctrl+plus", "ctrl+minus", "ctrl+0", "ctrl+shift+c", "ctrl+shift+v",
  "ctrl+1", "ctrl+2", "ctrl+3", "ctrl+4", "ctrl+5", "ctrl+6", "ctrl+7", "ctrl+8", "ctrl+9",
  // okna i przełączanie
  "alt+tab", "alt+shift+tab", "alt+left", "alt+right", "alt+f4", "alt+f7", "alt+f8", "alt+f9", "alt+f10", "alt+space",
  "super", "super+h", "super+d", "super+a", "super+s", "super+v", "super+l", "super+tab",
  "super+up", "super+down", "super+left", "super+right",
  "super+shift+up", "super+shift+down", "super+shift+left", "super+shift+right",
  "super+pageup", "super+pagedown", "super+shift+pageup", "super+shift+pagedown",
  "super+home", "super+end",
  "super+1", "super+2", "super+3", "super+4", "super+5", "super+6", "super+7", "super+8", "super+9",
  "ctrl+alt+t", "ctrl+alt+left", "ctrl+alt+right", "ctrl+alt+up", "ctrl+alt+down",
  "print", "shift+print", "alt+print",
  // nawigacja
  "enter", "escape", "tab", "shift+tab", "space", "backspace", "delete",
  "up", "down", "left", "right", "home", "end", "pageup", "pagedown",
  "shift+up", "shift+down", "shift+left", "shift+right", "shift+home", "shift+end",
  "f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "f10", "f11", "f12", "ctrl+f5", "shift+f10",
]);

/** Pure: zamień skrót (np. "super+left") na sekwencję ydotool key (np. ["125:1","105:1","105:0","125:0"]). */
function comboToYdotoolKeys(combo) {
  const parts = String(combo || "").toLowerCase().split("+").map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return null;
  const codes = [];
  for (const p of parts) {
    const code = LINUX_KEYCODES[p];
    if (code == null) return null;
    codes.push(code);
  }
  return [...codes.map((c) => `${c}:1`), ...codes.slice().reverse().map((c) => `${c}:0`)];
}

function createDesktopPilot(deps = {}) {
  const platform = deps.platform || process.platform;
  const env = deps.env || process.env;
  const run = deps.run || defaultRun;
  const sleep = deps.sleep || defaultSleep;
  const getScreenSize = deps.getScreenSize || (() => ({ width: 1920, height: 1080 }));
  const getCursorPoint = deps.getCursorPoint || null;
  const clipboard = deps.clipboard || null;

  let abortSeq = 0;
  let activeMouseButton = 0;
  let activeKeyInput = false;

  /** Natychmiastowe przerwanie każdego trwającego ruchu/akcji (kill-switch Ctrl+Alt+X) ze zwolnieniem przytrzymanych przycisków/klawiszy. */
  function abort() {
    abortSeq++;
    if (platform === "linux") {
      if (activeMouseButton > 0) {
        const btn = activeMouseButton;
        activeMouseButton = 0;
        const cmd = isWayland() ? "ydotool" : "xdotool";
        const args = isWayland() ? ["click", "0x80"] : ["mouseup", String(btn)];
        try { void run(cmd, args, { env, timeoutMs: 1500 }); } catch { /* ignore */ }
      }
      if (activeKeyInput) {
        activeKeyInput = false;
        if (!isWayland()) {
          try {
            void run("xdotool", ["keyup", "Shift_L", "Shift_R", "Control_L", "Control_R", "Alt_L", "Alt_R"], { env, timeoutMs: 1500 });
          } catch { /* ignore */ }
        }
      }
    }
    return { ok: true, seq: abortSeq };
  }

  function isWayland() {
    return platform === "linux" && (env.XDG_SESSION_TYPE === "wayland" || (!!env.WAYLAND_DISPLAY && !env.DISPLAY));
  }

  async function cursorPosition() {
    if (getCursorPoint) {
      try {
        const pt = getCursorPoint();
        if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)) return { ok: true, x: Math.round(pt.x), y: Math.round(pt.y) };
      } catch {
        /* fallback */
      }
    }
    if (platform === "linux" && !isWayland()) {
      const r = await run("xdotool", ["getmouselocation", "--shell"], { env });
      if (r.ok) {
        const mx = /^X=(-?\d+)/m.exec(r.stdout);
        const my = /^Y=(-?\d+)/m.exec(r.stdout);
        if (mx && my) return { ok: true, x: Number(mx[1]), y: Number(my[1]) };
      }
    }
    const sz = getScreenSize();
    return { ok: true, x: Math.round(sz.width / 2), y: Math.round(sz.height / 2), estimated: true };
  }

  /** Pojedynczy natychmiastowy skok kursora do (x, y) — bez powłoki. */
  async function setCursorRaw(x, y) {
    if (platform === "linux") {
      if (isWayland()) {
        const r = await run("ydotool", ["mousemove", "--absolute", "-x", String(x), "-y", String(y)], { env });
        return r.ok ? "ok" : r.code === "ENOENT" ? "err:wayland-ydotool-missing" : `err:${r.code}`;
      }
      const r = await run("xdotool", ["mousemove", "--sync", String(x), String(y)], { env });
      return r.ok ? "ok" : r.code === "ENOENT" ? "err:linux-xdotool-missing" : `err:${r.code}`;
    }
    if (platform === "win32") {
      const ps = `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(${x},${y})`;
      const r = await run("powershell", ["-NoProfile", "-Command", ps], { env });
      return r.ok ? "ok" : `err:${r.code}`;
    }
    return "err:unsupported";
  }

  /** Płynny ruch kursora z możliwością przerwania w każdym kroku. */
  async function glideTo(targetX, targetY, opts = {}) {
    const mySeq = abortSeq;
    const sz = getScreenSize();
    const dest = clampPoint(targetX, targetY, sz.width, sz.height);
    const smooth = opts.smooth !== false;
    const start = await cursorPosition();
    if (!smooth) {
      if (!start.estimated && start.x === dest.x && start.y === dest.y) {
        return { ok: true, x: dest.x, y: dest.y };
      }
      const status = await setCursorRaw(dest.x, dest.y);
      return status === "ok" ? { ok: true, x: dest.x, y: dest.y } : { ok: false, error: status };
    }
    const steps = opts.steps || 14;
    const stepDelayMs = opts.stepDelayMs ?? 10;
    const path = computeSmoothPath(start.x, start.y, dest.x, dest.y, steps);
    let lastX = start.estimated ? NaN : Math.round(start.x);
    let lastY = start.estimated ? NaN : Math.round(start.y);
    for (const pt of path) {
      if (mySeq !== abortSeq) return { ok: false, error: "err:aborted" };
      if (pt.x === lastX && pt.y === lastY) continue;
      lastX = pt.x;
      lastY = pt.y;
      const status = await setCursorRaw(pt.x, pt.y);
      if (status !== "ok") return { ok: false, error: status };
      if (stepDelayMs > 0) await sleep(stepDelayMs);
    }
    return { ok: true, x: dest.x, y: dest.y };
  }

  /**
   * Przesuń kursor:
   *  - mode: "relative" (dx, dy)
   *  - mode: "absolute" (x, y)
   *  - mode: "named" (preset: center | top-left | top-right | bottom-left | bottom-right | dock | topbar)
   */
  async function moveCursor(payload = {}) {
    const sz = getScreenSize();
    const mode = String(payload.mode || "relative");
    const smooth = payload.smooth !== false;
    if (mode === "named") {
      const pt = resolveNamedPoint(payload.preset, sz.width, sz.height);
      if (!pt) return { ok: false, error: "err:unknown-preset" };
      return glideTo(pt.x, pt.y, { smooth, steps: payload.steps, stepDelayMs: payload.stepDelayMs });
    }
    if (mode === "absolute") {
      if (!Number.isFinite(Number(payload.x)) || !Number.isFinite(Number(payload.y))) {
        return { ok: false, error: "err:coordinates" };
      }
      return glideTo(Number(payload.x), Number(payload.y), { smooth, steps: payload.steps, stepDelayMs: payload.stepDelayMs });
    }
    // relative
    const dx = Number(payload.dx) || 0;
    const dy = Number(payload.dy) || 0;
    if (dx === 0 && dy === 0) return { ok: false, error: "err:empty-delta" };
    const start = await cursorPosition();
    return glideTo(start.x + dx, start.y + dy, { smooth, steps: payload.steps, stepDelayMs: payload.stepDelayMs });
  }

  /** Kliknięcie myszą (left | double | right | middle), opcjonalnie z płynnym dojazdem do (x, y). */
  async function mouseAction(payload = {}) {
    const mySeq = abortSeq;
    const action = String(payload.action || "click").toLowerCase();
    if (!["click", "left", "double", "right", "middle"].includes(action)) {
      return { ok: false, error: "err:unknown-action" };
    }
    if (payload.x !== undefined && payload.y !== undefined && Number.isFinite(Number(payload.x)) && Number.isFinite(Number(payload.y))) {
      const mv = await glideTo(Number(payload.x), Number(payload.y), { smooth: payload.smooth !== false, steps: payload.steps, stepDelayMs: payload.stepDelayMs });
      if (!mv.ok) return mv;
    }
    if (mySeq !== abortSeq) return { ok: false, error: "err:aborted" };

    if (platform === "linux") {
      if (isWayland()) {
        const codeMap = { click: ["0xC0"], left: ["0xC0"], double: ["--repeat", "2", "0xC0"], right: ["0xC1"], middle: ["0xC2"] };
        const r = await run("ydotool", ["click", ...codeMap[action]], { env });
        return r.ok ? { ok: true, action } : { ok: false, error: r.code === "ENOENT" ? "err:wayland-ydotool-missing" : `err:${r.code}` };
      }
      const xdoMap = {
        click: ["click", "1"],
        left: ["click", "1"],
        double: ["click", "--repeat", "2", "--delay", "70", "1"],
        right: ["click", "3"],
        middle: ["click", "2"],
      };
      const r = await run("xdotool", xdoMap[action], { env });
      return r.ok ? { ok: true, action } : { ok: false, error: r.code === "ENOENT" ? "err:linux-xdotool-missing" : `err:${r.code}` };
    }
    if (platform === "win32") {
      const seq =
        action === "right"
          ? "[J.M]::mouse_event(0x08,0,0,0,0); [J.M]::mouse_event(0x10,0,0,0,0)"
          : action === "middle"
            ? "[J.M]::mouse_event(0x20,0,0,0,0); [J.M]::mouse_event(0x40,0,0,0,0)"
            : action === "double"
              ? "[J.M]::mouse_event(0x02,0,0,0,0); [J.M]::mouse_event(0x04,0,0,0,0); Start-Sleep -Milliseconds 60; [J.M]::mouse_event(0x02,0,0,0,0); [J.M]::mouse_event(0x04,0,0,0,0)"
              : "[J.M]::mouse_event(0x02,0,0,0,0); [J.M]::mouse_event(0x04,0,0,0,0)";
      const ps = `Add-Type -Name M -Namespace J -MemberDefinition '[DllImport("user32.dll")]public static extern void mouse_event(int f,int x,int y,int d,int e);'; ${seq}`;
      const r = await run("powershell", ["-NoProfile", "-Command", ps], { env });
      return r.ok ? { ok: true, action } : { ok: false, error: `err:${r.code}` };
    }
    return { ok: false, error: "err:unsupported" };
  }

  /** Przewijanie kółkiem myszy: up | down | left | right, amount 1..20. */
  async function scroll(payload = {}) {
    const dir = String(payload.direction || "down").toLowerCase();
    const amount = Math.max(1, Math.min(20, Math.round(Number(payload.amount) || 5)));
    if (!["up", "down", "left", "right"].includes(dir)) return { ok: false, error: "err:unknown-direction" };
    if (platform === "linux") {
      if (isWayland()) {
        const yDelta = dir === "up" ? amount : dir === "down" ? -amount : 0;
        const xDelta = dir === "right" ? amount : dir === "left" ? -amount : 0;
        const r = await run("ydotool", ["mousemove", "-w", "--", String(xDelta), String(yDelta)], { env });
        return r.ok ? { ok: true, direction: dir, amount } : { ok: false, error: r.code === "ENOENT" ? "err:wayland-ydotool-missing" : `err:${r.code}` };
      }
      const btn = { up: "4", down: "5", left: "6", right: "7" }[dir];
      const r = await run("xdotool", ["click", "--repeat", String(amount), "--delay", "25", btn], { env });
      return r.ok ? { ok: true, direction: dir, amount } : { ok: false, error: r.code === "ENOENT" ? "err:linux-xdotool-missing" : `err:${r.code}` };
    }
    if (platform === "win32") {
      const horiz = dir === "left" || dir === "right";
      const flag = horiz ? "0x01000" : "0x0800";
      const wheel = (dir === "up" || dir === "right" ? 120 : -120) * amount;
      const ps = `Add-Type -Name M -Namespace J -MemberDefinition '[DllImport("user32.dll")]public static extern void mouse_event(int f,int x,int y,int d,int e);'; [J.M]::mouse_event(${flag},0,0,${wheel},0)`;
      const r = await run("powershell", ["-NoProfile", "-Command", ps], { env });
      return r.ok ? { ok: true, direction: dir, amount } : { ok: false, error: `err:${r.code}` };
    }
    return { ok: false, error: "err:unsupported" };
  }

  /** Płynne przeciągnięcie elementu (drag & drop) z (x1, y1) do (x2, y2). */
  async function drag(payload = {}) {
    const mySeq = abortSeq;
    const x1 = Number(payload.x1);
    const y1 = Number(payload.y1);
    const x2 = Number(payload.x2);
    const y2 = Number(payload.y2);
    if (![x1, y1, x2, y2].every(Number.isFinite)) return { ok: false, error: "err:coordinates" };
    if (platform !== "linux") return { ok: false, error: "err:unsupported" };
    const start = await glideTo(x1, y1, { smooth: true, steps: 8, stepDelayMs: payload.stepDelayMs });
    if (!start.ok) return start;
    if (isWayland()) {
      const down = await run("ydotool", ["click", "0x40"], { env });
      if (!down.ok) return { ok: false, error: down.code === "ENOENT" ? "err:wayland-ydotool-missing" : `err:${down.code}` };
      activeMouseButton = 1;
      try {
        const move = await glideTo(x2, y2, { smooth: true, steps: 14, stepDelayMs: payload.stepDelayMs ?? 12 });
        if (!move.ok || mySeq !== abortSeq) return { ok: false, error: "err:aborted" };
        return { ok: true, from: { x: x1, y: y1 }, to: { x: x2, y: y2 } };
      } finally {
        activeMouseButton = 0;
        await run("ydotool", ["click", "0x80"], { env });
      }
    }
    const down = await run("xdotool", ["mousedown", "1"], { env });
    if (!down.ok) return { ok: false, error: down.code === "ENOENT" ? "err:linux-xdotool-missing" : `err:${down.code}` };
    activeMouseButton = 1;
    try {
      const move = await glideTo(x2, y2, { smooth: true, steps: 14, stepDelayMs: payload.stepDelayMs ?? 12 });
      if (!move.ok || mySeq !== abortSeq) return { ok: false, error: "err:aborted" };
      return { ok: true, from: { x: x1, y: y1 }, to: { x: x2, y: y2 } };
    } finally {
      activeMouseButton = 0;
      await run("xdotool", ["mouseup", "1"], { env });
    }
  }

  /** Lista widocznych okien pulpitu (Linux wmctrl/xdotool lub Windows Get-Process). */
  async function listWindows() {
    if (platform === "linux") {
      // Wayland + JARVIS GNOME Bridge: natywna lista WSZYSTKICH okien (wmctrl widzi tylko XWayland).
      if (isWayland()) {
        const bridgeWins = await callGnomeBridge("GetWindows");
        if (Array.isArray(bridgeWins) && bridgeWins.length > 0) {
          const windows = bridgeWins
            .map((w) => ({
              id: `gnome:${w.id}`,
              title: String(w.title || w.wmClass || "").trim(),
              wmClass: w.wmClass || undefined,
              monitor: w.monitor,
              workspace: w.workspace,
              active: w.active === true,
              minimized: w.minimized === true,
            }))
            .filter((w) => w.title);
          if (windows.length > 0) return { ok: true, windows: windows.slice(0, 40), backend: "gnome-bridge" };
        }
      }
      // wmctrl -lx zwraca: 0x03200007  0 wmClass.Class host Tytuł okna (np. featherpad.featherpad)
      const wmx = await run("wmctrl", ["-lx"], { env });
      if (wmx.ok && wmx.stdout.trim()) {
        const windows = wmx.stdout
          .trim()
          .split(/\r?\n/)
          .map((line) => {
            const m = line.match(/^(\S+)\s+(-?\d+)\s+(\S+\.\S+|N\/A)\s+\S+\s+(.+)$/);
            return m ? { id: m[1], wmClass: m[3], title: m[4].trim() } : null;
          })
          .filter((x) => x && x.title);
        if (windows.length > 0) return { ok: true, windows: windows.slice(0, 40) };
      }
      // wmctrl -l zwraca: 0x03200007  0 hostname Tytuł okna
      const wm = await run("wmctrl", ["-l"], { env });
      if (wm.ok && wm.stdout.trim()) {
        const windows = wm.stdout
          .trim()
          .split(/\r?\n/)
          .map((line) => {
            const m = line.match(/^(\S+)\s+(-?\d+)\s+\S+\s+(.+)$/);
            return m ? { id: m[1], title: m[3].trim() } : null;
          })
          .filter((x) => x && x.title);
        return { ok: true, windows: windows.slice(0, 40) };
      }
      if (!isWayland()) {
        const srch = await run("xdotool", ["search", "--onlyvisible", "--name", "."], { env });
        if (srch.ok) {
          const ids = srch.stdout.trim().split(/\r?\n/).filter((id) => /^\d+$/.test(id)).slice(0, 25);
          const windows = [];
          for (const id of ids) {
            const nm = await run("xdotool", ["getwindowname", id], { env });
            if (nm.ok && nm.stdout.trim()) windows.push({ id, title: nm.stdout.trim() });
          }
          return { ok: true, windows };
        }
      }
      if (isWayland()) {
        const atspiPy = "import json,gi; gi.require_version('Atspi','2.0'); from gi.repository import Atspi; d=Atspi.get_desktop(0); out=[]\nfor i in range(d.get_child_count() if d else 0):\n a=d.get_child_at_index(i)\n for j in range(a.get_child_count() if a else 0):\n  w=a.get_child_at_index(j); t=(w.get_name() or '').strip()\n  if t: out.append({'id':f'atspi:{i}:{j}','title':t[:140]})\nprint(json.dumps(out[:40]))";
        const atRes = await run("python3", ["-c", atspiPy], { env, timeoutMs: 2500 });
        if (atRes.ok && atRes.stdout.trim()) {
          try {
            const parsed = JSON.parse(atRes.stdout.trim());
            if (Array.isArray(parsed) && parsed.length > 0) return { ok: true, windows: parsed };
          } catch {
            /* fallback to err:wayland-window-list */
          }
        }
      }
      return { ok: false, windows: [], error: isWayland() ? "err:wayland-window-list" : "err:linux-xdotool-missing" };
    }
    if (platform === "win32") {
      const ps = `Get-Process | Where-Object { $_.MainWindowTitle } | Select-Object -First 30 Id,MainWindowTitle | ConvertTo-Json -Compress`;
      const r = await run("powershell", ["-NoProfile", "-Command", ps], { env });
      if (!r.ok) return { ok: false, windows: [], error: `err:${r.code}` };
      try {
        const parsed = JSON.parse(r.stdout || "[]");
        const arr = Array.isArray(parsed) ? parsed : [parsed];
        return { ok: true, windows: arr.map((x) => ({ id: String(x.Id), title: String(x.MainWindowTitle || "") })).filter((x) => x.title) };
      } catch {
        return { ok: true, windows: [] };
      }
    }
    return { ok: false, windows: [], error: "err:unsupported" };
  }

  /** Mapa bezpiecznych aliasów nazw okien (PL/EN) dla pewniejszego przełączania fokusu na X11/LXQt/Openbox. */
  const WINDOW_FOCUS_ALIASES = {
    terminal: ["qterminal", "lxterminal", "xfce4-terminal", "gnome-terminal", "konsole", "alacritty", "kitty", "xterm", "terminal", "bash", "zsh"],
    konsola: ["qterminal", "lxterminal", "xfce4-terminal", "gnome-terminal", "konsole", "xterm", "terminal", "bash"],
    przeglądarka: ["firefox", "chromium", "chrome", "brave", "vivaldi", "edge", "epiphany"],
    przegladarka: ["firefox", "chromium", "chrome", "brave", "vivaldi", "edge", "epiphany"],
    browser: ["firefox", "chromium", "chrome", "brave", "vivaldi", "edge", "epiphany"],
    pliki: ["pcmanfm", "thunar", "nautilus", "dolphin", "nemo"],
    "menedżer plików": ["pcmanfm", "thunar", "nautilus", "dolphin", "nemo"],
    explorer: ["pcmanfm", "thunar", "nautilus", "dolphin", "nemo"],
    edytor: ["code", "vscode", "vscodium", "cursor", "antigravity", "geany", "kate"],
    kod: ["code", "vscode", "vscodium", "cursor", "antigravity", "geany", "kate"],
    kalkulator: ["qalculate", "galculator", "gnome-calculator", "kcalc", "calc"],
  };

  /** Przełącz fokus na okno pasujące do zapytania (np. "firefox", "code", "terminal"). */
  async function focusWindow(query) {
    const q = String(query || "").trim().toLowerCase();
    if (!q) return { ok: false, error: "err:empty" };
    const listed = await listWindows();
    if (!listed.ok) return { ok: false, error: listed.error };
    const matchesNeedle = (w, needle) => `${w.title} ${w.wmClass || ""}`.toLowerCase().includes(needle);
    let hit = listed.windows.find((w) => matchesNeedle(w, q));
    if (!hit) {
      const aliasList = WINDOW_FOCUS_ALIASES[q] || Object.entries(WINDOW_FOCUS_ALIASES).reduce((acc, [k, vals]) => {
        if (q.includes(k) || k.includes(q)) return acc.concat(vals);
        return acc;
      }, []);
      if (aliasList.length > 0) {
        hit = listed.windows.find((w) => aliasList.some((a) => matchesNeedle(w, a)));
      }
    }
    if (!hit) return { ok: false, error: "err:window-not-found" };
    if (SENSITIVE_WINDOW_RE.test(`${hit.title} ${hit.wmClass || ""}`)) {
      return { ok: false, error: "err:riskguard-blocked" };
    }
    if (platform === "linux") {
      if (String(hit.id).startsWith("gnome:")) {
        const act = await callGnomeBridge("ActivateWindow", [String(hit.id).slice(6)]);
        if (act && act.ok) return { ok: true, window: hit, backend: "gnome-bridge" };
      }
      if (String(hit.id).startsWith("atspi:")) {
        const [, ai, wi] = String(hit.id).split(":");
        const focusPy = "import json,sys,gi; gi.require_version('Atspi','2.0'); from gi.repository import Atspi; d=Atspi.get_desktop(0); w=d.get_child_at_index(int(sys.argv[1])).get_child_at_index(int(sys.argv[2])); c=w.get_component_iface(); print('1' if (c and c.grab_focus()) else '0')";
        const atRes = await run("python3", ["-c", focusPy, ai, wi], { env, timeoutMs: 2500 });
        if (atRes.ok && atRes.stdout.trim() === "1") return { ok: true, window: hit };
      }
      // Zdejmij minimalizację i zwinięcie (Openbox/LXQt ignoruje samo wmctrl -ia na oknach HIDDEN).
      await run("wmctrl", ["-i", "-r", hit.id, "-b", "remove,hidden,shaded"], { env });
      await run("xdotool", ["windowmap", hit.id], { env });
      const wm = await run("wmctrl", ["-i", "-a", hit.id], { env });
      await run("xdotool", ["windowraise", hit.id], { env });
      const xdo = await run("xdotool", ["windowactivate", "--sync", hit.id], { env });
      if (wm.ok || xdo.ok) {
        return { ok: true, window: hit };
      }
      const focused = await run("xdotool", ["windowfocus", "--sync", hit.id], { env });
      if (focused.ok) return { ok: true, window: hit };
      const wmCheck = await run("wmctrl", ["-m"], { env });
      if (!wmCheck.ok) return { ok: false, error: "err:no-window-manager" };
      return { ok: false, error: `err:${xdo.code}` };
    }
    if (platform === "win32") {
      const b64 = Buffer.from(hit.title, "utf8").toString("base64");
      const ps = `$t=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64}')); (New-Object -ComObject WScript.Shell).AppActivate($t) | Out-Null`;
      const r = await run("powershell", ["-NoProfile", "-Command", ps], { env });
      return r.ok ? { ok: true, window: hit } : { ok: false, error: `err:${r.code}` };
    }
    return { ok: false, error: "err:unsupported" };
  }

  /** Wpisz tekst z pełnym wsparciem UTF-8 (polskie znaki ą/ć/ę/ł/ń/ó/ś/ź/ż) przez bezpieczny schowek + Ctrl+V (z przywróceniem schowka). */
  async function typeUnicode(text) {
    const s = String(text || "");
    if (!s || s.length > 4000) return { ok: false, error: "err:invalid-text" };
    if (platform === "linux" && isWayland()) {
      activeKeyInput = true;
      try {
        const wt = await run("wtype", ["--", s], { env });
        if (wt.ok) return { ok: true, chars: s.length };
      } finally {
        activeKeyInput = false;
      }
    }
    if (clipboard) {
      const prev = clipboard.readText ? clipboard.readText() : "";
      clipboard.writeText(s);
      let pasteRes;
      activeKeyInput = true;
      try {
        if (platform === "linux") {
          pasteRes = isWayland()
            ? await run("ydotool", ["key", "29:1", "47:1", "47:0", "29:0"], { env })
            : await run("xdotool", ["key", "--clearmodifiers", "ctrl+v"], { env });
        } else if (platform === "win32") {
          const ps = `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^v')`;
          pasteRes = await run("powershell", ["-NoProfile", "-Command", ps], { env });
        } else {
          return { ok: false, error: "err:unsupported" };
        }
        await sleep(220);
      } finally {
        activeKeyInput = false;
        try { if (clipboard.writeText) clipboard.writeText(prev); } catch { /* ignore */ }
      }
      if (pasteRes.ok) return { ok: true, chars: s.length };
      if (platform === "linux" && pasteRes.code === "ENOENT") {
        return { ok: false, error: isWayland() ? "err:wayland-ydotool-missing" : "err:linux-xdotool-missing" };
      }
      return { ok: false, error: `err:${pasteRes.code}` };
    }
    if (platform === "linux" && !isWayland()) {
      // Bezpieczny fallback UTF-8 przez xclip (stdio ignore dla stdout/stderr, aby nie blokowac selekcji X11)
      let prevClip = "";
      let hasXclip = false;
      try {
        const rd = spawnSync("xclip", ["-o", "-selection", "clipboard"], { env, encoding: "utf8", timeout: 1500 });
        if (!rd.error) {
          prevClip = rd.stdout || "";
          const wr = spawnSync("xclip", ["-i", "-selection", "clipboard"], {
            input: s,
            env,
            encoding: "utf8",
            stdio: ["pipe", "ignore", "ignore"],
            timeout: 1500,
          });
          hasXclip = !wr.error && wr.status === 0;
        }
      } catch {
        hasXclip = false;
      }
      activeKeyInput = true;
      try {
        if (hasXclip) {
          await sleep(80);
          const pasteRes = await run("xdotool", ["key", "--clearmodifiers", "ctrl+v"], { env });
          await sleep(250);
          try {
            spawnSync("xclip", ["-i", "-selection", "clipboard"], {
              input: prevClip,
              env,
              encoding: "utf8",
              stdio: ["pipe", "ignore", "ignore"],
              timeout: 1500,
            });
          } catch { /* ignore */ }
          if (pasteRes.ok) return { ok: true, chars: s.length, method: "xclip-paste" };
        }
        const r = await run("xdotool", ["type", "--clearmodifiers", "--delay", "12", "--", s], { env });
        return r.ok ? { ok: true, chars: s.length } : { ok: false, error: r.code === "ENOENT" ? "err:linux-xdotool-missing" : `err:${r.code}` };
      } finally {
        activeKeyInput = false;
      }
    }
    return { ok: false, error: "err:unsupported" };
  }

  /** Naciśnij globalny skrót klawiszowy bez wymogu ręcznego podawania tytułu (do refleksu głosowego). */
  async function globalHotkey(combo) {
    const c = String(combo || "").toLowerCase().replace(/\s+/g, "").trim();
    if (!GLOBAL_HOTKEY_ALLOWLIST.has(c)) return { ok: false, error: "err:hotkey-not-allowed" };
    const fKey = (p) => (/^f([1-9]|1[0-2])$/.test(p) ? p.toUpperCase() : null);
    if (platform === "linux" && isWayland()) {
      const keyMap = {
        enter: "Return",
        escape: "Escape",
        space: "space",
        backspace: "BackSpace",
        delete: "Delete",
        print: "Print",
        tab: "Tab",
        up: "Up",
        down: "Down",
        left: "Left",
        right: "Right",
        home: "Home",
        end: "End",
        pageup: "Page_Up",
        pagedown: "Page_Down",
        plus: "plus",
        minus: "minus",
      };
      const parts = c.split("+");
      const mods = [];
      let mainKey = "";
      for (const p of parts) {
        if (p === "ctrl" || p === "alt" || p === "shift") mods.push(p);
        else if (p === "super") mods.push("logo");
        else mainKey = keyMap[p] || fKey(p) || p;
      }
      activeKeyInput = true;
      try {
        if (mainKey || mods.length === 1) {
          const wtypeArgs = mainKey
            ? [...mods.flatMap((m) => ["-M", m]), "-k", mainKey, ...mods.slice().reverse().flatMap((m) => ["-m", m])]
            : ["-k", "Super_L"];
          const wt = await run("wtype", wtypeArgs, { env });
          if (wt.ok) return { ok: true, combo: c, backend: "wtype" };
        }
        // GNOME/Mutter nie obsługuje protokołu virtual-keyboard (wtype) → ydotool (uinput, kody klawiszy Linux).
        const ydoKeys = comboToYdotoolKeys(c);
        if (ydoKeys) {
          const yd = await run("ydotool", ["key", ...ydoKeys], { env });
          if (yd.ok) return { ok: true, combo: c, backend: "ydotool" };
        }
      } finally {
        activeKeyInput = false;
      }
      return { ok: false, error: "err:wayland-hotkey-unsupported" };
    }
    if (platform === "linux" && !isWayland()) {
      const xdoMap = {
        ctrl: "ctrl",
        alt: "alt",
        shift: "shift",
        super: "Super_L",
        enter: "Return",
        escape: "Escape",
        space: "space",
        backspace: "BackSpace",
        delete: "Delete",
        print: "Print",
        tab: "Tab",
        up: "Up",
        down: "Down",
        left: "Left",
        right: "Right",
        home: "Home",
        end: "End",
        pageup: "Page_Up",
        pagedown: "Page_Down",
        plus: "plus",
        minus: "minus",
      };
      const xdoKey = c
        .split("+")
        .map((p) => xdoMap[p] || fKey(p) || p)
        .join("+");
      activeKeyInput = true;
      try {
        const r = await run("xdotool", ["key", "--clearmodifiers", xdoKey], { env });
        return r.ok ? { ok: true, combo: c } : { ok: false, error: r.code === "ENOENT" ? "err:linux-xdotool-missing" : `err:${r.code}` };
      } finally {
        activeKeyInput = false;
      }
    }
    if (platform === "win32") {
      if (c.indexOf("super") >= 0) return { ok: false, error: "err:unsupported" };
      const sk = c
        .replace("ctrl+", "^")
        .replace("alt+", "%")
        .replace("shift+", "+")
        .replace(/\benter\b/, "{ENTER}")
        .replace(/\bescape\b/, "{ESC}")
        .replace(/\btab\b/, "{TAB}")
        .replace(/\bspace\b/, " ")
        .replace(/\bbackspace\b/, "{BACKSPACE}")
        .replace(/\bdelete\b/, "{DEL}")
        .replace(/\bprint\b/, "{PRTSC}")
        .replace(/\bup\b/, "{UP}")
        .replace(/\bdown\b/, "{DOWN}")
        .replace(/\bleft\b/, "{LEFT}")
        .replace(/\bright\b/, "{RIGHT}")
        .replace(/\bhome\b/, "{HOME}")
        .replace(/\bend\b/, "{END}")
        .replace(/\bpageup\b/, "{PGUP}")
        .replace(/\bpagedown\b/, "{PGDN}")
        .replace(/\bplus\b/, "{+}")
        .replace(/\bminus\b/, "-")
        .replace(/\bf([1-9]|1[0-2])\b/, "{F$1}");
      const ps = `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${sk}')`;
      const r = await run("powershell", ["-NoProfile", "-Command", ps], { env });
      return r.ok ? { ok: true, combo: c } : { ok: false, error: `err:${r.code}` };
    }
    return { ok: false, error: isWayland() ? "err:wayland-hotkey-unsupported" : "err:unsupported" };
  }

  async function callGnomeBridge(method, args = []) {
    const r = await run(
      "gdbus",
      [
        "call",
        "--session",
        "--dest",
        "org.jarvis.GnomeBridge",
        "--object-path",
        "/org/jarvis/GnomeBridge",
        "--method",
        `org.jarvis.GnomeBridge.${method}`,
        ...args.map((a) => String(a)),
      ],
      { env, timeoutMs: 2500 },
    );
    if (!r.ok) return null;
    const raw = String(r.stdout || "").trim();
    // gdbus zwraca np. "('[{\"id\":1}]',)" lub "(true, 'ok')"
    const strMatch = raw.match(/^\(\s*'([\s\S]*)'\s*,?\s*\)$/) || raw.match(/^\(\s*"([\s\S]*)"\s*,?\s*\)$/);
    if (strMatch) {
      const inner = strMatch[1].replace(/\\'/g, "'").replace(/\\"/g, '"');
      try {
        return JSON.parse(inner);
      } catch {
        return { ok: true, raw: inner };
      }
    }
    if (/^\(\s*true\b/i.test(raw)) return { ok: true, raw };
    if (/^\(\s*false\b/i.test(raw)) return { ok: false, raw };
    return { ok: true, raw };
  }

  /** Lista monitorów pulpitu (Wayland GNOME Bridge / X11 xrandr / primary fallback). */
  async function listMonitors() {
    if (platform === "linux" && isWayland()) {
      const gb = await callGnomeBridge("GetMonitors");
      if (Array.isArray(gb) && gb.length > 0) {
        return { ok: true, status: "SUCCESS", backend: "gnome-bridge", monitors: gb };
      }
    }
    if (platform === "linux" && !isWayland()) {
      const xr = await run("xrandr", ["--listmonitors"], { env });
      if (xr.ok && xr.stdout) {
        const monitors = [];
        for (const line of xr.stdout.split(/\r?\n/).slice(1)) {
          const m = line.trim().match(/^(\d+):\s+(\+\*?)?(\S+)\s+(\d+)\/\d+x(\d+)\/\d+\+(-?\d+)\+(-?\d+)\s*(.*)$/);
          if (m) {
            monitors.push({
              index: Number(m[1]),
              primary: String(m[2] || "").includes("*"),
              name: m[3],
              width: Number(m[4]),
              height: Number(m[5]),
              x: Number(m[6]),
              y: Number(m[7]),
            });
          }
        }
        if (monitors.length > 0) {
          return { ok: true, status: "SUCCESS", backend: "xrandr", monitors };
        }
      }
    }
    const sz = getScreenSize();
    return {
      ok: true,
      status: "SUCCESS",
      backend: "primary-fallback",
      monitors: [{ index: 0, primary: true, name: "primary", x: 0, y: 0, width: sz.width, height: sz.height }],
    };
  }

  const LEGACY_WINDOW_ACTIONS = new Set(["focus", "move_monitor", "move_workspace", "minimize", "maximize", "restore"]);
  const SNAP_ACTIONS = new Set([
    "snap_left", "snap_right", "snap_top", "snap_bottom",
    "snap_top_left", "snap_top_right", "snap_bottom_left", "snap_bottom_right", "center", "move_resize",
  ]);
  // Skróty GNOME/Ubuntu używane jako uczciwy fallback (status UNVERIFIED), gdy mostek GNOME nie zna metody.
  const KEYBOARD_FALLBACK = {
    snap_left: "super+left",
    snap_right: "super+right",
    maximize: "super+up",
    restore: "super+down",
    minimize: "super+h",
    close: "alt+f4",
    fullscreen: "f11",
    unfullscreen: "f11",
    show_desktop: "super+d",
  };

  function matchWindow(list, query) {
    const qLow = String(query || "").toLowerCase();
    if (!qLow || !Array.isArray(list)) return null;
    return list.find((w) => `${w.title || ""} ${w.wmClass || ""}`.toLowerCase().includes(qLow)) || null;
  }

  function monitorForRect(monitors, rect) {
    const list = Array.isArray(monitors) ? monitors : [];
    if (!list.length) return null;
    if (rect) {
      const cx = Number(rect.x) + Number(rect.width) / 2;
      const cy = Number(rect.y) + Number(rect.height) / 2;
      const hit = list.find((m) => cx >= m.x && cx < m.x + m.width && cy >= m.y && cy < m.y + m.height);
      if (hit) return hit;
    }
    return list.find((m) => m.primary) || list[0];
  }

  /** Obszar roboczy monitora (bez paska GNOME), jeśli mostek go zwraca. */
  function workAreaOf(mon) {
    if (mon && Number.isFinite(Number(mon.workWidth)) && Number(mon.workWidth) > 0) {
      return { x: Number(mon.workX) || 0, y: Number(mon.workY) || 0, width: Number(mon.workWidth), height: Number(mon.workHeight) || mon.height };
    }
    return mon;
  }

  async function x11WindowGeometry(id) {
    const lg = await run("wmctrl", ["-lG"], { env });
    if (!lg.ok || !lg.stdout) return null;
    for (const line of lg.stdout.split(/\r?\n/)) {
      const cols = line.trim().split(/\s+/);
      if (cols[0] === id && cols.length >= 6) {
        const g = { x: Number(cols[2]), y: Number(cols[3]), width: Number(cols[4]), height: Number(cols[5]) };
        if ([g.x, g.y, g.width, g.height].every(Number.isFinite)) return g;
      }
    }
    return null;
  }

  async function keyboardFallback(action, query, alreadyFocused) {
    const combo = KEYBOARD_FALLBACK[action];
    if (!combo) return null;
    if (action !== "show_desktop" && !alreadyFocused) {
      const f = await focusWindow(query);
      if (!f.ok) return null;
    }
    const hk = await globalHotkey(combo);
    if (!hk.ok) return null;
    return {
      ok: true,
      status: "UNVERIFIED",
      action,
      backend: `keyboard:${combo}`,
      verified: false,
      detail: `Wysłano skrót ${combo} (fallback). Pełną weryfikację daje aktualny JARVIS GNOME Bridge (scripts/jarvis-gnome-bridge/install.sh) lub sesja X11.`,
    };
  }

  /** Zarządzanie oknem — router: akcje legacy bez zmian + rozszerzone (close, fullscreen, pin, snap, center, move_resize, show_desktop). */
  async function manageWindow(payload = {}) {
    const action = String(payload.action || "focus").toLowerCase().trim();
    if (LEGACY_WINDOW_ACTIONS.has(action)) return manageWindowLegacy(payload);
    if (!WINDOW_ACTIONS.includes(action)) return { ok: false, status: "FAILED", action, error: "err:unknown-action" };
    const query = String(payload.query || "").trim();
    if (!query && action !== "show_desktop") {
      return { ok: false, status: "FAILED", action, error: "err:empty", detail: "Podaj fragment nazwy okna docelowego." };
    }

    if (platform === "linux" && isWayland()) {
      const bridgeWins = await callGnomeBridge("GetWindows");
      if (Array.isArray(bridgeWins)) {
        if (action === "show_desktop") {
          const sd = await callGnomeBridge("ShowDesktop");
          if (sd && sd.ok) return { ok: true, status: "SUCCESS", action, backend: "gnome-bridge", minimized: sd.minimized, verified: true };
          return (await keyboardFallback(action, query, true)) || { ok: false, status: "FAILED", action, backend: "gnome-bridge", error: "err:gnome-bridge-failed" };
        }
        const hit = matchWindow(bridgeWins, query);
        if (!hit) return { ok: false, status: "FAILED", action, error: "err:window-not-found", detail: `Nie znaleziono okna pasującego do „${query}”.` };
        if (SENSITIVE_WINDOW_RE.test(`${hit.title || ""} ${hit.wmClass || ""}`)) {
          return { ok: false, status: "PERMISSION_REQUIRED", action, error: "err:riskguard-blocked", detail: "RiskGuard: okno uwierzytelniania wymaga ręcznego działania." };
        }
        let res = null;
        let target = null;
        if (action === "close") {
          res = await callGnomeBridge("CloseWindow", [hit.id]);
          if (res && res.ok) {
            await sleep(450);
            const after = await callGnomeBridge("GetWindows");
            const gone = Array.isArray(after) && !after.some((w) => w.id === hit.id);
            return {
              ok: true,
              status: gone ? "SUCCESS" : "UNVERIFIED",
              action,
              backend: "gnome-bridge",
              window: hit,
              verified: gone,
              ...(gone ? {} : { detail: "Wysłano zamknięcie — aplikacja może pytać o zapisanie zmian." }),
            };
          }
        } else if (action === "fullscreen" || action === "unfullscreen") {
          res = await callGnomeBridge("SetFullscreen", [hit.id, action === "fullscreen"]);
        } else if (action === "pin_top" || action === "unpin_top") {
          res = await callGnomeBridge("SetAbove", [hit.id, action === "pin_top"]);
        } else if (SNAP_ACTIONS.has(action)) {
          const mons = await callGnomeBridge("GetMonitors");
          const list = Array.isArray(mons) && mons.length ? mons : [{ index: 0, primary: true, x: 0, y: 0, ...getScreenSize() }];
          const idx = payload.monitor != null && Number.isFinite(Number(payload.monitor)) ? Number(payload.monitor) : Number(hit.monitor) || 0;
          const mon = list[Math.max(0, Math.min(list.length - 1, idx))] || list[0];
          target = computeSnapRect(action, workAreaOf(mon), payload);
          const safe = {
            x: Math.max(0, target.x),
            y: Math.max(0, target.y),
            width: target.width,
            height: target.height,
          };
          res = await callGnomeBridge("MoveResizeWindow", [hit.id, safe.x, safe.y, safe.width, safe.height]);
          if (res && res.ok) {
            const verified = rectMatches(res.rect, safe);
            return { ok: true, status: verified ? "SUCCESS" : "UNVERIFIED", action, backend: "gnome-bridge", window: hit, rect: safe, actual: res.rect || null, verified };
          }
        }
        if (res && res.ok) return { ok: true, status: "SUCCESS", action, backend: "gnome-bridge", window: hit, verified: true };
        // Starsza wersja mostka (brak metody) → skrót klawiaturowy po aktywacji okna.
        const act = await callGnomeBridge("ActivateWindow", [hit.id]);
        const kb = await keyboardFallback(action, query, Boolean(act && act.ok));
        if (kb) return { ...kb, window: hit };
        return {
          ok: false,
          status: "FAILED",
          action,
          backend: "gnome-bridge",
          error: (res && res.error) || "err:gnome-bridge-outdated",
          detail: "Zaktualizuj JARVIS GNOME Bridge: bash scripts/jarvis-gnome-bridge/install.sh (potem wyloguj/zaloguj).",
        };
      }
      const kbNoBridge = await keyboardFallback(action, query, false);
      if (kbNoBridge) return kbNoBridge;
      return {
        ok: false,
        status: "UNAVAILABLE",
        action,
        error: "err:wayland-window-move-unavailable",
        detail:
          "Wayland izoluje sterowanie obcymi oknami; zainstaluj lokalne rozszerzenie JARVIS GNOME Bridge (scripts/jarvis-gnome-bridge/install.sh) lub opcjonalnie użyj X11.",
      };
    }

    if (platform === "linux" && !isWayland()) {
      if (action === "show_desktop") {
        const sd = await run("wmctrl", ["-k", "on"], { env });
        if (sd.ok) return { ok: true, status: "SUCCESS", action, backend: "wmctrl", verified: true };
        return (await keyboardFallback(action, query, true)) || { ok: false, status: "UNAVAILABLE", action, error: sd.code === "ENOENT" ? "err:no-window-manager" : `err:${sd.code}` };
      }
      const listed = await listWindows();
      if (!listed.ok) return { ok: false, status: "UNAVAILABLE", action, error: listed.error };
      const hit = matchWindow(listed.windows, query);
      if (!hit) return { ok: false, status: "FAILED", action, error: "err:window-not-found" };
      if (SENSITIVE_WINDOW_RE.test(hit.title)) {
        return { ok: false, status: "PERMISSION_REQUIRED", action, error: "err:riskguard-blocked", detail: "RiskGuard: okno uwierzytelniania wymaga ręcznego działania." };
      }
      if (action === "close") {
        const c = await run("wmctrl", ["-i", "-c", hit.id], { env });
        if (!c.ok) return { ok: false, status: "FAILED", action, error: c.code === "ENOENT" ? "err:no-window-manager" : `err:${c.code}` };
        await sleep(450);
        const after = await run("wmctrl", ["-l"], { env });
        const gone = Boolean(after.ok && !after.stdout.split(/\r?\n/).some((l) => l.trim().split(/\s+/)[0] === hit.id));
        return {
          ok: true,
          status: gone ? "SUCCESS" : "UNVERIFIED",
          action,
          backend: "wmctrl",
          window: hit,
          verified: gone,
          ...(gone ? {} : { detail: "Wysłano zamknięcie — aplikacja może pytać o zapisanie zmian." }),
        };
      }
      if (action === "fullscreen" || action === "unfullscreen" || action === "pin_top" || action === "unpin_top") {
        const prop = action.indexOf("fullscreen") >= 0 ? "fullscreen" : "above";
        const op = action === "fullscreen" || action === "pin_top" ? "add" : "remove";
        const r = await run("wmctrl", ["-i", "-r", hit.id, "-b", `${op},${prop}`], { env });
        return r.ok
          ? { ok: true, status: "SUCCESS", action, backend: "wmctrl", window: hit, verified: true }
          : { ok: false, status: r.code === "ENOENT" ? "UNAVAILABLE" : "FAILED", action, error: r.code === "ENOENT" ? "err:no-window-manager" : `err:${r.code}` };
      }
      if (SNAP_ACTIONS.has(action)) {
        const mons = await listMonitors();
        const geoBefore = await x11WindowGeometry(hit.id);
        const mon =
          payload.monitor != null && Number.isFinite(Number(payload.monitor))
            ? mons.monitors[Math.max(0, Math.min(mons.monitors.length - 1, Number(payload.monitor)))]
            : monitorForRect(mons.monitors, geoBefore);
        const target = computeSnapRect(action, mon, payload);
        await run("wmctrl", ["-i", "-r", hit.id, "-b", "remove,maximized_vert,maximized_horz"], { env });
        await run("wmctrl", ["-i", "-r", hit.id, "-b", "remove,fullscreen"], { env });
        const mv = await run("wmctrl", ["-i", "-r", hit.id, "-e", `0,${target.x},${target.y},${target.width},${target.height}`], { env });
        if (!mv.ok) {
          return { ok: false, status: mv.code === "ENOENT" ? "UNAVAILABLE" : "FAILED", action, error: mv.code === "ENOENT" ? "err:no-window-manager" : `err:${mv.code}` };
        }
        await run("wmctrl", ["-ia", hit.id], { env });
        const geo = await x11WindowGeometry(hit.id);
        const verified = rectMatches(geo, target);
        return { ok: true, status: verified ? "SUCCESS" : "UNVERIFIED", action, backend: "wmctrl", window: hit, rect: target, actual: geo, verified };
      }
    }

    if (platform === "win32") {
      const kb = await keyboardFallback(action, query, false);
      if (kb) return kb;
    }
    return { ok: false, status: "UNAVAILABLE", action, error: "err:unsupported" };
  }

  /**
   * Układ wielu okien jednym poleceniem: side_by_side, grid, columns, rows, cascade, focus (jedno okno na pełnym
   * ekranie, reszta zminimalizowana) lub spread_monitors (rozłóż okna po monitorach). Każde okno weryfikowane osobno.
   */
  async function arrangeWindows(payload = {}) {
    const layout = WINDOW_LAYOUTS.includes(String(payload.layout || "")) ? String(payload.layout) : "grid";
    const rawQueries = Array.isArray(payload.queries) ? payload.queries : String(payload.queries || "").split(",");
    const queries = rawQueries.map((s) => String(s || "").trim()).filter(Boolean).slice(0, 8);
    if (!queries.length) {
      return { ok: false, status: "FAILED", layout, error: "err:empty", detail: "Podaj nazwy okien, np. ['firefox', 'terminal']." };
    }
    const results = [];
    const push = (query, res) =>
      results.push({
        query,
        ok: res.ok === true,
        status: res.status || (res.ok ? "SUCCESS" : "FAILED"),
        verified: res.verified === true,
        backend: res.backend,
        error: res.error,
        detail: res.detail,
      });

    if (layout === "focus") {
      push(queries[0], await manageWindow({ action: "maximize", query: queries[0] }));
      const listed = await listWindows();
      const main = matchWindow(listed.windows || [], queries[0]);
      const others = (listed.windows || []).filter((w) => !main || w.id !== main.id).slice(0, 12);
      for (const w of others) {
        if (SENSITIVE_WINDOW_RE.test(`${w.title} ${w.wmClass || ""}`) || w.minimized) continue;
        push(w.title, await manageWindow({ action: "minimize", query: w.title }));
      }
    } else if (layout === "spread_monitors") {
      const mons = await listMonitors();
      const count = Math.max(1, mons.monitors.length);
      for (let i = 0; i < queries.length; i++) {
        const mv = await manageWindow({ action: "move_monitor", query: queries[i], monitor: i % count });
        if (mv.ok) await manageWindow({ action: "maximize", query: queries[i] });
        push(queries[i], mv);
      }
    } else {
      const mons = await listMonitors();
      const list = mons.monitors || [];
      const mon =
        payload.monitor != null && Number.isFinite(Number(payload.monitor))
          ? list[Math.max(0, Math.min(list.length - 1, Number(payload.monitor)))]
          : list.find((m) => m.primary) || list[0];
      const rects = computeLayoutRects(layout, workAreaOf(mon), queries.length);
      const halves = ["snap_left", "snap_right"];
      for (let i = 0; i < queries.length && i < rects.length; i++) {
        const r = rects[i];
        let res = await manageWindow({ action: "move_resize", query: queries[i], x: r.x, y: r.y, width: r.width, height: r.height, monitor: payload.monitor });
        // Starszy mostek / brak move_resize: dla 2 okien użyj przyciągania lewo/prawo (ma fallback klawiszowy).
        if (!res.ok && rects.length === 2) res = await manageWindow({ action: halves[i], query: queries[i], monitor: payload.monitor });
        push(queries[i], res);
      }
    }
    const okCount = results.filter((r) => r.ok).length;
    const verifiedCount = results.filter((r) => r.verified).length;
    const status =
      okCount === 0
        ? (results[0] && results[0].status) || "FAILED"
        : okCount < results.length
          ? "PARTIAL"
          : verifiedCount === results.length
            ? "SUCCESS"
            : "UNVERIFIED";
    return { ok: okCount > 0, status, layout, arranged: okCount, verified: verifiedCount, total: results.length, results };
  }

  /** X11: odczytaj _NET_WM_STATE okna (xprop). Brak xprop = stan nieznany (nigdy „potwierdzone”). */
  async function readX11WindowState(id) {
    const r = await run("xprop", ["-id", String(id), "_NET_WM_STATE"], { env });
    if (!r.ok) return { known: false, error: r.code === "ENOENT" ? "err:xprop-missing" : `err:${r.code}` };
    const out = String(r.stdout || "");
    return {
      known: /_NET_WM_STATE/.test(out),
      hidden: /_NET_WM_STATE_HIDDEN/.test(out),
      maximized: /_NET_WM_STATE_MAXIMIZED_VERT/.test(out) && /_NET_WM_STATE_MAXIMIZED_HORZ/.test(out),
    };
  }

  /** Po akcji minimize/maximize/restore sprawdź faktyczny stan okna; SUCCESS tylko z dowodem. */
  async function x11ConfirmState(action, hit, backend, expected) {
    await sleep(250);
    const st = await readX11WindowState(hit.id);
    const evidence = st.known ? { hidden: st.hidden, maximized: st.maximized, expected } : { expected, error: st.error || "err:state-unreadable" };
    const matches = st.known && (expected === "minimized" ? st.hidden : expected === "maximized" ? st.maximized && !st.hidden : !st.hidden && !st.maximized);
    if (matches) return { ok: true, status: "SUCCESS", action, backend, window: hit, verified: true, evidence };
    if (!st.known) {
      return { ok: true, status: "UNVERIFIED", action, backend, window: hit, verified: false, evidence, detail: "Polecenie wysłano, ale nie udało się potwierdzić stanu okna (brak xprop)." };
    }
    return { ok: false, status: "FAILED", action, backend, window: hit, verified: false, evidence, error: "err:state-not-changed", detail: "Okno nie zmieniło stanu po poleceniu." };
  }

  /** Zarządzanie oknem (akcje legacy): focus, move_monitor, move_workspace, minimize, maximize, restore z weryfikacją stanu. */
  async function manageWindowLegacy(payload = {}) {
    const action = String(payload.action || "focus").toLowerCase().trim();
    const query = String(payload.query || "").trim();
    if (!query) {
      return { ok: false, status: "FAILED", error: "err:empty", detail: "Podaj fragment nazwy okna docelowego." };
    }

    if (action === "focus") {
      const f = await focusWindow(query);
      if (f.ok) return { ok: true, status: "SUCCESS", action, window: f.window, verified: true };
      return {
        ok: false,
        status: f.error === "err:wayland-window-list" || f.error === "err:linux-xdotool-missing" ? "UNAVAILABLE" : "FAILED",
        action,
        error: f.error,
      };
    }

    if (platform === "linux" && isWayland()) {
      const bridgeWins = await callGnomeBridge("GetWindows");
      if (Array.isArray(bridgeWins)) {
        const qLow = query.toLowerCase();
        const hit = bridgeWins.find((w) => `${w.title || ""} ${w.wmClass || ""}`.toLowerCase().includes(qLow));
        if (!hit) {
          return { ok: false, status: "FAILED", action, error: "err:window-not-found", detail: `Nie znaleziono okna pasującego do „${query}”.` };
        }
        if (/(password|hasło|haslo|polkit|authentication|keyring)/i.test(String(hit.title || ""))) {
          return { ok: false, status: "PERMISSION_REQUIRED", action, error: "err:riskguard-blocked", detail: "RiskGuard: okno uwierzytelniania wymaga ręcznego działania." };
        }
        let res = null;
        if (action === "move_monitor") {
          const mon = payload.monitor === "primary" ? 0 : Math.max(0, Number(payload.monitor) || 0);
          res = await callGnomeBridge("MoveWindowToMonitor", [hit.id, mon]);
        } else if (action === "move_workspace") {
          const wsIdx = Math.max(0, Number(payload.workspace) || 0);
          res = await callGnomeBridge("MoveWindowToWorkspace", [hit.id, wsIdx]);
        } else if (action === "minimize") {
          res = await callGnomeBridge("MinimizeWindow", [hit.id]);
        } else if (action === "maximize" || action === "restore") {
          res = await callGnomeBridge("MaximizeWindow", [hit.id, action === "maximize"]);
        } else {
          return { ok: false, status: "FAILED", action, error: "err:unknown-action" };
        }
        if (res && res.ok) {
          return { ok: true, status: "SUCCESS", action, backend: "gnome-bridge", window: hit, verified: true };
        }
        return { ok: false, status: "FAILED", action, backend: "gnome-bridge", error: res?.error || "err:gnome-bridge-failed" };
      }
      const kbLegacy = await keyboardFallback(action, query, false);
      if (kbLegacy) return kbLegacy;
      return {
        ok: false,
        status: "UNAVAILABLE",
        action,
        error: "err:wayland-window-move-unavailable",
        detail:
          "Wayland izoluje przemieszczanie obcych okien między monitorami/obszarami roboczymi; zainstaluj lokalne rozszerzenie JARVIS GNOME Bridge (scripts/jarvis-gnome-bridge/install.sh) lub opcjonalnie użyj X11.",
      };
    }

    if (platform === "linux" && !isWayland()) {
      const listed = await listWindows();
      if (!listed.ok) return { ok: false, status: "UNAVAILABLE", action, error: listed.error };
      const qLow = query.toLowerCase();
      const hit = listed.windows.find((w) => w.title.toLowerCase().includes(qLow));
      if (!hit) return { ok: false, status: "FAILED", action, error: "err:window-not-found" };
      if (SENSITIVE_WINDOW_RE.test(hit.title)) {
        return { ok: false, status: "PERMISSION_REQUIRED", action, error: "err:riskguard-blocked", detail: "RiskGuard: okno uwierzytelniania wymaga ręcznego działania." };
      }

      if (action === "move_monitor") {
        const mons = await listMonitors();
        const targetIdx =
          payload.monitor === "primary"
            ? Math.max(0, mons.monitors.findIndex((m) => m.primary))
            : Math.max(0, Number(payload.monitor) || 0);
        const mon = mons.monitors[targetIdx] || mons.monitors[0];
        if (!mon) return { ok: false, status: "FAILED", action, error: "err:monitor-not-found" };
        await run("wmctrl", ["-i", "-r", hit.id, "-b", "remove,maximized_vert,maximized_horz"], { env });
        const mv = await run("wmctrl", ["-i", "-r", hit.id, "-e", `0,${Math.round(mon.x + 40)},${Math.round(mon.y + 40)},-1,-1`], { env });
        await run("wmctrl", ["-ia", hit.id], { env });
        if (!mv.ok) return { ok: false, status: mv.code === "ENOENT" ? "UNAVAILABLE" : "FAILED", action, error: mv.code === "ENOENT" ? "err:no-window-manager" : `err:${mv.code}` };
        const verifyLg = await run("wmctrl", ["-lG"], { env });
        let verified = false;
        if (verifyLg.ok && verifyLg.stdout) {
          const row = verifyLg.stdout.split(/\r?\n/).find((l) => l.startsWith(hit.id));
          if (row) {
            const cols = row.trim().split(/\s+/);
            const wx = Number(cols[2]);
            const wy = Number(cols[3]);
            if (Number.isFinite(wx) && wx >= mon.x - 50 && wx < mon.x + mon.width && Number.isFinite(wy)) {
              verified = true;
            }
          }
        }
        return {
          ok: true,
          status: verified ? "SUCCESS" : "UNVERIFIED",
          action,
          backend: "wmctrl",
          window: hit,
          monitor: mon,
          verified,
        };
      }

      if (action === "move_workspace") {
        const wsIdx = Math.max(0, Number(payload.workspace) || 0);
        const mv = await run("wmctrl", ["-i", "-r", hit.id, "-t", String(wsIdx)], { env });
        if (!mv.ok) return { ok: false, status: "FAILED", action, error: `err:${mv.code}` };
        const check = await run("wmctrl", ["-l"], { env });
        const verified = Boolean(check.ok && check.stdout.split(/\r?\n/).some((l) => {
          const cols = l.trim().split(/\s+/);
          return cols[0] === hit.id && Number(cols[1]) === wsIdx;
        }));
        return { ok: true, status: verified ? "SUCCESS" : "UNVERIFIED", action, backend: "wmctrl", window: hit, workspace: wsIdx, verified };
      }

      if (action === "maximize" || action === "restore") {
        const op = action === "maximize" ? "add,maximized_vert,maximized_horz" : "remove,maximized_vert,maximized_horz";
        const r = await run("wmctrl", ["-i", "-r", hit.id, "-b", op], { env });
        if (!r.ok) return { ok: false, status: r.code === "ENOENT" ? "UNAVAILABLE" : "FAILED", action, error: r.code === "ENOENT" ? "err:no-window-manager" : `err:${r.code}` };
        if (action === "restore") await run("wmctrl", ["-i", "-a", hit.id], { env });
        return x11ConfirmState(action, hit, "wmctrl", action === "maximize" ? "maximized" : "restored");
      }

      if (action === "minimize") {
        const r = await run("xdotool", ["windowminimize", hit.id], { env });
        if (!r.ok) return { ok: false, status: r.code === "ENOENT" ? "UNAVAILABLE" : "FAILED", action, error: r.code === "ENOENT" ? "err:xdotool-missing" : `err:${r.code}` };
        return x11ConfirmState(action, hit, "xdotool", "minimized");
      }
    }

    return { ok: false, status: "UNAVAILABLE", action, error: "err:unsupported" };
  }

  /** Przełącz obszar roboczy / pulpit (X11 wmctrl lub Wayland org.jarvis.GnomeBridge). */
  async function switchWorkspace(payload = {}) {
    const rawTarget = payload.target;
    if (platform === "linux" && isWayland()) {
      const wsInfo = await callGnomeBridge("GetWorkspaces");
      if (wsInfo && Array.isArray(wsInfo.workspaces)) {
        const total = wsInfo.workspaces.length;
        const active = Math.max(0, Number(wsInfo.active) || 0);
        const nextIdx =
          rawTarget === "next"
            ? Math.min(total - 1, active + 1)
            : rawTarget === "prev"
              ? Math.max(0, active - 1)
              : Math.max(0, Math.min(total - 1, Number(rawTarget) || 0));
        const sw = await callGnomeBridge("SwitchWorkspace", [nextIdx]);
        if (sw && sw.ok) return { ok: true, status: "SUCCESS", backend: "gnome-bridge", workspace: nextIdx, total, verified: true };
        return { ok: false, status: "FAILED", backend: "gnome-bridge", error: sw?.error || "err:gnome-bridge-failed" };
      }
      return {
        ok: false,
        status: "UNAVAILABLE",
        error: "err:wayland-workspace-unavailable",
        detail: "Przełączanie obszarów roboczych na Wayland wymaga rozszerzenia JARVIS GNOME Bridge (scripts/jarvis-gnome-bridge/install.sh) lub sesji X11.",
      };
    }

    if (platform === "linux" && !isWayland()) {
      const d = await run("wmctrl", ["-d"], { env });
      if (!d.ok) {
        return { ok: false, status: "UNAVAILABLE", error: d.code === "ENOENT" ? "err:no-window-manager" : `err:${d.code}` };
      }
      const rows = (d.stdout || "").trim().split(/\r?\n/).filter(Boolean);
      const activeIdx = Math.max(0, rows.findIndex((r) => /^\d+\s+\*/.test(r.trim())));
      const nextIdx =
        rawTarget === "next"
          ? Math.min(rows.length - 1, activeIdx + 1)
          : rawTarget === "prev"
            ? Math.max(0, activeIdx - 1)
            : Math.max(0, Math.min(rows.length - 1, Number(rawTarget) || 0));
      const sw = await run("wmctrl", ["-s", String(nextIdx)], { env });
      if (!sw.ok) return { ok: false, status: "FAILED", error: `err:${sw.code}` };
      const verify = await run("wmctrl", ["-d"], { env });
      const newActive = verify.ok ? verify.stdout.trim().split(/\r?\n/).findIndex((r) => /^\d+\s+\*/.test(r.trim())) : -1;
      const verified = newActive === nextIdx;
      return {
        ok: true,
        status: verified ? "SUCCESS" : "UNVERIFIED",
        backend: "wmctrl",
        workspace: nextIdx,
        total: rows.length,
        verified,
      };
    }

    return { ok: false, status: "UNAVAILABLE", error: "err:unsupported" };
  }

  return {
    abort,
    cursorPosition,
    moveCursor,
    mouseAction,
    scroll,
    drag,
    listWindows,
    focusWindow,
    listMonitors,
    manageWindow,
    arrangeWindows,
    switchWorkspace,
    typeUnicode,
    globalHotkey,
  };
}

module.exports = {
  createDesktopPilot,
  computeSmoothPath,
  resolveNamedPoint,
  clampPoint,
  computeSnapRect,
  computeLayoutRects,
  rectMatches,
  comboToYdotoolKeys,
  WINDOW_ACTIONS,
  WINDOW_LAYOUTS,
  GLOBAL_HOTKEY_ALLOWLIST,
};
