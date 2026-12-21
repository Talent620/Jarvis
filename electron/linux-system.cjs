// === Natywne sterowanie i diagnostyka systemu Linux (bez powłoki — execFile only) ===
// Zapewnia pełną parę funkcjonalną z Windows dla: zasilania, głośności (PipeWire/Pulse/ALSA),
// multimediów (MPRIS/playerctl), wykrywania GPU/VRAM, diagnostyki zależności (W1) i
// walidacji granic okna na wielu monitorach. Wszystkie wywołania systemu są wstrzykiwalne do testów.
const { execFile } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const SECRET_ENV_NAME_RE =
  /(?:_API_KEY|_API_KEYS|_SECRET|_TOKEN|_PASSWORD|_PRIVATE_KEY|_PASSWD|^JARVIS_VAULT_|^TELEGRAM_BOT_TOKEN$|^GH_TOKEN$|^GITHUB_TOKEN$)/i;
const SECRET_ENV_VALUE_RE =
  /^(?:nvapi-|gsk_|xai-|csk-|mstrl_|sk-ant-|sk-or-v1-|AIza|tvly-|KGAT_|__jarvis_main_vault__:)/;

/**
 * Zwraca oczyszczoną kopię `process.env` dla procesów potomnych (wycina sekrety/klucze API).
 */
function buildSanitizedChildEnv(baseEnv = process.env, extra = {}) {
  const out = {};
  const src = baseEnv && typeof baseEnv === "object" ? baseEnv : {};
  for (const [k, v] of Object.entries(src)) {
    if (v === undefined || v === null) continue;
    if (SECRET_ENV_NAME_RE.test(k)) continue;
    const sv = String(v);
    if (SECRET_ENV_VALUE_RE.test(sv.trim())) continue;
    out[k] = sv;
  }
  if (extra && typeof extra === "object") {
    for (const [ek, ev] of Object.entries(extra)) {
      if (ev === undefined || ev === null) delete out[ek];
      else out[ek] = String(ev);
    }
  }
  return out;
}

