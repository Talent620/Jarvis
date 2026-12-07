/**
 * Natywny mostek Desktop/Live dla Kaggle T4×2 (30 h/tydz.) z podwójnym backendem:
 *  1) Oficjalne `kaggle` CLI przez `execFile` (zero powłoki shell — gdy binarka istnieje i wspiera token).
 *  2) ZERO-CLI FALLBACK (Node.js HTTPS `https://www.kaggle.com/api/v1/...`) — działa „z pudełka”
 *     na świeżym Ubuntu Desktop nawet bez Pythona / `pip` / binarki `kaggle`!
 *
 * Bezpieczeństwo:
 *  - Zapisuje poświadczenia w `~/.kaggle/access_token` (`KGAT_...`) lub `~/.kaggle/kaggle.json`
 *    z rygorystycznymi uprawnieniami `0600` w katalogu `0700`.
 *  - Nigdy nie wysyła tokenu poza zaufany host `www.kaggle.com` (lub jawny `apiBaseUrl` w testach).
 *  - Redaguje sekrety (`KGAT_...`, `KGRT_...`, `"key":"..."`, `Basic`/`Bearer`, `KAGGLE_KEY`) w każdym wyjściu.
 *  - Przy `enableGpu: true` wymusza `"machine_shape": "NvidiaTeslaT4"` / `"machineShape": "NvidiaTeslaT4"`.
 */
const { execFile } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const os = require("node:os");
const path = require("node:path");

const DEFAULT_KAGGLE_API_BASE = "https://www.kaggle.com/api/v1";

