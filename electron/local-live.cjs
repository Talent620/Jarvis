// Controlled lifecycle for the bundled local JARVIS Live Voice Engine (loopback-only :3230).
const http = require("node:http");
const { spawn, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function buildEnrichedPath(currentPath = process.env.PATH || "") {
  const home = os.homedir();
  const extra = [
    path.join(home, ".npm-global", "bin"),
    path.join(home, ".local", "bin"),
    path.join(home, ".local", "ollama", "bin"),
  ];
  const parts = String(currentPath || "").split(path.delimiter).filter(Boolean);
  for (const dir of extra) {
    if (!parts.includes(dir)) parts.unshift(dir);
  }
  return parts.join(path.delimiter);
}

function loadOwnerDotEnvForLive() {
  const envOut = {};
  const allowed = new Set([
    "NVIDIA_API_KEYS",
    "NVIDIA_API_KEY",
    "COHERE_API_KEY",
    "GEMINI_API_KEYS",
    "GEMINI_API_KEY",
    "GROQ_API_KEY",
    "OPENROUTER_API_KEY",
    "CEREBRAS_API_KEY",
    "MISTRAL_API_KEY",
    "OPENAI_API_KEY",
    "OLLAMA_URL",
    "MAX_DAILY_BUDGET_USD",
  ]);
  const candidates = [
    path.join(os.homedir(), ".gemini", ".env"),
    path.join(os.homedir(), ".config", "jarvis", ".env"),
  ];
  for (const p of candidates) {
    try {
      if (!fs.existsSync(p)) continue;
      for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
        const tr = line.trim();
        if (!tr || tr.startsWith("#")) continue;
        const eq = tr.indexOf("=");
        if (eq <= 0) continue;
        const k = tr.slice(0, eq).trim().replace(/^export\s+/, "");
        if (!allowed.has(k)) continue;
        const v = tr.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
        if (v) envOut[k] = v;
      }
    } catch {
      /* ignore */
    }
  }
  return envOut;
}

/** Wybierz systemowy Node >=22.5 (pełny SQLite WAL+FTS5), a jeśli brak — wbudowany runtime Electrona (fallback JSON). */
function resolveLiveRuntime(execPath) {
  try {
    const out = execFileSync("node", ["-e", "require('node:sqlite');process.stdout.write(process.execPath)"], {
      timeout: 1200,
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
    });
    const sysNode = String(out || "").trim();
    if (sysNode && fs.existsSync(sysNode)) {
      return { bin: sysNode, asElectronNode: false };
    }
  } catch {
    /* brak systemowego Node >=22.5 — używamy wbudowanej binarki Electrona */
  }
  return { bin: execPath, asElectronNode: true };
}

function isLocalLive(raw, port = 3230) {
  try {
    const u = new URL(String(raw || ""));
    return u.protocol === "http:"
      && ["localhost", "127.0.0.1"].includes(u.hostname)
      && u.port === String(port)
      && !u.username && !u.password && u.pathname === "/" && !u.search && !u.hash;
  } catch {
    return false;
  }
}

function probeLive(port) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (value) => { if (!done) { done = true; resolve(value); } };
    const req = http.get({ host: "127.0.0.1", port, path: "/api/health", timeout: 1000 }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (part) => { body += part; if (body.length > 65536) { res.destroy(); finish("invalid"); } });
      res.on("error", () => finish("invalid"));
      res.on("end", () => {
        try {
          const h = JSON.parse(body);
          finish(res.statusCode === 200 && h.ok === true && h.name === "JARVIS Live Voice" ? "ready" : "invalid");
        } catch {
          finish("invalid");
        }
      });
    });
    req.on("timeout", () => { req.destroy(); finish("invalid"); });
    req.on("error", (e) => finish(e.code === "ECONNREFUSED" ? "refused" : "invalid"));
  });
}

function readRuntimeToken(runtimeDir) {
  try {
    if (!runtimeDir) return undefined;
    const connPath = path.join(runtimeDir, "connection.json");
    const raw = JSON.parse(fs.readFileSync(connPath, "utf8"));
    if (typeof raw?.pid === "number" && raw.pid > 0) {
      try {
        process.kill(raw.pid, 0);
      } catch (e) {
        if (e && e.code === "ESRCH") {
          try { fs.unlinkSync(connPath); } catch { /* ignore */ }
          return undefined;
        }
      }
    }
    return typeof raw?.token === "string" && raw.token.length > 20 ? raw.token : undefined;
  } catch {
    return undefined;
  }
}

