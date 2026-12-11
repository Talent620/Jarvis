// Bezpieczny, natywny downloader aktualizacji JARVIS dla Electron (Linux / Windows).
// Twarda allowlista hostów GitHub Releases, weryfikacja SHA256 w locie, atomowy zapis (.part → rename)
// oraz automatyczne `chmod 0o755` dla plików `.AppImage` na Ubuntu/Linuksie. Zero zewnętrznych zależności.
const nodeCrypto = require("node:crypto");
const fs = require("node:fs");
const https = require("node:https");
const path = require("node:path");

const ALLOWED_REPO_PREFIX = "/Talent620/Jarvis/releases/download/";
const ALLOWED_CDN_HOSTS = new Set([
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
  "github-releases.githubusercontent.com",
]);

function isAllowedInitialUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ""));
    return (
      u.protocol === "https:"
      && u.hostname === "github.com"
      && !u.username
      && !u.password
      && u.pathname.startsWith(ALLOWED_REPO_PREFIX)
    );
  } catch {
    return false;
  }
}

function isAllowedRedirectUrl(rawUrl) {
  if (isAllowedInitialUrl(rawUrl)) return true;
  try {
    const u = new URL(String(rawUrl || ""));
    if (u.protocol !== "https:" || u.username || u.password) return false;
    return ALLOWED_CDN_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
}

function safeFilenameFromUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ""));
    const base = path.basename(decodeURIComponent(u.pathname || ""));
    if (!base || base === "." || base === ".." || /[\\/\0<>:"|?*]/.test(base)) return "";
    if (!/\.(?:AppImage|deb|exe|apk|zip)$/i.test(base)) return "";
    return base;
  } catch {
    return "";
  }
}

function isPathInsideDir(dir, targetPath) {
  const base = path.resolve(String(dir || ""));
  const resolved = path.resolve(String(targetPath || ""));
  const rel = path.relative(base, resolved);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return false;
  if (fs.existsSync(base) && fs.existsSync(resolved)) {
    try {
      const realBase = fs.realpathSync(base);
      const realTarget = fs.realpathSync(resolved);
      const realRel = path.relative(realBase, realTarget);
      if (!realRel || realRel.startsWith("..") || path.isAbsolute(realRel)) return false;
    } catch {
      return false;
    }
  }
  return true;
}