function redactSecrets(text) {
  let out = String(text || "");
  out = out.replace(/KGAT_[A-Za-z0-9_-]{6,}/g, "[REDACTED:KAGGLE_TOKEN]");
  out = out.replace(/KGRT_[A-Za-z0-9_-]{6,}/g, "[REDACTED:KAGGLE_REFRESH]");
  out = out.replace(
    /(["']?(?:key|token|kaggleApiToken|api[_-]?key)["']?\s*[:=]\s*["'])[^"']+(["'])/gi,
    "$1[REDACTED:KAGGLE_KEY]$2",
  );
  out = out.replace(/\b(KAGGLE_API_TOKEN|KAGGLE_KEY|Authorization)\s*[=:]\s*([^\s,;]+)/gi, "$1=[REDACTED]");
  out = out.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._\-+/=]{8,}/gi, "$1 [REDACTED]");
  out = out.replace(/([?&#](?:token|lt|access_token|key|api_key)=)[^&\s"'#]+/gi, "$1[REDACTED]");
  return out;
}

function resolveHomeDir(opts = {}) {
  if (opts.homeDir && typeof opts.homeDir === "string") return opts.homeDir;
  if (opts.env && typeof opts.env.HOME === "string" && opts.env.HOME.trim()) return opts.env.HOME.trim();
  return os.homedir();
}

function isValidKaggleUsername(raw) {
  const s = String(raw || "").trim();
  return s.length >= 2 && s.length <= 64 && /^[A-Za-z0-9_.-]+$/.test(s);
}

function parseKaggleCredentialInput(rawInput, fallbackUsername = "") {
  const trimmed = String(rawInput || "").trim();
  const cleanFallback = String(fallbackUsername || "").trim();
  if (!trimmed) {
    return {
      ok: false,
      authMethod: "none",
      token: "",
      username: isValidKaggleUsername(cleanFallback) ? cleanFallback : "",
      authHeader: "",
      error: "Brak tokenu KGAT_… lub pliku kaggle.json.",
    };
  }

  if (trimmed.startsWith("{")) {
    try {
      const obj = JSON.parse(trimmed);
      const jUser = String(obj.username || obj.user || obj.userName || cleanFallback || "").trim();
      const jTok = String(obj.key || obj.token || obj.apiToken || obj.access_token || "").trim();
      if (jTok.startsWith("KGAT_")) {
        return {
          ok: true,
          authMethod: "access_token",
          token: jTok,
          username: isValidKaggleUsername(jUser) ? jUser : "",
          authHeader: `Bearer ${jTok}`,
        };
      }
      if (jUser && jTok) {
        const b64 = Buffer.from(`${jUser}:${jTok}`, "utf8").toString("base64");
        return {
          ok: true,
          authMethod: "kaggle_json",
          token: jTok,
          username: jUser,
          authHeader: `Basic ${b64}`,
        };
      }
      return {
        ok: false,
        authMethod: "none",
        token: "",
        username: "",
        authHeader: "",
        error: "JSON kaggle.json wymaga pól `username` i `key` (lub `KGAT_...`).",
      };
    } catch {
      return {
        ok: false,
        authMethod: "none",
        token: "",
        username: "",
        authHeader: "",
        error: "Niepoprawny format JSON pliku kaggle.json.",
      };
    }
  }

  const kgatMatch = /(KGAT_[A-Za-z0-9_-]{8,})/.exec(trimmed);
  const envUserMatch = /KAGGLE_USERNAME\s*[:=]\s*["']?([A-Za-z0-9_.-]+)["']?/i.exec(trimmed);
  const resolvedUser = (envUserMatch && envUserMatch[1]) || cleanFallback;

  if (kgatMatch && kgatMatch[1]) {
    const tok = kgatMatch[1].trim();
    return {
      ok: true,
      authMethod: "access_token",
      token: tok,
      username: isValidKaggleUsername(resolvedUser) ? resolvedUser : "",
      authHeader: `Bearer ${tok}`,
    };
  }

  const envKeyMatch = /KAGGLE_KEY\s*[:=]\s*["']?([^\s"']+)["']?/i.exec(trimmed);
  if (envUserMatch && envUserMatch[1] && envKeyMatch && envKeyMatch[1]) {
    const u = envUserMatch[1].trim();
    const k = envKeyMatch[1].trim();
    const b64 = Buffer.from(`${u}:${k}`, "utf8").toString("base64");
    return {
      ok: true,
      authMethod: "kaggle_json",
      token: k,
      username: u,
      authHeader: `Basic ${b64}`,
    };
  }

  if (!/^https?:/i.test(trimmed)) {
    const colonIdx = trimmed.indexOf(":");
    if (colonIdx > 0 && !trimmed.includes("\n")) {
      const u = trimmed.slice(0, colonIdx).trim();
      const k = trimmed.slice(colonIdx + 1).trim();
      if (isValidKaggleUsername(u) && k.length >= 12) {
        if (k.startsWith("KGAT_")) {
          return {
            ok: true,
            authMethod: "access_token",
            token: k,
            username: u,
            authHeader: `Bearer ${k}`,
          };
        }
        const b64 = Buffer.from(`${u}:${k}`, "utf8").toString("base64");
        return {
          ok: true,
          authMethod: "kaggle_json",
          token: k,
          username: u,
          authHeader: `Basic ${b64}`,
        };
      }
    }
  }

  if (isValidKaggleUsername(cleanFallback) && /^[A-Za-z0-9_-]{16,}$/.test(trimmed)) {
    const b64 = Buffer.from(`${cleanFallback}:${trimmed}`, "utf8").toString("base64");
    return {
      ok: true,
      authMethod: "kaggle_json",
      token: trimmed,
      username: cleanFallback,
      authHeader: `Basic ${b64}`,
    };
  }

  return {
    ok: false,
    authMethod: "none",
    token: "",
    username: isValidKaggleUsername(cleanFallback) ? cleanFallback : "",
    authHeader: "",
    error: "Nie rozpoznano formatu poświadczeń Kaggle (obsługiwane: KGAT_... oraz kaggle.json).",
  };
}

function diagnoseKaggleApiError(rawError, httpStatus) {
  const safe = redactSecrets(String(rawError || "")).trim();
  const lower = safe.toLowerCase();

  const mentionsPhone =
    /phone|sms|verify your account|phone verification|verified phone|verification required|cannot use gpu|enablegpu|enable_internet|internet requires/i.test(
      lower,
    ) || (httpStatus === 403 && /(gpu|accelerator|t4|internet|verify|quota)/i.test(lower));

  if (mentionsPhone) {
    return {
      messagePl:
        "Konto Kaggle wymaga jednorazowej weryfikacji numeru telefonu (SMS) na https://www.kaggle.com/settings, aby odblokować darmowe GPU T4×2 (32 GB VRAM) oraz dostęp do Internetu w kernelach.",
      phoneVerificationRequired: true,
      authInvalid: false,
      rateLimited: false,
    };
  }

  if (
    httpStatus === 401 ||
    /401|unauthenticated|unauthorized|invalid credentials|authentication required|bad credentials/i.test(lower)
  ) {
    return {
      messagePl:
        "Token lub klucz Kaggle jest nieprawidłowy albo wygasł (401). Wygeneruj nowy token KGAT_… w https://www.kaggle.com/settings (API).",
      phoneVerificationRequired: false,
      authInvalid: true,
      rateLimited: false,
    };
  }

  if (httpStatus === 429 || /\b429\b|too many requests|rate.?limit/i.test(lower)) {
    return {
      messagePl: "Limit zapytań API Kaggle (429). Odczekaj chwilę przed kolejną próbą.",
      phoneVerificationRequired: false,
      authInvalid: false,
      rateLimited: true,
    };
  }

  if (httpStatus === 403) {
    return {
      messagePl:
        "Brak uprawnień po stronie Kaggle (403). Jeśli uruchamiasz GPU T4×2 lub Internet, upewnij się, że konto ma zweryfikowany numer telefonu SMS w Ustawieniach Kaggle.",
      phoneVerificationRequired: true,
      authInvalid: false,
      rateLimited: false,
    };
  }

  return {
    messagePl: safe || (httpStatus ? `Błąd Kaggle API HTTP ${httpStatus}.` : "Błąd połączenia z API Kaggle."),
    phoneVerificationRequired: false,
    authInvalid: false,
    rateLimited: false,
  };
}

function runExecFile(cmd, args, opts = {}) {
  const timeoutMs = Number(opts.timeoutMs || 30_000);
  const env = {
    ...process.env,
    PYTHONIOENCODING: "utf-8",
    ...(opts.env || {}),
  };
  return new Promise((resolve) => {
    try {
      const child = execFile(
        cmd,
        args,
        {
          timeout: timeoutMs,
          maxBuffer: 4 * 1024 * 1024,
          windowsHide: true,
          cwd: opts.cwd || process.cwd(),
          env,
        },
        (err, stdout, stderr) => {
          const out = redactSecrets(String(stdout || ""));
          const errOut = redactSecrets(String(stderr || ""));
          if (err) {
            resolve({
              ok: false,
              code: typeof err.code === "number" ? err.code : 1,
              errnoCode: typeof err.code === "string" ? err.code : "",
              stdout: out,
              stderr: errOut,
              error: redactSecrets(err.message || errOut || "execFile error"),
            });
            return;
          }
          resolve({ ok: true, code: 0, errnoCode: "", stdout: out, stderr: errOut, error: "" });
        },
      );
      try { child?.stdin?.end?.(); } catch { /* ignore */ }
    } catch (e) {
      resolve({
        ok: false,
        code: 1,
        errnoCode: e && typeof e.code === "string" ? e.code : "",
        stdout: "",
        stderr: "",
        error: redactSecrets(e && e.message ? e.message : String(e)),
      });
    }
  });
}

async function findKaggleCliCommand(opts = {}) {
  if (opts.forceDirectHttps || opts.disableCli) return null;
  const home = resolveHomeDir(opts);

  if (opts.binOverride && typeof opts.binOverride === "string" && opts.strictBinOverride) {
    if (!fs.existsSync(opts.binOverride)) return null;
    const probe = await runExecFile(opts.binOverride, ["--version"], { timeoutMs: 7_000, env: opts.env });
    if (!probe.ok) return null;
    return {
      cmd: opts.binOverride,
      prefixArgs: [],
      version: (probe.stdout || probe.stderr || "").trim().split(/\r?\n/)[0] || "kaggle-cli",
    };
  }

  const candidates = [];
  if (opts.binOverride && typeof opts.binOverride === "string") {
    candidates.push({ cmd: opts.binOverride, prefixArgs: [] });
  }
  candidates.push(
    { cmd: "kaggle", prefixArgs: [] },
    { cmd: path.join(home, ".local", "bin", "kaggle"), prefixArgs: [] },
    { cmd: "/usr/local/bin/kaggle", prefixArgs: [] },
    { cmd: "/opt/homebrew/bin/kaggle", prefixArgs: [] },
    { cmd: path.join(home, ".pyenv", "shims", "kaggle"), prefixArgs: [] },
    { cmd: "python3", prefixArgs: ["-m", "kaggle"] },
  );

  for (const c of candidates) {
    if (c.cmd.includes(path.sep) && !fs.existsSync(c.cmd)) continue;
    const probe = await runExecFile(c.cmd, [...c.prefixArgs, "--version"], { timeoutMs: 7_000, env: opts.env });
    if (probe.ok) {
      return {
        ...c,
        version: (probe.stdout || probe.stderr || "").trim().split(/\r?\n/)[0] || "kaggle-cli",
      };
    }
  }
  return null;
}

function readCachedUsernameMeta(home) {
  try {
    const metaPath = path.join(home, ".kaggle", "jarvis-meta.json");
    if (!fs.existsSync(metaPath)) return "";
    const parsed = JSON.parse(fs.readFileSync(metaPath, "utf8"));
    const u = String(parsed?.username || "").trim();
    return isValidKaggleUsername(u) ? u : "";
  } catch {
    return "";
  }
}

function writeCachedUsernameMeta(home, username) {
  if (!isValidKaggleUsername(username)) return;
  try {
    const dir = path.join(home, ".kaggle");
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.chmodSync(dir, 0o700);
    const metaPath = path.join(dir, "jarvis-meta.json");
    fs.writeFileSync(metaPath, JSON.stringify({ username: String(username).trim(), updatedAt: Date.now() }), {
      encoding: "utf8",
      mode: 0o600,
    });
    fs.chmodSync(metaPath, 0o600);
  } catch {
    /* ignore */
  }
}

function detectKaggleAuth(envOverride = process.env, opts = {}) {
  const envObj = envOverride && typeof envOverride === "object" ? envOverride : process.env;
  const home = resolveHomeDir({ ...opts, env: envObj });
  const metaUser = readCachedUsernameMeta(home);
  const tokenEnv = String(envObj?.KAGGLE_API_TOKEN || "").trim();
  const userEnv = String(envObj?.KAGGLE_USERNAME || metaUser || "").trim();

  if (tokenEnv) {
    return {
      present: true,
      authMethod: "env",
      username: userEnv || "",
      tokenPath: "",
      permissionWarning: "",
    };
  }

  const accessTokenPath = path.join(home, ".kaggle", "access_token");
  if (fs.existsSync(accessTokenPath)) {
    let permissionWarning = "";
    try {
      const mode = fs.statSync(accessTokenPath).mode & 0o777;
      if ((mode & 0o077) !== 0) permissionWarning = `Plik ${accessTokenPath} ma zbyt szerokie uprawnienia (${mode.toString(8)}); ustaw chmod 600.`;
    } catch {
      /* ignore */
    }
    return {
      present: true,
      authMethod: "access_token",
      username: userEnv || "",
      tokenPath: accessTokenPath,
      permissionWarning,
    };
  }

  const jsonCandidates = [
    path.join(home, ".kaggle", "kaggle.json"),
    path.join(home, ".config", "kaggle", "kaggle.json"),
  ];
  for (const jp of jsonCandidates) {
    if (!fs.existsSync(jp)) continue;
    let username = userEnv || "";
    let permissionWarning = "";
    let effectiveMethod = "kaggle_json";
    try {
      const mode = fs.statSync(jp).mode & 0o777;
      if ((mode & 0o077) !== 0) permissionWarning = `Plik ${jp} ma zbyt szerokie uprawnienia (${mode.toString(8)}); ustaw chmod 600.`;
      const parsed = JSON.parse(fs.readFileSync(jp, "utf8"));
      if (parsed && typeof parsed.username === "string" && parsed.username.trim()) {
        username = parsed.username.trim();
      }
      if (parsed && typeof parsed.key === "string" && parsed.key.trim().startsWith("KGAT_")) {
        effectiveMethod = "access_token";
      }
    } catch {
      /* ignore malformed json details */
    }
    return {
      present: true,
      authMethod: effectiveMethod,
      username,
      tokenPath: jp,
      permissionWarning,
    };
  }

  return {
    present: false,
    authMethod: "none",
    username: "",
    tokenPath: "",
    permissionWarning: "",
  };
}

/** Odczytuje surowe poświadczenia z `~/.kaggle` lub `env` wyłącznie wewnętrznie (Zero-CLI HTTPS oraz autoryzowany sync PC->Telefon). */
function resolveLocalKaggleCredMaterial(opts = {}) {
  const envObj = opts.env && typeof opts.env === "object" ? opts.env : process.env;
  const home = resolveHomeDir(opts);
  const auth = detectKaggleAuth(envObj, opts);

  if (envObj.KAGGLE_API_TOKEN && String(envObj.KAGGLE_API_TOKEN).trim()) {
    const parsed = parseKaggleCredentialInput(String(envObj.KAGGLE_API_TOKEN).trim(), auth.username);
    if (parsed.ok) return parsed;
  }

  if (envObj.KAGGLE_USERNAME && envObj.KAGGLE_KEY) {
    const u = String(envObj.KAGGLE_USERNAME).trim();
    const k = String(envObj.KAGGLE_KEY).trim();
    if (k.startsWith("KGAT_")) {
      return {
        ok: true,
        authMethod: "access_token",
        token: k,
        username: u,
        authHeader: `Bearer ${k}`,
      };
    }
    return {
      ok: true,
      authMethod: "kaggle_json",
      token: k,
      username: u,
      authHeader: `Basic ${Buffer.from(`${u}:${k}`, "utf8").toString("base64")}`,
    };
  }

  const accessTokenPath = path.join(home, ".kaggle", "access_token");
  if (fs.existsSync(accessTokenPath)) {
    try {
      const raw = fs.readFileSync(accessTokenPath, "utf8").trim();
      const parsed = parseKaggleCredentialInput(raw, auth.username);
      if (parsed.ok) return parsed;
    } catch {
      /* ignore */
    }
  }

  const jsonCandidates = [
    path.join(home, ".kaggle", "kaggle.json"),
    path.join(home, ".config", "kaggle", "kaggle.json"),
  ];
  for (const jp of jsonCandidates) {
    if (!fs.existsSync(jp)) continue;
    try {
      const raw = fs.readFileSync(jp, "utf8").trim();
      const parsed = parseKaggleCredentialInput(raw, auth.username);
      if (parsed.ok) return parsed;
    } catch {
      /* ignore */
    }
  }

  return { ok: false, authMethod: "none", token: "", username: auth.username || "", authHeader: "" };
}

/** Zapisuje token Kaggle (`~/.kaggle/access_token` lub `kaggle.json`) z bezpiecznymi uprawnieniami `0600` (katalog `0700`). */
async function kaggleSaveCredentials(payload = {}, opts = {}) {
  const home = resolveHomeDir(opts);
  const rawInput =
    typeof payload === "string"
      ? payload
      : String(payload.rawInput || payload.token || payload.credentials || payload.apiToken || "").trim();
  const explicitUser =
    typeof payload === "object" && payload
      ? String(payload.username || payload.kaggleUsername || "").trim()
      : "";

  const parsed = parseKaggleCredentialInput(rawInput, explicitUser);
  if (!parsed.ok) {
    return {
      ok: false,
      installed: true,
      authenticated: false,
      authMethod: "none",
      username: "",
      error: parsed.error || "Nie udało się sparsować poświadczeń Kaggle.",
    };
  }

  const kaggleDir = path.join(home, ".kaggle");
  const accessTokenFile = path.join(kaggleDir, "access_token");
  const kaggleJsonFile = path.join(kaggleDir, "kaggle.json");

  fs.mkdirSync(kaggleDir, { recursive: true, mode: 0o700 });
  fs.chmodSync(kaggleDir, 0o700);

  let savedPath = "";
  if (parsed.authMethod === "access_token") {
    fs.writeFileSync(accessTokenFile, parsed.token + "\n", { encoding: "utf8", mode: 0o600 });
    fs.chmodSync(accessTokenFile, 0o600);
    savedPath = accessTokenFile;
    if (payload.replaceLegacy !== false && fs.existsSync(kaggleJsonFile)) {
      try { fs.rmSync(kaggleJsonFile, { force: true }); } catch { /* ignore */ }
    }
    if (parsed.username) {
      writeCachedUsernameMeta(home, parsed.username);
    }
  } else {
    const jsonBody = JSON.stringify({ username: parsed.username, key: parsed.token }, null, 2) + "\n";
    fs.writeFileSync(kaggleJsonFile, jsonBody, { encoding: "utf8", mode: 0o600 });
    fs.chmodSync(kaggleJsonFile, 0o600);
    savedPath = kaggleJsonFile;
    if (fs.existsSync(accessTokenFile)) {
      try { fs.rmSync(accessTokenFile, { force: true }); } catch { /* ignore */ }
    }
    if (parsed.username) {
      writeCachedUsernameMeta(home, parsed.username);
    }
  }

  if (opts.verify === false) {
    return {
      ok: true,
      installed: true,
      authenticated: true,
      authMethod: parsed.authMethod,
      username: parsed.username || "",
      tokenPath: savedPath,
      backend: "https_direct",
      error: "",
    };
  }

  const st = await kaggleStatus(opts);
  return {
    ...st,
    tokenPath: st.tokenPath || savedPath,
  };
}

/** Usuwa lokalnie zapisane poświadczenia Kaggle w `~/.kaggle/`. */
async function kaggleClearCredentials(opts = {}) {
  const home = resolveHomeDir(opts);
  const files = [
    path.join(home, ".kaggle", "access_token"),
    path.join(home, ".kaggle", "kaggle.json"),
    path.join(home, ".kaggle", "jarvis-meta.json"),
  ];
  for (const fp of files) {
    try {
      if (fs.existsSync(fp)) fs.rmSync(fp, { force: true });
    } catch {
      /* ignore */
    }
  }
  return { ok: true, cleared: true };
}

/** Zwraca lokalne poświadczenia na potrzeby autoryzowanej synchronizacji PC <-> Android APK. */
function kaggleExportCredentialsForSync(opts = {}) {
  const mat = resolveLocalKaggleCredMaterial(opts);
  if (!mat.ok || !mat.token) {
    return { ok: false, error: "Na tym komputerze nie zapisano jeszcze klucza Kaggle." };
  }
  const credentialPayload =
    mat.authMethod === "access_token"
      ? mat.token
      : JSON.stringify({ username: mat.username, key: mat.token });
  return {
    ok: true,
    authMethod: mat.authMethod,
    username: mat.username || "",
    credentialPayload,
  };
}

function isAllowedTargetUrl(urlObj, apiBaseUrl) {
  if (apiBaseUrl) {
    try {
      const base = new URL(apiBaseUrl);
      if (urlObj.origin === base.origin) return true;
    } catch {
      /* ignore */
    }
  }
  const host = urlObj.hostname.toLowerCase();
  if (urlObj.protocol !== "https:") return false;
  return (
    host === "www.kaggle.com" ||
    host === "kaggle.com" ||
    host === "storage.googleapis.com" ||
    host.endsWith(".storage.googleapis.com")
  );
}

function kaggleNodeHttpRequest(targetUrl, reqOpts = {}, redirectsLeft = 3) {
  return new Promise((resolve) => {
    let urlObj;
    try {
      urlObj = new URL(targetUrl);
    } catch {
      resolve({ ok: false, status: 0, headers: {}, bodyText: "", error: "Nieprawidłowy URL Kaggle API." });
      return;
    }

    if (!isAllowedTargetUrl(urlObj, reqOpts.apiBaseUrl)) {
      resolve({ ok: false, status: 0, headers: {}, bodyText: "", error: "Zablokowano żądanie poza domenę Kaggle." });
      return;
    }

    const transport = urlObj.protocol === "http:" ? http : https;
    const method = String(reqOpts.method || "GET").toUpperCase();
    const timeoutMs = Math.max(5_000, Number(reqOpts.timeoutMs || 30_000));
    const hasBody = reqOpts.body !== undefined && reqOpts.body !== null;
    const payloadBuf = hasBody
      ? Buffer.from(typeof reqOpts.body === "string" ? reqOpts.body : JSON.stringify(reqOpts.body), "utf8")
      : null;

    const headers = {
      Accept: reqOpts.accept || "application/json",
      "User-Agent": "Jarvis-Desktop/5.2.0",
      ...(reqOpts.headers || {}),
      ...(payloadBuf
        ? {
            "Content-Type": "application/json",
            "Content-Length": String(payloadBuf.length),
          }
        : {}),
    };

    const req = transport.request(
      {
        protocol: urlObj.protocol,
        hostname: urlObj.hostname,
        port: urlObj.port || undefined,
        path: `${urlObj.pathname}${urlObj.search}`,
        method,
        headers,
        timeout: timeoutMs,
      },
      (res) => {
        const status = Number(res.statusCode || 0);
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location && redirectsLeft > 0) {
          res.resume();
          let nextUrl = "";
          try {
            nextUrl = new URL(res.headers.location, urlObj).toString();
          } catch {
            resolve({ ok: false, status, headers: res.headers, bodyText: "", error: `Niepoprawne przekierowanie HTTP ${status}` });
            return;
          }
          const nextObj = new URL(nextUrl);
          const nextHeaders = nextObj.origin === urlObj.origin ? reqOpts.headers : {};
          const nextMethod = status === 303 ? "GET" : method;
          const nextBody = nextMethod === "GET" ? undefined : reqOpts.body;
          resolve(
            kaggleNodeHttpRequest(
              nextUrl,
              {
                ...reqOpts,
                method: nextMethod,
                body: nextBody,
                headers: nextHeaders,
              },
              redirectsLeft - 1,
            ),
          );
          return;
        }

        const chunks = [];
        let totalBytes = 0;
        const maxBytes = Number(reqOpts.maxBytes || 20 * 1024 * 1024);
        res.on("data", (chunk) => {
          totalBytes += chunk.length;
          if (totalBytes <= maxBytes) {
            chunks.push(chunk);
          }
        });
        res.on("end", () => {
          const buf = Buffer.concat(chunks);
          const bodyText = buf.toString("utf8");
          let json = null;
          try {
            json = bodyText.trim() ? JSON.parse(bodyText) : null;
          } catch {
            json = null;
          }
          resolve({
            ok: status >= 200 && status < 300,
            status,
            headers: res.headers,
            bodyText,
            buffer: buf,
            json,
            error: status >= 200 && status < 300 ? "" : `HTTP ${status}`,
          });
        });
      },
    );

    req.on("timeout", () => {
      req.destroy(new Error("Przekroczono czas oczekiwania na odpowiedź Kaggle API."));
    });
    req.on("error", (err) => {
      resolve({
        ok: false,
        status: 0,
        headers: {},
        bodyText: "",
        error: redactSecrets(err && err.message ? err.message : String(err)),
      });
    });

    if (payloadBuf) req.write(payloadBuf);
    req.end();
  });
}

function getApiBaseUrl(opts = {}) {
  if (opts.apiBaseUrl && typeof opts.apiBaseUrl === "string") {
    return opts.apiBaseUrl.replace(/\/+$/, "");
  }
  return DEFAULT_KAGGLE_API_BASE;
}

function extractUsernameFromKernelList(payload) {
  const list = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object" && Array.isArray(payload.kernels)
      ? payload.kernels
      : [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const ref = typeof item.ref === "string" ? item.ref.trim() : "";
    if (ref.indexOf("/") > 0) {
      const owner = ref.split("/")[0].trim();
      if (isValidKaggleUsername(owner)) return owner;
    }
    const author = String(item.author || item.ownerRef || item.userName || "").trim();
    if (isValidKaggleUsername(author) && !author.includes(" ")) return author;
  }
  return "";
}

function sanitizeKernelSlug(slug) {
  const clean = String(slug || "").trim();
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(clean)) {
    return "";
  }
  return clean;
}

function parseKaggleKernelStatus(rawText) {
  const raw = String(rawText || "").toLowerCase();
  if (/has status\s+["']?complete["']?|\bcomplete\b/i.test(raw)) return "complete";
  if (/has status\s+["']?running["']?|\brunning\b/i.test(raw)) return "running";
  if (/has status\s+["']?queued["']?|\bqueued\b|\bpending\b/i.test(raw)) return "queued";
  if (/has status\s+["']?error["']?|\bfailed\b|\berror\b/i.test(raw)) return "error";
  if (/cancel/i.test(raw)) return "cancelled";
  return "unknown";
}

function parseAuthExpired(text) {
  return /\b401\b|\b403\b|unauthorized|forbidden|could not find kaggle\.json|missing.*api.*token|not logged in/i.test(
    String(text || ""),
  );
}

/** Sprawdza konfigurację Kaggle — najpierw CLI (jeśli jest), a gdy brak CLI (`ENOENT`) automatycznie Node.js HTTPS. */
async function kaggleStatus(opts = {}) {
  const envObj = opts.env || process.env;
  const home = resolveHomeDir(opts);
  const auth = detectKaggleAuth(envObj, opts);
  const found = await findKaggleCliCommand(opts);

  if (found && auth.present) {
    const probe = await runExecFile(
      found.cmd,
      [...found.prefixArgs, "kernels", "list", "--mine", "--page-size", "1"],
      { timeoutMs: 20_000, env: opts.env },
    );
    const combined = `${probe.stdout}\n${probe.stderr}`.trim();
    const isOldCliTokenMismatch =
      !probe.ok && auth.authMethod === "access_token" && /could not find kaggle\.json/i.test(combined);
    if (!isOldCliTokenMismatch) {
      const authFailed = !probe.ok && parseAuthExpired(combined || probe.error);
      let detectedUser = auth.username;
      if (probe.ok && !detectedUser) {
        const refMatch = /([A-Za-z0-9_.-]+)\/[A-Za-z0-9_.-]+/.exec(probe.stdout || "");
        if (refMatch && isValidKaggleUsername(refMatch[1])) {
          detectedUser = refMatch[1];
          writeCachedUsernameMeta(home, detectedUser);
        }
      }
      return {
        ok: probe.ok,
        installed: true,
        backend: "cli",
        authenticated: probe.ok && !authFailed,
        authMethod: auth.authMethod,
        username: detectedUser,
        needsUsernameHint: probe.ok && !detectedUser,
        version: found.version,
        tokenPath: auth.tokenPath,
        permissionWarning: auth.permissionWarning,
        error: probe.ok ? "" : (combined || probe.error || "Nie udało się zweryfikować konta Kaggle.").slice(0, 300),
      };
    }
  }

  // Zero-CLI fallback (Node.js HTTPS — działa bez pythona i bez binarki kaggle)
  if (!auth.present) {
    return {
      ok: true,
      installed: true,
      backend: "https_direct",
      authenticated: false,
      authMethod: "none",
      username: "",
      version: found ? found.version : "kaggle-rest-v1 (zero-cli)",
      tokenPath: "",
      permissionWarning: "",
      error: "Brak tokenu Kaggle (`KGAT_...` lub `kaggle.json`). Wklej go 1 kliknięciem w Sekcji 3C.",
    };
  }

  const cred = resolveLocalKaggleCredMaterial(opts);
  if (!cred.ok || !cred.authHeader) {
    return {
      ok: false,
      installed: true,
      backend: "https_direct",
      authenticated: false,
      authMethod: auth.authMethod,
      username: auth.username,
      version: "kaggle-rest-v1 (zero-cli)",
      tokenPath: auth.tokenPath,
      permissionWarning: auth.permissionWarning,
      error: "Nie udało się odczytać zapisanych poświadczeń Kaggle.",
    };
  }

  const apiBase = getApiBaseUrl(opts);
  const res = await kaggleNodeHttpRequest(`${apiBase}/kernels/list?mine=true&pageSize=5`, {
    method: "GET",
    headers: { Authorization: cred.authHeader },
    apiBaseUrl: opts.apiBaseUrl,
    timeoutMs: 20_000,
  });

  if (!res.ok) {
    const rawErr =
      (res.json && (res.json.message || res.json.error)) || res.bodyText || res.error || `HTTP ${res.status}`;
    const diag = diagnoseKaggleApiError(rawErr, res.status);
    return {
      ok: false,
      installed: true,
      backend: "https_direct",
      authenticated: false,
      authMethod: cred.authMethod,
      username: cred.username || auth.username || "",
      phoneVerificationRequired: diag.phoneVerificationRequired,
      version: "kaggle-rest-v1 (zero-cli)",
      tokenPath: auth.tokenPath,
      permissionWarning: auth.permissionWarning,
      error: diag.messagePl,
    };
  }

  let detectedUser = cred.username || auth.username || extractUsernameFromKernelList(res.json);
  if (!detectedUser && cred.authMethod === "access_token") {
    const intro = await kaggleNodeHttpRequest(`${apiBase}/oauth2/introspect`, {
      method: "POST",
      headers: { Authorization: cred.authHeader },
      body: { token: cred.token },
      apiBaseUrl: opts.apiBaseUrl,
      timeoutMs: 12_000,
    });
    if (intro.ok && intro.json && typeof intro.json === "object") {
      const cand = String(
        intro.json.username || intro.json.user_name || intro.json.userName || intro.json.sub || "",
      ).trim();
      if (isValidKaggleUsername(cand)) detectedUser = cand;
    }
  }
  if (detectedUser) {
    writeCachedUsernameMeta(home, detectedUser);
  }

  return {
    ok: true,
    installed: true,
    backend: "https_direct",
    authenticated: true,
    authMethod: cred.authMethod,
    username: detectedUser,
    needsUsernameHint: !detectedUser,
    version: "kaggle-rest-v1 (zero-cli)",
    tokenPath: auth.tokenPath,
    permissionWarning: auth.permissionWarning,
    error: "",
  };
}

/** Wysyła wsadowe zadanie (`kernels push`) — przez CLI lub automatycznie Node.js HTTPS (Zero-CLI). */
async function kagglePushJob(jobSpec = {}, opts = {}) {
  const kernelSlug = sanitizeKernelSlug(jobSpec.id || jobSpec.slug || jobSpec.kernelSlug);
  if (!kernelSlug) {
    return {
      ok: false,
      installed: true,
      error: "Nieprawidłowy identyfikator kernela Kaggle (wymagany format `username/kernel-slug`).",
    };
  }
  const title = String(jobSpec.title || kernelSlug.split("/")[1] || "jarvis-batch-job").trim().slice(0, 80);
  const code = String(jobSpec.code || "").trim();
  if (!code) {
    return { ok: false, installed: true, error: "Pusty kod zadania Kaggle (`code`)." };
  }

  const enableGpu = jobSpec.enableGpu !== false;
  const machineShape = enableGpu ? String(jobSpec.machineShape || "NvidiaTeslaT4") : undefined;
  const metadata = {
    id: kernelSlug,
    title,
    code_file: "script.py",
    language: "python",
    kernel_type: "script",
    is_private: jobSpec.isPrivate !== false,
    enable_gpu: enableGpu,
    ...(enableGpu ? { machine_shape: machineShape } : {}),
    enable_internet: jobSpec.enableInternet !== false,
    dataset_sources: Array.isArray(jobSpec.datasetSources) ? jobSpec.datasetSources.map(String) : [],
    competition_sources: [],
    kernel_sources: Array.isArray(jobSpec.kernelSources) ? jobSpec.kernelSources.map(String) : [],
    model_sources: Array.isArray(jobSpec.modelSources) ? jobSpec.modelSources.map(String) : [],
  };

  const auth = detectKaggleAuth(opts.env || process.env, opts);
  const found = await findKaggleCliCommand(opts);
  const preferHttps = Boolean(opts.forceDirectHttps) || (found && auth.authMethod === "access_token" && !opts.binOverride);

  if (found && !preferHttps) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-kaggle-"));
    try {
      fs.writeFileSync(path.join(tmpDir, "kernel-metadata.json"), JSON.stringify(metadata, null, 2), "utf8");
      fs.writeFileSync(path.join(tmpDir, "script.py"), code + "\n", "utf8");

      const res = await runExecFile(
        found.cmd,
        [...found.prefixArgs, "kernels", "push", "-p", tmpDir],
        { timeoutMs: 45_000, env: opts.env },
      );
      const combined = `${res.stdout}\n${res.stderr}`.trim();
      const urlMatch = combined.match(/https:\/\/(?:www\.)?kaggle\.com\/code\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+/i);
      if (res.ok) {
        return {
          ok: true,
          installed: true,
          backend: "cli",
          kernelSlug,
          url: urlMatch ? urlMatch[0] : `https://www.kaggle.com/code/${kernelSlug}`,
          metadata,
          rawOutput: combined.slice(0, 500),
          error: "",
        };
      }
      if (!/could not find kaggle\.json|enoent/i.test(combined || res.error || "")) {
        const diag = diagnoseKaggleApiError(combined || res.error || "Błąd kaggle kernels push.");
        return {
          ok: false,
          installed: true,
          backend: "cli",
          kernelSlug,
          metadata,
          phoneVerificationRequired: diag.phoneVerificationRequired,
          rawOutput: combined.slice(0, 500),
          error: diag.messagePl.slice(0, 320),
        };
      }
    } finally {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  }

  // Zero-CLI Node.js HTTPS fallback
  const cred = resolveLocalKaggleCredMaterial(opts);
  if (!cred.ok || !cred.authHeader) {
    return {
      ok: false,
      installed: true,
      backend: "https_direct",
      kernelSlug,
      error: "Brak skonfigurowanego tokenu Kaggle (KGAT_… lub kaggle.json).",
    };
  }

  const apiBase = getApiBaseUrl(opts);
  const res = await kaggleNodeHttpRequest(`${apiBase}/kernels/push`, {
    method: "POST",
    headers: { Authorization: cred.authHeader },
    apiBaseUrl: opts.apiBaseUrl,
    timeoutMs: 35_000,
    body: {
      slug: kernelSlug,
      newTitle: title,
      text: code + "\n",
      language: "python",
      kernelType: "script",
      isPrivate: metadata.is_private,
      enableGpu,
      enableTpu: false,
      enableInternet: metadata.enable_internet,
      ...(enableGpu ? { machineShape } : {}),
      datasetDataSources: metadata.dataset_sources,
      competitionDataSources: [],
      kernelDataSources: metadata.kernel_sources,
      modelDataSources: metadata.model_sources,
      categoryIds: [],
    },
  });

  const payloadError =
    res.json && (res.json.hasError === true || (typeof res.json.error === "string" && res.json.error.trim()))
      ? String(res.json.error || res.json.message || "Błąd uruchomienia kernela Kaggle.")
      : "";

  if (!res.ok || payloadError) {
    const rawErr =
      payloadError || (res.json && (res.json.message || res.json.error)) || res.bodyText || res.error || `HTTP ${res.status}`;
    const diag = diagnoseKaggleApiError(rawErr, res.status);
    return {
      ok: false,
      installed: true,
      backend: "https_direct",
      kernelSlug,
      metadata,
      phoneVerificationRequired: diag.phoneVerificationRequired,
      error: diag.messagePl,
    };
  }

  const returnedSlug = (res.json && typeof res.json.ref === "string" && res.json.ref.trim()) || kernelSlug;
  const returnedUrl =
    (res.json && typeof res.json.url === "string" && res.json.url.trim()) ||
    `https://www.kaggle.com/code/${returnedSlug}`;
  return {
    ok: true,
    installed: true,
    backend: "https_direct",
    kernelSlug: returnedSlug,
    url: returnedUrl,
    metadata,
    rawOutput: redactSecrets(res.bodyText || "").slice(0, 500),
    error: "",
  };
}

/** Odczytuje status wykonania kernela Kaggle (`queued` / `running` / `complete` / `error`). */
async function kaggleGetJobStatus(kernelSlugInput, opts = {}) {
  const kernelSlug = sanitizeKernelSlug(kernelSlugInput);
  if (!kernelSlug) {
    return { ok: false, status: "unknown", error: "Nieprawidłowy slug kernela Kaggle (`username/slug`)." };
  }

  const auth = detectKaggleAuth(opts.env || process.env, opts);
  const found = await findKaggleCliCommand(opts);
  const preferHttps = Boolean(opts.forceDirectHttps) || (found && auth.authMethod === "access_token" && !opts.binOverride);

  if (found && !preferHttps) {
    const res = await runExecFile(
      found.cmd,
      [...found.prefixArgs, "kernels", "status", kernelSlug],
      { timeoutMs: 25_000, env: opts.env },
    );
    const combined = `${res.stdout}\n${res.stderr}`.trim();
    if (res.ok || !/could not find kaggle\.json|enoent/i.test(combined || res.error || "")) {
      const status = parseKaggleKernelStatus(combined);
      return {
        ok: res.ok,
        installed: true,
        backend: "cli",
        kernelSlug,
        status,
        rawOutput: combined.slice(0, 400),
        error: res.ok ? "" : (combined || res.error || "Błąd odczytu statusu kernela Kaggle.").slice(0, 300),
      };
    }
  }

  const cred = resolveLocalKaggleCredMaterial(opts);
  if (!cred.ok || !cred.authHeader) {
    return { ok: false, installed: true, backend: "https_direct", kernelSlug, status: "unknown", error: "Brak tokenu Kaggle." };
  }
  const [userName, slug] = kernelSlug.split("/");
  const apiBase = getApiBaseUrl(opts);
  const res = await kaggleNodeHttpRequest(
    `${apiBase}/kernels/status?userName=${encodeURIComponent(userName)}&kernelSlug=${encodeURIComponent(slug)}`,
    {
      method: "GET",
      headers: { Authorization: cred.authHeader },
      apiBaseUrl: opts.apiBaseUrl,
      timeoutMs: 25_000,
    },
  );
  if (!res.ok) {
    const rawErr =
      (res.json && (res.json.message || res.json.error)) || res.bodyText || res.error || `HTTP ${res.status}`;
    const diag = diagnoseKaggleApiError(rawErr, res.status);
    return {
      ok: false,
      installed: true,
      backend: "https_direct",
      kernelSlug,
      status: "unknown",
      phoneVerificationRequired: diag.phoneVerificationRequired,
      error: diag.messagePl,
    };
  }
  const status = parseKaggleKernelStatus(res.json?.status || res.bodyText || "");
  const failureMessage = res.json && typeof res.json.failureMessage === "string" ? redactSecrets(res.json.failureMessage.trim()) : "";
  const diag = failureMessage ? diagnoseKaggleApiError(failureMessage, res.status) : null;
  return {
    ok: true,
    installed: true,
    backend: "https_direct",
    kernelSlug,
    status,
    ...(failureMessage ? { failureMessage: diag?.messagePl || failureMessage } : {}),
    ...(diag?.phoneVerificationRequired ? { phoneVerificationRequired: true } : {}),
    rawOutput: redactSecrets(res.bodyText || "").slice(0, 400),
    error: "",
  };
}

/** Pobiera artefakty wynikowe zakończonego kernela Kaggle do zweryfikowanego katalogu lokalnego. */
async function kaggleDownloadOutput(kernelSlugInput, destDirInput, opts = {}) {
  const kernelSlug = sanitizeKernelSlug(kernelSlugInput);
  if (!kernelSlug) {
    return { ok: false, files: [], error: "Nieprawidłowy slug kernela Kaggle (`username/slug`)." };
  }

  const safeBase = path.resolve(opts.allowedRoot || path.join(os.tmpdir(), "jarvis-kaggle-outputs"));
  const safeSlugName = kernelSlug.replace(/[^A-Za-z0-9_.-]+/g, "_");
  const resolvedDest = destDirInput
    ? path.resolve(destDirInput)
    : path.join(safeBase, safeSlugName);

  const rel = path.relative(safeBase, resolvedDest);
  const inWorkspace = !path.relative(path.resolve(process.cwd(), ".jarvis-kaggle"), resolvedDest).startsWith("..");
  if (rel.startsWith("..") && !inWorkspace && !opts.allowCustomDest) {
    return {
      ok: false,
      files: [],
      error: "Ścieżka docelowa pobierania artefaktów musi znajdować się w katalogu `.jarvis-kaggle` lub tymczasowym katalogu JARVIS.",
    };
  }

  fs.mkdirSync(resolvedDest, { recursive: true });
  const auth = detectKaggleAuth(opts.env || process.env, opts);
  const found = await findKaggleCliCommand(opts);
  const preferHttps = Boolean(opts.forceDirectHttps) || (found && auth.authMethod === "access_token" && !opts.binOverride);

  if (found && !preferHttps) {
    const res = await runExecFile(
      found.cmd,
      [...found.prefixArgs, "kernels", "output", kernelSlug, "-p", resolvedDest],
      { timeoutMs: 60_000, env: opts.env },
    );
    const combined = `${res.stdout}\n${res.stderr}`.trim();
    if (res.ok || !/could not find kaggle\.json|enoent/i.test(combined || res.error || "")) {
      let files = [];
      try {
        files = fs.readdirSync(resolvedDest).map((name) => path.join(resolvedDest, name));
      } catch {
        files = [];
      }
      return {
        ok: res.ok,
        installed: true,
        backend: "cli",
        kernelSlug,
        destDir: resolvedDest,
        files,
        rawOutput: combined.slice(0, 400),
        error: res.ok ? "" : (combined || res.error || "Nie udało się pobrać wyników kernela Kaggle.").slice(0, 300),
      };
    }
  }

  // Zero-CLI Node.js HTTPS fallback
  const cred = resolveLocalKaggleCredMaterial(opts);
  if (!cred.ok || !cred.authHeader) {
    return { ok: false, installed: true, backend: "https_direct", files: [], error: "Brak tokenu Kaggle." };
  }
  const [userName, slug] = kernelSlug.split("/");
  const apiBase = getApiBaseUrl(opts);
  const outRes = await kaggleNodeHttpRequest(
    `${apiBase}/kernels/output?userName=${encodeURIComponent(userName)}&kernelSlug=${encodeURIComponent(slug)}`,
    {
      method: "GET",
      headers: { Authorization: cred.authHeader },
      apiBaseUrl: opts.apiBaseUrl,
      timeoutMs: 30_000,
    },
  );
  if (!outRes.ok) {
    const rawErr =
      (outRes.json && (outRes.json.message || outRes.json.error)) || outRes.bodyText || outRes.error || `HTTP ${outRes.status}`;
    const diag = diagnoseKaggleApiError(rawErr, outRes.status);
    return {
      ok: false,
      installed: true,
      backend: "https_direct",
      kernelSlug,
      files: [],
      error: diag.messagePl,
    };
  }

  const data = outRes.json && typeof outRes.json === "object" ? outRes.json : {};
  const files = [];
  let checkpoint;
  let result;

  if (typeof data.log === "string" && data.log.trim()) {
    const safeLogName = `${slug.replace(/[^A-Za-z0-9_.-]+/g, "_")}.log`;
    const logPath = path.join(resolvedDest, safeLogName);
    fs.writeFileSync(logPath, redactSecrets(data.log), "utf8");
    files.push(logPath);
  }

  const rawEntries = Array.isArray(data.files) ? data.files : [];
  for (const entry of rawEntries) {
    if (!entry || typeof entry !== "object") continue;
    const baseName = path.basename(String(entry.fileName || entry.name || "").trim());
    const fileUrl = String(entry.url || "").trim();
    if (!baseName || baseName === "." || baseName === "..") continue;

    if (fileUrl) {
      let targetUrl = fileUrl;
      if (targetUrl.startsWith("/")) {
        targetUrl = `${apiBase.replace(/\/api\/v1$/, "")}${targetUrl}`;
      }
      let targetOrigin = "";
      let apiOrigin = "";
      try { targetOrigin = new URL(targetUrl).origin; } catch { targetOrigin = ""; }
      try { apiOrigin = new URL(apiBase).origin; } catch { apiOrigin = ""; }

      const dl = await kaggleNodeHttpRequest(targetUrl, {
        method: "GET",
        headers: targetOrigin && apiOrigin && targetOrigin === apiOrigin ? { Authorization: cred.authHeader } : {},
        accept: "*/*",
        apiBaseUrl: opts.apiBaseUrl,
        timeoutMs: 45_000,
      });
      if (dl.ok && dl.buffer) {
        const destFile = path.join(resolvedDest, baseName);
        fs.writeFileSync(destFile, dl.buffer);
        files.push(destFile);
        if (baseName === "jarvis_checkpoint.json" && dl.json && typeof dl.json === "object") {
          checkpoint = dl.json;
        }
        if (baseName === "jarvis_result.json" && dl.json && typeof dl.json === "object") {
          result = dl.json;
        }
      }
    }
  }

  return {
    ok: true,
    installed: true,
    backend: "https_direct",
    kernelSlug,
    destDir: resolvedDest,
    files,
    ...(typeof data.log === "string" ? { log: redactSecrets(data.log).slice(0, 2000) } : {}),
    ...(checkpoint ? { checkpoint } : {}),
    ...(result ? { result } : {}),
    error: "",
  };
}

module.exports = {
  redactSecrets,
  parseKaggleCredentialInput,
  diagnoseKaggleApiError,
  findKaggleCliCommand,
  detectKaggleAuth,
  sanitizeKernelSlug,
  parseKaggleKernelStatus,
  kaggleStatus,
  kagglePushJob,
  kaggleGetJobStatus,
  kaggleDownloadOutput,
  kaggleSaveCredentials,
  kaggleClearCredentials,
  kaggleExportCredentialsForSync,
};