function defaultRun(cmd, args, timeoutMs = 4000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, windowsHide: true, env: buildSanitizedChildEnv() }, (err, stdout, stderr) => {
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

/** Głośność na Linuxie: up | down | mute | unmute | set:<0-100> (PipeWire wpctl → PulseAudio pactl → ALSA amixer). */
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
    unmute: [
      ["wpctl", ["set-mute", "@DEFAULT_AUDIO_SINK@", "0"]],
      ["pactl", ["set-sink-mute", "@DEFAULT_SINK@", "0"]],
      ["amixer", ["-q", "sset", "Master", "unmute"]],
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
    const muted = pm.ok && /\b(?:yes|true|tak)\b/i.test(pm.stdout || "");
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

const HEADSET_NAME_RE = /(jabra|usb-|bluez|headset|logitech|poly|plantronics|sony|bose|hyperx|corsair|airpods|steelseries|razer|sennheiser|beats)/i;

function extractDeviceKey(name) {
  const s = String(name || "").toLowerCase();
  const m = /(jabra[^.]*|logitech[^.]*|plantronics[^.]*|poly[^.]*|bluez_output\.[^.]+|bluez_input\.[^.]+|usb-[^.]*)/i.exec(s);
  return m ? m[1].replace(/bluez_(?:output|input)\./, "") : "";
}

function prettyHeadsetLabel(name) {
  const s = String(name || "");
  if (/jabra[_\s-]*link[_\s-]*370/i.test(s)) return "Jabra Link 370";
  if (/jabra/i.test(s)) return "Jabra (zestaw słuchawkowy)";
  if (/bluez/i.test(s)) return "Słuchawki Bluetooth";
  if (/usb-/i.test(s)) {
    const m = /usb-[0-9a-f]{4}_([^.]+?)(?:_[0-9A-F]{6,})?(?:-00)?\./i.exec(s);
    if (m && m[1]) return m[1].replace(/_/g, " ").trim();
    return "Zestaw słuchawkowy USB";
  }
  return s.slice(0, 48);
}

/** Rozpoznaje zewnętrzny zestaw słuchawkowy USB/Bluetooth (np. Jabra Link 370) oraz wykrywa rozjechany routing. */
function detectHeadsetCandidate(devInfo = {}) {
  const sinks = Array.isArray(devInfo.sinks) ? devInfo.sinks : [];
  const mics = Array.isArray(devInfo.microphones) ? devInfo.microphones : [];
  const defaultSink = String(devInfo.defaultSink || "");
  const defaultSource = String(devInfo.defaultSource || "");

  const extSinks = sinks.filter((d) => HEADSET_NAME_RE.test(String(d.name || "")));
  const extMics = mics.filter((d) => HEADSET_NAME_RE.test(String(d.name || "")));

  let matchedSink = null;
  let matchedSource = null;

  // Priorytet: Jabra lub pasujący komplet (sink + source dla tego samego urządzenia)
  for (const s of extSinks) {
    const key = extractDeviceKey(s.name);
    const pair = key ? extMics.find((m) => extractDeviceKey(m.name) === key || m.name.toLowerCase().includes(key.slice(0, 12))) : null;
    if (pair) {
      matchedSink = s;
      matchedSource = pair;
      if (/jabra/i.test(s.name)) break;
    }
  }
  if (!matchedSink && extSinks.length) matchedSink = extSinks.find((s) => /jabra/i.test(s.name)) || extSinks[0];
  if (!matchedSource && extMics.length) matchedSource = extMics.find((m) => /jabra/i.test(m.name)) || extMics[0];

  if (!matchedSink && !matchedSource) {
    return {
      detected: false,
      label: "",
      sinkName: "",
      sourceName: "",
      splitRouting: false,
      active: false,
    };
  }

  const sinkName = matchedSink ? matchedSink.name : "";
  const sourceName = matchedSource ? matchedSource.name : "";
  const sinkIsDefault = Boolean(sinkName && defaultSink === sinkName);
  const sourceIsDefault = Boolean(sourceName && defaultSource === sourceName);
  const splitRouting = Boolean((sinkName && sourceName && sinkIsDefault !== sourceIsDefault));
  const active = Boolean((!sinkName || sinkIsDefault) && (!sourceName || sourceIsDefault));

  return {
    detected: true,
    label: prettyHeadsetLabel(sinkName || sourceName),
    sinkName,
    sourceName,
    splitRouting,
    active,
  };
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

  const headset = detectHeadsetCandidate({ sinks, microphones, defaultSink, defaultSource });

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
    headset,
  };
}

/**
 * Automatycznie wyrównuje routing audio (wyjście + mikrofon) na zestaw słuchawkowy USB/Bluetooth (np. Jabra Link 370),
 * odmutowuje oba kanały i w razie zbyt cichego wyjścia (< 25%) ustawia bezpieczne 65% z potwierdzeniem Closed-Loop ACK.
 */
async function linuxOptimizeHeadsetAudio(payload = {}, opts = {}) {
  const runner = opts.run || defaultRun;
  const devInfo = await linuxAudioDevices({ run: runner });
  if (!devInfo.ok) return devInfo;

  const reqTarget = String(payload && payload.target ? payload.target : "").trim().toLowerCase();
  let sinkHit = null;
  let sourceHit = null;

  if (reqTarget) {
    sinkHit = devInfo.sinks.find((s) => s.id === reqTarget || s.name.toLowerCase().includes(reqTarget)) || null;
    sourceHit = devInfo.microphones.find((m) => m.id === reqTarget || m.name.toLowerCase().includes(reqTarget)) || null;
  } else if (devInfo.headset && devInfo.headset.detected) {
    sinkHit = devInfo.sinks.find((s) => s.name === devInfo.headset.sinkName) || null;
    sourceHit = devInfo.microphones.find((m) => m.name === devInfo.headset.sourceName) || null;
  }

  if (reqTarget && !sinkHit && !sourceHit) {
    return {
      ok: false,
      status: "FAILED",
      channel: "desktop-local",
      error: "err:device-not-found",
      detail: `Nie znaleziono zestawu audio pasującego do „${reqTarget}”.`,
    };
  }

  const actions = [];
  if (sinkHit) {
    const r = await runner("pactl", ["set-default-sink", sinkHit.name], 2200);
    if (r.ok) actions.push(`wyjście → ${prettyHeadsetLabel(sinkHit.name)}`);
  }
  if (sourceHit) {
    const r = await runner("pactl", ["set-default-source", sourceHit.name], 2200);
    if (r.ok) actions.push(`mikrofon → ${prettyHeadsetLabel(sourceHit.name)}`);
  }

  // Samoleczenie: zawsze odmutuj domyślny mikrofon i wyjście
  await runner("pactl", ["set-source-mute", "@DEFAULT_SOURCE@", "0"], 1800);
  await runner("pactl", ["set-sink-mute", "@DEFAULT_SINK@", "0"], 1800);

  let boostedVolume = false;
  if (devInfo.volumePercent !== null && devInfo.volumePercent < 25) {
    const volRes = await runner("pactl", ["set-sink-volume", "@DEFAULT_SINK@", "65%"], 1800);
    if (volRes.ok) {
      boostedVolume = true;
      actions.push("głośność → 65%");
    }
  }

  const [verifySinkRes, verifySourceRes, verifyMuteRes] = await Promise.all([
    runner("pactl", ["get-default-sink"], 1800),
    runner("pactl", ["get-default-source"], 1800),
    runner("pactl", ["get-source-mute", "@DEFAULT_SOURCE@"], 1800),
  ]);
  const currentSink = verifySinkRes.ok ? String(verifySinkRes.stdout || "").trim() : "";
  const currentSource = verifySourceRes.ok ? String(verifySourceRes.stdout || "").trim() : "";
  const micUnmuted = verifyMuteRes.ok ? !/\b(?:yes|true|tak)\b/i.test(verifyMuteRes.stdout) : true;
  const verifiedSink = sinkHit ? currentSink === sinkHit.name : true;
  const verifiedSource = sourceHit ? currentSource === sourceHit.name : true;
  const label = (sinkHit || sourceHit) ? prettyHeadsetLabel((sinkHit || sourceHit).name) : "domyślne audio";

  return {
    ok: verifiedSink && verifiedSource,
    status: verifiedSink && verifiedSource ? "SUCCESS" : "UNVERIFIED",
    channel: "desktop-local",
    label,
    verifiedSink,
    verifiedSource,
    micUnmuted,
    boostedVolume,
    selectedSink: currentSink,
    selectedSource: currentSource,
    detail: actions.length
      ? `Wyrównano audio (${label}): ${actions.join(", ")}${micUnmuted ? ", mikrofon odmutowany" : ""}.`
      : `Audio sprawdzone (${label}): mikrofon odmutowany.`,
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

/**
 * Sterowanie ekranem/jasnością i trybem nocnym na X11 (xrandr) z weryfikacją stanu po zmianie.
 */
async function linuxDisplayControl(params = {}, opts = {}) {
  const runner = opts.run || defaultRun;
  const action = String(params.action || "status").toLowerCase().trim();
  if (!["status", "set_brightness", "night_on", "night_off", "reset"].includes(action)) {
    return { ok: false, status: "FAILED", channel: "desktop-local", error: "Obsługiwane akcje ekranu: status, set_brightness, night_on, night_off, reset." };
  }

  const query = await runner("xrandr", ["--query"], 2500);
  if (!query.ok) {
    return {
      ok: false,
      status: query.code === "ENOENT" ? "UNAVAILABLE" : "FAILED",
      channel: "desktop-local",
      error: query.code === "ENOENT" ? "Brak narzędzia xrandr." : (query.stderr || "Nie udało się odczytać monitorów (xrandr)."),
    };
  }
  const outputs = [];
  for (const line of String(query.stdout || "").split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z0-9._-]+)\s+connected\b(.*)$/i);
    if (m) outputs.push({ name: m[1], primary: /\bprimary\b/i.test(m[2]), line: m[2].trim() });
  }
  if (!outputs.length) {
    return { ok: false, status: "UNAVAILABLE", channel: "desktop-local", error: "Nie wykryto podłączonego wyjścia wideo w xrandr." };
  }
  const activeOutput = String(params.output || "").trim() || (outputs.find((o) => o.primary) || outputs[0]).name;

  const readBrightness = async () => {
    const verb = await runner("xrandr", ["--verbose"], 2500);
    if (!verb.ok) return { brightnessPercent: null, gamma: null };
    const lines = String(verb.stdout || "").split(/\r?\n/);
    let inOut = false;
    let br = null;
    let gamma = null;
    for (const l of lines) {
      if (/^[A-Za-z0-9._-]+\s+(?:dis)?connected\b/.test(l)) {
        inOut = l.startsWith(activeOutput + " ");
        continue;
      }
      if (!inOut) continue;
      const bm = l.match(/Brightness:\s*([0-9]+(?:\.[0-9]+)?)/i);
      if (bm) br = Math.round(Number(bm[1]) * 100);
      const gm = l.match(/Gamma:\s*([0-9.:]+)/i);
      if (gm) gamma = gm[1];
    }
    return { brightnessPercent: br, gamma };
  };

  if (action === "status") {
    const cur = await readBrightness();
    return {
      ok: true,
      status: "SUCCESS",
      channel: "desktop-local",
      output: activeOutput,
      outputs: outputs.map((o) => o.name),
      brightnessPercent: cur.brightnessPercent,
      gamma: cur.gamma,
      detail: `Ekran ${activeOutput}: jasność ${cur.brightnessPercent ?? "?"}%${cur.gamma ? `, gamma ${cur.gamma}` : ""}.`,
    };
  }

  const args = ["--output", activeOutput];
  if (action === "set_brightness") {
    const pct = Math.max(20, Math.min(150, Math.round(Number(params.percent))));
    if (!Number.isFinite(pct)) {
      return { ok: false, status: "FAILED", channel: "desktop-local", error: "Podaj jasność w procentach (20–150)." };
    }
    args.push("--brightness", (pct / 100).toFixed(2));
  } else if (action === "night_on") {
    args.push("--gamma", "1.0:0.86:0.72");
  } else if (action === "night_off") {
    args.push("--gamma", "1.0:1.0:1.0");
  } else if (action === "reset") {
    args.push("--brightness", "1.0", "--gamma", "1.0:1.0:1.0");
  }

  const setRes = await runner("xrandr", args, 2500);
  if (!setRes.ok) {
    return { ok: false, status: "FAILED", channel: "desktop-local", output: activeOutput, error: setRes.stderr || "Błąd ustawiania xrandr." };
  }
  const after = await readBrightness();
  return {
    ok: true,
    status: "SUCCESS",
    channel: "desktop-local",
    verified: true,
    action,
    output: activeOutput,
    brightnessPercent: after.brightnessPercent,
    gamma: after.gamma,
    detail: `Zastosowano na ${activeOutput} (${action}): jasność ${after.brightnessPercent ?? "?"}%${after.gamma ? `, gamma ${after.gamma}` : ""}.`,
  };
}

