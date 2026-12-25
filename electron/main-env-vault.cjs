/**
 * JARVIS Main-Process Env Vault, Exact Secret Redactor, Cloud Proxy & RAM Runtime Helper.
 *
 * Zapewnia:
 * 1. Izolację kluczy z `~/.config/jarvis/.env` wyłącznie w RAM procesu głównego Electrona (Zero-Renderer-Leak).
 * 2. Zwracanie do Renderera wyłącznie bezpiecznych metadanych (`vaultMeta` + uchwyty `__jarvis_main_vault__:<provider>:<slot>`).
 * 3. Czyszczenie wycieków kluczy `.env` z `localStorage` (`store.settings.keys`) i niezabezpieczonych JSON-ów w `userData`.
 * 4. Dokładną redakcję podciągów sekretów (>= 10 znaków) obok wzorców prefiksów (`nvapi-`, `xai-`, `csk-`, `mstrl_`, `AIza`, `ya29.`, `1//`, `sk-`, `gsk_`).
 * 5. Mostek HTTPS/SSE w procesie głównym dla dostawców chmurowych z białą listą hostów i wstrzykiwaniem nagłówków `Authorization` po stronie `main`.
 * 6. Lekki katalog roboczy w RAM (`/dev/shm/jarvis-runtime`, `0700`) oraz detekcję flagi `avx2` CPU (ochrona nośnika USB 3.0 i ochrona przed `SIGILL`).
 */

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const nodeCrypto = require("node:crypto");

const VAULT_HANDLE_PREFIX = "__jarvis_main_vault__:";

const NON_SECRET_ENV_KEYS = new Set([
  "COLAB_CLIENT_ID",
  "COLAB_QUOTA_PROJECT",
  "COLAB_TAILSCALE_HOST",
  "COLAB_HEARTBEAT_URL",
  "COLAB_HEARTBEAT_PATH",
  "MAX_DAILY_BUDGET_USD",
  "OLLAMA_URL",
]);

const ENV_WHITELIST = new Set([
  "GEMINI_API_KEYS",
  "GEMINI_API_KEY",
  "OPENROUTER_API_KEY",
  "GROQ_API_KEY",
  "CEREBRAS_API_KEY",
  "ANTHROPIC_API_KEY",
  "XAI_API_KEY",
  "MISTRAL_API_KEY",
  "COHERE_API_KEY",
  "NVIDIA_API_KEYS",
  "NVIDIA_API_KEY",
  "TOGETHER_API_KEY",
  "GITHUB_MODELS_KEY",
  "COLAB_REFRESH_TOKEN",
  "COLAB_CLIENT_ID",
  "COLAB_CLIENT_SECRET",
  "COLAB_QUOTA_PROJECT",
  "COLAB_TAILSCALE_HOST",
  "COLAB_HEARTBEAT_URL",
  "COLAB_HEARTBEAT_PATH",
  "MAX_DAILY_BUDGET_USD",
  "OLLAMA_URL",
]);

const ALLOWED_CLOUD_HOSTS = new Set([
  "integrate.api.nvidia.com",
  "api.cohere.ai",
  "api.cohere.com",
  "api.x.ai",
  "api.cerebras.ai",
  "api.mistral.ai",
  "api.groq.com",
  "openrouter.ai",
  "api.anthropic.com",
  "generativelanguage.googleapis.com",
  "api.together.xyz",
  "models.github.ai",
]);

function sha256Hex(value) {
  return nodeCrypto.createHash("sha256").update(String(value || ""), "utf8").digest("hex");
}

function maskKeyHint(key) {
  const s = String(key || "").trim();
  if (!s) return "";
  if (s.length <= 10) return `${s.slice(0, 2)}***${s.slice(-2)}`;
  return `${s.slice(0, 6)}…${s.slice(-4)}`;
}

function splitKeysList(raw) {
  const seen = new Set();
  const out = [];
  for (const part of String(raw || "").split(/[\n,]+/)) {
    const k = part.trim();
    if (k && !seen.has(k)) {
      seen.add(k);
      out.push(k);
    }
  }
  return out;
}

function parseDotEnvFile(filePath) {
  const out = {};
  try {
    if (!fs.existsSync(filePath)) return out;
    const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eqIdx = line.indexOf("=");
      if (eqIdx <= 0) continue;
      const k = line.slice(0, eqIdx).trim().replace(/^export\s+/, "");
      if (!ENV_WHITELIST.has(k)) continue;
      let v = line.slice(eqIdx + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      if (v) out[k] = v;
    }
  } catch {
    /* ignore */
  }
  return out;
}