function downloadReleaseAsset({
  url,
  expectedSha256 = "",
  destDir,
  onProgress,
  maxRedirects = 5,
  timeoutMs = 120_000,
  platform = process.platform,
  requestFn = https.get,
}) {
  if (!isAllowedInitialUrl(url)) {
    return Promise.resolve({
      ok: false,
      error: "Odmowa bezpieczeństwa: dozwolone jest wyłącznie pobieranie z oficjalnych wydań GitHub (Talent620/Jarvis).",
    });
  }
  const filename = safeFilenameFromUrl(url);
  if (!filename) {
    return Promise.resolve({ ok: false, error: "Nieprawidłowa nazwa pliku instalatora w adresie wydania." });
  }
  if (!destDir) {
    return Promise.resolve({ ok: false, error: "Brak katalogu docelowego do zapisu aktualizacji." });
  }

  const finalPath = path.join(path.resolve(destDir), filename);
  const partPath = `${finalPath}.part-${process.pid}-${Date.now()}`;
  const cleanExpected = String(expectedSha256 || "").trim().toLowerCase();
  if (cleanExpected && !/^[0-9a-f]{64}$/.test(cleanExpected)) {
    return Promise.resolve({
      ok: false,
      error: "Nieprawidłowy format oczekiwanej sumy kontrolnej SHA256 w manifeście wydania.",
    });
  }

  return new Promise((resolve) => {
    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const cleanupPart = () => {
      try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch { /* ignore */ }
    };

    const fetchUrl = (currentUrl, redirectsLeft) => {
      let req;
      try {
        req = requestFn(
          currentUrl,
          { headers: { "User-Agent": "JARVIS-Desktop-Updater/6.0", Accept: "application/octet-stream" }, timeout: timeoutMs },
          (res) => {
            const status = res.statusCode || 0;
            if (status >= 300 && status < 400 && res.headers.location) {
              res.resume();
              if (redirectsLeft <= 0) {
                cleanupPart();
                done({ ok: false, error: "Zbyt wiele przekierowań podczas pobierania z GitHub." });
                return;
              }
              const nextUrl = new URL(res.headers.location, currentUrl).toString();
              if (!isAllowedRedirectUrl(nextUrl)) {
                cleanupPart();
                done({ ok: false, error: "Zablokowano przekierowanie poza zaufany serwer GitHub." });
                return;
              }
              fetchUrl(nextUrl, redirectsLeft - 1);
              return;
            }

            if (status !== 200) {
              res.resume();
              cleanupPart();
              done({ ok: false, error: `Serwer GitHub zwrócił kod HTTP ${status}.` });
              return;
            }

            try {
              fs.mkdirSync(path.dirname(finalPath), { recursive: true });
            } catch (e) {
              res.resume();
              done({ ok: false, error: `Nie można utworzyć katalogu pobrania: ${e.message}` });
              return;
            }

            const totalBytes = Number(res.headers["content-length"] || 0) || 0;
            const hash = nodeCrypto.createHash("sha256");
            const out = fs.createWriteStream(partPath, { mode: 0o644 });
            let receivedBytes = 0;
            let resAborted = false;
            let lastEmit = 0;
            const startedAt = Date.now();

            const handleIncompleteClose = () => {
              if (settled || res.complete) return;
              resAborted = true;
              out.destroy();
              cleanupPart();
              done({
                ok: false,
                error: "Pobieranie instalatora zostało przerwane przed odebraniem pełnego pliku.",
              });
            };

            res.on("aborted", handleIncompleteClose);
            res.on("close", handleIncompleteClose);

            res.on("data", (chunk) => {
              receivedBytes += chunk.length;
              hash.update(chunk);
              const now = Date.now();
              if (onProgress && (now - lastEmit >= 120 || (totalBytes > 0 && receivedBytes >= totalBytes))) {
                lastEmit = now;
                const elapsedSec = Math.max(0.05, (now - startedAt) / 1000);
                onProgress({
                  filename,
                  receivedBytes,
                  totalBytes,
                  pct: totalBytes > 0 ? Math.min(100, Math.round((receivedBytes / totalBytes) * 100)) : 0,
                  speedBps: Math.round(receivedBytes / elapsedSec),
                });
              }
            });

            res.on("error", (err) => {
              out.destroy();
              cleanupPart();
              done({ ok: false, error: `Przerwane pobieranie: ${err.message}` });
            });

            out.on("error", (err) => {
              res.destroy();
              cleanupPart();
              done({ ok: false, error: `Błąd zapisu pliku: ${err.message}` });
            });

            out.on("finish", () => {
              if (resAborted || receivedBytes <= 0 || (totalBytes > 0 && receivedBytes < totalBytes)) {
                cleanupPart();
                done({
                  ok: false,
                  error: "Pobieranie instalatora zostało przerwane przed odebraniem pełnego pliku.",
                });
                return;
              }
              const sha256 = hash.digest("hex");
              if (cleanExpected && sha256 !== cleanExpected) {
                cleanupPart();
                done({
                  ok: false,
                  error: "Suma kontrolna SHA256 pobranego pliku nie zgadza się z manifestem wydania — plik odrzucony.",
                });
                return;
              }
              try {
                fs.renameSync(partPath, finalPath);
                let executableSet = false;
                if (platform === "linux" && /\.AppImage$/i.test(filename)) {
                  fs.chmodSync(finalPath, 0o755);
                  executableSet = true;
                }
                if (onProgress) {
                  onProgress({
                    filename,
                    receivedBytes,
                    totalBytes: totalBytes || receivedBytes,
                    pct: 100,
                    speedBps: 0,
                  });
                }
                done({
                  ok: true,
                  filePath: finalPath,
                  filename,
                  bytes: receivedBytes,
                  sha256,
                  verifiedSha256: Boolean(cleanExpected),
                  executableSet,
                });
              } catch (err) {
                cleanupPart();
                done({ ok: false, error: `Nie udało się zapisać pobranego pliku: ${err.message}` });
              }
            });

            res.pipe(out);
          },
        );
      } catch (err) {
        cleanupPart();
        done({ ok: false, error: `Błąd połączenia z GitHub: ${err.message}` });
        return;
      }

      req.on("timeout", () => {
        req.destroy();
        cleanupPart();
        done({ ok: false, error: "Przekroczono limit czasu pobierania z GitHub." });
      });
      req.on("error", (err) => {
        cleanupPart();
        done({ ok: false, error: `Błąd sieci podczas pobierania: ${err.message}` });
      });
    };

    fetchUrl(url, maxRedirects);
  });
}

