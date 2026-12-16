// === Natywne sterowanie i diagnostyka systemu Linux (bez powłoki — execFile only) ===
// Zapewnia pełną parę funkcjonalną z Windows dla: zasilania, głośności (PipeWire/Pulse/ALSA),
// multimediów (MPRIS/playerctl), wykrywania GPU/VRAM, diagnostyki zależności (W1) i
// walidacji granic okna na wielu monitorach. Wszystkie wywołania systemu są wstrzykiwalne do testów.
const { execFile } = require("child_process");
const fs = require("fs");
const os = require("os");

function defaultRun(cmd, args, timeoutMs = 4000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        resolve({
          ok: false,
          code: err.code || "err",
          stdout: String(stdout || ""),
          stderr: String(stderr || err.message || ""),
        });
        return;
      }
      resolve({ ok: true, code: 0, stdout: String(stdout || ""), stderr: String(stderr || "") });
    });
  });
}

async function runChain(candidates, runner = defaultRun) {
  let lastCode = "err:not-found";
  for (const [cmd, args] of candidates) {
    const res = await runner(cmd, args);
    if (res.ok) return "ok";
    if (res.code !== "ENOENT") lastCode = `err:${res.code}`;
  }
  return lastCode;
}

/** Zasilanie na Linuxie: lock | sleep | shutdown | restart | logoff. */
async function linuxPower(action, opts = {}) {
  const runner = opts.run || defaultRun;
  const user = opts.user || os.userInfo().username;
  const a = String(action || "").toLowerCase().trim();
  const chains = {
    lock: [
      ["loginctl", ["lock-session"]],
      ["xdg-screensaver", ["lock"]],
      ["xscreensaver-command", ["-lock"]],
      ["lxqt-leave", ["--lockscreen"]],
      ["gnome-screensaver-command", ["-l"]],
    ],
    sleep: [["systemctl", ["suspend"]]],
    shutdown: [["systemctl", ["poweroff"]]],
    restart: [["systemctl", ["reboot"]]],
    logoff: [
      ["lxqt-leave", ["--logout"]],
      ["gnome-session-quit", ["--logout", "--no-prompt"]],
      ["loginctl", ["terminate-user", user]],
    ],
  };
  const chain = chains[a];
  if (!chain) return "err:unknown";
  return runChain(chain, runner);
}

/** Głośność na Linuxie: up | down | mute | set:<0-100> (PipeWire wpctl → PulseAudio pactl → ALSA amixer). */
async function linuxVolume(action, opts = {}) {
  const runner = opts.run || defaultRun;
  const a = String(action || "").toLowerCase().trim();
  const setMatch = a.match(/^set:(\d{1,3})$/);
  if (setMatch) {
    const pct = Math.max(0, Math.min(100, Number(setMatch[1])));
    return runChain(
      [
        ["wpctl", ["set-volume", "@DEFAULT_AUDIO_SINK@", `${pct}%`]],
        ["pactl", ["set-sink-volume", "@DEFAULT_SINK@", `${pct}%`]],
        ["amixer", ["-q", "sset", "Master", `${pct}%`]],
      ],
      runner,
    );
  }
  const chains = {
    up: [
      ["wpctl", ["set-volume", "-l", "1.5", "@DEFAULT_AUDIO_SINK@", "5%+"]],
      ["pactl", ["set-sink-volume", "@DEFAULT_SINK@", "+5%"]],
      ["amixer", ["-q", "sset", "Master", "5%+"]],
    ],
    down: [
      ["wpctl", ["set-volume", "@DEFAULT_AUDIO_SINK@", "5%-"]],
      ["pactl", ["set-sink-volume", "@DEFAULT_SINK@", "-5%"]],
      ["amixer", ["-q", "sset", "Master", "5%-"]],
    ],
    mute: [
      ["wpctl", ["set-mute", "@DEFAULT_AUDIO_SINK@", "toggle"]],
      ["pactl", ["set-sink-mute", "@DEFAULT_SINK@", "toggle"]],
      ["amixer", ["-q", "sset", "Master", "toggle"]],
    ],
  };
  const chain = chains[a];
  if (!chain) return "err:unknown";
  return runChain(chain, runner);
}

/** Multimedia na Linuxie: playpause | play | pause | next | prev | previous | stop (playerctl → MPRIS D-Bus). */
async function linuxMedia(action, opts = {}) {
  const runner = opts.run || defaultRun;
  const a = String(action || "").toLowerCase().trim();
  const map = {
    playpause: ["play-pause", "PlayPause"],
    play: ["play", "Play"],
    pause: ["pause", "Pause"],
    next: ["next", "Next"],
    prev: ["previous", "Previous"],
    previous: ["previous", "Previous"],
    stop: ["stop", "Stop"],
  };
  const pair = map[a];
  if (!pair) return "err:unknown";
  const [pctlArg, mprisMethod] = pair;
  return runChain(
    [
      ["playerctl", [pctlArg]],
      [
        "dbus-send",
        [
          "--print-reply",
          "--dest=org.mpris.MediaPlayer2.spotify",
          "/org/mpris/MediaPlayer2",
          `org.mpris.MediaPlayer2.Player.${mprisMethod}`,
        ],
      ],
    ],
    runner,
  );
}