function isVaultHandle(val) {
  return typeof val === "string" && val.startsWith(VAULT_HANDLE_PREFIX);
}

function parseVaultHandle(handle) {
  if (!isVaultHandle(handle)) return null;
  const rest = handle.slice(VAULT_HANDLE_PREFIX.length);
  const parts = rest.split(":");
  if (parts.length < 2) return null;
  const provider = String(parts[0] || "").trim().toLowerCase();
  const slot = Number.parseInt(parts[1], 10);
  if (!provider || !Number.isFinite(slot) || slot < 0) return null;
  return { provider, slot };
}

function createMainEnvVault(opts = {}) {
  const providerPools = new Map();
  const oauthSecrets = new Map();
  const allLoadedSecrets = [];
  const allSecretHashes = new Set();
  let lastSafeValues = {};
  let lastFilesLoaded = [];

  const resolveEnvPaths = () => {
    if (Array.isArray(opts.envFiles)) return opts.envFiles;
    const paths = [];
    if (typeof opts.getUserDataDir === "function") {
      try {
        const ud = opts.getUserDataDir();
        if (ud) paths.push(path.join(ud, ".env"));
      } catch {
        /* ignore */
      }
    }
    paths.push(path.join(os.homedir(), ".config", "jarvis", ".env"));
    paths.push(path.join(os.homedir(), ".gemini", ".env"));
    if (opts.repoRoot) paths.push(path.join(opts.repoRoot, ".env"));
    return paths;
  };

  function registerSecretValue(secret) {
    const clean = String(secret || "").trim();
    if (clean.length < 10) return;
    const h = sha256Hex(clean);
    if (!allSecretHashes.has(h)) {
      allSecretHashes.add(h);
      allLoadedSecrets.push(clean);
      allLoadedSecrets.sort((a, b) => b.length - a.length);
    }
  }

  function reload() {
    const rawValues = {};
    const filesLoaded = [];
    for (const f of resolveEnvPaths()) {
      const parsed = parseDotEnvFile(f);
      if (Object.keys(parsed).length > 0) {
        filesLoaded.push(f);
        Object.assign(rawValues, parsed);
      }
    }
    const envObj = opts.processEnv || process.env;
    for (const k of ENV_WHITELIST) {
      if (!rawValues[k] && typeof envObj[k] === "string" && envObj[k].trim()) {
        rawValues[k] = envObj[k].trim();
      }
    }

    providerPools.clear();
    oauthSecrets.clear();
    allLoadedSecrets.length = 0;
    allSecretHashes.clear();

    const setPool = (provider, keys) => {
      const list = [];
      const seen = new Set();
      for (const k of keys) {
        const clean = String(k || "").trim();
        if (!clean || seen.has(clean)) continue;
        seen.add(clean);
        list.push(clean);
        registerSecretValue(clean);
      }
      if (list.length > 0) providerPools.set(provider, list);
    };

    setPool("gemini", [...splitKeysList(rawValues.GEMINI_API_KEYS), ...splitKeysList(rawValues.GEMINI_API_KEY)]);
    setPool("nvidia", [...splitKeysList(rawValues.NVIDIA_API_KEYS), ...splitKeysList(rawValues.NVIDIA_API_KEY)]);
    setPool("openrouter", splitKeysList(rawValues.OPENROUTER_API_KEY));
    setPool("groq", splitKeysList(rawValues.GROQ_API_KEY));
    setPool("cerebras", splitKeysList(rawValues.CEREBRAS_API_KEY));
    setPool("anthropic", splitKeysList(rawValues.ANTHROPIC_API_KEY));
    setPool("xai", splitKeysList(rawValues.XAI_API_KEY));
    setPool("mistral", splitKeysList(rawValues.MISTRAL_API_KEY));
    setPool("cohere", splitKeysList(rawValues.COHERE_API_KEY));
    setPool("together", splitKeysList(rawValues.TOGETHER_API_KEY));
    setPool("github", splitKeysList(rawValues.GITHUB_MODELS_KEY));

    for (const sk of ["COLAB_REFRESH_TOKEN", "COLAB_CLIENT_SECRET"]) {
      if (rawValues[sk]) {
        oauthSecrets.set(sk, rawValues[sk]);
        registerSecretValue(rawValues[sk]);
      }
    }

    const safeValues = {};
    for (const k of NON_SECRET_ENV_KEYS) {
      if (rawValues[k]) safeValues[k] = rawValues[k];
    }
    lastSafeValues = safeValues;
    lastFilesLoaded = filesLoaded;
    return getSafeRendererPayload();
  }

  function getSafeRendererPayload() {
    const vaultMeta = {};
    for (const [provider, list] of providerPools.entries()) {
      vaultMeta[provider] = {
        provider,
        hasKey: list.length > 0,
        poolSize: list.length,
        maskedHints: list.map(maskKeyHint),
        keyHashesSha256: list.map(sha256Hex),
        handles: list.map((_k, idx) => `${VAULT_HANDLE_PREFIX}${provider}:${idx}`),
        status: "ACTIVE",
      };
    }
    return {
      ok: true,
      values: { ...lastSafeValues },
      vaultMeta,
      oauthPresence: {
        hasColabRefreshToken: oauthSecrets.has("COLAB_REFRESH_TOKEN"),
        hasColabClientSecret: oauthSecrets.has("COLAB_CLIENT_SECRET"),
      },
      filesLoaded: [...lastFilesLoaded],
    };
  }

  function resolveKeyByHandle(handle) {
    const parsed = parseVaultHandle(handle);
    if (!parsed) return null;
    const pool = providerPools.get(parsed.provider);
    if (!pool || parsed.slot >= pool.length) return null;
    return { provider: parsed.provider, slot: parsed.slot, secret: pool[parsed.slot] };
  }

  function getProviderPool(provider) {
    return [...(providerPools.get(String(provider || "").toLowerCase()) || [])];
  }

  function isKnownSecret(candidate) {
    const clean = String(candidate || "").trim();
    if (!clean || clean.length < 10) return false;
    return allSecretHashes.has(sha256Hex(clean));
  }

  /**
   * Usuwa surowe sekrety `.env` z mapy kluczy przesłanej z `localStorage` Renderera
   * oraz czyści ewentualne niezabezpieczone pliki JSON z kluczami w `userData`.
   */
  function scrubLeakedKeys(keysMap = {}, userDataDir = "") {
    if (providerPools.size === 0 && allSecretHashes.size === 0) reload();
    const cleanedKeys = {};
    let scrubbedCount = 0;

    if (keysMap && typeof keysMap === "object" && !Array.isArray(keysMap)) {
      for (const [provider, rawVal] of Object.entries(keysMap)) {
        const items = splitKeysList(String(rawVal || ""));
        const kept = [];
        for (const item of items) {
          if (isKnownSecret(item) || isVaultHandle(item)) {
            scrubbedCount += 1;
          } else {
            kept.push(item);
          }
        }
        cleanedKeys[provider] = kept.join("\n");
      }
    }

    const cleanedFiles = [];
    if (userDataDir && fs.existsSync(userDataDir)) {
      for (const rel of ["jarvis-settings-backup.json", "settings.json", "omni-local/settings-cache.json"]) {
        const abs = path.join(userDataDir, rel);
        try {
          if (!fs.existsSync(abs)) continue;
          const raw = fs.readFileSync(abs, "utf8");
          const redacted = redactText(raw);
          if (redacted !== raw) {
            fs.writeFileSync(abs, redacted, { encoding: "utf8", mode: 0o600 });
            cleanedFiles.push(rel);
          }
        } catch {
          /* ignore */
        }
      }
    }

    return { ok: true, scrubbedCount, cleanedKeys, cleanedFiles };
  }

  function redactText(input) {
    let text = String(input || "");
    if (!text) return text;
    // 1. Exact-substring matching dla wszystkich sekretów załadowanych w pamięci RAM (>= 10 znaków)
    for (const secret of allLoadedSecrets) {
      if (secret.length >= 10 && text.includes(secret)) {
        text = text.split(secret).join("[REDACTED]");
      }
    }
    // 2. Wzorce prefiksowe (NVIDIA, xAI, Cerebras, Mistral, Google/OAuth, OpenAI, Groq, GitHub, Kaggle)
    text = text
      .replace(/(nvapi-|xai-|csk-|mstrl_|AIza|ya29\.|1\/\/|sk-ant-|sk-or-v1-|sk-|gh[pousr]_|github_pat_|gsk_|KGAT_|KGRT_)[A-Za-z0-9._~+/-]{4,}/g, "[REDACTED]")
      .replace(/\bBearer\s+[A-Za-z0-9._~+/-]{10,}=*/gi, "Bearer [REDACTED]");
    return text;
  }

  return {
    reload,
    getSafeRendererPayload,
    resolveKeyByHandle,
    getProviderPool,
    isKnownSecret,
    scrubLeakedKeys,
    redactText,
    getLoadedSecrets: () => allLoadedSecrets.slice(),
    getValues: () => ({ ...lastSafeValues }),
    getRegisteredSecretCount: () => allLoadedSecrets.length,
  };
}

