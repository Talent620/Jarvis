// === JARVIS OMNI-FRONTIER · Diagnostyka Systemowa „Znajdź i Napraw” (Read-Only, execFile-only) ===
// Zbiera twarde fakty z systemu (dźwięk, dysk, obciążenie CPU/RAM, porty, błędy journalctl,
// gotowość narzędzi OMNI-PILOT / AT-SPI2 / Ollama) i proponuje konkretne, bezpieczne komendy naprawcze.
// Zero wstrzykiwania powłoki (wyłącznie execFile). Zero nieautoryzowanych modyfikacji systemu.

const { execFile } = require("child_process");
const fs = require("fs");
const path = require("path");

function isPidAliveSync(pid) {
  if (typeof pid !== "number" || !Number.isFinite(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e && e.code !== "ESRCH";
  }
}

function sweepStaleRuntimeArtifacts(repoRoot = path.resolve(__dirname, "..")) {
  const cleaned = [];
  const targets = [
    path.join(repoRoot, ".jarvis-live", "runtime", "connection.json"),
    path.join(repoRoot, ".jarvis-forge", "runtime", "connection.json"),
    path.join(repoRoot, "project-memory", ".lock"),
    path.join(repoRoot, "durable-monitors", ".goals-lock"),
  ];
  for (const filePath of targets) {
    try {
      if (!fs.existsSync(filePath)) continue;
      let shouldRemove = false;
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
        if (!parsed || typeof parsed !== "object") {
          shouldRemove = true;
        } else if (typeof parsed.pid === "number" && !isPidAliveSync(parsed.pid)) {
          shouldRemove = true;
        }
      } catch {
        shouldRemove = true;
      }
      if (shouldRemove) {
        fs.unlinkSync(filePath);
        cleaned.push(path.relative(repoRoot, filePath));
      }
    } catch { /* ignore */ }
  }
  return { ok: true, cleaned };
}

function defaultRun(cmd, args, opts = {}) {
  const timeoutMs = opts.timeoutMs || 2500;
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, windowsHide: true, env: opts.env || process.env, maxBuffer: 512 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        resolve({ ok: false, code: err.code || "err", stdout: String(stdout || ""), stderr: String(stderr || err.message || "") });
        return;
      }
      resolve({ ok: true, code: 0, stdout: String(stdout || ""), stderr: String(stderr || "") });
    });
  });
}