function isAllowedManifestOrApiUrl(rawUrl) {
  if (isAllowedInitialUrl(rawUrl)) return true;
  try {
    const u = new URL(String(rawUrl || ""));
    return (
      u.protocol === "https:"
      && u.hostname === "api.github.com"
      && !u.username
      && !u.password
      && u.pathname.startsWith("/repos/Talent620/Jarvis/releases/")
    );
  } catch {
    return false;
  }
}

function fetchAllowedReleaseJson(url, { maxRedirects = 5, timeoutMs = 15_000, requestFn = https.get } = {}) {
  if (!isAllowedManifestOrApiUrl(url)) {
    return Promise.resolve({ ok: false, status: 0, error: "Odmowa bezpieczeństwa: niedozwolony adres manifestu GitHub." });
  }
  return new Promise((resolve) => {
    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    const fetchUrl = (currentUrl, redirectsLeft) => {
      let req;
      try {
        req = requestFn(
          currentUrl,
          { headers: { "User-Agent": "JARVIS-Desktop-Updater/6.0", Accept: "application/json" }, timeout: timeoutMs },
          (res) => {
            const status = res.statusCode || 0;
            if (status >= 300 && status < 400 && res.headers.location) {
              res.resume();
              if (redirectsLeft <= 0) {
                done({ ok: false, status, error: "Zbyt wiele przekierowań manifestu GitHub." });
                return;
              }
              const nextUrl = new URL(res.headers.location, currentUrl).toString();
              if (!isAllowedRedirectUrl(nextUrl)) {
                done({ ok: false, status, error: "Zablokowano przekierowanie manifestu poza zaufany serwer GitHub." });
                return;
              }
              fetchUrl(nextUrl, redirectsLeft - 1);
              return;
            }
            if (status !== 200) {
              res.resume();
              done({ ok: false, status, error: `Serwer GitHub zwrócił kod HTTP ${status}.` });
              return;
            }
            let raw = "";
            let total = 0;
            res.setEncoding("utf8");
            res.on("data", (chunk) => {
              total += chunk.length;
              if (total > 1024 * 1024) {
                res.destroy();
                done({ ok: false, status, error: "Manifest wydania przekroczył limit 1 MB." });
                return;
              }
              raw += chunk;
            });
            res.on("error", (err) => done({ ok: false, status, error: err && err.message ? err.message : String(err) }));
            res.on("end", () => {
              try {
                const data = JSON.parse(raw);
                done({ ok: true, status: 200, data });
              } catch {
                done({ ok: false, status: 200, error: "Nieprawidłowy format JSON manifestu wydania." });
              }
            });
          },
        );
      } catch (err) {
        done({ ok: false, status: 0, error: err && err.message ? err.message : String(err) });
        return;
      }
      req.on("timeout", () => {
        req.destroy();
        done({ ok: false, status: 0, error: "Przekroczono limit czasu odczytu manifestu z GitHub." });
      });
      req.on("error", (err) => {
        done({ ok: false, status: 0, error: err && err.message ? err.message : String(err) });
      });
    };
    fetchUrl(url, maxRedirects);
  });
}

