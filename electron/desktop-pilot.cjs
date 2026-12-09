// === JARVIS OMNI-PILOT — Płynny aktuator pulpitu (Linux X11 / Wayland ydotool / Windows) ===
// Zapewnia ludzki, płynny ruch kursora (krzywa kubiczna ease-in-out), kliknięcia (lewy/prawy/podwójny/środkowy),
// przewijanie, przeciąganie (drag&drop), listę i przełączanie okien, wpisywanie UTF-8 (polskie znaki)
// oraz natychmiastowy sprzętowy kill-switch (abort). Zero wstrzykiwania powłoki (execFile/spawn shell:false).

const { execFile } = require("child_process");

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

  /** Przełącz fokus na okno pasujące do zapytania (np. "firefox", "code", "terminal"). */
  async function focusWindow(query) {
    const q = String(query || "").trim().toLowerCase();
    if (!q) return { ok: false, error: "err:empty" };
    const listed = await listWindows();
    if (!listed.ok) return { ok: false, error: listed.error };
    const hit = listed.windows.find((w) => w.title.toLowerCase().includes(q));
    if (!hit) return { ok: false, error: "err:window-not-found" };
    if (platform === "linux") {
      if (String(hit.id).startsWith("atspi:")) {
        const [, ai, wi] = String(hit.id).split(":");
        const focusPy = "import json,sys,gi; gi.require_version('Atspi','2.0'); from gi.repository import Atspi; d=Atspi.get_desktop(0); w=d.get_child_at_index(int(sys.argv[1])).get_child_at_index(int(sys.argv[2])); c=w.get_component_iface(); print('1' if (c and c.grab_focus()) else '0')";
        const atRes = await run("python3", ["-c", focusPy, ai, wi], { env, timeoutMs: 2500 });
        if (atRes.ok && atRes.stdout.trim() === "1") return { ok: true, window: hit };
      }
      const wm = await run("wmctrl", ["-ia", hit.id], { env });
      if (wm.ok) return { ok: true, window: hit };
      const xdo = await run("xdotool", ["windowactivate", "--sync", hit.id], { env });
      if (xdo.ok) return { ok: true, window: hit };
      const raised = await run("xdotool", ["windowraise", hit.id], { env });
      const focused = await run("xdotool", ["windowfocus", "--sync", hit.id], { env });
      if (focused.ok || raised.ok) return { ok: true, window: hit };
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
        await sleep(120);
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
      activeKeyInput = true;
      try {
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
    const c = String(combo || "").toLowerCase().trim();
    const allowed = new Set([
      "ctrl+c", "ctrl+v", "ctrl+x", "ctrl+z", "ctrl+y", "ctrl+shift+z", "ctrl+s", "ctrl+a",
      "ctrl+t", "ctrl+w", "ctrl+tab", "ctrl+shift+tab", "ctrl+f", "ctrl+l", "ctrl+r",
      "ctrl+home", "ctrl+end",
      "alt+tab", "alt+shift+tab", "alt+left", "alt+right", "alt+f9",
      "super+h",
      "enter", "escape", "tab", "space", "backspace",
      "up", "down", "left", "right", "home", "end", "pageup", "pagedown",
      "f5", "f9", "f11",
    ]);
    if (!allowed.has(c)) return { ok: false, error: "err:hotkey-not-allowed" };
    if (platform === "linux" && isWayland()) {
      const keyMap = {
        enter: "Return",
        escape: "Escape",
        space: "space",
        backspace: "BackSpace",
        tab: "Tab",
        up: "Up",
        down: "Down",
        left: "Left",
        right: "Right",
        home: "Home",
        end: "End",
        pageup: "Page_Up",
        pagedown: "Page_Down",
        f5: "F5",
        f9: "F9",
        f11: "F11",
      };
      const parts = c.split("+");
      const mods = [];
      let mainKey = "";
      for (const p of parts) {
        if (p === "ctrl" || p === "alt" || p === "shift") mods.push(p);
        else if (p === "super") mods.push("logo");
        else mainKey = keyMap[p] || p;
      }
      if (mainKey) {
        activeKeyInput = true;
        try {
          const wtypeArgs = [...mods.flatMap((m) => ["-M", m]), "-k", mainKey, ...mods.slice().reverse().flatMap((m) => ["-m", m])];
          const wt = await run("wtype", wtypeArgs, { env });
          if (wt.ok) return { ok: true, combo: c };
        } finally {
          activeKeyInput = false;
        }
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
        tab: "Tab",
        up: "Up",
        down: "Down",
        left: "Left",
        right: "Right",
        home: "Home",
        end: "End",
        pageup: "Page_Up",
        pagedown: "Page_Down",
        f5: "F5",
        f9: "F9",
        f11: "F11",
      };
      const xdoKey = c
        .split("+")
        .map((p) => xdoMap[p] || p)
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
      const sk = c
        .replace("ctrl+", "^")
        .replace("alt+", "%")
        .replace("shift+", "+")
        .replace(/\benter\b/, "{ENTER}")
        .replace(/\bescape\b/, "{ESC}")
        .replace(/\btab\b/, "{TAB}")
        .replace(/\bspace\b/, " ")
        .replace(/\bbackspace\b/, "{BACKSPACE}")
        .replace(/\bup\b/, "{UP}")
        .replace(/\bdown\b/, "{DOWN}")
        .replace(/\bleft\b/, "{LEFT}")
        .replace(/\bright\b/, "{RIGHT}")
        .replace(/\bhome\b/, "{HOME}")
        .replace(/\bend\b/, "{END}")
        .replace(/\bpageup\b/, "{PGUP}")
        .replace(/\bpagedown\b/, "{PGDN}")
        .replace(/\bf5\b/, "{F5}")
        .replace(/\bf9\b/, "{F9}")
        .replace(/\bf11\b/, "{F11}");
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

  /** Zarządzanie oknem: focus, move_monitor, move_workspace, minimize, maximize, restore z weryfikacją stanu. */
  async function manageWindow(payload = {}) {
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
        return r.ok ? { ok: true, status: "SUCCESS", action, backend: "wmctrl", window: hit, verified: true } : { ok: false, status: "FAILED", action, error: `err:${r.code}` };
      }

      if (action === "minimize") {
        const r = await run("xdotool", ["windowminimize", hit.id], { env });
        return r.ok ? { ok: true, status: "SUCCESS", action, backend: "xdotool", window: hit, verified: true } : { ok: false, status: "FAILED", action, error: `err:${r.code}` };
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
};