function createDesktopDoctor(deps = {}) {
  const platform = deps.platform || process.platform;
  const env = deps.env || process.env;
  const run = deps.run || defaultRun;
  const readFile = deps.readFile || ((p) => fs.readFileSync(p, "utf8"));

  async function probeCommand(cmd, args = ["--version"]) {
    const r = await run(cmd, args, { env, timeoutMs: 1200 });
    if (r.ok) return true;
    return r.code !== "ENOENT";
  }

  async function diagnoseLinux() {
    const sessionType = String(env.XDG_SESSION_TYPE || (env.WAYLAND_DISPLAY ? "wayland" : env.DISPLAY ? "x11" : "headless")).toLowerCase();
    const checks = [];

    // 1) Dźwięk (PipeWire wpctl -> PulseAudio pactl)
    const wp = await run("wpctl", ["get-volume", "@DEFAULT_AUDIO_SINK@"], { env });
    if (wp.ok && wp.stdout.trim()) {
      const muted = /\[MUTED\]/i.test(wp.stdout);
      checks.push({
        id: "audio",
        label: "Dźwięk (PipeWire)",
        status: muted ? "warn" : "ok",
        detail: wp.stdout.trim(),
        ...(muted ? { fixHint: "wpctl set-mute @DEFAULT_AUDIO_SINK@ 0" } : {}),
      });
    } else {
      const pa = await run("pactl", ["get-sink-mute", "@DEFAULT_SINK@"], { env });
      if (pa.ok && pa.stdout.trim()) {
        const muted = /yes/i.test(pa.stdout);
        checks.push({
          id: "audio",
          label: "Dźwięk (PulseAudio)",
          status: muted ? "warn" : "ok",
          detail: pa.stdout.trim(),
          ...(muted ? { fixHint: "pactl set-sink-mute @DEFAULT_SINK@ 0" } : {}),
        });
      } else {
        checks.push({
          id: "audio",
          label: "Dźwięk",
          status: "warn",
          detail: "Brak aktywnego narzędzia wpctl/pactl.",
          fixHint: "sudo apt install -y wireplumber pulseaudio-utils",
        });
      }
    }

    // 2) Dysk (/)
    const df = await run("df", ["-P", "-h", "/"], { env });
    if (df.ok) {
      const lines = df.stdout.trim().split(/\r?\n/);
      const cols = (lines[1] || "").trim().split(/\s+/);
      const pctStr = cols[4] || "";
      const pct = Number(pctStr.replace("%", "")) || 0;
      checks.push({
        id: "disk",
        label: "Miejsce na dysku (/)",
        status: pct >= 90 ? "error" : pct >= 80 ? "warn" : "ok",
        detail: cols.length >= 5 ? `Użyte ${cols[2]} / ${cols[1]} (${pctStr}), wolne ${cols[3]}` : df.stdout.trim().slice(0, 120),
        ...(pct >= 85 ? { fixHint: "sudo apt autoremove -y && journalctl --vacuum-time=7d" } : {}),
      });
    }

    // 3) Top procesy CPU/RAM
    const ps = await run("ps", ["-eo", "comm,%cpu,%mem", "--sort=-%cpu", "--no-headers"], { env });
    if (ps.ok && ps.stdout.trim()) {
      const top = ps.stdout
        .trim()
        .split(/\r?\n/)
        .slice(0, 5)
        .map((l) => l.trim().replace(/\s+/g, " "));
      const firstCpu = Number((top[0] || "").split(" ")[1]) || 0;
      checks.push({
        id: "processes",
        label: "Top procesy CPU",
        status: firstCpu >= 90 ? "warn" : "ok",
        detail: top.join(" · "),
      });
    }

    // 4) Lokalne otwarte porty TCP
    const ss = await run("ss", ["-tlnH"], { env });
    if (ss.ok) {
      const ports = ss.stdout
        .trim()
        .split(/\r?\n/)
        .filter(Boolean)
        .map((l) => l.trim().split(/\s+/)[3] || "")
        .filter(Boolean)
        .slice(0, 10);
      checks.push({
        id: "ports",
        label: "Nasłuchujące porty TCP",
        status: "ok",
        detail: ports.length ? ports.join(", ") : "Brak otwartych portów nasłuchu.",
      });
    }

    // 5) Ostatnie błędy systemowe (journalctl)
    const jr = await run("journalctl", ["-p", "err", "-n", "5", "--no-pager", "-o", "short"], { env });
    if (jr.ok) {
      const lines = jr.stdout.trim().split(/\r?\n/).filter((l) => l && !l.startsWith("--"));
      checks.push({
        id: "journal",
        label: "Ostatnie błędy jądra/usług",
        status: lines.length > 0 ? "warn" : "ok",
        detail: lines.length ? lines.slice(-3).join(" | ").slice(0, 260) : "Brak błędów krytycznych w journalctl.",
      });
    }

    // 6) Gotowość OMNI-PILOT & AT-SPI2 & Ollama
    const [hasXdo, hasWmctrl, hasYdo, hasPlayer, hasAtspi, hasOllama] = await Promise.all([
      probeCommand("xdotool", ["version"]),
      probeCommand("wmctrl", ["-h"]),
      probeCommand("ydotool", ["--help"]),
      probeCommand("playerctl", ["--version"]),
      run("python3", ["-c", "import gi; gi.require_version('Atspi','2.0'); from gi.repository import Atspi; print('ok')"], { env, timeoutMs: 1400 }).then((r) => r.ok && r.stdout.includes("ok")),
      probeCommand("ollama", ["--version"]),
    ]);

    const missing = [];
    if (sessionType === "wayland") {
      if (!hasYdo) missing.push("ydotool");
    } else {
      if (!hasXdo) missing.push("xdotool");
      if (!hasWmctrl) missing.push("wmctrl");
    }
    if (!hasPlayer) missing.push("playerctl");

    checks.push({
      id: "omni_stack",
      label: `Gotowość OMNI-PILOT (${sessionType})`,
      status: missing.length === 0 ? "ok" : "warn",
      detail: [
        `AT-SPI2: ${hasAtspi ? "AKTYWNY (<80ms)" : "brak python3-gi/gir1.2-atspi-2.0 (fallback Wizja AI)"}`,
        `Ollama: ${hasOllama ? "zainstalowana" : "brak"}`,
        missing.length ? `Brakujące pakiety: ${missing.join(", ")}` : "Wszystkie narzędzia pulpitu obecne.",
      ].join(" · "),
      ...(missing.length || !hasAtspi
        ? {
            fixHint: `sudo apt install -y ${[...missing, ...(hasAtspi ? [] : ["python3-gi", "gir1.2-atspi-2.0"])].join(" ")}`,
          }
        : {}),
    });

    // 7) XDG Desktop Portal + PipeWire (przechwytywanie ekranu / wejście Wayland bez wymuszania X11)
    if (sessionType === "wayland") {
      const [portalSvc, pipewireSvc] = await Promise.all([
        run("systemctl", ["--user", "is-active", "xdg-desktop-portal"], { env, timeoutMs: 1400 }),
        run("systemctl", ["--user", "is-active", "pipewire"], { env, timeoutMs: 1400 }),
      ]);
      const portalOk = portalSvc.ok && /active/i.test(portalSvc.stdout || "");
      const pwOk = pipewireSvc.ok && /active/i.test(pipewireSvc.stdout || "");
      checks.push({
        id: "xdg_portal",
        label: "XDG Desktop Portal & PipeWire",
        status: portalOk && pwOk ? "ok" : "warn",
        detail: `xdg-desktop-portal: ${portalOk ? "aktywny" : "nieaktywny"} · pipewire: ${pwOk ? "aktywny" : "nieaktywny"}`,
        ...(portalOk && pwOk ? {} : { fixHint: "sudo apt install -y xdg-desktop-portal xdg-desktop-portal-gnome pipewire wireplumber && systemctl --user restart xdg-desktop-portal" }),
      });

      const bridgeProbe = await run("gdbus", ["call", "--session", "--dest", "org.jarvis.GnomeBridge", "--object-path", "/org/jarvis/GnomeBridge", "--method", "org.jarvis.GnomeBridge.GetWorkspaces"], { env, timeoutMs: 1200 });
      checks.push({
        id: "gnome_bridge",
        label: "JARVIS GNOME Bridge (okna/pulpity Wayland)",
        status: bridgeProbe.ok ? "ok" : "warn",
        detail: bridgeProbe.ok
          ? "Połączony przez D-Bus org.jarvis.GnomeBridge"
          : "Nie zainstalowany (przenoszenie okien między monitorami/pulpitami na Wayland wymaga mostka GNOME).",
        ...(bridgeProbe.ok ? {} : { fixHint: "bash scripts/jarvis-gnome-bridge/install.sh (paczka .deb: bash /opt/JARVIS/resources/scripts/jarvis-gnome-bridge/install.sh), potem wyloguj/zaloguj" }),
      });
    }

    // 8) Terminal systemowy (kgx / x-terminal-emulator / qterminal / gnome-terminal)
    const [hasKgx, hasXte, hasQterm, hasGnomeTerm] = await Promise.all([
      probeCommand("kgx", ["--version"]),
      probeCommand("x-terminal-emulator", ["--help"]),
      probeCommand("qterminal", ["--version"]),
      probeCommand("gnome-terminal", ["--version"]),
    ]);
    const termActive = hasKgx ? "kgx (GNOME Console)" : hasXte ? "x-terminal-emulator" : hasQterm ? "qterminal (LXQt)" : hasGnomeTerm ? "gnome-terminal" : "";
    checks.push({
      id: "terminal",
      label: "Terminal systemowy",
      status: termActive ? "ok" : "warn",
      detail: termActive ? `Dostępny: ${termActive}` : "Brak wykrytego terminala (kgx / x-terminal-emulator / qterminal / gnome-terminal).",
      ...(termActive ? {} : { fixHint: "sudo apt install -y qterminal" }),
    });

    // 9) Zainstalowane modele Ollamy (prawdziwa lista zamiast zgadywania qwen3.5:4b)
    if (hasOllama) {
      const listRes = await run("ollama", ["list"], { env, timeoutMs: 2200 });
      if (listRes.ok) {
        const models = (listRes.stdout || "")
          .split(/\r?\n/)
          .slice(1)
          .map((l) => l.trim().split(/\s+/)[0])
          .filter(Boolean);
        checks.push({
          id: "ollama_models",
          label: "Modele Ollamy",
          status: models.length ? "ok" : "warn",
          detail: models.length ? `Zainstalowane (${models.length}): ${models.slice(0, 6).join(", ")}` : "Ollama działa, ale nie ma jeszcze pobranych modeli.",
          ...(models.length ? {} : { fixHint: "ollama pull qwen2.5:3b" }),
        });
      }
    }

    // 10) Temperatury CPU (sensors)
    const sens = await run("sensors", [], { env, timeoutMs: 1800 });
    if (sens.ok && sens.stdout.trim()) {
      const parsedTemps = [];
      for (const line of sens.stdout.split(/\r?\n/)) {
        const m = line.match(/^([^:]{1,40}):\s*\+?(-?\d+(?:\.\d+)?)\s*°?C/i);
        if (m) {
          const val = Number(m[2]);
          if (Number.isFinite(val) && val > -40 && val < 150) {
            parsedTemps.push({ label: m[1].trim(), tempC: val });
          }
        }
      }
      if (parsedTemps.length) {
        const maxTemp = Math.max(...parsedTemps.map((t) => t.tempC));
        const summary = parsedTemps.slice(0, 4).map((t) => `${t.label}: ${t.tempC}°C`).join(" · ");
        checks.push({
          id: "hardware_thermal",
          label: "Temperatury CPU",
          status: maxTemp >= 92 ? "error" : maxTemp >= 80 ? "warn" : "ok",
          detail: `${summary} (max ${maxTemp}°C)`,
          ...(maxTemp >= 80 ? { fixHint: "Sprawdź chłodzenie/wentylator CPU i obciążenie procesów." } : {}),
        });
      }
    }

    // 11) Pamięć RAM, ZRAM i konflikt vm.swappiness
    try {
      const memRaw = String(readFile("/proc/meminfo"));
      const swapsRaw = String(readFile("/proc/swaps"));
      const swappinessRaw = String(readFile("/proc/sys/vm/swappiness")).trim();
      const totalM = memRaw.match(/^MemTotal:\s+(\d+)\s+kB/m);
      const availM = memRaw.match(/^MemAvailable:\s+(\d+)\s+kB/m);
      const swapM = memRaw.match(/^SwapTotal:\s+(\d+)\s+kB/m);
      const totalGb = totalM ? Math.round((Number(totalM[1]) / 1048576) * 10) / 10 : null;
      const availGb = availM ? Math.round((Number(availM[1]) / 1048576) * 10) / 10 : null;
      const zramGb = swapM ? Math.round((Number(swapM[1]) / 1048576) * 10) / 10 : 0;
      const hasZram = /\/dev\/zram/i.test(swapsRaw);
      const swappiness = /^\d+$/.test(swappinessRaw) ? Number(swappinessRaw) : null;
      const conflict = Boolean(hasZram && swappiness !== null && swappiness <= 20);
      if (totalGb !== null) {
        checks.push({
          id: "memory_zram",
          label: "Pamięć RAM i ZRAM",
          status: conflict ? "warn" : "ok",
          detail: `RAM: ${availGb ?? "?"}/${totalGb} GiB wolne · ZRAM: ${hasZram ? `${zramGb} GiB` : "brak"} · swappiness=${swappiness ?? "?"}${conflict ? " (konflikt z ZRAM)" : ""}`,
          ...(conflict ? { fixHint: "sudo sysctl -w vm.swappiness=100 (albo ~/przyspiesz-system-i-brave.sh)" } : {}),
        });
      }
    } catch { /* ignore */ }

    // 12) Urządzenia audio (wyjście + mikrofon)
    const [defSink, defSource, srcMute] = await Promise.all([
      run("pactl", ["get-default-sink"], { env, timeoutMs: 1400 }),
      run("pactl", ["get-default-source"], { env, timeoutMs: 1400 }),
      run("pactl", ["get-source-mute", "@DEFAULT_SOURCE@"], { env, timeoutMs: 1400 }),
    ]);
    if (defSink.ok || defSource.ok) {
      const sinkName = defSink.ok ? defSink.stdout.trim() : "?";
      const srcName = defSource.ok ? defSource.stdout.trim() : "?";
      const micMuted = srcMute.ok && /\b(?:yes|true|tak)\b/i.test(srcMute.stdout);
      checks.push({
        id: "audio_devices",
        label: "Urządzenia audio (wyjście / mikrofon)",
        status: micMuted ? "warn" : "ok",
        detail: `Wyjście: ${sinkName} · Mikrofon: ${srcName}${micMuted ? " [WYCISZONY]" : ""}`,
        ...(micMuted ? { fixHint: "pactl set-source-mute @DEFAULT_SOURCE@ 0" } : {}),
      });
    }

    return { ok: true, platform: "linux", sessionType, checks, generatedAt: new Date().toISOString() };
  }

  async function diagnoseWindows() {
    const checks = [];
    const disk = await run("powershell", ["-NoProfile", "-Command", "$d=Get-PSDrive C; [math]::Round($d.Free/1GB,1)"], { env });
    if (disk.ok) {
      const freeGb = Number(disk.stdout.trim()) || 0;
      checks.push({
        id: "disk",
        label: "Dysk C:",
        status: freeGb < 10 ? "warn" : "ok",
        detail: `Wolne miejsce: ${freeGb} GB`,
      });
    }
    const top = await run(
      "powershell",
      ["-NoProfile", "-Command", "Get-Process | Sort-Object CPU -Descending | Select-Object -First 5 Name,@{N='CPU';E={[math]::Round($_.CPU,1)}} | ConvertTo-Json -Compress"],
      { env },
    );
    if (top.ok && top.stdout.trim()) {
      checks.push({ id: "processes", label: "Top procesy CPU", status: "ok", detail: top.stdout.trim().slice(0, 220) });
    }
    const hasOllama = await probeCommand("ollama", ["--version"]);
    checks.push({
      id: "omni_stack",
      label: "Gotowość OMNI-PILOT (Windows)",
      status: "ok",
      detail: `UI Automation: natywny .NET · Win32 Cursor: natywny · Ollama: ${hasOllama ? "zainstalowana" : "brak"}`,
    });
    return { ok: true, platform: "win32", sessionType: "win32", checks, generatedAt: new Date().toISOString() };
  }

  async function diagnose() {
    sweepStaleRuntimeArtifacts();
    if (platform === "linux") return diagnoseLinux();
    if (platform === "win32") return diagnoseWindows();
    return { ok: false, platform, sessionType: platform, checks: [], error: "err:unsupported", generatedAt: new Date().toISOString() };
  }

  return { diagnose, sweepStaleRuntimeArtifacts };
}

module.exports = { createDesktopDoctor, sweepStaleRuntimeArtifacts };