async function resolveManifestSha256ForAsset(assetUrl, opts = {}) {
  if (!isAllowedInitialUrl(assetUrl)) return "";
  try {
    const u = new URL(String(assetUrl));
    const m = u.pathname.match(/^\/Talent620\/Jarvis\/releases\/download\/([^/]+)\/([^/]+)$/i);
    if (!m) return "";
    const tag = m[1];
    const filename = safeFilenameFromUrl(assetUrl);
    if (!filename) return "";
    const lower = filename.toLowerCase();
    let manifestName = "";
    let field = "";
    if (lower === "jarvis.appimage") {
      manifestName = "linux.json";
      field = "sha256";
    } else if (lower === "jarvis.deb") {
      manifestName = "linux.json";
      field = "debSha256";
    } else if (lower === "jarvis.exe") {
      manifestName = "windows.json";
      field = "sha256";
    } else if (lower === "jarvis-apex-v4.apk") {
      manifestName = "bundle.json";
      field = "apkSha256";
    } else if (lower === "web-bundle.zip") {
      manifestName = "bundle.json";
      field = "bundleSha256";
    } else {
      return "";
    }
    const manifestUrl = `https://github.com/Talent620/Jarvis/releases/download/${tag}/${manifestName}`;
    const res = await fetchAllowedReleaseJson(manifestUrl, opts);
    if (res.ok && res.data && typeof res.data === "object") {
      const val = String(res.data[field] || "").trim().toLowerCase();
      if (/^[0-9a-f]{64}$/.test(val)) return val;
    }
    const apiUrl = `https://api.github.com/repos/Talent620/Jarvis/releases/tags/${tag}`;
    const apiRes = await fetchAllowedReleaseJson(apiUrl, opts);
    if (apiRes.ok && apiRes.data && Array.isArray(apiRes.data.assets)) {
      const matched = apiRes.data.assets.find((a) => String(a && a.name ? a.name : "").toLowerCase() === lower);
      const digestMatch = String((matched && matched.digest) || "").trim().match(/^sha256:([0-9a-f]{64})$/i);
      if (digestMatch) return digestMatch[1].toLowerCase();
    }
    return "";
  } catch {
    return "";
  }
}

function verifyFileSha256(filePath, expectedSha256) {
  const cleanExpected = String(expectedSha256 || "").trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(cleanExpected)) return false;
  const resolved = path.resolve(String(filePath || ""));
  if (!resolved || !fs.existsSync(resolved)) return false;
  let fd = null;
  try {
    const hash = nodeCrypto.createHash("sha256");
    fd = fs.openSync(resolved, "r");
    const buf = Buffer.alloc(65536);
    while (true) {
      const readBytes = fs.readSync(fd, buf, 0, buf.length, null);
      if (!readBytes) break;
      hash.update(readBytes === buf.length ? buf : buf.subarray(0, readBytes));
    }
    return hash.digest("hex") === cleanExpected;
  } catch {
    return false;
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
  }
}