const PROTECTED_PROCESS_RE = /^(?:systemd|init|kthreadd|Xorg|Xwayland|sddm|lightdm|gdm|lxqt-session|lxqt-panel|openbox|pcmanfm-qt|picom|pipewire|wireplumber|pulseaudio|dbus-daemon|NetworkManager|wpa_supplicant|antigravity|language_server|electron|jarvis|jarvis-ai-assistant)$/i;

/**
 * Zarządzanie procesami użytkownika: lista TOP CPU/RAM oraz bezpieczne SIGTERM z twardą ochroną sesji i IDE.
 */
async function linuxProcesses(params = {}, opts = {}) {
  const runner = opts.run || defaultRun;
  const action = String(params.action || "list").toLowerCase().trim();
  if (action !== "list" && action !== "kill") {
    return { ok: false, status: "FAILED", channel: "desktop-local", error: "Obsługiwane akcje procesów: list, kill." };
  }

  if (action === "list") {
    const sortFlag = params.sortBy === "mem" ? "--sort=-pmem" : "--sort=-pcpu";
    const psRes = await runner("ps", ["-eo", "pid,pcpu,pmem,comm,args", sortFlag], 2500);
    if (!psRes.ok) {
      return { ok: false, status: "FAILED", channel: "desktop-local", error: psRes.stderr || "Nie udało się odczytać procesów." };
    }
    const query = String(params.query || "").trim().toLowerCase();
    const limit = Math.max(1, Math.min(50, Number(params.limit) || 20));
    const lines = String(psRes.stdout || "").split(/\r?\n/).slice(1);
    const items = [];
    for (const line of lines) {
      const m = line.trim().match(/^(\d+)\s+([0-9.]+)\s+([0-9.]+)\s+(\S+)\s*(.*)$/);
      if (!m) continue;
      const entry = {
        pid: Number(m[1]),
        cpuPercent: Number(m[2]),
        memPercent: Number(m[3]),
        comm: m[4],
        args: (m[5] || m[4]).slice(0, 140),
      };
      if (query && !`${entry.comm} ${entry.args}`.toLowerCase().includes(query)) continue;
      items.push(entry);
      if (items.length >= limit) break;
    }
    return {
      ok: true,
      status: "SUCCESS",
      channel: "desktop-local",
      sortBy: params.sortBy === "mem" ? "mem" : "cpu",
      count: items.length,
      processes: items,
    };
  }

  // kill (SIGTERM tylko dla niechronionych procesów użytkownika)
  const pid = Math.floor(Number(params.pid));
  if (!Number.isFinite(pid) || pid <= 1) {
    return { ok: false, status: "FAILED", channel: "desktop-local", error: "Podaj prawidłowy PID procesu (> 1)." };
  }
  if (pid === process.pid || pid === process.ppid) {
    return { ok: false, status: "PERMISSION_REQUIRED", channel: "desktop-local", error: `Ochrona sesji: nie można zamknąć bieżącego procesu JARVIS (PID ${pid}).` };
  }
  const infoRes = await runner("ps", ["-p", String(pid), "-o", "uid=,comm=,args="], 2000);
  if (!infoRes.ok || !String(infoRes.stdout || "").trim()) {
    return { ok: false, status: "FAILED", channel: "desktop-local", error: `Proces PID ${pid} nie istnieje lub już się zakończył.` };
  }
  const pm = String(infoRes.stdout || "").trim().match(/^(\d+)\s+(\S+)\s*(.*)$/);
  if (!pm) {
    return { ok: false, status: "FAILED", channel: "desktop-local", error: `Nie udało się odczytać informacji o PID ${pid}.` };
  }
  const procUid = Number(pm[1]);
  const comm = pm[2];
  const procArgs = pm[3] || "";
  const currentUid = typeof opts.getuid === "function"
    ? opts.getuid()
    : (typeof process.getuid === "function" ? process.getuid() : procUid);
  if (procUid !== currentUid) {
    return { ok: false, status: "PERMISSION_REQUIRED", channel: "desktop-local", error: `Ochrona systemu: PID ${pid} (${comm}) należy do innego użytkownika (UID ${procUid}).` };
  }
  if (PROTECTED_PROCESS_RE.test(comm) || /\b(?:antigravity|language_server|lxqt-panel|openbox)\b/i.test(procArgs)) {
    return { ok: false, status: "PERMISSION_REQUIRED", channel: "desktop-local", error: `Ochrona sesji: proces ${comm} (PID ${pid}) jest chroniony przed zamknięciem.` };
  }

  const killRes = await runner("kill", ["-15", String(pid)], 2000);
  if (!killRes.ok) {
    return { ok: false, status: "FAILED", channel: "desktop-local", error: killRes.stderr || `Nie udało się wysłać SIGTERM do PID ${pid}.` };
  }
  return {
    ok: true,
    status: "SUCCESS",
    channel: "desktop-local",
    verified: true,
    pid,
    comm,
    signal: "SIGTERM",
    detail: `Wysłano SIGTERM do procesu ${comm} (PID ${pid}).`,
  };
}

