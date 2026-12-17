// JARVIS Omni-Owner v3 — most procesu głównego: sejf (SecretIngestor), Panic Lock, proxy darmowych API,
// rejestr integracji na USB oraz klient serwisu `portable/omni-service.mjs` (SQLite na systemowym Node >= 22.5).
// Zasada: żaden sekret nie wraca do renderera, kontekstu LLM, DOM ani logów.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const nodeCrypto = require("node:crypto");
const { spawn, execFileSync } = require("node:child_process");
const { pathToFileURL } = require("node:url");

const APP_ROOT = path.join(__dirname, "..");
// Moduły ESM serwisu i sejfu uruchamiamy z katalogu rozpakowanego (asarUnpack: portable/**) — systemowy Node nie czyta app.asar.
const PORTABLE_CODE_ROOT = APP_ROOT.replace(/app\.asar(?=$|[\\/])/, "app.asar.unpacked");

/** Biała lista punktów końcowych (granica bezpieczeństwa — renderer nie może podać własnego URL). */
const OMNI_PROVIDER_ENDPOINTS = {
  gemini: { baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", billing: "FREE_LIMITED", auth: "bearer" },
  groq: { baseUrl: "https://api.groq.com/openai/v1", billing: "FREE_LIMITED", auth: "bearer" },
  cerebras: { baseUrl: "https://api.cerebras.ai/v1", billing: "TRIAL", auth: "bearer", noAutonomousSpend: true },
  openrouter: { baseUrl: "https://openrouter.ai/api/v1", billing: "FREE_LIMITED", auth: "bearer" },
  nvidia: { baseUrl: "https://integrate.api.nvidia.com/v1", billing: "FREE_LIMITED", auth: "bearer" },
  cloudflare: { baseUrl: "https://api.cloudflare.com/client/v4/accounts/{account}/ai/v1", billing: "FREE_LIMITED", auth: "bearer", needsAccount: true },
  cohere: { baseUrl: "https://api.cohere.ai/compatibility/v1", billing: "TRIAL", auth: "bearer" },
  huggingface: { baseUrl: "https://router.huggingface.co/v1", billing: "PAID_ONLY", auth: "bearer" },
  ollama: { baseUrl: "http://127.0.0.1:11434/v1", billing: "LOCAL", auth: "none", testUrl: "http://127.0.0.1:11434/api/tags" },
  xai: { baseUrl: "https://api.x.ai/v1", billing: "PAID_ONLY", auth: "bearer" },
  mistral: { baseUrl: "https://api.mistral.ai/v1", billing: "PAID_ONLY", auth: "bearer" },
  anthropic: { baseUrl: "https://api.anthropic.com/v1", billing: "PAID_ONLY", auth: "anthropic" },
  deepseek: { baseUrl: "https://api.deepseek.com/v1", billing: "PAID_ONLY", auth: "bearer" },
  qwen: { baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1", billing: "TRIAL", auth: "bearer", noAutonomousSpend: true },
  together: { baseUrl: "https://api.together.xyz/v1", billing: "PAID_ONLY", auth: "bearer" },
};

const INTEGRATION_STATES = new Set(["CONNECTED", "NEEDS_AUTHORIZATION", "NEEDS_CONFIGURATION", "LOCKED", "UNAVAILABLE", "ERROR"]);
const SERVICE_METHOD_RE = /^(status|lease|brain|kv|scars|graph|context|memory|jvault|host|selfdev|mission|release|showcase|insight|inventory|operator|cloud|quota|forge|gaps|opportunity|aether)\.[A-Za-z0-9_.]+$/;

function atomicWriteJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  const fd = fs.openSync(tmp, "w", 0o600);
  try {
    fs.writeSync(fd, JSON.stringify(data, null, 2));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function resolveSystemNode() {
  try {
    const out = execFileSync("node", ["-e", "require('node:sqlite');process.stdout.write(process.execPath)"], {
      timeout: 1500,
      stdio: ["ignore", "pipe", "ignore"],
    });
    const bin = String(out || "").trim();
    if (bin && fs.existsSync(bin)) return bin;
  } catch {
    /* brak Node >= 22.5 */
  }
  return "";
}

/** Klient JSON-lines RPC do serwisu SQLite (jeden proces = jedna kolejka zapisu na bazę). */
function createServiceClient({ root, hostId, logDir }) {
  let child = null;
  let buf = "";
  let seq = 0;
  const pending = new Map();
  let lastError = "";
  let restarts = 0;

  function start() {
    if (child) return true;
    const bin = resolveSystemNode();
    if (!bin) {
      lastError = "SYSTEM_NODE_22_UNAVAILABLE";
      return false;
    }
    const script = path.join(PORTABLE_CODE_ROOT, "portable", "omni-service.mjs");
    if (!fs.existsSync(script)) {
      lastError = "OMNI_SERVICE_MISSING";
      return false;
    }
    child = spawn(bin, ["--no-warnings", script, "--root", root, "--host-id", hostId], {
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, JARVIS_PORTABLE_ROOT: root, JARVIS_HOST_ID: hostId },
    });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      buf += chunk;
      let idx = buf.indexOf("\n");
      while (idx >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        idx = buf.indexOf("\n");
        if (!line) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        const p = pending.get(msg.id);
        if (!p) continue;
        pending.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.ok) p.resolve(msg.result);
        else p.reject(new Error(String(msg.error || "OMNI_SERVICE_ERROR")));
      }
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      try {
        fs.mkdirSync(logDir, { recursive: true });
        fs.appendFileSync(path.join(logDir, "omni-service.log"), String(chunk).slice(0, 4000), "utf8");
      } catch {
        /* ignoruj */
      }
    });
    child.on("exit", (code) => {
      lastError = `OMNI_SERVICE_EXIT_${code}`;
      child = null;
      for (const [id, p] of pending) {
        clearTimeout(p.timer);
        p.reject(new Error(lastError));
        pending.delete(id);
      }
      restarts += 1;
    });
    return true;
  }

  function call(method, params, timeoutMs = 30000) {
    if (!SERVICE_METHOD_RE.test(String(method || ""))) return Promise.reject(new Error("OMNI_METHOD_NOT_ALLOWED"));
    if (!start()) return Promise.reject(new Error(lastError || "OMNI_SERVICE_UNAVAILABLE"));
    const id = ++seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error("OMNI_SERVICE_TIMEOUT"));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      child.stdin.write(`${JSON.stringify({ id, method, params: params || {} })}\n`);
    });
  }

  function stop() {
    if (child) {
      try {
        child.stdin.write(`${JSON.stringify({ id: 0, method: "status.shutdown", params: {} })}\n`);
      } catch {
        /* ignoruj */
      }
      const c = child;
      setTimeout(() => {
        try {
          c.kill("SIGTERM");
        } catch {
          /* ignoruj */
        }
      }, 1500);
    }
  }

  return { call, stop, info: () => ({ running: Boolean(child), lastError, restarts }) };
}