/** Wykryj rzeczywiste GPU i VRAM na Linuxie (nvidia-smi → sysfs AMD/DRM → lspci). */
async function detectLinuxGpu(opts = {}) {
  const runner = opts.run || defaultRun;
  const readFile = opts.readFile || ((p) => fs.readFileSync(p, "utf8"));
  const readdir = opts.readdir || ((p) => fs.readdirSync(p));

  // 1) NVIDIA: dokładna nazwa i VRAM w MiB.
  const nv = await runner("nvidia-smi", ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"]);
  if (nv.ok && nv.stdout.trim()) {
    const line = nv.stdout.trim().split(/\r?\n/)[0];
    const [nameRaw, memRaw] = line.split(",").map((x) => x.trim());
    const memMb = Number(memRaw);
    return {
      gpu: nameRaw || "NVIDIA GPU",
      vramGb: Number.isFinite(memMb) && memMb > 0 ? Math.round((memMb / 1024) * 10) / 10 : 0,
    };
  }

  // 2) AMD / DRM sysfs: mem_info_vram_total (bajty).
  try {
    const cards = readdir("/sys/class/drm").filter((n) => /^card\d+$/.test(n));
    for (const c of cards) {
      try {
        const bytes = Number(String(readFile(`/sys/class/drm/${c}/device/mem_info_vram_total`)).trim());
        if (Number.isFinite(bytes) && bytes > 0) {
          return { gpu: `DRM ${c}`, vramGb: Math.round((bytes / 1073741824) * 10) / 10 };
        }
      } catch {
        /* nie każdy sterownik wystawia mem_info_vram_total */
      }
    }
  } catch {
    /* brak /sys/class/drm */
  }

  // 3) Fallback: lspci (nazwa karty, VRAM nieznany → 0).
  const pci = await runner("lspci", []);
  if (pci.ok && pci.stdout) {
    const vga = pci.stdout
      .split(/\r?\n/)
      .find((l) => /VGA compatible controller|3D controller/i.test(l));
    if (vga) {
      const idx = vga.indexOf(": ");
      return { gpu: idx >= 0 ? vga.slice(idx + 2).trim() : vga.trim(), vramGb: 0 };
    }
  }
  return { gpu: "", vramGb: 0 };
}

/** Odczytaj nazwę dystrybucji z /etc/os-release (bez zgadywania). */
function readLinuxDistro(readFile = (p) => fs.readFileSync(p, "utf8")) {
  try {
    const raw = String(readFile("/etc/os-release"));
    const m = raw.match(/^PRETTY_NAME=(?:"([^"]+)"|(.+))$/m);
    return (m && (m[1] || m[2]) ? (m[1] || m[2]).trim() : "Linux");
  } catch {
    return "Linux";
  }
}

/**
 * W1 (JARVIS_REPAIR_PLAN): Jeden diagnostyczny status zależności systemu Linux.
 * Zwraca uczciwe stany: "available" | "missing" | "disabled" | "error" z akcją naprawczą dla Ubuntu.
 */
async function linuxDiagnostics(opts = {}) {
  const runner = opts.run || defaultRun;
  const env = opts.env || process.env;
  const readFile = opts.readFile || ((p) => fs.readFileSync(p, "utf8"));
  const sessionType = env.XDG_SESSION_TYPE || (env.WAYLAND_DISPLAY ? "wayland" : env.DISPLAY ? "x11" : "headless");
  const distro = readLinuxDistro(readFile);
  const gpuInfo = await detectLinuxGpu({ run: runner, readFile, readdir: opts.readdir });

  const hasBin = async (cmd, args = ["--version"]) => {
    const r = await runner(cmd, args, 2500);
    return r.ok ? { ok: true, out: r.stdout.trim().split(/\r?\n/)[0] || "" } : { ok: false, code: r.code, err: r.stderr.trim() };
  };

  const items = [];

  // Audio (PipeWire / PulseAudio / ALSA)
  const wp = await hasBin("wpctl", ["--version"]);
  const pa = wp.ok ? wp : await hasBin("pactl", ["--version"]);
  const alsa = pa.ok ? pa : await hasBin("amixer", ["--version"]);
  items.push({
    id: "audio",
    label: "Sterowanie dźwiękiem (PipeWire/Pulse/ALSA)",
    status: wp.ok || pa.ok || alsa.ok ? "available" : "missing",
    detail: wp.ok ? "wpctl (PipeWire)" : pa.ok ? "pactl (PulseAudio)" : alsa.ok ? "amixer (ALSA)" : "Brak wpctl/pactl/amixer",
    ...(wp.ok || pa.ok || alsa.ok ? {} : { fixHint: "sudo apt install -y wireplumber pulseaudio-utils" }),
  });

  // Multimedia (MPRIS / playerctl)
  const pctl = await hasBin("playerctl", ["--version"]);
  items.push({
    id: "media",
    label: "Sterowanie multimediami (MPRIS)",
    status: pctl.ok ? "available" : "missing",
    detail: pctl.ok ? `playerctl ${pctl.out}` : "Brak playerctl (fallback D-Bus Spotify)",
    ...(pctl.ok ? {} : { fixHint: "sudo apt install -y playerctl" }),
  });

  // Klawiatura / mysz (X11 xdotool lub Wayland ydotool — spójne z desktop-doctor.cjs)
  if (sessionType === "wayland") {
    const ydo = await hasBin("ydotool", ["--help"]);
    items.push({
      id: "x11Input",
      label: "Automatyzacja klawiatury/myszy (Wayland)",
      status: ydo.ok ? "available" : "disabled",
      detail: ydo.ok
        ? "Sesja Wayland — aktywne sterowanie OMNI-PILOT przez ydotool (xdotool wymaga X11)."
        : "Sesja Wayland — xdotool wymaga X11; dla OMNI-PILOT na Wayland zainstaluj ydotool.",
      ...(ydo.ok ? {} : { fixHint: "sudo apt install -y ydotool ydotoold && sudo systemctl enable --now ydotoold" }),
    });
  } else {
    const xdo = await hasBin("xdotool", ["version"]);
    items.push({
      id: "x11Input",
      label: "Automatyzacja klawiatury/myszy (X11)",
      status: xdo.ok ? "available" : "missing",
      detail: xdo.ok ? xdo.out || "xdotool dostępny" : "Brak xdotool",
      ...(xdo.ok ? {} : { fixHint: "sudo apt install -y xdotool" }),
    });
  }

  // Lokalna Ollama
  const oll = await hasBin("ollama", ["--version"]);
  items.push({
    id: "ollama",
    label: "Lokalne AI (Ollama)",
    status: oll.ok ? "available" : "missing",
    detail: oll.ok ? oll.out || "ollama zainstalowana" : "Brak lokalnego binarium ollama",
    ...(oll.ok ? {} : { fixHint: "curl -fsSL https://ollama.com/install.sh | sh" }),
  });

  // Docker (CLI + działający demon — nigdy nie kłamie, że aktywny, gdy demon nie odpowiada!)
  const dockCli = await hasBin("docker", ["--version"]);
  if (!dockCli.ok) {
    items.push({
      id: "docker",
      label: "Docker (opcjonalny)",
      status: "missing",
      detail: "Brak CLI docker (nie jest wymagany do pracy JARVIS-a).",
      fixHint: "sudo apt install -y docker.io",
    });
  } else {
    const dockInfo = await runner("docker", ["info", "--format", "{{.ServerVersion}}"], 2500);
    items.push({
      id: "docker",
      label: "Docker (opcjonalny)",
      status: dockInfo.ok ? "available" : "disabled",
      detail: dockInfo.ok ? `Demon Docker ${dockInfo.stdout.trim()}` : "CLI zainstalowane, ale demon Docker nie działa.",
      ...(dockInfo.ok ? {} : { fixHint: "sudo systemctl enable --now docker" }),
    });
  }

  // SQLite & PostgreSQL CLI (opcjonalne)
  const sq = await hasBin("sqlite3", ["--version"]);
  items.push({
    id: "sqlite3",
    label: "SQLite CLI (opcjonalne)",
    status: sq.ok ? "available" : "missing",
    detail: sq.ok ? sq.out : "Brak sqlite3 (JARVIS używa IndexedDB bez tego narzędzia).",
    ...(sq.ok ? {} : { fixHint: "sudo apt install -y sqlite3" }),
  });

  const pg = await hasBin("psql", ["--version"]);
  items.push({
    id: "psql",
    label: "PostgreSQL CLI (opcjonalne)",
    status: pg.ok ? "available" : "missing",
    detail: pg.ok ? pg.out : "Brak psql.",
    ...(pg.ok ? {} : { fixHint: "sudo apt install -y postgresql-client" }),
  });

  // XDG Desktop Portal + PipeWire (kluczowe na Waylandzie bez przechodzenia na X11)
  if (sessionType === "wayland" || env.XDG_CURRENT_DESKTOP) {
    const portalSvc = await runner("systemctl", ["--user", "is-active", "xdg-desktop-portal"], 1800);
    const portalGnome = await runner("systemctl", ["--user", "is-active", "xdg-desktop-portal-gnome"], 1800);
    const portalBin = fs.existsSync("/usr/libexec/xdg-desktop-portal") || (await hasBin("xdg-desktop-portal", ["--version"])).ok;
    const portalActive = portalSvc.ok && String(portalSvc.stdout || "").trim() === "active";
    items.push({
      id: "xdg_portal",
      label: "XDG Desktop Portal (Wayland ScreenCast / RemoteDesktop)",
      status: portalActive ? "available" : portalBin ? "disabled" : "missing",
      detail: portalActive
        ? `xdg-desktop-portal aktywny${portalGnome.ok ? " (gnome)" : ""}`
        : portalBin
          ? "Usługa xdg-desktop-portal nieaktywna w sesji użytkownika"
          : "Brak xdg-desktop-portal",
      ...(portalActive ? {} : { fixHint: "sudo apt install -y xdg-desktop-portal xdg-desktop-portal-gnome pipewire wireplumber && systemctl --user restart xdg-desktop-portal" }),
    });
  }

  // Emulator terminala (Ubuntu 24.04 GNOME Console kgx / x-terminal-emulator / qterminal / gnome-terminal)
  const kgx = await hasBin("kgx", ["--version"]);
  const xte = kgx.ok ? kgx : await hasBin("x-terminal-emulator", ["--help"]);
  const qt = xte.ok ? xte : await hasBin("qterminal", ["--version"]);
  const gt = qt.ok ? qt : await hasBin("gnome-terminal", ["--version"]);
  items.push({
    id: "terminal",
    label: "Terminal systemowy",
    status: kgx.ok || xte.ok || qt.ok || gt.ok ? "available" : "missing",
    detail: kgx.ok
      ? "kgx (GNOME Console)"
      : xte.ok
        ? "x-terminal-emulator"
        : qt.ok
          ? "qterminal (LXQt)"
          : gt.ok
            ? "gnome-terminal"
            : "Brak kgx / x-terminal-emulator / qterminal / gnome-terminal",
    ...(kgx.ok || xte.ok || qt.ok || gt.ok ? {} : { fixHint: "sudo apt install -y qterminal" }),
  });

  // Opcjonalne rozszerzenie JARVIS GNOME Bridge (zarządzanie oknami i workspace na Waylandzie)
  if (sessionType === "wayland") {
    const gb = await runner("gdbus", ["call", "--session", "--dest", "org.jarvis.GnomeBridge", "--object-path", "/org/jarvis/GnomeBridge", "--method", "org.jarvis.GnomeBridge.GetWorkspaces"], 1500);
    items.push({
      id: "gnome_bridge",
      label: "JARVIS GNOME Bridge (okna/obszary robocze Wayland)",
      status: gb.ok ? "available" : "disabled",
      detail: gb.ok
        ? "Aktywne rozszerzenie D-Bus org.jarvis.GnomeBridge"
        : "Opcjonalne rozszerzenie nieaktywne — przenoszenie okien i przełączanie pulpitów na Waylandzie wymaga mostka GNOME.",
      ...(gb.ok ? {} : { fixHint: "bash scripts/jarvis-gnome-bridge/install.sh (paczka .deb: bash /opt/JARVIS/resources/scripts/jarvis-gnome-bridge/install.sh), potem wyloguj/zaloguj" }),
    });
  }

  return {
    ok: true,
    platform: "linux",
    distro,
    sessionType,
    gpu: gpuInfo.gpu,
    vramGb: gpuInfo.vramGb,
    items,
  };
}

/** Odczytaj bieżący poziom głośności (0-100%) i wyciszenie z PipeWire / PulseAudio / ALSA. */
async function linuxVolumeStatus(opts = {}) {
  const runner = opts.run || defaultRun;

  const wp = await runner("wpctl", ["get-volume", "@DEFAULT_AUDIO_SINK@"], 2000);
  if (wp.ok && wp.stdout) {
    const m = String(wp.stdout).match(/Volume:\s*([0-9]+(?:\.[0-9]+)?)/i);
    if (m) {
      const pct = Math.round(Number(m[1]) * 100);
      const muted = /\[MUTED\]/i.test(wp.stdout);
      return {
        ok: true,
        status: "SUCCESS",
        channel: "desktop-local",
        backend: "wpctl",
        percent: Number.isFinite(pct) ? pct : null,
        muted,
        raw: wp.stdout.trim(),
      };
    }
  }

  const pv = await runner("pactl", ["get-sink-volume", "@DEFAULT_SINK@"], 2000);
  if (pv.ok && pv.stdout) {
    const m = String(pv.stdout).match(/(\d{1,3})%/);
    const pm = await runner("pactl", ["get-sink-mute", "@DEFAULT_SINK@"], 2000);
    const muted = pm.ok && /\byes\b/i.test(pm.stdout || "");
    if (m) {
      return {
        ok: true,
        status: "SUCCESS",
        channel: "desktop-local",
        backend: "pactl",
        percent: Number(m[1]),
        muted,
        raw: pv.stdout.trim(),
      };
    }
  }

  const am = await runner("amixer", ["get", "Master"], 2000);
  if (am.ok && am.stdout) {
    const m = String(am.stdout).match(/\[(\d{1,3})%\]/);
    if (m) {
      return {
        ok: true,
        status: "SUCCESS",
        channel: "desktop-local",
        backend: "amixer",
        percent: Number(m[1]),
        muted: /\[off\]/i.test(am.stdout),
        raw: am.stdout.trim(),
      };
    }
  }

  return {
    ok: false,
    status: "UNAVAILABLE",
    channel: "desktop-local",
    backend: "none",
    percent: null,
    muted: null,
    error: "Brak aktywnego narzędzia audio (wpctl / pactl / amixer).",
  };
}

/** Steruj głośnością z weryfikacją stanu przed/po i twardym limitem bezpieczeństwa 0–100%. */
async function linuxVolumeControl(action, value, opts = {}) {
  const runner = opts.run || defaultRun;
  const act = String(action || "get").toLowerCase().trim();

  if (act === "get" || act === "status") {
    const cur = await linuxVolumeStatus({ run: runner });
    return {
      ...cur,
      action: "get",
      verified: cur.ok,
      detail: cur.ok
        ? `Głośność systemu (${cur.backend}): ${cur.percent}%${cur.muted ? " [WYCISZONO]" : ""}.`
        : cur.error,
    };
  }

  const step = Math.max(5, Math.min(30, Number(value) || 5));
  let chain = null;

  if (act === "set") {
    const targetPct = Math.max(0, Math.min(100, Math.round(Number(value))));
    if (!Number.isFinite(targetPct)) {
      return { ok: false, status: "FAILED", channel: "desktop-local", action: act, error: "Podaj poziom głośności 0–100%." };
    }
    chain = [
      ["wpctl", ["set-volume", "-l", "1.0", "@DEFAULT_AUDIO_SINK@", `${targetPct}%`]],
      ["pactl", ["set-sink-volume", "@DEFAULT_SINK@", `${targetPct}%`]],
      ["amixer", ["-q", "sset", "Master", `${targetPct}%`]],
    ];
  } else if (act === "up") {
    chain = [
      ["wpctl", ["set-volume", "-l", "1.0", "@DEFAULT_AUDIO_SINK@", `${step}%+`]],
      ["pactl", ["set-sink-volume", "@DEFAULT_SINK@", `+${step}%`]],
      ["amixer", ["-q", "sset", "Master", `${step}%+`]],
    ];
  } else if (act === "down") {
    chain = [
      ["wpctl", ["set-volume", "@DEFAULT_AUDIO_SINK@", `${step}%-`]],
      ["pactl", ["set-sink-volume", "@DEFAULT_SINK@", `-${step}%`]],
      ["amixer", ["-q", "sset", "Master", `${step}%-`]],
    ];
  } else if (act === "mute") {
    chain = [
      ["wpctl", ["set-mute", "@DEFAULT_AUDIO_SINK@", "1"]],
      ["pactl", ["set-sink-mute", "@DEFAULT_SINK@", "1"]],
      ["amixer", ["-q", "sset", "Master", "mute"]],
    ];
  } else if (act === "unmute") {
    chain = [
      ["wpctl", ["set-mute", "@DEFAULT_AUDIO_SINK@", "0"]],
      ["pactl", ["set-sink-mute", "@DEFAULT_SINK@", "0"]],
      ["amixer", ["-q", "sset", "Master", "unmute"]],
    ];
  } else if (act === "toggle") {
    chain = [
      ["wpctl", ["set-mute", "@DEFAULT_AUDIO_SINK@", "toggle"]],
      ["pactl", ["set-sink-mute", "@DEFAULT_SINK@", "toggle"]],
      ["amixer", ["-q", "sset", "Master", "toggle"]],
    ];
  } else {
    return { ok: false, status: "FAILED", channel: "desktop-local", action: act, error: `Nieznana akcja głośności: ${act}` };
  }

  let usedBackend = null;
  let lastErr = "err:not-found";
  for (const [cmd, args] of chain) {
    const r = await runner(cmd, args, 2500);
    if (r.ok) {
      usedBackend = cmd;
      break;
    }
    if (r.code !== "ENOENT") {
      lastErr = `err:${r.code || "failed"}`;
    }
  }

  if (!usedBackend) {
    return {
      ok: false,
      status: lastErr === "err:not-found" ? "UNAVAILABLE" : "FAILED",
      channel: "desktop-local",
      action: act,
      verified: false,
      error: lastErr === "err:not-found"
        ? "Brak aktywnego sterownika audio (wpctl / pactl / amixer)."
        : `Nie udało się zmienić głośności (${lastErr}).`,
    };
  }

  const after = await linuxVolumeStatus({ run: runner });
  if (after.ok) {
    return {
      ok: true,
      status: "SUCCESS",
      channel: "desktop-local",
      action: act,
      backend: after.backend || usedBackend,
      percent: after.percent,
      muted: after.muted,
      verified: true,
      detail: `Głośność po akcji (${act}): ${after.percent}%${after.muted ? " [WYCISZONO]" : ""}.`,
    };
  }

  return {
    ok: true,
    status: "UNVERIFIED",
    channel: "desktop-local",
    action: act,
    backend: usedBackend,
    percent: null,
    muted: null,
    verified: false,
    detail: `Wysłano komendę audio (${usedBackend}), ale nie udało się odczytać aktualnego poziomu w celu potwierdzenia.`,
  };
}

/**
 * Walidacja zapisanych współrzędnych okna względem aktywnych ekranów.
 * Zapobiega otwarciu okna JARVIS-a poza widocznym monitorem po odłączeniu drugiego ekranu.
 */
function clampWindowBounds(saved, displays) {
  const def = { width: 1120, height: 820 };
  const w = Math.max(380, Math.min(Number(saved?.width) || def.width, 3840));
  const h = Math.max(560, Math.min(Number(saved?.height) || def.height, 2160));
  if (typeof saved?.x !== "number" || typeof saved?.y !== "number" || !Array.isArray(displays) || !displays.length) {
    return { width: w, height: h };
  }
  const visible = displays.some((d) => {
    const wa = d.workArea || d.bounds || d;
    if (!wa) return false;
    const overlapX = Math.min(saved.x + w, wa.x + wa.width) - Math.max(saved.x, wa.x);
    const overlapY = Math.min(saved.y + h, wa.y + wa.height) - Math.max(saved.y, wa.y);
    return overlapX >= 120 && overlapY >= 80;
  });
  return visible ? { width: w, height: h, x: saved.x, y: saved.y } : { width: w, height: h };
}

/** Redaguje sekrety ze schowka systemowego przed przekazaniem do modelu AI lub logów. */
function redactClipboardSecrets(text) {
  let out = String(text || "");
  let containsSecret = false;
  const rules = [
    [/KGAT_[A-Za-z0-9_-]{8,}/g, "[REDACTED:KAGGLE_TOKEN]"],
    [/sk-or-v1-[A-Za-z0-9]{12,}/g, "[REDACTED:OPENROUTER_KEY]"],
    [/sk-ant-[A-Za-z0-9_-]{12,}/g, "[REDACTED:ANTHROPIC_KEY]"],
    [/sk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{16,}/g, "[REDACTED:OPENAI_KEY]"],
    [/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED:GOOGLE_KEY]"],
    [/hf_[A-Za-z0-9]{12,}/g, "[REDACTED:HF_TOKEN]"],
    [/gsk_[A-Za-z0-9]{12,}/g, "[REDACTED:GROQ_KEY]"],
    [/(?:ghp|gho|ghu|ghs)_[A-Za-z0-9]{16,}/g, "[REDACTED:GITHUB_PAT]"],
    [/github_pat_[A-Za-z0-9_]{20,}/g, "[REDACTED:GITHUB_PAT]"],
    [/Bearer\s+[A-Za-z0-9._-]{16,}/gi, "Bearer [REDACTED]"],
    [/-----BEGIN\s+(?:RSA\s+|EC\s+|OPENSSH\s+|PGP\s+)?PRIVATE\s+KEY-----[\s\S]*?-----END\s+(?:RSA\s+|EC\s+|OPENSSH\s+|PGP\s+)?PRIVATE\s+KEY-----/g, "[REDACTED:PRIVATE_KEY]"],
  ];
  for (const [re, repl] of rules) {
    if (re.test(out)) {
      containsSecret = true;
      out = out.replace(re, repl);
    }
  }
  return { text: out, redacted: containsSecret, containsSecret };
}

function defaultRunWithInput(cmd, args, input, timeoutMs = 2500) {
  const { spawn } = require("child_process");
  return new Promise((resolve) => {
    let settled = false;
    let stdout = "";
    let stderr = "";
    let child;
    try {
      child = spawn(cmd, args, { shell: false, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    } catch (e) {
      resolve({ ok: false, code: e?.code || "ERR", stdout: "", stderr: e?.message || String(e) });
      return;
    }
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill(); } catch { /* ignore */ }
      resolve({ ok: false, code: "ETIMEDOUT", stdout, stderr: "timeout" });
    }, timeoutMs);
    child.stdout.on("data", (d) => { stdout = (stdout + d.toString()).slice(-16384); });
    child.stderr.on("data", (d) => { stderr = (stderr + d.toString()).slice(-16384); });
    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok: false, code: err?.code || "ERR", stdout, stderr: err?.message || String(err) });
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok: code === 0, code: code ?? 0, stdout, stderr });
    });
    try {
      child.stdin.end(String(input || ""), "utf8");
    } catch {
      /* ignore broken pipe */
    }
  });
}

