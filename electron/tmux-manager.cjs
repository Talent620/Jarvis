"use strict";

// === JARVIS Persistent Terminal Sessions (tmux) Manager ===
// Zero external dependencies, execFile(shell: false) only, injectable exec for unit tests.
// Redacts secrets in captured pane output and blocks destructive command patterns.

const { execFile } = require("node:child_process");
const nodeCrypto = require("node:crypto");
const os = require("node:os");
const path = require("node:path");

const SESSION_NAME_RE = /^[a-zA-Z0-9_-]{1,40}$/;

const DESTRUCTIVE_CMD_PATTERNS = [
  /\brm\s+-[a-z]*[rf][a-z]*\s+(?:\/|\*|~\/\*|\$HOME\/\*)(?:\s|$)/i,
  /\bmkfs(?:\.[a-z0-9]+)?\b/i,
  /\bdd\s+[^\n]*\bof=\/dev\//i,
  /:\(\)\s*\{\s*:\|:\s*&\s*\}\s*;/,
  /(?:^|[;&|]\s*)(?:shutdown|reboot|poweroff|halt|init\s+0)\b/i,
  /\bchmod\s+-R\s+777\s+\/(?:\s|$)/i,
  /\b(?:curl|wget)\b[^\n]*\|\s*(?:ba)?sh\b/i,
];

function redactTmuxSecrets(text) {
  let out = String(text || "");
  let redacted = false;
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
      redacted = true;
      out = out.replace(re, repl);
    }
  }
  return { text: out, redacted };
}

function validateSessionName(name) {
  const s = String(name || "").trim();
  if (!SESSION_NAME_RE.test(s)) {
    return {
      ok: false,
      error: "Nieprawidłowa nazwa sesji tmux (dozwolone 1–40 znaków: litery, cyfry, '-', '_').",
    };
  }
  return { ok: true, name: s };
}

function validateTmuxCommand(command) {
  const cmd = String(command || "");
  if (!cmd.trim()) {
    return { ok: false, error: "Polecenie tmux nie może być puste." };
  }
  if (cmd.includes("\0")) {
    return { ok: false, error: "Polecenie tmux zawiera niedozwolony znak NUL." };
  }
  if (cmd.length > 1000) {
    return { ok: false, error: "Polecenie tmux przekracza limit 1000 znaków." };
  }
  for (const re of DESTRUCTIVE_CMD_PATTERNS) {
    if (re.test(cmd)) {
      return { ok: false, error: "Polecenie zostało zablokowane przez politykę bezpieczeństwa tmux." };
    }
  }
  return { ok: true, command: cmd };
}

function defaultExec(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(
      cmd,
      args,
      {
        timeout: opts.timeoutMs || 4000,
        env: opts.env || process.env,
        windowsHide: true,
        maxBuffer: 2 * 1024 * 1024,
      },
      (err, stdout, stderr) => {
        if (err) {
          resolve({
            ok: false,
            code: err.code || err.errno || "ERR",
            exitCode: typeof err.status === "number" ? err.status : typeof err.code === "number" ? err.code : 1,
            stdout: String(stdout || ""),
            stderr: String(stderr || err.message || ""),
          });
          return;
        }
        resolve({
          ok: true,
          code: 0,
          exitCode: 0,
          stdout: String(stdout || ""),
          stderr: String(stderr || ""),
        });
      },
    );
  });
}

function resolveSafeCwd(rawCwd, homeDir) {
  const home = path.resolve(homeDir || os.homedir() || "/tmp");
  const candidate = String(rawCwd || "").trim();
  if (!candidate || candidate === "~") return { ok: true, cwd: home };
  if (candidate.includes("\0")) return { ok: false, error: "Ścieżka zawiera znak NUL." };
  const expanded = candidate.startsWith("~/")
    ? path.join(home, candidate.slice(2))
    : path.isAbsolute(candidate)
      ? candidate
      : path.resolve(home, candidate);
  const resolved = path.resolve(expanded);
  const rel = path.relative(home, resolved);
  if (rel === ".." || rel.startsWith(`..${path.sep}`) || rel.startsWith("../") || path.isAbsolute(rel)) {
    return { ok: false, error: "Katalog roboczy sesji tmux musi mieścić się w katalogu domowym użytkownika." };
  }
  return { ok: true, cwd: resolved };
}