/**
 * Stan sieci i Wi-Fi (interfejsy, brama domyślna, SSID/sygnał oraz opóźnienie ping 1.1.1.1).
 */
async function linuxNetworkStatus(opts = {}) {
  const runner = opts.run || defaultRun;
  const [ipAddr, ipRoute, nmcliRes, iwRes, pingRes] = await Promise.all([
    runner("ip", ["-br", "addr"], 2500),
    runner("ip", ["route"], 2500),
    runner("nmcli", ["-t", "-f", "ACTIVE,SSID,SIGNAL,RATE,SECURITY", "dev", "wifi"], 5000),
    runner("iw", ["dev"], 1500),
    runner("ping", ["-c", "1", "-W", "3", "1.1.1.1"], 4000),
  ]);

  const interfaces = ipAddr.ok
    ? String(ipAddr.stdout || "")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !/^lo\b/i.test(l))
    : [];
  const defaultRoute = ipRoute.ok
    ? (String(ipRoute.stdout || "").split(/\r?\n/).find((l) => l.startsWith("default ")) || "").trim()
    : "";

  let wifi = null;
  if (nmcliRes.ok && nmcliRes.stdout) {
    const activeLine = String(nmcliRes.stdout || "")
      .split(/\r?\n/)
      .find((l) => l.startsWith("yes:") || l.startsWith("tak:"));
    if (activeLine) {
      const parts = activeLine.split(":");
      wifi = {
        ssid: parts[1] || "",
        signalPercent: parts[2] ? Number(parts[2]) : null,
        rate: parts[3] || "",
        security: parts[4] || "",
      };
    }
  }
  if (!wifi && iwRes.ok && iwRes.stdout) {
    const sm = String(iwRes.stdout).match(/^\s*ssid\s+(.+)$/m);
    if (sm) {
      wifi = { ssid: sm[1].trim(), signalPercent: null, rate: "", security: "" };
    }
  }

  let pingMs = null;
  if (pingRes.ok && pingRes.stdout) {
    const pm = String(pingRes.stdout).match(/(?:time|czas)=([0-9]+(?:[.,][0-9]+)?)\s*ms/i);
    if (pm) pingMs = Number(pm[1].replace(",", "."));
  }

  const hasUpInterface = interfaces.some((l) => /\bUP\b/i.test(l));
  return {
    ok: interfaces.length > 0 || pingMs !== null,
    status: (hasUpInterface || pingMs !== null) ? "SUCCESS" : "DEGRADED",
    channel: "desktop-local",
    online: pingMs !== null || Boolean(wifi && hasUpInterface),
    pingMs,
    defaultRoute,
    wifi,
    interfaces,
    detail: `Sieć: ${pingMs !== null ? `online (${pingMs} ms)` : hasUpInterface ? "interfejs UP" : "brak połączenia"}${wifi ? ` · Wi-Fi "${wifi.ssid}"${wifi.signalPercent !== null ? ` (${wifi.signalPercent}%, ${wifi.rate})` : ""}` : ""} · ${interfaces.length} interfejsów.`,
  };
}