function isWaylandSession(env = process.env) {
  return String(env?.XDG_SESSION_TYPE || "").toLowerCase() === "wayland" || Boolean(env?.WAYLAND_DISPLAY);
}

/** Odczyt schowka systemowego (wl-paste na Wayland → xclip/xsel na X11 → fallback Electron) z redakcją sekretów. */
async function linuxClipboardRead(opts = {}) {
  const runner = opts.run || defaultRun;
  const env = opts.env || process.env;
  const electronClipboard = opts.electronClipboard || null;
  const candidates = isWaylandSession(env)
    ? [
        ["wl-paste", ["--no-newline"]],
        ["xclip", ["-o", "-selection", "clipboard"]],
        ["xsel", ["-ob"]],
      ]
    : [
        ["xclip", ["-o", "-selection", "clipboard"]],
        ["xsel", ["-ob"]],
        ["wl-paste", ["--no-newline"]],
      ];

  let backend = null;
  let raw = "";
  for (const [cmd, args] of candidates) {
    const r = await runner(cmd, args, 2000);
    if (r.ok) {
      backend = cmd;
      raw = String(r.stdout || "");
      break;
    }
  }

  if (!backend && electronClipboard && typeof electronClipboard.readText === "function") {
    try {
      raw = String(electronClipboard.readText() || "");
      backend = "electron-clipboard";
    } catch {
      backend = null;
    }
  }

  if (!backend) {
    return {
      ok: false,
      status: "UNAVAILABLE",
      channel: "desktop-local",
      backend: "none",
      text: "",
      length: 0,
      containsSecret: false,
      preview: "",
      error: "Brak aktywnego narzędzia schowka (wl-clipboard / xclip / xsel).",
      fixHint: isWaylandSession(env) ? "Zainstaluj wl-clipboard: sudo apt install wl-clipboard" : "Zainstaluj xclip: sudo apt install xclip",
    };
  }

  const clipped = raw.slice(0, 8000);
  const red = redactClipboardSecrets(clipped);
  return {
    ok: true,
    status: "SUCCESS",
    channel: "desktop-local",
    backend,
    text: red.text,
    length: clipped.length,
    containsSecret: red.containsSecret,
    preview: red.text.slice(0, 160),
  };
}