function installAppImageInPlace({
  downloadedPath,
  expectedSha256,
  targetAppImagePath = process.env.APPIMAGE,
  platform = process.platform,
}) {
  if (platform !== "linux") {
    return { ok: false, error: "Atomowa podmiana AppImage jest obsługiwana wyłącznie na Linuksie." };
  }
  const rawTarget = String(targetAppImagePath || "").trim();
  if (!rawTarget || !/\.AppImage$/i.test(rawTarget)) {
    return { ok: false, error: "Brak prawidłowej ścieżki aktywnego pliku .AppImage." };
  }
  const target = path.resolve(rawTarget);
  const src = path.resolve(String(downloadedPath || ""));
  if (!src || !fs.existsSync(src)) {
    return { ok: false, error: "Brak pobranego pliku aktualizacji .AppImage." };
  }
  const targetDir = path.dirname(target);
  if (!fs.existsSync(targetDir)) {
    return { ok: false, error: "Katalog docelowy aktywnego pliku AppImage nie istnieje." };
  }
  try {
    fs.accessSync(targetDir, fs.constants.W_OK);
  } catch {
    return { ok: false, error: "Brak uprawnień zapisu do katalogu aktywnego pliku AppImage." };
  }
  if (!verifyFileSha256(src, expectedSha256)) {
    return { ok: false, error: "Weryfikacja SHA256 przed podmianą AppImage nie powiodła się." };
  }
  let stat;
  let headFd = null;
  try {
    stat = fs.statSync(src);
    if (!stat.isFile() || stat.size < 65536) {
      return { ok: false, error: "Pobrany plik AppImage jest zbyt mały lub uszkodzony." };
    }
    const magic = Buffer.alloc(4);
    headFd = fs.openSync(src, "r");
    const n = fs.readSync(headFd, magic, 0, 4, 0);
    if (n < 4 || magic[0] !== 0x7f || magic[1] !== 0x45 || magic[2] !== 0x4c || magic[3] !== 0x46) {
      return { ok: false, error: "Odrzucono plik bez nagłówka ELF — nie jest to prawidłowe AppImage." };
    }
  } catch (err) {
    return { ok: false, error: `Nie można odczytać pliku AppImage: ${err && err.message ? err.message : String(err)}` };
  } finally {
    if (headFd !== null) {
      try { fs.closeSync(headFd); } catch { /* ignore */ }
    }
  }

  const tmpNew = `${target}.new-${process.pid}-${Date.now()}`;
  const backupPath = `${target}.bak`;
  let hasBackup = false;
  try {
    fs.copyFileSync(src, tmpNew);
    fs.chmodSync(tmpNew, 0o755);
    if (fs.existsSync(target)) {
      fs.copyFileSync(target, backupPath);
      try { fs.chmodSync(backupPath, 0o755); } catch { /* ignore */ }
      hasBackup = true;
    }
    fs.renameSync(tmpNew, target);
    return {
      ok: true,
      updatedPath: target,
      backupPath: hasBackup ? backupPath : "",
    };
  } catch (err) {
    try { if (fs.existsSync(tmpNew)) fs.unlinkSync(tmpNew); } catch { /* ignore */ }
    return { ok: false, error: `Nie udało się podmienić AppImage atomowo: ${err && err.message ? err.message : String(err)}` };
  }
}

function isValidElfBinary(filePath, minBytes = 65536) {
  let headFd = null;
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size < minBytes) {
      return { ok: false, bytes: stat?.size || 0, mtimeMs: stat?.mtimeMs || 0, error: "Plik AppImage jest zbyt mały lub uszkodzony." };
    }
    const magic = Buffer.alloc(4);
    headFd = fs.openSync(filePath, "r");
    const n = fs.readSync(headFd, magic, 0, 4, 0);
    if (n < 4 || magic[0] !== 0x7f || magic[1] !== 0x45 || magic[2] !== 0x4c || magic[3] !== 0x46) {
      return { ok: false, bytes: stat.size, mtimeMs: stat.mtimeMs, error: "Odrzucono plik bez nagłówka ELF." };
    }
    return { ok: true, bytes: stat.size, mtimeMs: stat.mtimeMs, error: "" };
  } catch (err) {
    return { ok: false, bytes: 0, mtimeMs: 0, error: err && err.message ? err.message : String(err) };
  } finally {
    if (headFd !== null) {
      try { fs.closeSync(headFd); } catch { /* ignore */ }
    }
  }
}

function getAppImageRollbackInfo({
  targetAppImagePath = process.env.APPIMAGE,
  platform = process.platform,
} = {}) {
  if (platform !== "linux") {
    return { available: false, targetPath: "", backupPath: "", backupBytes: 0, backupMtimeMs: 0 };
  }
  const rawTarget = String(targetAppImagePath || "").trim();
  if (!rawTarget || !/\.AppImage$/i.test(rawTarget)) {
    return { available: false, targetPath: "", backupPath: "", backupBytes: 0, backupMtimeMs: 0 };
  }
  const targetPath = path.resolve(rawTarget);
  const backupPath = `${targetPath}.bak`;
  if (!fs.existsSync(backupPath)) {
    return { available: false, targetPath, backupPath, backupBytes: 0, backupMtimeMs: 0 };
  }
  const elf = isValidElfBinary(backupPath);
  return {
    available: elf.ok,
    targetPath,
    backupPath,
    backupBytes: elf.bytes,
    backupMtimeMs: elf.mtimeMs,
  };
}

