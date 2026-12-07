/**
 * Natywny mostek Desktop/Live dla Kaggle CLI (`kaggle`) oparty wyłącznie o `execFile` (zero powłoki shell).
 *
 * - Obsługuje zarówno token `KGAT_...` (`KAGGLE_API_TOKEN` / `~/.kaggle/access_token`),
 *   jak i klasyczne `~/.kaggle/kaggle.json` oraz `~/.config/kaggle/kaggle.json`.
 * - Redaguje wszelkie sekrety (`KGAT_...`, `"key":"..."`, `KAGGLE_KEY=...`) przed zwrotem lub zapisem logów.
 * - Przy `enableGpu: true` zawsze wymusza `"machine_shape": "NvidiaTeslaT4"`, żeby Kaggle nie użył wycofanego P100.
 */
const { execFile } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function redactSecrets(text) {
  let out = String(text || "");
  out = out.replace(/KGAT_[A-Za-z0-9_-]{6,}/g, "[REDACTED:KAGGLE_TOKEN]");
  out = out.replace(/(["']key["']\s*:\s*["'])[^"']+(["'])/gi, "$1[REDACTED:KAGGLE_KEY]$2");
  out = out.replace(/\b(KAGGLE_API_TOKEN|KAGGLE_KEY|Authorization)\s*[=:]\s*([^\s,;]+)/gi, "$1=[REDACTED]");
  out = out.replace(/\bBearer\s+[A-Za-z0-9._\-+/=]{8,}/gi, "Bearer [REDACTED]");
  return out;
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
      execFile(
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
              stdout: out,
              stderr: errOut,
              error: redactSecrets(err.message || errOut || "execFile error"),
            });
            return;
          }
          resolve({ ok: true, code: 0, stdout: out, stderr: errOut, error: "" });
        },
      );
    } catch (e) {
      resolve({
        ok: false,
        code: 1,
        stdout: "",
        stderr: "",
        error: redactSecrets(e && e.message ? e.message : String(e)),
      });
    }
  });
}