/** Bezpieczny zapis do schowka systemowego (wl-copy na Wayland → xclip/xsel na X11 → fallback Electron). */
async function linuxClipboardWrite(text, opts = {}) {
  const value = String(text ?? "");
  if (!value) {
    return { ok: false, status: "FAILED", channel: "desktop-local", backend: "none", error: "Tekst do skopiowania nie może być pusty.", verified: false };
  }
  if (value.length > 16000) {
    return { ok: false, status: "FAILED", channel: "desktop-local", backend: "none", error: "Tekst do skopiowania przekracza limit 16 000 znaków.", verified: false };
  }
  const runInput = opts.runWithInput || defaultRunWithInput;
  const env = opts.env || process.env;
  const electronClipboard = opts.electronClipboard || null;

  const candidates = isWaylandSession(env)
    ? [
        ["wl-copy", []],
        ["xclip", ["-selection", "clipboard"]],
        ["xsel", ["-ib"]],
      ]
    : [
        ["xclip", ["-selection", "clipboard"]],
        ["xsel", ["-ib"]],
        ["wl-copy", []],
      ];

  for (const [cmd, args] of candidates) {
    const r = await runInput(cmd, args, value, 2500);
    if (r.ok) {
      return {
        ok: true,
        status: "SUCCESS",
        channel: "desktop-local",
        backend: cmd,
        length: value.length,
        verified: true,
      };
    }
  }

  if (electronClipboard && typeof electronClipboard.writeText === "function") {
    try {
      electronClipboard.writeText(value);
      return {
        ok: true,
        status: "SUCCESS",
        channel: "desktop-local",
        backend: "electron-clipboard",
        length: value.length,
        verified: true,
      };
    } catch (e) {
      return {
        ok: false,
        status: "FAILED",
        channel: "desktop-local",
        backend: "electron-clipboard",
        error: e?.message || String(e),
        verified: false,
      };
    }
  }

  return {
    ok: false,
    status: "UNAVAILABLE",
    channel: "desktop-local",
    backend: "none",
    length: 0,
    verified: false,
    error: "Brak narzędzia zapisu schowka (wl-clipboard / xclip / xsel).",
    fixHint: isWaylandSession(env) ? "Zainstaluj wl-clipboard: sudo apt install wl-clipboard" : "Zainstaluj xclip: sudo apt install xclip",
  };
}