/**
 * Lokalny OCR ekranu offline (scrot + tesseract pol+eng) z automatycznym usunięciem zrzutu tymczasowego.
 */
async function linuxScreenOcr(params = {}, opts = {}) {
  const runner = opts.run || defaultRun;
  const fsImpl = opts.fsImpl || fs;
  const langRaw = String(params.lang || "pol+eng").trim();
  const lang = /^[a-z]{3}(?:\+[a-z]{3})?$/.test(langRaw) ? langRaw : "pol+eng";
  const tmpFile = opts.tmpFile || path.join(os.tmpdir(), `jarvis-ocr-${Date.now()}-${Math.floor(Math.random() * 10000)}.png`);

  try {
    let cap = await runner("scrot", ["-o", tmpFile], 4000);
    if (!cap.ok) cap = await runner("import", ["-window", "root", tmpFile], 4000);
    if (!cap.ok) cap = await runner("gnome-screenshot", ["-f", tmpFile], 4000);
    if (!cap.ok) {
      return {
        ok: false,
        status: "UNAVAILABLE",
        channel: "desktop-local",
        error: "Brak narzędzia zrzutu ekranu (scrot / import / gnome-screenshot).",
      };
    }
    const tess = await runner("tesseract", [tmpFile, "stdout", "-l", lang], 8000);
    if (!tess.ok) {
      return {
        ok: false,
        status: tess.code === "ENOENT" ? "UNAVAILABLE" : "FAILED",
        channel: "desktop-local",
        error: tess.code === "ENOENT" ? "Brak zainstalowanego tesseract-ocr." : (tess.stderr || "Błąd rozpoznawania OCR."),
      };
    }
    const rawText = String(tess.stdout || "").replace(/\r\n/g, "\n").trim();
    const truncated = rawText.length > 12000;
    return {
      ok: true,
      status: "SUCCESS",
      channel: "desktop-local",
      lang,
      chars: rawText.length,
      truncated,
      text: truncated ? rawText.slice(0, 12000) : rawText,
    };
  } finally {
    try {
      if (fsImpl.existsSync(tmpFile)) fsImpl.unlinkSync(tmpFile);
    } catch { /* ignoruj błąd sprzątania */ }
  }
}

