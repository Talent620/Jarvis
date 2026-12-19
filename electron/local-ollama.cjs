// Kontrolowany start wyłącznie lokalnej Ollamy. Żadnych shelli, pobrań ani zmian ustawień.
const http = require("node:http");
const { spawn } = require("node:child_process");

function isDefaultLocalOllama(raw, port = 11434) {
  try {
    const url = new URL(String(raw || ""));
    return url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)
      && url.port === String(port) && !url.username && !url.password
      && (url.pathname === "/" || url.pathname === "") && !url.search && !url.hash;
  } catch { return false; }
}

function probeOllama(port) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (result) => { if (!done) { done = true; resolve(result); } };
    const req = http.get({ host: "127.0.0.1", port, path: "/api/tags", timeout: 1000 }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (part) => { body += part; if (body.length > 1024 * 1024) { res.destroy(); finish("invalid"); } });
      res.on("error", () => finish("invalid"));
      res.on("end", () => {
        try { finish(res.statusCode === 200 && Array.isArray(JSON.parse(body).models) ? "ready" : "invalid"); }
        catch { finish("invalid"); }
      });
    });
    req.on("timeout", () => { req.destroy(); finish("invalid"); });
    req.on("error", (err) => finish(err.code === "ECONNREFUSED" ? "refused" : "invalid"));
  });
}

function createLocalOllamaManager({ port = 11434, start = spawn, timeoutMs = 12000, intervalMs = 250 } = {}) {
  let child = null;
  let pending = null;
  let closed = false;
  const close = () => {
    closed = true;
    if (child && child.exitCode === null && !child.killed) child.kill();
  };
  const ensure = (url) => {
    if (!isDefaultLocalOllama(url, port)) return Promise.resolve({ ok: false, skipped: true, error: "Automatyczny start obsługuje tylko lokalną Ollamę na porcie domyślnym." });
    if (closed) return Promise.resolve({ ok: false, error: "Aplikacja jest zamykana." });
    if (pending) return pending;
    pending = (async () => {
      const initial = await probeOllama(port);
      if (closed) return { ok: false, error: "Aplikacja jest zamykana." };
      if (initial === "ready") return { ok: true, started: false };
      if (initial !== "refused") return { ok: false, error: "Port Ollamy odpowiada nieprawidłowo lub jest niedostępny. Nie uruchomiono drugiego serwera." };
      let spawnError = "";
      let exited = false;
      let exitDetail = "";
      try {
        child = start("ollama", ["serve"], { shell: false, windowsHide: true, stdio: "ignore", env: { ...process.env, OLLAMA_HOST: `127.0.0.1:${port}` } });
      } catch (error) { return { ok: false, error: `Nie udało się uruchomić Ollamy: ${error.message}` }; }
      const owned = child;
      owned.once("error", (error) => { spawnError = error.code === "ENOENT" ? "Nie znaleziono programu ollama. Zainstaluj go lub dodaj do PATH." : `Nie udało się uruchomić Ollamy: ${error.message}`; });
      owned.once("exit", (code, signal) => {
        exited = true;
        if (signal === "SIGILL" || code === 132) {
          exitDetail = "Ollama zakończyła pracę sygnałem SIGILL (CPU bez instrukcji AVX2) — przełączam na bezpieczny tryb chmurowy.";
        } else if (code !== null && code !== 0) {
          exitDetail = `Ollama zakończyła pracę (kod ${code}).`;
        } else if (signal) {
          exitDetail = `Ollama zakończyła pracę sygnałem ${signal}.`;
        }
        if (child === owned) child = null;
      });
      const deadline = Date.now() + timeoutMs;
      while (!closed && Date.now() < deadline) {
        if (spawnError) return { ok: false, error: spawnError };
        if (exited || owned.exitCode !== null) return { ok: false, error: exitDetail || `Ollama zakończyła pracę (kod ${owned.exitCode ?? "brak"}).` };
        const ready = await probeOllama(port);
        if (closed) break;
        if (ready === "ready" && !exited && owned.exitCode === null) return { ok: true, started: true };
        await new Promise((resolve) => setTimeout(resolve, intervalMs));
      }
      if (owned.exitCode === null && !owned.killed) owned.kill();
      return { ok: false, error: closed ? "Aplikacja jest zamykana." : "Ollama nie potwierdziła gotowości w wyznaczonym czasie." };
    })().finally(() => { pending = null; });
    return pending;
  };
  const status = async () => {
    const probe = await probeOllama(port);
    const ownedAlive = Boolean(child && child.exitCode === null && !child.killed);
    return {
      ok: true,
      port,
      running: probe === "ready" || ownedAlive,
      healthy: probe === "ready",
      ownedByApp: ownedAlive,
      pid: ownedAlive ? child.pid || null : null,
      starting: Boolean(pending),
      url: `http://127.0.0.1:${port}`,
    };
  };

  const stop = async () => {
    const owned = child;
    if (!owned || owned.exitCode !== null) {
      const probe = await probeOllama(port);
      if (probe === "ready") {
        return {
          ok: false,
          stopped: false,
          externalProcess: true,
          error: "Ollama (:11434) działa jako zewnętrzny proces/usługa systemowa (poza Electronem).",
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
module.exports = { isDefaultLocalOllama, probeOllama, createLocalOllamaManager };