function parsePactlShortList(stdout, defaultName) {
  return String(stdout || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(/\t+/);
      const id = parts[0] || "";
      const name = parts[1] || "";
      const driver = parts[2] || "";
      const spec = parts[3] || "";
      const state = parts[4] || "";
      return {
        id,
        name,
        driver,
        spec,
        state,
        isMonitor: /\.monitor$/i.test(name),
        isDefault: Boolean(defaultName && name === defaultName),
      };
    })
    .filter((d) => d.name);
}

/** Odczytaj wyjścia audio (sinks) i mikrofony (sources) w PipeWire / PulseAudio. */
async function linuxAudioDevices(opts = {}) {
  const runner = opts.run || defaultRun;
  const [sinksRes, sourcesRes, defSinkRes, defSourceRes, srcMuteRes, volStatus] = await Promise.all([
    runner("pactl", ["list", "short", "sinks"], 2200),
    runner("pactl", ["list", "short", "sources"], 2200),
    runner("pactl", ["get-default-sink"], 1800),
    runner("pactl", ["get-default-source"], 1800),
    runner("pactl", ["get-source-mute", "@DEFAULT_SOURCE@"], 1800),
    linuxVolumeStatus({ run: runner }),
  ]);

  if (!sinksRes.ok && !sourcesRes.ok) {
    return {
      ok: false,
      status: "UNAVAILABLE",
      channel: "desktop-local",
      error: "err:pactl-unavailable",
      detail: "Brak aktywnego serwera audio PulseAudio/PipeWire (pactl).",
    };
  }

  const defaultSink = defSinkRes.ok ? String(defSinkRes.stdout || "").trim() : "";
  const defaultSource = defSourceRes.ok ? String(defSourceRes.stdout || "").trim() : "";
  const sinks = parsePactlShortList(sinksRes.stdout, defaultSink);
  const sources = parsePactlShortList(sourcesRes.stdout, defaultSource);
  const microphones = sources.filter((s) => !s.isMonitor);
  let sourceMuted = null;
  if (srcMuteRes.ok) {
    if (/\b(?:yes|true|tak)\b/i.test(srcMuteRes.stdout)) sourceMuted = true;
    else if (/\b(?:no|false|nie)\b/i.test(srcMuteRes.stdout)) sourceMuted = false;
  }

  return {
    ok: true,
    status: "SUCCESS",
    channel: "desktop-local",
    defaultSink,
    defaultSource,
    sourceMuted,
    volumePercent: volStatus.ok ? volStatus.percent : null,
    volumeMuted: volStatus.ok ? volStatus.muted : null,
    sinks,
    sources,
    microphones,
  };
}