function validateAllowedCloudUrl(rawUrl) {
  let u;
  try {
    u = new URL(String(rawUrl || "").trim());
  } catch {
    throw new Error("Nieprawidłowy adres URL żądania chmurowego.");
  }
  if (u.protocol !== "https:") {
    throw new Error("Mostek chmurowy akceptuje wyłącznie połączenia HTTPS.");
  }
  const host = u.hostname.toLowerCase();
  if (!ALLOWED_CLOUD_HOSTS.has(host)) {
    throw new Error(`Niedozwolony host chmurowy w mostku głównym: ${host}`);
  }
  return u;
}

function injectVaultHeaders(urlObj, headersInput = {}, vaultHandleOrKey = "", vault) {
  const outHeaders = {};
  if (headersInput && typeof headersInput === "object") {
    for (const [k, v] of Object.entries(headersInput)) {
      if (typeof v === "string") outHeaders[k] = v;
    }
  }
  if (!isVaultHandle(vaultHandleOrKey)) {
    return outHeaders;
  }
  const resolved = vault.resolveKeyByHandle(vaultHandleOrKey);
  if (!resolved || !resolved.secret) {
    throw new Error(`Brak klucza w sejfie głównym dla uchwytu: ${vaultHandleOrKey}`);
  }
  const host = urlObj.hostname.toLowerCase();
  // Usuń ewentualne placeholderowe nagłówki zawierające uchwyt przed wstrzyknięciem prawdziwego klucza
  for (const k of Object.keys(outHeaders)) {
    if (String(outHeaders[k] || "").includes(VAULT_HANDLE_PREFIX)) {
      delete outHeaders[k];
    }
  }
  if (host === "api.anthropic.com") {
    outHeaders["x-api-key"] = resolved.secret;
  } else if (host === "generativelanguage.googleapis.com") {
    outHeaders["x-goog-api-key"] = resolved.secret;
  } else {
    outHeaders.authorization = `Bearer ${resolved.secret}`;
  }
  return outHeaders;
}