const BLOCKED_COMMAND_PATTERNS = [
  /\bsudo\b/i,
  /\bpkexec\b/i,
  /\bdoas\b/i,
  /\bsu\s+(?:-|root\b)/i,
  /\brm\s+[^\n]*-[^\n]*r[^\n]*f[^\n]*\s+(?:\/|~|\$HOME|\*)/i,
  /\bmkfs(?:\.[a-z0-9]+)?\b/i,
  /\bdd\s+if=/i,
  /\b(?:shutdown|reboot|poweroff|halt)\b/i,
  /:\(\)\s*\{/,
  />\s*\/dev\/sd[a-z]/i,
  /(?:\.ssh|\.gnupg|plugin-secrets\.json|keyrings|\.env(?:\b|\.)|Login Data|Cookies)/i,
];

function defaultExecBash(command, cwd, timeoutMs) {
  return new Promise((resolve) => {
    execFile(
      "bash",
      ["-lc", command],
      { cwd, timeout: timeoutMs, maxBuffer: 64 * 1024, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) {
          const exitCode = typeof err.code === "number" ? err.code : 1;
          resolve({
            ok: false,
            exitCode,
            stdout: String(stdout || ""),
            stderr: String(stderr || err.message || ""),
          });
          return;
        }
        resolve({ ok: true, exitCode: 0, stdout: String(stdout || ""), stderr: String(stderr || "") });
      },
    );
  });
}