/** Przełącz domyślne wyjście audio (sink) lub mikrofon (source) po nazwie, fragmencie nazwy lub ID. */
async function linuxSetAudioDevice(payload = {}, opts = {}) {
  const runner = opts.run || defaultRun;
  const kindRaw = String(payload.kind || "sink").toLowerCase().trim();
  const isSource = kindRaw === "source" || kindRaw === "input" || kindRaw === "mic" || kindRaw === "microphone";
  const target = String(payload.target || "").trim();
  if (!target) {
    return { ok: false, status: "FAILED", channel: "desktop-local", error: "err:empty", detail: "Podaj nazwę lub fragment nazwy urządzenia audio." };
  }

  const devInfo = await linuxAudioDevices({ run: runner });
  if (!devInfo.ok) return devInfo;

  const pool = isSource ? (devInfo.microphones.length ? devInfo.microphones : devInfo.sources) : devInfo.sinks;
  const q = target.toLowerCase();
  const hit =
    pool.find((d) => d.id === target || d.name.toLowerCase() === q) ||
    pool.find((d) => d.name.toLowerCase().includes(q));

  if (!hit) {
    return {
      ok: false,
      status: "FAILED",
      channel: "desktop-local",
      kind: isSource ? "source" : "sink",
      error: "err:device-not-found",
      detail: `Nie znaleziono urządzenia „${target}”. Dostępne: ${pool.map((d) => `${d.id}:${d.name}`).join(", ") || "brak"}.`,
    };
  }

  const setCmd = isSource ? "set-default-source" : "set-default-sink";
  const getCmd = isSource ? "get-default-source" : "get-default-sink";
  const setRes = await runner("pactl", [setCmd, hit.name], 2200);
  if (!setRes.ok) {
    return {
      ok: false,
      status: "FAILED",
      channel: "desktop-local",
      kind: isSource ? "source" : "sink",
      error: `err:${setRes.code}`,
      detail: setRes.stderr || `Nie udało się przełączyć urządzenia na ${hit.name}.`,
    };
  }

  const verifyRes = await runner("pactl", [getCmd], 1800);
  const currentDefault = verifyRes.ok ? String(verifyRes.stdout || "").trim() : "";
  const verified = currentDefault === hit.name;
  return {
    ok: true,
    status: verified ? "SUCCESS" : "UNVERIFIED",
    channel: "desktop-local",
    kind: isSource ? "source" : "sink",
    verified,
    selected: hit,
    currentDefault,
  };
}