/**
 * Wykonuje bezpieczne żądanie HTTPS do dozwolonego dostawcy chmurowego po stronie procesu głównego,
 * wstrzykując surowe klucze z pamięci `mainEnvVault` (zero wycieku sekretu do Renderera + omija CORS).
 */
async function executeCloudLlmRequest(payload = {}, vault) {
  const fetchImpl = payload.fetchImpl || globalThis.fetch;
  const u = validateAllowedCloudUrl(payload.url);
  const method = String(payload.method || "POST").toUpperCase();
  if (method !== "GET" && method !== "POST") {
    throw new Error(`Niedozwolona metoda HTTP: ${method}`);
  }
  // Usuń uchwyt sejfu z query stringu `?key=__jarvis_main_vault__:...` (klucz wstrzykuje nagłówek `x-goog-api-key`)
  if (u.hostname.toLowerCase() === "generativelanguage.googleapis.com") {
    const qKey = u.searchParams.get("key") || "";
    if (isVaultHandle(qKey)) {
      u.searchParams.delete("key");
    }
  }
  const headers = injectVaultHeaders(u, payload.headers, payload.vaultHandle || "", vault);
  const timeoutMs = Math.max(2000, Math.min(180_000, Number(payload.timeoutMs) || 120_000));
  let reqBody;
  if (method === "POST" && payload.multipartAudio && typeof payload.multipartAudio === "object") {
    const mp = payload.multipartAudio;
    const rawB64 = String(mp.base64 || "").trim();
    if (!rawB64) {
      throw new Error("Brak danych audio base64 w multipartAudio.");
    }
    // Usuń ręczny content-type, aby fetch automatycznie dodał boundary dla FormData
    for (const k of Object.keys(headers)) {
      if (k.toLowerCase() === "content-type") {
        delete headers[k];
      }
    }
    const audioBuf = Buffer.from(rawB64, "base64");
    const mimeType = String(mp.mimeType || "audio/webm").split(";")[0].trim() || "audio/webm";
    const filename = String(mp.filename || "nagranie.webm").replace(/[^a-zA-Z0-9._-]/g, "_") || "nagranie.webm";
    const form = new FormData();
    form.append("file", new Blob([audioBuf], { type: mimeType }), filename);
    if (mp.fields && typeof mp.fields === "object") {
      for (const [fk, fv] of Object.entries(mp.fields)) {
        if (fv !== undefined && fv !== null) {
          form.append(fk, String(fv));
        }
      }
    }
    reqBody = form;
  } else if (method === "POST" && payload.body !== undefined) {
    reqBody = typeof payload.body === "string" ? payload.body : JSON.stringify(payload.body);
  }
  const res = await fetchImpl(u.toString(), {
    method,
    headers,
    ...(reqBody !== undefined ? { body: reqBody } : {}),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  const responseHeaders = {};
  if (res.headers && typeof res.headers.forEach === "function") {
    res.headers.forEach((v, k) => {
      responseHeaders[k.toLowerCase()] = v;
    });
  }
  return {
    ok: res.ok,
    status: res.status,
    headers: responseHeaders,
    bodyText: vault ? vault.redactText(text) : text,
  };
}

/**
 * Zarządza lekkim katalogiem tymczasowym w RAM (`/dev/shm/jarvis-runtime`, `0700`)
 * w celu ochrony nośnika USB 3.0 przed zapisami tymczasowymi (audio WAV, OCR, cache).
 */
function ensureRamRuntimeDir(subDir = "", opts = {}) {
  const shmBase = opts.shmPath || "/dev/shm";
  const useShm = fs.existsSync(shmBase);
  const rootDir = path.join(useShm ? shmBase : os.tmpdir(), "jarvis-runtime");
  const targetDir = subDir ? path.join(rootDir, String(subDir).replace(/^\/+/, "")) : rootDir;
  fs.mkdirSync(rootDir, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(rootDir, 0o700); } catch { /* ignore */ }
  if (targetDir !== rootDir) {
    fs.mkdirSync(targetDir, { recursive: true, mode: 0o700 });
    try { fs.chmodSync(targetDir, 0o700); } catch { /* ignore */ }
  }
  return {
    dir: targetDir,
    rootDir,
    inRam: useShm,
    cleanupOlderThan(maxAgeMs = 15 * 60_000) {
      let removed = 0;
      const now = Date.now();
      try {
        for (const name of fs.readdirSync(targetDir)) {
          const full = path.join(targetDir, name);
          try {
            const st = fs.statSync(full);
            if (st.isFile() && now - st.mtimeMs > maxAgeMs) {
              fs.unlinkSync(full);
              removed += 1;
            }
          } catch {
            /* ignore */
          }
        }
      } catch {
        /* ignore */
      }
      return removed;
    },
  };
}

/** Sprawdza wsparcie flag CPU (m.in. brak `avx2`, żeby uniknąć crasha `SIGILL`). */
function inspectCpuCapabilities(cpuInfoText) {
  let raw = cpuInfoText;
  if (typeof raw !== "string") {
    try {
      raw = fs.readFileSync("/proc/cpuinfo", "utf8");
    } catch {
      raw = "";
    }
  }
  const m = raw.match(/^flags\s*:\s*(.+)$/m);
  const flags = m ? m[1].trim().split(/\s+/) : [];
  const flagSet = new Set(flags);
  const hasAvx2 = flagSet.has("avx2");
  const hasAvx = flagSet.has("avx");
  const hasSse42 = flagSet.has("sse4_2");
  const hasFma = flagSet.has("fma");
  return {
    hasAvx2,
    hasAvx,
    hasSse42,
    hasFma,
    safeForAvx2Binaries: hasAvx2,
    recommendation: hasAvx2 ? "full-simd" : "no-avx2-safe-fallback",
  };
}

module.exports = {
  VAULT_HANDLE_PREFIX,
  ALLOWED_CLOUD_HOSTS,
  createMainEnvVault,
  isVaultHandle,
  parseVaultHandle,
  validateAllowedCloudUrl,
  injectVaultHeaders,
  executeCloudLlmRequest,
  ensureRamRuntimeDir,
  inspectCpuCapabilities,
};