function rollbackAppImageInPlace({
  targetAppImagePath = process.env.APPIMAGE,
  platform = process.platform,
} = {}) {
  if (platform !== "linux") {
    return { ok: false, error: "Rollback AppImage jest obsługiwany wyłącznie na Linuksie." };
  }
  const rawTarget = String(targetAppImagePath || "").trim();
  if (!rawTarget || !/\.AppImage$/i.test(rawTarget)) {
    return { ok: false, error: "Brak aktywnej ścieżki pliku .AppImage (uruchom z AppImage, aby użyć rollbacku)." };
  }
  const target = path.resolve(rawTarget);
  const backupPath = `${target}.bak`;
  if (!fs.existsSync(backupPath)) {
    return { ok: false, error: "Brak kopii zapasowej .AppImage.bak do przywrócenia." };
  }
  const elf = isValidElfBinary(backupPath);
  if (!elf.ok) {
    return { ok: false, error: `Kopia zapasowa .AppImage.bak nie przeszła walidacji ELF: ${elf.error}` };
  }
  const dir = path.dirname(target);
  const base = path.basename(target);
  const tempPath = path.join(dir, `.${base}.rollback-${process.pid}-${Date.now()}.tmp`);
  try {
    fs.accessSync(dir, fs.constants.W_OK);
    fs.copyFileSync(backupPath, tempPath);
    fs.chmodSync(tempPath, 0o755);
    fs.renameSync(tempPath, target);
    return {
      ok: true,
      restoredPath: target,
      backupPath,
    };
  } catch (err) {
    try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch { /* ignore */ }
    return {
      ok: false,
      error: `Nie udało się przywrócić poprzedniej wersji AppImage: ${err && err.message ? err.message : String(err)}`,
    };
  }
}

function detectLinuxInstallKind({
  platform = process.platform,
  env = process.env,
  execPath = process.execPath,
  isPackaged = false,
  rootDir = "",
  fsMod = fs,
} = {}) {
  if (platform !== "linux") return "none";
  const appImg = env && env.APPIMAGE ? String(env.APPIMAGE).trim() : "";
  if (appImg && /\.AppImage$/i.test(appImg)) return "appimage";
  const execStr = String(execPath || "").trim();
  if (
    !isPackaged &&
    ((rootDir && fsMod.existsSync(path.join(rootDir, ".git"))) ||
      /node_modules[\\/]+electron/i.test(execStr))
  ) {
    return "source";
  }
  if (
    isPackaged ||
    /^\/(?:opt\/JARVIS|usr\/(?:lib|bin|local))/i.test(execStr) ||
    fsMod.existsSync("/opt/JARVIS/jarvis-ai-assistant") ||
    fsMod.existsSync("/opt/JARVIS/jarvis")
  ) {
    return "deb";
  }
  return "appimage";
}

function buildLinuxAppImageLaunchSpec(
  appImagePath,
  { env = process.env, fsMod = fs } = {},
) {
  const cleanEnv = { ...(env || {}) };
  delete cleanEnv.APPIMAGE;
  delete cleanEnv.APPDIR;
  delete cleanEnv.OWD;
  delete cleanEnv.ARGV0;
  cleanEnv.JARVIS_UPDATING_WAIT_LOCK = "1";

  const args = [];
  const fusePaths = [
    "/lib/x86_64-linux-gnu/libfuse.so.2",
    "/usr/lib/x86_64-linux-gnu/libfuse.so.2",
    "/lib64/libfuse.so.2",
    "/usr/lib/libfuse.so.2",
    "/lib/aarch64-linux-gnu/libfuse.so.2",
    "/usr/lib/aarch64-linux-gnu/libfuse.so.2",
  ];
  const hasLibFuse2 = fusePaths.some((p) => {
    try {
      return fsMod.existsSync(p);
    } catch {
      return false;
    }
  });
  if (!hasLibFuse2) {
    cleanEnv.APPIMAGE_EXTRACT_AND_RUN = "1";
    args.push("--appimage-extract-and-run");
  }

  let restrictUserNs = false;
  try {
    const val = String(
      fsMod.readFileSync("/proc/sys/kernel/apparmor_restrict_unprivileged_userns", "utf8"),
    ).trim();
    if (val === "1") restrictUserNs = true;
  } catch {
    /* ignore */
  }
  if (!restrictUserNs) {
    try {
      const cloneVal = String(
        fsMod.readFileSync("/proc/sys/kernel/unprivileged_userns_clone", "utf8"),
      ).trim();
      if (cloneVal === "0") restrictUserNs = true;
    } catch {
      /* ignore */
    }
  }
  if (restrictUserNs) {
    args.push("--no-sandbox");
  }

  args.push("--jarvis-relaunch");
  return {
    command: path.resolve(String(appImagePath || "")),
    args,
    env: cleanEnv,
  };
}