function parseSensorsTemperatures(stdout) {
  const temps = [];
  for (const line of String(stdout || "").split(/\r?\n/)) {
    const m = line.match(/^([^:]{1,40}):\s*\+?(-?\d+(?:\.\d+)?)\s*°?C/i);
    if (m) {
      const val = Number(m[2]);
      if (Number.isFinite(val) && val > -40 && val < 150) {
        temps.push({ label: m[1].trim(), tempC: Math.round(val * 10) / 10 });
      }
    }
  }
  return temps;
}

/** Zbierz żywą telemetrię sprzętową komputera Linux (temperatury CPU, RAM/ZRAM/swappiness, dysk USB/SSD, sieć, audio). */
async function linuxHardwareHealth(opts = {}) {
  const runner = opts.run || defaultRun;
  const env = opts.env || process.env;
  const readFile = opts.readFile || ((p) => fs.readFileSync(p, "utf8"));
  const readdir = opts.readdir || ((p) => fs.readdirSync(p));
  const safeRead = (p) => {
    try { return String(readFile(p)); } catch { return ""; }
  };

  const cpuList = typeof opts.cpus === "function" ? opts.cpus() : os.cpus();
  const cpuModel = (cpuList && cpuList[0] && cpuList[0].model) || "Unknown CPU";
  const cores = Array.isArray(cpuList) ? cpuList.length : 1;
  const loadAvg = (typeof opts.loadavg === "function" ? opts.loadavg() : os.loadavg()).map((n) => Math.round(n * 100) / 100);
  const governor = safeRead("/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor").trim() || null;

  // Temperatury: sensors → fallback sysfs hwmon
  let temps = [];
  const sensRes = await runner("sensors", [], 2000);
  if (sensRes.ok && sensRes.stdout) {
    temps = parseSensorsTemperatures(sensRes.stdout);
  }
  if (!temps.length) {
    try {
      const hwmons = readdir("/sys/class/hwmon").filter((n) => /^hwmon\d+$/.test(n));
      for (const h of hwmons) {
        const files = readdir(`/sys/class/hwmon/${h}`).filter((f) => /^temp\d+_input$/.test(f));
        for (const f of files) {
          const rawVal = Number(safeRead(`/sys/class/hwmon/${h}/${f}`).trim());
          if (Number.isFinite(rawVal) && rawVal > 0) {
            const lbl = safeRead(`/sys/class/hwmon/${h}/${f.replace("_input", "_label")}`).trim() || `${h}/${f}`;
            temps.push({ label: lbl, tempC: Math.round((rawVal / 1000) * 10) / 10 });
          }
        }
      }
    } catch { /* ignore */ }
  }
  const maxTempC = temps.length ? Math.max(...temps.map((t) => t.tempC)) : null;
  const pkgEntry = temps.find((t) => /package|tctl|tdie/i.test(t.label)) || temps[0] || null;
  const thermalStatus = maxTempC === null ? "unknown" : maxTempC >= 92 ? "error" : maxTempC >= 80 ? "warn" : "ok";

  // RAM, ZRAM i vm.swappiness
  const meminfo = safeRead("/proc/meminfo");
  const parseKb = (key) => {
    const m = meminfo.match(new RegExp(`^${key}:\\s+(\\d+)\\s+kB`, "m"));
    return m ? Number(m[1]) : null;
  };
  const memTotalKb = parseKb("MemTotal");
  const memAvailKb = parseKb("MemAvailable");
  const swapTotalKb = parseKb("SwapTotal");
  const totalRamGb = memTotalKb ? Math.round((memTotalKb / 1048576) * 10) / 10 : Math.round(((typeof opts.totalmem === "function" ? opts.totalmem() : os.totalmem()) / 1073741824) * 10) / 10;
  const availableRamGb = memAvailKb ? Math.round((memAvailKb / 1048576) * 10) / 10 : Math.round(((typeof opts.freemem === "function" ? opts.freemem() : os.freemem()) / 1073741824) * 10) / 10;
  const swapsRaw = safeRead("/proc/swaps");
  const zramActive = /\/dev\/zram/i.test(swapsRaw);
  const zramGb = swapTotalKb ? Math.round((swapTotalKb / 1048576) * 10) / 10 : 0;
  const swappinessRaw = safeRead("/proc/sys/vm/swappiness").trim();
  const swappiness = /^\d+$/.test(swappinessRaw) ? Number(swappinessRaw) : null;
  const swappinessConflict = Boolean(zramActive && swappiness !== null && swappiness <= 20);

  // Dysk i sieć oraz GPU/Audio
  const [gpuInfo, lsblkRes, dfRes, ipRes, audio] = await Promise.all([
    detectLinuxGpu({ run: runner, readFile, readdir }),
    runner("lsblk", ["-dno", "NAME,TRAN,MODEL,SIZE"], 2000),
    runner("df", ["-P", "-h", "/"], 2000),
    runner("ip", ["-br", "addr"], 2000),
    linuxAudioDevices({ run: runner }),
  ]);

  const disks = lsblkRes.ok
    ? String(lsblkRes.stdout || "")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !/^loop\d+/i.test(l) && !/^zram\d+/i.test(l))
    : [];
  const isUsbRoot = disks.some((d) => /\busb\b/i.test(d));
  let rootDiskSummary = "";
  if (dfRes.ok) {
    const row = (dfRes.stdout.trim().split(/\r?\n/)[1] || "").trim().split(/\s+/);
    if (row.length >= 5) rootDiskSummary = `${row[2]} / ${row[1]} (${row[4]}), wolne ${row[3]}`;
  }
  const networkUp = ipRes.ok
    ? String(ipRes.stdout || "")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && /\bUP\b/.test(l))
    : [];

  return {
    ok: true,
    status: "SUCCESS",
    channel: "desktop-local",
    platform: "linux",
    distro: readLinuxDistro(readFile),
    sessionType: env.XDG_SESSION_TYPE || (env.WAYLAND_DISPLAY ? "wayland" : env.DISPLAY ? "x11" : "headless"),
    desktopEnv: env.XDG_CURRENT_DESKTOP || "",
    cpu: { model: cpuModel, cores, governor, loadAvg },
    thermal: { status: thermalStatus, packageTempC: pkgEntry ? pkgEntry.tempC : null, maxTempC, sensors: temps.slice(0, 8) },
    memory: {
      totalRamGb,
      availableRamGb,
      zramActive,
      zramGb,
      swappiness,
      swappinessConflict,
      ...(swappinessConflict ? { fixHint: "sudo sysctl -w vm.swappiness=100" } : {}),
    },
    gpu: gpuInfo,
    storage: { rootSummary: rootDiskSummary, disks, isUsbRoot },
    network: { up: networkUp },
    audio: audio.ok
      ? {
          defaultSink: audio.defaultSink,
          defaultSource: audio.defaultSource,
          sourceMuted: audio.sourceMuted,
          volumePercent: audio.volumePercent,
        }
      : null,
  };
}

module.exports = {
  linuxPower,
  linuxVolume,
  linuxVolumeStatus,
  linuxVolumeControl,
  linuxMedia,
  detectLinuxGpu,
  readLinuxDistro,
  linuxDiagnostics,
  linuxHardwareHealth,
  linuxAudioDevices,
  linuxSetAudioDevice,
  clampWindowBounds,
  redactClipboardSecrets,
  linuxClipboardRead,
  linuxClipboardWrite,
};
