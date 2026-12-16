// Mostek procesu głównego Electron dla ImPULS Finanse | Akademia (SSRF-locked + safeStorage + TLS/Health Audit + Admin Session).
// Bez zewnętrznych zależności npm — wyłącznie wbudowane moduły Node.js.
const fs = require("fs");
const path = require("path");
const os = require("os");
const http = require("http");
const https = require("https");
const tls = require("tls");
const net = require("net");
const { execFile } = require("child_process");

const DEFAULT_IMPULS_URL = "https://impuls-akademia.51.170.224.195.sslip.io";
const ORACLE_HOST = "51.170.224.195";
const ORACLE_USER = "ubuntu";
const ORACLE_APP_DIR = "/opt/impuls-akademia";
const REPO_SLUG = "Talent620/impuls-akademia";
const REPO_BRANCH = "ai-studio-orchestration";

const PRODUCT_SLUGS = [
  "p01", "p02", "p03", "p04", "p05", "p06", "p07", "p08", "p09",
  "horeca-development",
  "horeca-development-pro",
  "sme-digital-transformation",
  "sme-digital-transformation-pro",
  "horeca-cyfryzacja-pakiet-laczony",
];

function impulsValidateTargetUrl(rawUrl) {
  const input = String(rawUrl || DEFAULT_IMPULS_URL).trim();
  let u;
  try {
    u = new URL(input);
  } catch {
    return { ok: false, error: "Nieprawidłowy format adresu URL ImPULS." };
  }
  if (u.username || u.password) {
    return { ok: false, error: "Adres URL nie może zawierać poświadczeń (userinfo)." };
  }
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const isLoopback = host === "127.0.0.1" || host === "localhost" || host === "::1";
  if (host === "169.254.169.254" || /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(?:1[6-9]|2\d|3[01])\./.test(host)) {
    return { ok: false, error: "Adres prywatny lub metadata jest zablokowany przez ochronę SSRF." };
  }
  const isDefaultProd = host === "impuls-akademia.51.170.224.195.sslip.io";
  const isImpulsDomain = host === "impuls-finanse.pl" || host.endsWith(".impuls-finanse.pl") || host === "impuls-akademia.pl" || host.endsWith(".impuls-akademia.pl");

  if (isLoopback) {
    if (u.protocol !== "http:" && u.protocol !== "https:") {
      return { ok: false, error: "Lokalny serwer ImPULS wymaga HTTP/HTTPS." };
    }
    const port = u.port ? Number(u.port) : 3000;
    if (port !== 3000 && port !== 3001 && port !== 3210) {
      return { ok: false, error: `Niedozwolony port lokalny (${port}). Dozwolone: 3000, 3001, 3210.` };
    }
  } else if (isDefaultProd || isImpulsDomain) {
    if (u.protocol !== "https:") {
      return { ok: false, error: "Środowisko produkcyjne ImPULS wymaga szyfrowania HTTPS." };
    }
  } else if (net.isIP(host)) {
    return { ok: false, error: `Bezpośredni adres IP (${host}) nie znajduje się na białej liście ImPULS.` };
  } else {
    return { ok: false, error: `Domena ${host} nie znajduje się na białej liście ImPULS (chronione przed SSRF).` };
  }

  return { ok: true, origin: `${u.protocol}//${u.host}`, host, port: u.port ? Number(u.port) : (u.protocol === "https:" ? 443 : 80), protocol: u.protocol };
}