function findExecutableOnPath(cmd, env = process.env, fsMod = fs) {
  const rawPath = String((env && env.PATH) || "/usr/local/bin:/usr/bin:/bin");
  for (const dir of rawPath.split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, cmd);
    try {
      fsMod.accessSync(candidate, fsMod.constants ? fsMod.constants.X_OK : 1);
      return candidate;
    } catch {
      /* continue */
    }
  }
  return "";
}

function installDebPackageConfirmed({
  debPath,
  expectedSha256,
  confirmedByUser = false,
  platform = process.platform,
  execFileFn,
} = {}) {
  if (confirmedByUser !== true) {
    return Promise.resolve({
      ok: false,
      error: "Instalacja pakietu systemowego .deb wymaga jawnego potwierdzenia użytkownika.",
    });
  }
  if (platform !== "linux") {
    return Promise.resolve({ ok: false, error: "Instalator .deb jest obsługiwany wyłącznie na Linuksie/Ubuntu." });
  }
  const resolved = path.resolve(String(debPath || ""));
  if (!resolved || !/\.deb$/i.test(resolved) || !fs.existsSync(resolved)) {
    return Promise.resolve({ ok: false, error: "Plik pakietu .deb nie istnieje." });
  }
  if (!verifyFileSha256(resolved, expectedSha256)) {
    return Promise.resolve({ ok: false, error: "Weryfikacja SHA256 pliku .deb przed instalacją nie powiodła się — zablokowano." });
  }
  let headFd = null;
  try {
    const magic = Buffer.alloc(8);
    headFd = fs.openSync(resolved, "r");
    const n = fs.readSync(headFd, magic, 0, 8, 0);
    if (n < 8 || magic.toString("ascii") !== "!<arch>\n") {
      return Promise.resolve({ ok: false, error: "Odrzucono plik — nie jest to prawidłowe archiwum pakietu .deb." });
    }
  } catch (err) {
    return Promise.resolve({ ok: false, error: `Nie można zweryfikować nagłówka .deb: ${err && err.message ? err.message : String(err)}` });
  } finally {
    if (headFd !== null) {
      try { fs.closeSync(headFd); } catch { /* ignore */ }
    }
  }

  const isCancelledMsg = (msg, errObj) =>
    /dismissed|canceled|cancelled|not authorized|authorization failed/i.test(String(msg || "")) ||
    (errObj && (errObj.code === 126 || errObj.status === 126));
  const isNoAgentErr = (msg, errObj) =>
    Boolean(
      (errObj && (errObj.code === "ENOENT" || errObj.code === 127 || errObj.status === 127)) ||
      /no authentication agent|polkit|pkexec.*not found|not found: pkexec/i.test(String(msg || "")),
    );

  const runExecFile = execFileFn || require("node:child_process").execFile;
  return new Promise((resolve) => {
    const runDpkgFallback = () => {
      runExecFile(
        "pkexec",
        ["dpkg", "-i", resolved],
        { timeout: 180_000, windowsHide: true },
        (dpkgErr, dpkgStdout, dpkgStderr) => {
          if (!dpkgErr) {
            resolve({
              ok: true,
              mode: "deb-pkexec-dpkg",
              installedPath: resolved,
              output: String(dpkgStdout || "").trim().slice(-400),
            });
            return;
          }
          const dpkgMsg = String(dpkgStderr || dpkgErr.message || "Nie udało się zainstalować pakietu .deb przez dpkg.").trim();
          const cancelled = isCancelledMsg(dpkgMsg, dpkgErr);
          resolve({
            ok: false,
            cancelledByUser: cancelled,
            error: cancelled
              ? "Instalacja pakietu .deb przerwana lub odrzucona w systemowym oknie autoryzacji."
              : dpkgMsg.slice(0, 320),
          });
        },
      );
    };

    runExecFile(
      "pkexec",
      ["apt-get", "install", "-y", resolved],
      { timeout: 180_000, windowsHide: true },
      (err, stdout, stderr) => {
        if (!err) {
          const outText = String(stdout || "").trim();
          if (/\b0 (?:upgraded|aktualizowanych),\s*0 (?:newly installed|nowo instalowanych)/i.test(outText)) {
            runDpkgFallback();
            return;
          }
          resolve({
            ok: true,
            mode: "deb-pkexec",
            installedPath: resolved,
            output: outText.slice(-400),
          });
          return;
        }
        const msg = String(stderr || err.message || "Nie udało się zainstalować pakietu .deb.").trim();
        if (isCancelledMsg(msg, err)) {
          resolve({
            ok: false,
            cancelledByUser: true,
            error: "Instalacja pakietu .deb przerwana lub odrzucona w systemowym oknie autoryzacji.",
          });
          return;
        }
        if (isNoAgentErr(msg, err)) {
          if (!execFileFn) {
            try {
              const tmpDeb = path.join(
                require("node:os").tmpdir(),
                `jarvis-update-${process.pid}-${Date.now()}.deb`,
              );
              fs.copyFileSync(resolved, tmpDeb);
              fs.chmodSync(tmpDeb, 0o644);
              if (verifyFileSha256(tmpDeb, expectedSha256)) {
                const { spawn } = require("node:child_process");
                const shellCmd = 'echo "Instalacja aktualizacji JARVIS (.deb)..."; sudo dpkg -i "$1" || sudo apt-get install -f -y; echo "Gotowe! Uruchom ponownie JARVIS."; sleep 2';
                const terminals = [
                  ["x-terminal-emulator", ["-e", "sh", "-c", shellCmd, "_", tmpDeb]],
                  ["gnome-terminal", ["--", "sh", "-c", shellCmd, "_", tmpDeb]],
                  ["xfce4-terminal", ["-x", "sh", "-c", shellCmd, "_", tmpDeb]],
                  ["konsole", ["-e", "sh", "-c", shellCmd, "_", tmpDeb]],
                  ["xterm", ["-e", "sh", "-c", shellCmd, "_", tmpDeb]],
                ];
                for (const [termBin, termArgs] of terminals) {
                  const binPath = findExecutableOnPath(termBin);
                  if (!binPath) continue;
                  try {
                    const child = spawn(binPath, termArgs, { detached: true, stdio: "ignore" });
                    child.unref();
                    resolve({
                      ok: true,
                      mode: "deb-terminal-sudo",
                      deferredInTerminal: true,
                      installedPath: resolved,
                    });
                    return;
                  } catch {
                    /* try next terminal */
                  }
                }
              }
            } catch {
              /* fall through to instruction */
            }
          }
          resolve({
            ok: false,
            cancelledByUser: false,
            error: `Brak aktywnego agenta Polkit (pkexec). Zainstaluj w terminalu: sudo dpkg -i "${resolved}"`,
          });
          return;
        }
        runDpkgFallback();
      },
    );
  });
}

module.exports = {
  isAllowedInitialUrl,
  isAllowedRedirectUrl,
  isAllowedManifestOrApiUrl,
  safeFilenameFromUrl,
  isPathInsideDir,
  downloadReleaseAsset,
  fetchAllowedReleaseJson,
  resolveManifestSha256ForAsset,
  verifyFileSha256,
  detectLinuxInstallKind,
  buildLinuxAppImageLaunchSpec,
  installAppImageInPlace,
  getAppImageRollbackInfo,
  rollbackAppImageInPlace,
  installDebPackageConfirmed,
};