function createTmuxManager(opts = {}) {
  const runner = opts.exec || defaultExec;
  const env = opts.env || process.env;
  const homeDir = opts.homeDir || os.homedir() || "/home/user";
  const sleepFn = opts.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));

  async function isAvailable() {
    const res = await runner("tmux", ["-V"], { timeoutMs: 2000, env });
    if (res.ok) {
      return {
        ok: true,
        status: "SUCCESS",
        channel: "desktop-local",
        version: String(res.stdout || "").trim() || "tmux",
      };
    }
    if (res.code === "ENOENT") {
      return {
        ok: false,
        status: "UNAVAILABLE",
        channel: "desktop-local",
        error: "err:tmux-not-installed",
        fixHint: "Zainstaluj tmux: sudo apt install tmux",
      };
    }
    return {
      ok: false,
      status: "FAILED",
      channel: "desktop-local",
      error: res.stderr || String(res.code || "tmux error"),
      fixHint: "Sprawdź instalację tmux poleceniem `tmux -V`.",
    };
  }

  async function listSessions() {
    const res = await runner(
      "tmux",
      ["list-sessions", "-F", "#{session_name}\t#{session_windows}\t#{session_attached}\t#{session_activity}"],
      { timeoutMs: 2000, env },
    );
    if (!res.ok) {
      if (res.code === "ENOENT") {
        return {
          ok: false,
          status: "UNAVAILABLE",
          channel: "desktop-local",
          sessions: [],
          error: "err:tmux-not-installed",
          fixHint: "Zainstaluj tmux: sudo apt install tmux",
        };
      }
      const msg = `${res.stderr || ""} ${res.stdout || ""}`.toLowerCase();
      if (
        msg.includes("no server running") ||
        msg.includes("failed to connect to server") ||
        msg.includes("no sessions") ||
        res.exitCode === 1
      ) {
        return {
          ok: true,
          status: "SUCCESS",
          channel: "desktop-local",
          sessions: [],
          note: "Brak aktywnych sesji tmux.",
        };
      }
      return {
        ok: false,
        status: "FAILED",
        channel: "desktop-local",
        sessions: [],
        error: res.stderr || "Nie udało się odczytać sesji tmux.",
      };
    }

    const sessions = String(res.stdout || "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [name, windows, attached, activity] = line.split("\t");
        return {
          name: String(name || ""),
          windows: Number(windows || 1) || 1,
          attached: Number(attached || 0) > 0,
          activityTs: Number(activity || 0) || null,
        };
      });

    return {
      ok: true,
      status: "SUCCESS",
      channel: "desktop-local",
      sessions,
    };
  }

  async function sendKeys({ name, command, enter = true } = {}) {
    const nv = validateSessionName(name);
    if (!nv.ok) {
      return { ok: false, status: "FAILED", channel: "desktop-local", error: nv.error };
    }
    const cv = validateTmuxCommand(command);
    if (!cv.ok) {
      return { ok: false, status: "FAILED", channel: "desktop-local", blocked: true, error: cv.error };
    }
    const literal = await runner("tmux", ["send-keys", "-t", nv.name, "-l", "--", cv.command], { timeoutMs: 3000, env });
    if (!literal.ok) {
      if (literal.code === "ENOENT") {
        return { ok: false, status: "UNAVAILABLE", channel: "desktop-local", error: "err:tmux-not-installed", fixHint: "Zainstaluj tmux: sudo apt install tmux" };
      }
      return { ok: false, status: "FAILED", channel: "desktop-local", error: literal.stderr || "Nie udało się wysłać tekstu do sesji tmux." };
    }
    if (enter !== false) {
      const ent = await runner("tmux", ["send-keys", "-t", nv.name, "Enter"], { timeoutMs: 2000, env });
      if (!ent.ok) {
        return { ok: false, status: "FAILED", channel: "desktop-local", error: ent.stderr || "Wysłano tekst, ale nie udało się wysłać Enter." };
      }
    }
    // Wysłanie znaków nie dowodzi zakończenia ani sukcesu polecenia — uczciwie zwracamy UNVERIFIED.
    return {
      ok: true,
      status: "UNVERIFIED",
      channel: "desktop-local",
      session: nv.name,
      verified: false,
      summary: `Wysłano znaki do bufora sesji tmux „${nv.name}” (niezweryfikowano zakończenia — użyj capture lub exec_verified).`,
    };
  }

  async function createSession({ name, cwd, command } = {}) {
    const nv = validateSessionName(name);
    if (!nv.ok) {
      return { ok: false, status: "FAILED", channel: "desktop-local", error: nv.error };
    }
    const dir = resolveSafeCwd(cwd, homeDir);
    if (!dir.ok) {
      return { ok: false, status: "FAILED", channel: "desktop-local", error: dir.error };
    }
    if (command !== undefined && String(command).trim() !== "") {
      const cv = validateTmuxCommand(command);
      if (!cv.ok) {
        return { ok: false, status: "FAILED", channel: "desktop-local", blocked: true, error: cv.error };
      }
    }
    const res = await runner("tmux", ["new-session", "-d", "-s", nv.name, "-c", dir.cwd], { timeoutMs: 3500, env });
    if (!res.ok) {
      if (res.code === "ENOENT") {
        return { ok: false, status: "UNAVAILABLE", channel: "desktop-local", error: "err:tmux-not-installed", fixHint: "Zainstaluj tmux: sudo apt install tmux" };
      }
      return { ok: false, status: "FAILED", channel: "desktop-local", error: res.stderr || "Nie udało się utworzyć sesji tmux." };
    }
    if (command !== undefined && String(command).trim() !== "") {
      const sent = await sendKeys({ name: nv.name, command, enter: true });
      if (!sent.ok) return sent;
      return {
        ok: true,
        status: "UNVERIFIED",
        channel: "desktop-local",
        session: nv.name,
        cwd: dir.cwd,
        verified: false,
        commandDispatched: true,
        commandVerified: false,
        summary: `Utworzono sesję tmux „${nv.name}” w ${dir.cwd} i wysłano polecenie startowe (zakończenie niezweryfikowane — użyj capture lub exec_verified).`,
      };
    }
    return {
      ok: true,
      status: "SUCCESS",
      channel: "desktop-local",
      session: nv.name,
      cwd: dir.cwd,
      verified: true,
      summary: `Utworzono trwałą sesję tmux „${nv.name}” w ${dir.cwd}.`,
    };
  }

  async function capturePane({ name, lines = 80 } = {}) {
    const nv = validateSessionName(name);
    if (!nv.ok) {
      return { ok: false, status: "FAILED", channel: "desktop-local", error: nv.error };
    }
    const safeLines = Math.max(10, Math.min(400, Math.round(Number(lines) || 80)));
    const res = await runner("tmux", ["capture-pane", "-t", nv.name, "-p", "-S", `-${safeLines}`], { timeoutMs: 3000, env });
    if (!res.ok) {
      if (res.code === "ENOENT") {
        return { ok: false, status: "UNAVAILABLE", channel: "desktop-local", error: "err:tmux-not-installed", fixHint: "Zainstaluj tmux: sudo apt install tmux" };
      }
      return { ok: false, status: "FAILED", channel: "desktop-local", error: res.stderr || `Sesja tmux „${nv.name}” niedostępna.` };
    }
    const clean = redactTmuxSecrets(res.stdout || "");
    return {
      ok: true,
      status: "SUCCESS",
      channel: "desktop-local",
      session: nv.name,
      lines: safeLines,
      output: clean.text,
      redacted: clean.redacted,
      verified: true,
    };
  }

  async function interruptSession({ name } = {}) {
    const nv = validateSessionName(name);
    if (!nv.ok) {
      return { ok: false, status: "FAILED", channel: "desktop-local", error: nv.error };
    }
    const res = await runner("tmux", ["send-keys", "-t", nv.name, "C-c"], { timeoutMs: 2000, env });
    if (!res.ok) {
      if (res.code === "ENOENT") {
        return { ok: false, status: "UNAVAILABLE", channel: "desktop-local", error: "err:tmux-not-installed", fixHint: "Zainstaluj tmux: sudo apt install tmux" };
      }
      return { ok: false, status: "FAILED", channel: "desktop-local", error: res.stderr || `Nie udało się przerwać sesji tmux „${nv.name}”.` };
    }
    return {
      ok: true,
      status: "SUCCESS",
      channel: "desktop-local",
      session: nv.name,
      verified: true,
      summary: `Wysłano sygnał przerwania (Ctrl+C) do sesji tmux „${nv.name}”.`,
    };
  }

  async function runVerifiedCommand({ name, command, cwd, timeoutMs = 8000, pollIntervalMs = 120 } = {}) {
    const nv = validateSessionName(name);
    if (!nv.ok) {
      return { ok: false, status: "FAILED", channel: "desktop-local", error: nv.error };
    }
    const cv = validateTmuxCommand(command);
    if (!cv.ok) {
      return { ok: false, status: "FAILED", channel: "desktop-local", blocked: true, error: cv.error };
    }
    const has = await runner("tmux", ["has-session", "-t", nv.name], { timeoutMs: 2000, env });
    if (!has.ok) {
      if (has.code === "ENOENT") {
        return { ok: false, status: "UNAVAILABLE", channel: "desktop-local", error: "err:tmux-not-installed", fixHint: "Zainstaluj tmux: sudo apt install tmux" };
      }
      const created = await createSession({ name: nv.name, cwd });
      if (!created.ok) return created;
    }

    const nonce = nodeCrypto.randomBytes(5).toString("hex");
    const wrapped = `(${cv.command}); printf "\\n__JARVIS_DONE_${nonce}:%d__\\n" $?`;
    const sent = await sendKeys({ name: nv.name, command: wrapped, enter: true });
    if (!sent.ok) return sent;

    const maxWait = Math.max(300, Math.min(30_000, Number(timeoutMs) || 8000));
    const pollMs = Math.max(20, Math.min(1000, Number(pollIntervalMs) || 120));
    const deadline = Date.now() + maxWait;
    const markerRe = new RegExp(`__JARVIS_DONE_${nonce}:(\\d+)__`);

    let lastOutput = "";
    let lastRedacted = false;
    while (true) {
      const cap = await capturePane({ name: nv.name, lines: 160 });
      if (!cap.ok) return cap;
      lastOutput = String(cap.output || "");
      lastRedacted = Boolean(cap.redacted);
      const filtered = lastOutput
        .split(/\r?\n/)
        .filter((line) => !line.includes(`printf "\\n__JARVIS_DONE_${nonce}:`));
      const cleanBlock = filtered.join("\n");
      const m = cleanBlock.match(markerRe);
      if (m) {
        const exitCode = Number(m[1]);
        const body = cleanBlock.replace(markerRe, "").trim();
        const finalRedacted = redactTmuxSecrets(body);
        if (exitCode === 0) {
          return {
            ok: true,
            status: "SUCCESS",
            channel: "desktop-local",
            session: nv.name,
            exitCode: 0,
            output: finalRedacted.text,
            redacted: lastRedacted || finalRedacted.redacted,
            verified: true,
            summary: `Polecenie w sesji tmux „${nv.name}” zakończone powodzeniem (exit 0).`,
          };
        }
        return {
          ok: false,
          status: "FAILED",
          channel: "desktop-local",
          session: nv.name,
          exitCode,
          output: finalRedacted.text,
          redacted: lastRedacted || finalRedacted.redacted,
          verified: true,
          error: `Polecenie w sesji tmux „${nv.name}” zakończyło się błędem (exit ${exitCode}).`,
        };
      }
      if (Date.now() >= deadline) {
        const partial = redactTmuxSecrets(cleanBlock.trim());
        return {
          ok: true,
          status: "UNVERIFIED",
          channel: "desktop-local",
          session: nv.name,
          runningInBackground: true,
          output: partial.text,
          redacted: lastRedacted || partial.redacted,
          verified: false,
          summary: `Polecenie nadal działa w tle w sesji tmux „${nv.name}” (niezweryfikowano zakończenia w limicie ${maxWait} ms).`,
        };
      }
      await sleepFn(pollMs);
    }
  }

  async function killSession({ name } = {}) {
    const nv = validateSessionName(name);
    if (!nv.ok) {
      return { ok: false, status: "FAILED", channel: "desktop-local", error: nv.error };
    }
    const res = await runner("tmux", ["kill-session", "-t", nv.name], { timeoutMs: 2500, env });
    if (!res.ok) {
      if (res.code === "ENOENT") {
        return { ok: false, status: "UNAVAILABLE", channel: "desktop-local", error: "err:tmux-not-installed", fixHint: "Zainstaluj tmux: sudo apt install tmux" };
      }
      return { ok: false, status: "FAILED", channel: "desktop-local", error: res.stderr || `Nie udało się zamknąć sesji tmux „${nv.name}”.` };
    }
    return {
      ok: true,
      status: "SUCCESS",
      channel: "desktop-local",
      session: nv.name,
      verified: true,
      summary: `Zamknięto sesję tmux „${nv.name}”.`,
    };
  }

  return {
    isAvailable,
    listSessions,
    createSession,
    sendKeys,
    capturePane,
    interruptSession,
    runVerifiedCommand,
    killSession,
  };
}

module.exports = {
  createTmuxManager,
  validateSessionName,
  validateTmuxCommand,
  redactTmuxSecrets,
};