async function findKaggleCliCommand(opts = {}) {
  const home = os.homedir();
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

function detectKaggleAuth(envOverride = process.env) {
  const home = os.homedir();
  const tokenEnv = String(envOverride?.KAGGLE_API_TOKEN || "").trim();
  const userEnv = String(envOverride?.KAGGLE_USERNAME || "").trim();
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
    try {
      const mode = fs.statSync(jp).mode & 0o777;
      if ((mode & 0o077) !== 0) permissionWarning = `Plik ${jp} ma zbyt szerokie uprawnienia (${mode.toString(8)}); ustaw chmod 600.`;
      const parsed = JSON.parse(fs.readFileSync(jp, "utf8"));
      if (parsed && typeof parsed.username === "string") {
        username = parsed.username.trim();
      }
    } catch {
      /* ignore malformed json details without exposing file contents */
    }
    return {
      present: true,
      authMethod: "kaggle_json",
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

/** Sprawdza instalację Kaggle CLI oraz ważność konfiguracji/tokenu konta. */
async function kaggleStatus(opts = {}) {
  const auth = detectKaggleAuth(opts.env || process.env);
  const found = await findKaggleCliCommand(opts);
  if (!found) {
    return {
      ok: false,
      installed: false,
      authenticated: false,
      authMethod: auth.authMethod,
      username: auth.username,
      tokenPath: auth.tokenPath,
      permissionWarning: auth.permissionWarning,
      error: "Brak zainstalowanego Kaggle CLI (`pip install --user kaggle`).",
    };
  }

  if (!auth.present) {
    return {
      ok: true,
      installed: true,
      authenticated: false,
      authMethod: "none",
      username: "",
      version: found.version,
      tokenPath: "",
      permissionWarning: "",
      error: "Kaggle CLI zainstalowane, ale brak tokenu (`~/.kaggle/access_token`, `~/.kaggle/kaggle.json` lub `KAGGLE_API_TOKEN`).",
    };
  }

  const probe = await runExecFile(
    found.cmd,
    [...found.prefixArgs, "kernels", "list", "--mine", "--page-size", "1"],
    { timeoutMs: 20_000, env: opts.env },
  );
  const combined = `${probe.stdout}\n${probe.stderr}`.trim();
  const authFailed = !probe.ok && parseAuthExpired(combined || probe.error);
  return {
    ok: probe.ok,
    installed: true,
    authenticated: probe.ok && !authFailed,
    authMethod: auth.authMethod,
    username: auth.username,
    version: found.version,
    tokenPath: auth.tokenPath,
    permissionWarning: auth.permissionWarning,
    error: probe.ok ? "" : (combined || probe.error || "Nie udało się zweryfikować konta Kaggle.").slice(0, 300),
  };
}

/** Wysyła wsadowe zadanie (`kernel push -p`) do Kaggle T4×2 (30 h/tydzień). */
async function kagglePushJob(jobSpec = {}, opts = {}) {
  const found = await findKaggleCliCommand(opts);
  if (!found) {
    return { ok: false, installed: false, error: "Brak zainstalowanego Kaggle CLI." };
  }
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
  const metadata = {
    id: kernelSlug,
    title,
    code_file: "script.py",
    language: "python",
    kernel_type: "script",
    is_private: jobSpec.isPrivate !== false,
    enable_gpu: enableGpu,
    ...(enableGpu ? { machine_shape: String(jobSpec.machineShape || "NvidiaTeslaT4") } : {}),
    enable_internet: jobSpec.enableInternet !== false,
    dataset_sources: Array.isArray(jobSpec.datasetSources) ? jobSpec.datasetSources.map(String) : [],
    competition_sources: [],
    kernel_sources: Array.isArray(jobSpec.kernelSources) ? jobSpec.kernelSources.map(String) : [],
    model_sources: Array.isArray(jobSpec.modelSources) ? jobSpec.modelSources.map(String) : [],
  };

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
    if (!res.ok) {
      return {
        ok: false,
        installed: true,
        kernelSlug,
        metadata,
        rawOutput: combined.slice(0, 500),
        error: (combined || res.error || "Błąd kaggle kernels push.").slice(0, 320),
      };
    }
    return {
      ok: true,
      installed: true,
      kernelSlug,
      url: urlMatch ? urlMatch[0] : `https://www.kaggle.com/code/${kernelSlug}`,
      metadata,
      rawOutput: combined.slice(0, 500),
      error: "",
    };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* ignore cleanup */
    }
  }
}

/** Odczytuje status wykonania kernela Kaggle (`queued` / `running` / `complete` / `error`). */
async function kaggleGetJobStatus(kernelSlugInput, opts = {}) {
  const kernelSlug = sanitizeKernelSlug(kernelSlugInput);
  if (!kernelSlug) {
    return { ok: false, status: "unknown", error: "Nieprawidłowy slug kernela Kaggle (`username/slug`)." };
  }
  const found = await findKaggleCliCommand(opts);
  if (!found) {
    return { ok: false, installed: false, status: "unknown", error: "Brak zainstalowanego Kaggle CLI." };
  }
  const res = await runExecFile(
    found.cmd,
    [...found.prefixArgs, "kernels", "status", kernelSlug],
    { timeoutMs: 25_000, env: opts.env },
  );
  const combined = `${res.stdout}\n${res.stderr}`.trim();
  const status = parseKaggleKernelStatus(combined);
  return {
    ok: res.ok,
    installed: true,
    kernelSlug,
    status,
    rawOutput: combined.slice(0, 400),
    error: res.ok ? "" : (combined || res.error || "Błąd odczytu statusu kernela Kaggle.").slice(0, 300),
  };
}

/** Pobiera artefakty wynikowe zakończonego kernela Kaggle do zweryfikowanego katalogu lokalnego. */
async function kaggleDownloadOutput(kernelSlugInput, destDirInput, opts = {}) {
  const kernelSlug = sanitizeKernelSlug(kernelSlugInput);
  if (!kernelSlug) {
    return { ok: false, files: [], error: "Nieprawidłowy slug kernela Kaggle (`username/slug`)." };
  }
  const found = await findKaggleCliCommand(opts);
  if (!found) {
    return { ok: false, installed: false, files: [], error: "Brak zainstalowanego Kaggle CLI." };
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
  const res = await runExecFile(
    found.cmd,
    [...found.prefixArgs, "kernels", "output", kernelSlug, "-p", resolvedDest],
    { timeoutMs: 60_000, env: opts.env },
  );
  const combined = `${res.stdout}\n${res.stderr}`.trim();
  let files = [];
  try {
    files = fs.readdirSync(resolvedDest).map((name) => path.join(resolvedDest, name));
  } catch {
    files = [];
  }
  return {
    ok: res.ok,
    installed: true,
    kernelSlug,
    destDir: resolvedDest,
    files,
    rawOutput: combined.slice(0, 400),
    error: res.ok ? "" : (combined || res.error || "Nie udało się pobrać wyników kernela Kaggle.").slice(0, 300),
  };
}

module.exports = {
  redactSecrets,
  findKaggleCliCommand,
  detectKaggleAuth,
  sanitizeKernelSlug,
  parseKaggleKernelStatus,
  kaggleStatus,
  kagglePushJob,
  kaggleGetJobStatus,
  kaggleDownloadOutput,
};