function createLocalLiveManager({ paths, execPath = process.execPath, port = 3230, start = spawn, timeoutMs = 15000, intervalMs = 200 }) {
  let child = null;
  let pending = null;
  let closed = false;
  const close = () => { closed = true; if (child && child.exitCode === null && !child.killed) child.kill(); };
  const withToken = (obj) => {
    const token = readRuntimeToken(paths?.runtime);
    return token ? { ...obj, token } : obj;
  };

  const ensure = (url = `http://127.0.0.1:${port}`) => {
    if (!isLocalLive(url, port)) {
      return Promise.resolve({ ok: false, skipped: true, error: "Automatyczny start obsługuje tylko lokalny JARVIS Live Voice na 127.0.0.1:3230." });
    }
    if (closed) return Promise.resolve({ ok: false, error: "Aplikacja jest zamykana." });
    if (pending) return pending;
    pending = (async () => {
      const initial = await probeLive(port);
      if (closed) return { ok: false, error: "Aplikacja jest zamykana." };
      if (initial === "ready") return withToken({ ok: true, started: false, url: `http://127.0.0.1:${port}` });
      if (initial !== "refused") return { ok: false, error: "Port JARVIS Live Voice (3230) jest zajęty przez inną usługę." };
      if (!fs.existsSync(paths.script)) return { ok: false, error: "Brak modułu live-voice/server.mjs w instalacji." };

      let spawnError = "";
      let exited = false;
      try {
        const runtime = execPath === process.execPath ? resolveLiveRuntime(execPath) : { bin: execPath, asElectronNode: true };
        const childEnv = {
          ...loadOwnerDotEnvForLive(),
          ...process.env,
          PATH: buildEnrichedPath(process.env.PATH || ""),
          JARVIS_LIVE_PORT: String(port),
          JARVIS_LIVE_RUNTIME_DIR: paths.runtime,
          JARVIS_LIVE_DB_PATH: paths.dbPath,
          JARVIS_UNRESTRICTED_AUTONOMY: process.env.JARVIS_UNRESTRICTED_AUTONOMY || "1",
          MAX_DAILY_BUDGET_USD: "0",
        };
        if (runtime.asElectronNode) {
          childEnv.ELECTRON_RUN_AS_NODE = "1";
        } else {
          delete childEnv.ELECTRON_RUN_AS_NODE;
        }
        child = start(runtime.bin, [paths.script], {
          shell: false,
          stdio: "ignore",
          windowsHide: true,
          cwd: paths.defaultRepo || process.cwd(),
          env: childEnv,
        });
      } catch (error) {
        return { ok: false, error: `Nie udało się uruchomić JARVIS Live Voice: ${error.message}` };
      }
      const owned = child;
      owned.once("error", (error) => { spawnError = `Nie udało się uruchomić JARVIS Live Voice: ${error.message}`; });
      owned.once("exit", () => { exited = true; if (child === owned) child = null; });
      const deadline = Date.now() + timeoutMs;
      while (!closed && Date.now() < deadline) {
        if (spawnError) return { ok: false, error: spawnError };
        if (exited || owned.exitCode !== null) return { ok: false, error: `JARVIS Live Voice zakończył pracę (kod ${owned.exitCode ?? "brak"}).` };
        const ready = await probeLive(port);
        if (closed) break;
        if (ready === "ready" && !exited && owned.exitCode === null) {
          return withToken({ ok: true, started: true, url: `http://127.0.0.1:${port}` });
        }
        await new Promise((r) => setTimeout(r, intervalMs));
      }
      if (owned.exitCode === null && !owned.killed) owned.kill();
      return { ok: false, error: closed ? "Aplikacja jest zamykana." : "JARVIS Live Voice nie potwierdził gotowości na czas." };
    })().finally(() => { pending = null; });
    return pending;
  };

  const status = async () => {
    const probe = await probeLive(port);
    const ownedAlive = Boolean(child && child.exitCode === null && !child.killed);
    return withToken({
      ok: true,
      port,
      running: probe === "ready" || ownedAlive,
      healthy: probe === "ready",
      ownedByApp: ownedAlive,
      pid: ownedAlive ? child.pid || null : null,
      starting: Boolean(pending),
      url: `http://127.0.0.1:${port}`,
    });
  };

  const stop = async () => {
    const owned = child;
    if (!owned || owned.exitCode !== null) {
      const probe = await probeLive(port);
      if (probe === "ready") {
        return {
          ok: false,
          stopped: false,
          externalProcess: true,
          error: "JARVIS Live Voice (:3230) działa jako zewnętrzny proces systemowy (poza Electronem).",
        };
      }
      return { ok: true, stopped: false, alreadyOff: true };
    }
    child = null;
    await new Promise((resolve) => {
      let settled = false;
      const done = () => { if (!settled) { settled = true; resolve(); } };
      owned.once("exit", done);
      try { owned.kill("SIGTERM"); } catch { done(); return; }
      setTimeout(() => {
        if (owned.exitCode === null) {
          try { owned.kill("SIGKILL"); } catch { /* ignore */ }
        }
        done();
      }, 1500);
    });
    return { ok: true, stopped: true };
  };

  return { ensure, stop, status, close };
}

module.exports = { isLocalLive, probeLive, createLocalLiveManager };