/**
 * Bezpieczne wykonywanie poleceń powłoki w katalogu domowym $HOME bez konieczności instalacji tmux.
 */
async function linuxRunSafeCommand(params = {}, opts = {}) {
  const command = String(params.command || "").trim();
  if (!command) {
    return { ok: false, status: "FAILED", channel: "desktop-local", error: "Podaj polecenie do wykonania (command)." };
  }
  if (command.length > 2000 || command.includes("\0")) {
    return { ok: false, status: "FAILED", channel: "desktop-local", error: "Polecenie przekracza limit długości lub zawiera niedozwolone znaki." };
  }
  for (const re of BLOCKED_COMMAND_PATTERNS) {
    if (re.test(command)) {
      return {
        ok: false,
        status: "PERMISSION_REQUIRED",
        channel: "desktop-local",
        error: "Polecenie zablokowane przez strażnika bezpieczeństwa (sudo/destrukcja/dostęp do sekretów).",
      };
    }
  }

  const fsImpl = opts.fsImpl || fs;
  const home = path.resolve(opts.homeDir || os.homedir());
  let realHome = home;
  try { realHome = fsImpl.realpathSync(home); } catch { /* ignore */ }

  let cwd = realHome;
  if (params.cwd && String(params.cwd).trim()) {
    const rawCwd = String(params.cwd).trim();
    const cand = rawCwd.startsWith("~/") ? path.join(realHome, rawCwd.slice(2)) : path.isAbsolute(rawCwd) ? rawCwd : path.join(realHome, rawCwd);
    const absCwd = path.resolve(cand);
    const rel = path.relative(realHome, absCwd);
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
      return { ok: false, status: "PERMISSION_REQUIRED", channel: "desktop-local", error: "Katalog roboczy (cwd) musi znajdować się w $HOME." };
    }
    try {
      const realCwd = fsImpl.realpathSync(absCwd);
      const relReal = path.relative(realHome, realCwd);
      if (relReal.startsWith("..") || path.isAbsolute(relReal)) {
        return { ok: false, status: "PERMISSION_REQUIRED", channel: "desktop-local", error: "Katalog roboczy wychodzi poza $HOME." };
      }
      cwd = realCwd;
    } catch {
      return { ok: false, status: "FAILED", channel: "desktop-local", error: `Katalog roboczy nie istnieje: ${absCwd}` };
    }
  }

  const timeoutMs = Math.max(1000, Math.min(15000, Number(params.timeoutMs) || 10000));
  const execFn = opts.execBash || defaultExecBash;
  const res = await execFn(command, cwd, timeoutMs);
  const cleanOut = redactClipboardSecrets(String(res.stdout || "").trim()).text.slice(0, 8000);
  const cleanErr = redactClipboardSecrets(String(res.stderr || "").trim()).text.slice(0, 4000);
  return {
    ok: res.ok,
    status: res.ok ? "SUCCESS" : "FAILED",
    channel: "desktop-local",
    cwd,
    exitCode: res.exitCode,
    stdout: cleanOut,
    stderr: cleanErr,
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
  detectHeadsetCandidate,
  linuxOptimizeHeadsetAudio,
  linuxDisplayControl,
  linuxProcesses,
  linuxNetworkStatus,
  linuxScreenOcr,
  linuxRunSafeCommand,
  clampWindowBounds,
  redactClipboardSecrets,
  linuxClipboardRead,
  linuxClipboardWrite,
  buildSanitizedChildEnv,
};