function registerOmniBridge({ app, ipcMain, globalShortcut, BrowserWindow, getMainWindow, portableHostInfo }) {
  const info = portableHostInfo || { active: false };
  const root = info.active ? info.root : path.join(app.getPath("userData"), "omni-local");
  const hostId = info.hostId || require("./portable-host.cjs").computeHostIdSync();
  const mode = info.active ? "PORTABLE_USB" : "LOCAL_FALLBACK";
  const markerFile = path.join(root, ".jarvis-portable-root");
  if (!info.active && !fs.existsSync(markerFile)) {
    fs.mkdirSync(root, { recursive: true });
    atomicWriteJson(markerFile, { v: 1, ownerProfileId: `owner-${nodeCrypto.randomBytes(6).toString("hex")}`, createdAt: new Date().toISOString(), mode: "local-fallback" });
  }
  for (const d of ["launcher", "app", "releases", "profile", "vault", "tasks", "rollback", "logs", "cache"]) {
    try {
      fs.mkdirSync(path.join(root, d), { recursive: true });
    } catch {
      /* brak nośnika — obsłuży unplug guard */
    }
  }
  const logDir = path.join(root, "logs");
  const integrationsFile = path.join(root, "profile", "integrations.json");
  const service = createServiceClient({ root, hostId, logDir });
  const inflight = new Set();
  let vaultPromise = null;
  let lastPanicAt = null;

  function vault() {
    if (!vaultPromise) {
      vaultPromise = import(pathToFileURL(path.join(PORTABLE_CODE_ROOT, "portable", "core", "vault.mjs")).href).then((m) => m.createVault(root));
    }
    return vaultPromise;
  }

  function notifyRenderer(channel, payload) {
    const w = getMainWindow();
    if (w && !w.isDestroyed()) w.webContents.send(channel, payload);
  }

  function loadIntegrations() {
    return readJson(integrationsFile, { v: 1, items: {} });
  }

  function setIntegration(id, state, detail) {
    const safeState = INTEGRATION_STATES.has(state) ? state : "ERROR";
    const reg = loadIntegrations();
    reg.items[id] = { id, state: safeState, detail: String(detail || "").slice(0, 300), checkedAt: new Date().toISOString(), hostId };
    atomicWriteJson(integrationsFile, reg);
    return reg.items[id];
  }

  async function panicLock(source) {
    lastPanicAt = new Date().toISOString();
    for (const c of inflight) {
      try {
        c.abort();
      } catch {
        /* ignoruj */
      }
    }
    inflight.clear();
    try {
      const v = await vault();
      await v.panicLock();
    } catch {
      /* sejf mógł nie być zainicjalizowany */
    }
    notifyRenderer("omni:panic-locked", { at: lastPanicAt, source });
    return { ok: true, at: lastPanicAt };
  }

  // --- Zero-Context Key Ingestion: osobne, izolowane okno z własnym preloadem ---
  let ingestWin = null;
  function openSecretIngest(cfg) {
    return new Promise((resolve) => {
      if (ingestWin && !ingestWin.isDestroyed()) ingestWin.close();
      const parent = getMainWindow();
      ingestWin = new BrowserWindow({
        width: 460,
        height: cfg.confirm ? 380 : 320,
        parent: parent && !parent.isDestroyed() ? parent : undefined,
        modal: Boolean(parent),
        resizable: false,
        minimizable: false,
        title: "JARVIS — sejf",
        backgroundColor: "#0b1120",
        webPreferences: {
          preload: path.join(__dirname, "secret-ingest-preload.cjs"),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          devTools: false,
          spellcheck: false,
        },
      });
      try {
        ingestWin.setContentProtection(true);
      } catch {
        /* nie na każdym serwerze wyświetlania */
      }
      ingestWin.setMenuBarVisibility(false);
      let settled = false;
      const finish = (res) => {
        if (settled) return;
        settled = true;
        ipcMain.removeHandler("secret-ingest:submit");
        ipcMain.removeAllListeners("secret-ingest:cancel");
        resolve(res);
      };
      ipcMain.removeHandler("secret-ingest:submit");
      ipcMain.handle("secret-ingest:submit", async (event, value) => {
        if (!ingestWin || event.sender.id !== ingestWin.webContents.id) return { ok: false, error: "Nieautoryzowany nadawca." };
        let buf = Buffer.from(String(value || ""), "utf8");
        try {
          const res = await cfg.onValue(buf);
          if (res && res.ok) {
            setTimeout(() => ingestWin && !ingestWin.isDestroyed() && ingestWin.close(), 350);
            finish({ ok: true, ...res.publicInfo });
          }
          return { ok: Boolean(res && res.ok), error: res && res.error };
        } catch (e) {
          return { ok: false, error: String(e && e.message ? e.message : "Błąd").replace(/[A-Za-z0-9_-]{24,}/g, "[…]") };
        } finally {
          buf.fill(0);
          buf = null;
        }
      });
      ipcMain.once("secret-ingest:cancel", () => {
        if (ingestWin && !ingestWin.isDestroyed()) ingestWin.close();
        finish({ ok: false, cancelled: true });
      });
      ingestWin.on("closed", () => {
        ingestWin = null;
        finish({ ok: false, cancelled: true });
      });
      ingestWin.loadFile(path.join(__dirname, "secret-ingest.html"));
      ingestWin.webContents.once("did-finish-load", () => {
        ingestWin.webContents.send("secret-ingest:config", { mode: cfg.mode, title: cfg.title, label: cfg.label, confirm: cfg.confirm, button: cfg.button });
      });
    });
  }

  async function providerRequest({ provider, pathSuffix, method, body, timeoutMs }) {
    const ep = OMNI_PROVIDER_ENDPOINTS[provider];
    if (!ep) throw new Error("PROVIDER_NOT_ALLOWED");
    const v = await vault();
    const ctrl = new AbortController();
    inflight.add(ctrl);
    try {
      v.registerAbortable(ctrl);
    } catch {
      /* sejf zamknięty — rejestracja pominięta */
    }
    const timer = setTimeout(() => ctrl.abort(), timeoutMs || 20000);
    try {
      const doFetch = async (keyBuf, accountBuf) => {
        let base = ep.baseUrl;
        if (ep.needsAccount) {
          if (!accountBuf) throw new Error("NEEDS_CONFIGURATION: brak identyfikatora konta");
          base = base.replace("{account}", encodeURIComponent(accountBuf.toString("utf8").trim()));
        }
        const url = pathSuffix === "__test__" && ep.testUrl ? ep.testUrl : `${base}${pathSuffix}`;
        const headers = { "content-type": "application/json" };
        if (ep.auth === "bearer" && keyBuf) headers.authorization = `Bearer ${keyBuf.toString("utf8").trim()}`;
        if (ep.auth === "anthropic" && keyBuf) {
          headers["x-api-key"] = keyBuf.toString("utf8").trim();
          headers["anthropic-version"] = "2023-06-01";
        }
        const res = await fetch(url, { method: method || "GET", headers, body: body ? JSON.stringify(body) : undefined, signal: ctrl.signal });
        const text = await res.text();
        const rate = {};
        res.headers.forEach((val, k) => {
          if (/^(x-ratelimit|retry-after|ratelimit)/i.test(k)) rate[k.toLowerCase()] = val;
        });
        return { status: res.status, ok: res.ok, rate, text: text.slice(0, 200000) };
      };
      if (ep.auth === "none") return await doFetch(null, null);
      if (!v.status().unlocked) throw new Error("VAULT_LOCKED");
      if (!v.hasSecret(`api.${provider}`)) throw new Error("NEEDS_AUTHORIZATION");
      if (ep.needsAccount) {
        return await v.getSecretForUse(`api.${provider}`, (keyBuf) =>
          v.getSecretForUse(`api.${provider}.account`, (accBuf) => doFetch(keyBuf, accBuf)),
        );
      }
      return await v.getSecretForUse(`api.${provider}`, (keyBuf) => doFetch(keyBuf, null));
    } finally {
      clearTimeout(timer);
      inflight.delete(ctrl);
    }
  }

  async function testProvider(provider) {
    const ep = OMNI_PROVIDER_ENDPOINTS[provider];
    if (!ep) return setIntegration(`ai.${provider}`, "ERROR", "Nieznany dostawca");
    try {
      const r = await providerRequest({ provider, pathSuffix: ep.testUrl ? "__test__" : "/models", method: "GET", timeoutMs: 12000 });
      if (r.ok) {
        let count = null;
        try {
          const j = JSON.parse(r.text);
          count = Array.isArray(j.data) ? j.data.length : Array.isArray(j.models) ? j.models.length : null;
        } catch {
          count = null;
        }
        const note = provider === "ollama" && count === 0 ? "Serwer działa, ale brak pobranych modeli (ollama pull …)" : `Test /models OK${count !== null ? ` (${count} modeli)` : ""}`;
        return setIntegration(`ai.${provider}`, "CONNECTED", `${note} · billing: ${ep.billing}`);
      }
      if (r.status === 401 || r.status === 403) return setIntegration(`ai.${provider}`, "NEEDS_AUTHORIZATION", `HTTP ${r.status} — klucz odrzucony`);
      if (r.status === 429) return setIntegration(`ai.${provider}`, "CONNECTED", `HTTP 429 — limit chwilowo wyczerpany (klucz poprawny)`);
      return setIntegration(`ai.${provider}`, "ERROR", `HTTP ${r.status}`);
    } catch (e) {
      const msg = String(e && e.message ? e.message : e);
      if (msg.indexOf("NEEDS_AUTHORIZATION") === 0) return setIntegration(`ai.${provider}`, "NEEDS_AUTHORIZATION", "Brak klucza w sejfie — wklej przez bezpieczne okno");
      if (msg.indexOf("NEEDS_CONFIGURATION") === 0) return setIntegration(`ai.${provider}`, "NEEDS_CONFIGURATION", msg);
      if (msg === "VAULT_LOCKED") return setIntegration(`ai.${provider}`, "LOCKED", "Sejf zamknięty");
      return setIntegration(`ai.${provider}`, "UNAVAILABLE", msg.slice(0, 160));
    }
  }

  // --- IPC: wyłącznie dane nie-sekretne wracają do renderera ---
  ipcMain.handle("omni:status", async () => {
    let vaultStatus = { initialized: false, unlocked: false };
    try {
      vaultStatus = (await vault()).status();
    } catch (e) {
      vaultStatus = { initialized: false, unlocked: false, error: String(e && e.message ? e.message : e) };
    }
    return {
      mode,
      root,
      hostId,
      hostname: os.hostname(),
      portable: info,
      vault: vaultStatus,
      service: service.info(),
      lastPanicAt,
      providers: Object.keys(OMNI_PROVIDER_ENDPOINTS).map((id) => ({ id, billing: OMNI_PROVIDER_ENDPOINTS[id].billing })),
    };
  });
  ipcMain.handle("omni:call", async (_e, payload) => {
    const p = payload || {};
    try {
      return { ok: true, result: await service.call(String(p.method || ""), p.params || {}, p.timeoutMs) };
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) };
    }
  });
  ipcMain.handle("omni:vault-open-ingest", async (_e, payload) => {
    const p = payload || {};
    const v = await vault();
    const st = v.status();
    if (p.mode === "vault-init" || (!st.initialized && p.mode !== "unlock")) {
      return openSecretIngest({
        mode: "vault-init",
        title: "Utwórz hasło główne sejfu",
        label: "Hasło główne (min. 10 znaków, nie jest nigdzie zapisywane)",
        confirm: true,
        button: "Utwórz sejf",
        onValue: async (buf) => {
          await v.initialize(buf.toString("utf8"));
          return { ok: true, publicInfo: { initialized: true } };
        },
      });
    }
    if (p.mode === "unlock" || !st.unlocked) {
      return openSecretIngest({
        mode: "unlock",
        title: "Odblokuj sejf JARVIS",
        label: "Hasło główne",
        button: "Odblokuj",
        onValue: async (buf) => {
          try {
            await v.unlock(buf.toString("utf8"));
            return { ok: true, publicInfo: { unlocked: true } };
          } catch {
            return { ok: false, error: "Nieprawidłowe hasło." };
          }
        },
      });
    }
    const name = String(p.secretName || "");
    if (!/^[a-z0-9][a-z0-9._-]{1,63}$/.test(name)) return { ok: false, error: "Nieprawidłowa nazwa sekretu." };
    return openSecretIngest({
      mode: "secret",
      title: p.title || `Klucz: ${name}`,
      label: p.label || "Wklej klucz API (nie trafi do AI, logów ani zrzutów)",
      button: "Zapisz w sejfie",
      onValue: async (buf) => {
        await v.setSecret(name, buf);
        return { ok: true, publicInfo: { secretName: name } };
      },
    });
  });
  ipcMain.handle("omni:vault-lock", async () => {
    const v = await vault();
    await v.lock();
    return { ok: true };
  });
  ipcMain.handle("omni:vault-secrets", async () => {
    const v = await vault();
    const st = v.status();
    return { ok: true, names: st.unlocked ? v.listSecretNames() : [], status: st };
  });
  ipcMain.handle("omni:vault-delete-secret", async (_e, name) => {
    const v = await vault();
    await v.deleteSecret(String(name || ""));
    return { ok: true };
  });
  ipcMain.handle("omni:panic-lock", async () => panicLock("ipc"));
  ipcMain.handle("omni:blind-auth-open", async (_e, rawUrl) => {
    let parsed;
    try {
      parsed = new URL(String(rawUrl || ""));
    } catch {
      return { ok: false, error: "BLIND_AUTH_INVALID_URL" };
    }
    if (parsed.protocol !== "https:") return { ok: false, error: "BLIND_AUTH_HTTPS_REQUIRED" };
    const win = new BrowserWindow({
      width: 960,
      height: 720,
      parent: getMainWindow() || undefined,
      title: "JARVIS Blind Auth Portal (Zero-Context)",
      backgroundColor: "#0b1120",
      webPreferences: {
        partition: "persist:jarvis-blind-auth",
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    win.setMenuBarVisibility(false);
    win.loadURL(parsed.toString());
    return { ok: true, origin: parsed.origin };
  });
  ipcMain.handle("omni:integrations", async () => ({ ok: true, registry: loadIntegrations() }));
  ipcMain.handle("omni:integration-set", async (_e, p) => ({ ok: true, item: setIntegration(String(p && p.id), String(p && p.state), p && p.detail) }));
  ipcMain.handle("omni:provider-test", async (_e, provider) => ({ ok: true, item: await testProvider(String(provider || "")) }));
  ipcMain.handle("omni:provider-chat", async (_e, p) => {
    const req = p || {};
    const ep = OMNI_PROVIDER_ENDPOINTS[String(req.provider || "")];
    if (!ep) return { ok: false, error: "PROVIDER_NOT_ALLOWED" };
    if ((ep.billing === "PAID_ONLY" || ep.billing === "NEEDS_MANUAL_AUTHORIZATION" || ep.noAutonomousSpend) && req.origin !== "owner-explicit") {
      return { ok: false, error: "ZERO_SPEND_POLICY_BLOCK: MAX_AUTONOMOUS_SPEND = 0 — płatny dostawca wymaga jawnego wyboru właściciela." };
    }
    try {
      const r = await providerRequest({
        provider: req.provider,
        pathSuffix: "/chat/completions",
        method: "POST",
        body: { model: String(req.model || ""), messages: Array.isArray(req.messages) ? req.messages : [], max_tokens: Math.min(Number(req.maxTokens) || 512, 4096), temperature: typeof req.temperature === "number" ? req.temperature : 0.4 },
        timeoutMs: Math.min(Number(req.timeoutMs) || 45000, 120000),
      });
      return { ok: r.ok, status: r.status, rate: r.rate, body: r.text };
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) };
    }
  });

  try {
    globalShortcut.register("CommandOrControl+Shift+K", () => {
      panicLock("shortcut");
    });
  } catch {
    /* skrót zajęty — Panic Lock dostępny z UI i głosu */
  }

  app.on("will-quit", () => {
    service.stop();
  });

  return { service, panicLock, testProvider, root, hostId, mode };
}

module.exports = { registerOmniBridge, OMNI_PROVIDER_ENDPOINTS, createServiceClient };