function defaultHttpRequest(urlString, options = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlString);
    const mod = u.protocol === "https:" ? https : http;
    const t0 = Date.now();
    const req = mod.request(
      u,
      {
        method: options.method || "GET",
        timeout: options.timeoutMs || 8500,
        headers: {
          "User-Agent": "JARVIS-ImPULS-Bridge/1.0",
          Accept: "application/json, text/html, */*",
          ...(options.headers || {}),
        },
      },
      (res) => {
        const chunks = [];
        let bytes = 0;
        const limit = options.maxBytes || 512 * 1024;
        res.on("data", (c) => {
          bytes += c.length;
          if (bytes <= limit) chunks.push(c);
        });
        res.on("end", () => {
          resolve({
            ok: res.statusCode >= 200 && res.statusCode < 400,
            status: res.statusCode || 0,
            latencyMs: Date.now() - t0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new Error("Przekroczono limit czasu połączenia (timeout).")));
    req.on("error", reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

function defaultInspectTls(host, port = 443, timeoutMs = 6000) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const sock = tls.connect({ host, port, servername: host, rejectUnauthorized: true, timeout: timeoutMs }, () => {
      try {
        const cert = sock.getPeerCertificate(false);
        const validTo = cert && cert.valid_to ? new Date(cert.valid_to) : null;
        const daysRemaining = validTo && Number.isFinite(validTo.getTime())
          ? Math.floor((validTo.getTime() - Date.now()) / 86400000)
          : null;
        const issuer = cert && cert.issuer ? (cert.issuer.O || cert.issuer.CN || "") : "";
        const subject = cert && cert.subject ? (cert.subject.CN || "") : "";
        sock.end();
        done({
          ok: sock.authorized !== false,
          authorized: sock.authorized !== false,
          subject,
          issuer,
          validFrom: cert && cert.valid_from ? cert.valid_from : "",
          validTo: validTo ? validTo.toISOString() : "",
          daysRemaining,
        });
      } catch (err) {
        try { sock.destroy(); } catch { /* ignore */ }
        done({ ok: false, authorized: false, daysRemaining: null, error: err && err.message ? err.message : String(err) });
      }
    });
    sock.setTimeout(timeoutMs, () => {
      try { sock.destroy(); } catch { /* ignore */ }
      done({ ok: false, authorized: false, daysRemaining: null, error: "Timeout sprawdzania certyfikatu TLS." });
    });
    sock.on("error", (err) => {
      done({ ok: false, authorized: false, daysRemaining: null, error: err && err.message ? err.message : String(err) });
    });
  });
}

function createImpulsBridge(opts = {}) {
  const fsImpl = opts.fsImpl || fs;
  const requestFn = opts.request || defaultHttpRequest;
  const inspectTlsFn = opts.inspectTls || defaultInspectTls;
  const execFileFn = opts.execFile || ((cmd, args, execOpts, cb) => execFile(cmd, args, execOpts, cb));
  const homeDir = opts.homeDir || os.homedir();
  const storageDir = opts.storageDir || path.join(homeDir, ".config", "jarvis");
  const secretsFile = path.join(storageDir, "impuls-akademia-secrets.json");

  let sessionState = {
    origin: DEFAULT_IMPULS_URL,
    cookieHeader: "",
    authenticatedAs: "",
    authenticatedAt: 0,
  };

  function runCmd(cmd, args, extra = {}) {
    return new Promise((resolve) => {
      execFileFn(
        cmd,
        args,
        {
          timeout: extra.timeoutMs || 7000,
          maxBuffer: 256 * 1024,
          cwd: extra.cwd || homeDir,
          env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...(extra.env || {}) },
          windowsHide: true,
        },
        (err, stdout, stderr) => {
          resolve({
            ok: !err,
            code: err && typeof err.code === "number" ? err.code : err ? String(err.code || 1) : 0,
            stdout: String(stdout || ""),
            stderr: String(stderr || (err && err.message ? err.message : "")),
          });
        },
      );
    });
  }

  function hasProtectedStorage() {
    return typeof opts.encrypt === "function" && typeof opts.decrypt === "function";
  }

  function readSecretsRecord() {
    try {
      if (!fsImpl.existsSync(secretsFile)) return { baseUrl: DEFAULT_IMPULS_URL };
      const parsed = JSON.parse(fsImpl.readFileSync(secretsFile, "utf8"));
      if (parsed && parsed.v === 1 && parsed.encrypted) {
        if (!hasProtectedStorage()) {
          return { baseUrl: parsed.baseUrl || DEFAULT_IMPULS_URL, encryptedLocked: true };
        }
        const raw = opts.decrypt(Buffer.from(parsed.encrypted, "base64"));
        return JSON.parse(raw);
      }
      return { baseUrl: (parsed && parsed.baseUrl) || DEFAULT_IMPULS_URL };
    } catch {
      return { baseUrl: DEFAULT_IMPULS_URL };
    }
  }

  function saveCreds(payload = {}) {
    const baseCheck = impulsValidateTargetUrl(payload.baseUrl || DEFAULT_IMPULS_URL);
    if (!baseCheck.ok) {
      return { ok: false, status: "FAILED", error: baseCheck.error };
    }
    const hasSecretFields = Boolean(
      (payload.adminPassword && String(payload.adminPassword).trim()) ||
      (payload.githubPat && String(payload.githubPat).trim()),
    );
    if (hasSecretFields && !hasProtectedStorage()) {
      return { ok: false, status: "UNAVAILABLE", error: "Bezpieczny magazyn kluczy (safeStorage) jest niedostępny — nie zapisano haseł w postaci jawnej." };
    }

    const existing = readSecretsRecord();
    const next = {
      baseUrl: baseCheck.origin,
      adminEmail: payload.adminEmail !== undefined ? String(payload.adminEmail).trim() : (existing.adminEmail || ""),
      adminPassword: payload.adminPassword !== undefined
        ? (String(payload.adminPassword).trim() ? String(payload.adminPassword) : "")
        : (existing.adminPassword || ""),
      githubPat: payload.githubPat !== undefined
        ? (String(payload.githubPat).trim() ? String(payload.githubPat).trim() : "")
        : (existing.githubPat || ""),
      sshKeyPath: payload.sshKeyPath !== undefined ? String(payload.sshKeyPath).trim() : (existing.sshKeyPath || ""),
      localRepoPath: payload.localRepoPath !== undefined ? String(payload.localRepoPath).trim() : (existing.localRepoPath || ""),
      updatedAt: Date.now(),
    };

    try {
      fsImpl.mkdirSync(storageDir, { recursive: true });
      if (hasProtectedStorage()) {
        const enc = opts.encrypt(JSON.stringify(next));
        fsImpl.writeFileSync(
          secretsFile,
          JSON.stringify({ v: 1, baseUrl: next.baseUrl, encrypted: Buffer.from(enc).toString("base64") }),
          { encoding: "utf8", mode: 0o600 },
        );
      } else {
        fsImpl.writeFileSync(
          secretsFile,
          JSON.stringify({ v: 1, baseUrl: next.baseUrl, adminEmail: next.adminEmail, sshKeyPath: next.sshKeyPath, localRepoPath: next.localRepoPath }),
          { encoding: "utf8", mode: 0o600 },
        );
      }
    } catch (err) {
      return { ok: false, status: "FAILED", error: err && err.message ? err.message : "Nie udało się zapisać konfiguracji ImPULS." };
    }

    return { ok: true, status: "SUCCESS", ...getCredsStatus() };
  }

  function getCredsStatus() {
    const rec = readSecretsRecord();
    return {
      ok: true,
      configured: Boolean(rec.adminEmail && rec.adminPassword),
      safeStorageAvailable: hasProtectedStorage(),
      encryptedLocked: Boolean(rec.encryptedLocked),
      baseUrl: rec.baseUrl || DEFAULT_IMPULS_URL,
      adminEmail: rec.adminEmail || "",
      hasAdminPassword: Boolean(rec.adminPassword),
      hasGithubPat: Boolean(rec.githubPat),
      sshKeyPath: rec.sshKeyPath || "",
      localRepoPath: rec.localRepoPath || "",
      sessionAuthenticated: Boolean(sessionState.cookieHeader && Date.now() - sessionState.authenticatedAt < 6 * 3600_000),
      authenticatedAs: sessionState.authenticatedAs || "",
    };
  }

  async function liveAudit(params = {}) {
    const saved = readSecretsRecord();
    const targetUrl = params.baseUrl || saved.baseUrl || DEFAULT_IMPULS_URL;
    const valid = impulsValidateTargetUrl(targetUrl);
    if (!valid.ok) {
      return { ok: false, status: "FAILED", error: valid.error };
    }

    const origin = valid.origin;
    let health = { ok: false, status: 0, latencyMs: 0, data: null, error: "" };
    try {
      const hr = await requestFn(`${origin}/api/health`, { timeoutMs: 8000 });
      let parsed = null;
      try { parsed = JSON.parse(hr.body); } catch { /* ignore */ }
      health = { ok: hr.ok && (!parsed || parsed.status === "ok"), status: hr.status, latencyMs: hr.latencyMs, data: parsed, error: hr.ok ? "" : `HTTP ${hr.status}` };
    } catch (err) {
      health = { ok: false, status: 0, latencyMs: 0, data: null, error: err && err.message ? err.message : String(err) };
    }

    const tlsInfo = valid.protocol === "https:"
      ? await inspectTlsFn(valid.host, valid.port, 6000)
      : { ok: true, authorized: false, daysRemaining: null, note: "Lokalny serwer HTTP" };

    const corePaths = [
      "/",
      "/zamowienie",
      "/baza-wiedzy",
      "/admin/login",
      "/api/samples/impuls-ip00-test-plynnosci-i-deminimis-2027.xlsx",
      "/api/samples/impuls-pakiet-startowy-msp-2027.pdf",
    ];
    const checkAllProducts = params.checkAllProducts !== false;
    const allPaths = checkAllProducts
      ? [...corePaths, ...PRODUCT_SLUGS.map((s) => `/materialy/${s}`)]
      : corePaths;

    const checks = [];
    for (let i = 0; i < allPaths.length; i += 5) {
      const batch = allPaths.slice(i, i + 5);
      const resBatch = await Promise.all(
        batch.map(async (p) => {
          try {
            const r = await requestFn(`${origin}${p}`, { method: "HEAD", timeoutMs: 7000 });
            if (r.status === 405) {
              const g = await requestFn(`${origin}${p}`, { method: "GET", timeoutMs: 7000, maxBytes: 16384 });
              return { path: p, ok: g.ok, status: g.status, latencyMs: g.latencyMs };
            }
            return { path: p, ok: r.ok, status: r.status, latencyMs: r.latencyMs };
          } catch (err) {
            return { path: p, ok: false, status: 0, latencyMs: 0, error: err && err.message ? err.message : String(err) };
          }
        }),
      );
      checks.push(...resBatch);
    }

    const failedPaths = checks.filter((c) => !c.ok);
    const okCount = checks.length - failedPaths.length;

    return {
      ok: health.ok && failedPaths.length === 0,
      status: health.ok && failedPaths.length === 0 ? "SUCCESS" : health.ok ? "DEGRADED" : "FAILED",
      checkedAt: Date.now(),
      origin,
      health: {
        httpStatus: health.status,
        latencyMs: health.latencyMs,
        status: health.data ? health.data.status : (health.ok ? "ok" : "error"),
        db: health.data ? health.data.db : "unknown",
        dbLatencyMs: health.data && typeof health.data.dbLatencyMs === "number" ? health.data.dbLatencyMs : null,
        storage: health.data ? health.data.storage : "unknown",
        stripeOnlineReady: Boolean(health.data && health.data.stripeOnlineReady),
        error: health.error,
      },
      tls: tlsInfo,
      routesTotal: checks.length,
      routesOk: okCount,
      failedRoutes: failedPaths,
      checks,
    };
  }

  function extractCookies(headers) {
    const raw = headers && headers["set-cookie"];
    if (!raw) return "";
    const list = Array.isArray(raw) ? raw : [String(raw)];
    return list
      .map((line) => String(line).split(";")[0].trim())
      .filter(Boolean)
      .join("; ");
  }

  async function ensureAdminSession(origin, creds) {
    if (sessionState.cookieHeader && sessionState.origin === origin && Date.now() - sessionState.authenticatedAt < 6 * 3600_000) {
      return { ok: true, cookie: sessionState.cookieHeader };
    }
    const email = creds.adminEmail || "";
    const password = creds.adminPassword || "";
    if (!email || !password) {
      return { ok: false, status: "PERMISSION_REQUIRED", error: "Brak zapisanego e-maila lub hasła administratora do /api/admin/auth/login." };
    }
    const loginRes = await requestFn(`${origin}/api/admin/auth/login`, {
      method: "POST",
      timeoutMs: 9000,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const cookie = extractCookies(loginRes.headers);
    if (!loginRes.ok || !cookie) {
      let msg = `Błąd logowania HTTP ${loginRes.status}`;
      try {
        const j = JSON.parse(loginRes.body);
        if (j && j.error) msg = j.error;
      } catch { /* ignore */ }
      return { ok: false, status: "PERMISSION_REQUIRED", error: msg };
    }
    sessionState = { origin, cookieHeader: cookie, authenticatedAs: email, authenticatedAt: Date.now() };
    return { ok: true, cookie };
  }

  async function adminRequest(params = {}) {
    const saved = readSecretsRecord();
    const valid = impulsValidateTargetUrl(params.baseUrl || saved.baseUrl || DEFAULT_IMPULS_URL);
    if (!valid.ok) return { ok: false, status: "FAILED", error: valid.error };

    const relPath = String(params.path || "").trim();
    if (!relPath.startsWith("/api/") || relPath.includes("..") || relPath.includes("://")) {
      return { ok: false, status: "FAILED", error: "Ścieżka żądania admina musi zaczynać się od /api/." };
    }

    const isPublicEndpoint = relPath.startsWith("/api/briefs") || relPath.startsWith("/api/orders/lookup") || relPath === "/api/health";
    let cookie = "";
    if (!isPublicEndpoint || params.requireAuth) {
      const auth = await ensureAdminSession(valid.origin, {
        adminEmail: params.email || saved.adminEmail,
        adminPassword: params.password || saved.adminPassword,
      });
      if (!auth.ok) return auth;
      cookie = auth.cookie;
    }

    const method = String(params.method || "GET").toUpperCase();
    if (!["GET", "POST", "PATCH", "PUT"].includes(method)) {
      return { ok: false, status: "FAILED", error: `Niedozwolona metoda HTTP: ${method}` };
    }
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    let bodyStr;
    if (params.body !== undefined && method !== "GET") {
      headers["Content-Type"] = "application/json";
      bodyStr = typeof params.body === "string" ? params.body : JSON.stringify(params.body);
    }

    try {
      const r = await requestFn(`${valid.origin}${relPath}`, { method, headers, body: bodyStr, timeoutMs: 10000 });
      let data = null;
      try { data = JSON.parse(r.body); } catch { /* plain text/html */ }
      if (r.status === 401) {
        sessionState.cookieHeader = "";
      }
      return { ok: r.ok, status: r.ok ? "SUCCESS" : "FAILED", httpStatus: r.status, latencyMs: r.latencyMs, data, raw: data ? undefined : r.body.slice(0, 2000) };
    } catch (err) {
      return { ok: false, status: "FAILED", error: err && err.message ? err.message : String(err) };
    }
  }

  function findLocalRepo(saved) {
    const candidates = [
      saved.localRepoPath,
      path.join(homeDir, "MojeDane", "Projekty", "impuls-akademia"),
      path.join(homeDir, "impuls-akademia"),
      path.join(homeDir, "Talent620", "impuls-akademia"),
    ].filter(Boolean);
    for (const c of candidates) {
      try {
        if (fsImpl.existsSync(path.join(c, ".git"))) return c;
      } catch { /* ignore */ }
    }
    return "";
  }

  function findSshKey(saved) {
    if (saved.sshKeyPath) {
      try {
        if (fsImpl.existsSync(saved.sshKeyPath)) return saved.sshKeyPath;
      } catch { /* ignore */ }
    }
    const sshDir = path.join(homeDir, ".ssh");
    for (const name of ["id_ed25519", "id_rsa", "id_ecdsa", "oracle_impuls", "impuls_oracle"]) {
      const p = path.join(sshDir, name);
      try {
        if (fsImpl.existsSync(p)) return p;
      } catch { /* ignore */ }
    }
    return "";
  }

  async function opsStatus() {
    const saved = readSecretsRecord();
    const repoPath = findLocalRepo(saved);
    const sshKey = findSshKey(saved);
    let gitBranch = "";
    let gitCommit = "";
    if (repoPath) {
      const [br, cm] = await Promise.all([
        runCmd("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: repoPath }),
        runCmd("git", ["log", "-1", "--format=%h %s"], { cwd: repoPath }),
      ]);
      if (br.ok) gitBranch = br.stdout.trim();
      if (cm.ok) gitCommit = cm.stdout.trim();
    }
    return {
      ok: true,
      repoSlug: REPO_SLUG,
      targetBranch: REPO_BRANCH,
      localRepoFound: Boolean(repoPath),
      localRepoPath: repoPath,
      gitBranch,
      gitCommit,
      hasGithubPat: Boolean(saved.githubPat),
      oracleHost: `${ORACLE_USER}@${ORACLE_HOST}`,
      oracleAppDir: ORACLE_APP_DIR,
      sshKeyFound: Boolean(sshKey),
      sshKeyPath: sshKey,
      creds: getCredsStatus(),
    };
  }

  async function opsRun(params = {}) {
    const action = String(params.action || "status").toLowerCase().trim();
    if (action === "status") return opsStatus();

    const saved = readSecretsRecord();
    const repoPath = findLocalRepo(saved);
    const sshKey = findSshKey(saved);

    if (action === "git_pull_ai_studio") {
      const gitAuthEnv = saved.githubPat
        ? {
            GIT_CONFIG_COUNT: "1",
            GIT_CONFIG_KEY_0: "http.https://github.com/.extraheader",
            GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${saved.githubPat}`, "utf8").toString("base64")}`,
          }
        : {};
      if (!repoPath && !saved.githubPat) {
        return {
          ok: false,
          status: "CREDENTIALS_NEEDED",
          error: "Prywatne repozytorium Talent620/impuls-akademia wymaga lokalnego klonu lub GitHub PAT zapisanego w zakładce Konfiguracja Serwera.",
          manualCommand: `git clone -b ${REPO_BRANCH} https://github.com/${REPO_SLUG}.git ~/MojeDane/Projekty/impuls-akademia`,
        };
      }
      if (!repoPath && saved.githubPat) {
        const dest = path.join(homeDir, "MojeDane", "Projekty", "impuls-akademia");
        try { fsImpl.mkdirSync(path.dirname(dest), { recursive: true }); } catch { /* ignore */ }
        // Autoryzacja trafia wyłącznie przez nagłówek w zmiennych env procesu (nigdy do URL ani .git/config).
        const r = await runCmd(
          "git",
          ["-c", "credential.helper=", "clone", "-b", REPO_BRANCH, `https://github.com/${REPO_SLUG}.git`, dest],
          { timeoutMs: 25000, env: gitAuthEnv },
        );
        return r.ok
          ? { ok: true, status: "SUCCESS", detail: `Sklonowano gałąź ${REPO_BRANCH} do ${dest}.` }
          : { ok: false, status: "FAILED", error: String(r.stderr || "Błąd klonowania repozytorium.").replace(saved.githubPat, "[REDACTED]") };
      }
      const sw = await runCmd("git", ["checkout", REPO_BRANCH], { cwd: repoPath, env: gitAuthEnv });
      const pull = await runCmd("git", ["pull", "--ff-only", "origin", REPO_BRANCH], { cwd: repoPath, timeoutMs: 20000, env: gitAuthEnv });
      const log = await runCmd("git", ["log", "-1", "--format=%h %s"], { cwd: repoPath });
      return {
        ok: sw.ok && pull.ok,
        status: sw.ok && pull.ok ? "SUCCESS" : "FAILED",
        branch: REPO_BRANCH,
        head: log.ok ? log.stdout.trim() : "",
        stdout: pull.stdout.trim(),
        error: pull.ok ? "" : pull.stderr.trim(),
      };
    }

    if (action === "ssh_health" || action === "ssh_sqlite_wal_backup") {
      if (!sshKey) {
        return {
          ok: false,
          status: "CREDENTIALS_NEEDED",
          error: `Brak klucza SSH w ~/.ssh/ do serwera Oracle Cloud (${ORACLE_USER}@${ORACLE_HOST}).`,
          manualCommand: action === "ssh_sqlite_wal_backup"
            ? `ssh ${ORACLE_USER}@${ORACLE_HOST} "cd ${ORACLE_APP_DIR} && mkdir -p backups && sqlite3 prisma/dev.db \\".backup backups/impuls-\\$(date +%F-%H%M).db\\" && ls -lh backups | tail -n 5"`
            : `ssh ${ORACLE_USER}@${ORACLE_HOST} "cd ${ORACLE_APP_DIR} && docker ps --format 'table {{.Names}}\\t{{.Status}}' && ls -lh prisma/*.db*"`,
        };
      }
      const remoteCmd = action === "ssh_sqlite_wal_backup"
        ? `cd ${ORACLE_APP_DIR} && mkdir -p backups && F=backups/impuls-$(date +%F-%H%M%S).db && sqlite3 prisma/dev.db ".backup $F" && ls -lh "$F"`
        : `cd ${ORACLE_APP_DIR} && uptime && (docker ps --format '{{.Names}}: {{.Status}}' 2>/dev/null || pm2 ls 2>/dev/null || true) && curl -sS http://127.0.0.1:3000/api/health`;
      const res = await runCmd(
        "ssh",
        ["-i", sshKey, "-o", "BatchMode=yes", "-o", "ConnectTimeout=6", "-o", "StrictHostKeyChecking=accept-new", `${ORACLE_USER}@${ORACLE_HOST}`, remoteCmd],
        { timeoutMs: 15000 },
      );
      return {
        ok: res.ok,
        status: res.ok ? "SUCCESS" : "FAILED",
        stdout: res.stdout.trim(),
        error: res.ok ? "" : res.stderr.trim(),
      };
    }

    return { ok: false, status: "FAILED", error: `Nieznana akcja operacyjna: ${action}` };
  }

  return {
    saveCreds,
    getCredsStatus,
    liveAudit,
    adminRequest,
    opsStatus,
    opsRun,
  };
}

module.exports = {
  DEFAULT_IMPULS_URL,
  PRODUCT_SLUGS,
  impulsValidateTargetUrl,
  createImpulsBridge,
};
