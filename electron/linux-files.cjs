// Bezpieczny adapter lokalnego systemu plików Linux/Ubuntu (tylko odczyt, w granicach $HOME, zero shell).
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ALLOWED_XDG_KINDS = new Set(["DOWNLOAD", "DESKTOP", "DOCUMENTS", "PICTURES", "MUSIC", "VIDEOS"]);

const SENSITIVE_DIR_NAMES = new Set([
  ".ssh",
  ".gnupg",
  ".aws",
  ".kube",
  ".kaggle",
  ".pki",
  ".password-store",
  ".mozilla",
  ".config",
  "keyrings",
]);

const SKIP_SEARCH_DIRS = new Set([
  "node_modules",
  ".git",
  ".cache",
  ".npm",
  ".venv",
  "__pycache__",
  "dist",
  "build",
  ".local",
  ...SENSITIVE_DIR_NAMES,
]);

const SENSITIVE_FILE_RE =
  /^(?:\.env(?:\.(?!example$|sample$|template$).+)?|\.envrc|\.npmrc|\.pypirc|\.netrc|\.modal\.toml|id_rsa.*|id_ed25519.*|id_ecdsa.*|credentials\.json|secrets\.json|google-tokens\.json|kaggle\.json|access_token)$/i;

const SENSITIVE_EXT_RE = /\.(?:pem|key|p12|pfx|jks|keystore|kdbx)$/i;

function resolveHomeDir(opts = {}) {
  return path.resolve(opts.homeDir || (opts.env && opts.env.HOME) || os.homedir());
}

function isInsidePath(parentDir, targetPath) {
  const rel = path.relative(parentDir, targetPath);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function isSensitiveEntry(relPath, baseName) {
  const norm = String(relPath || "").replace(/\\/g, "/");
  const parts = norm.split("/").filter(Boolean);
  for (const seg of parts) {
    if (SENSITIVE_DIR_NAMES.has(seg.toLowerCase())) return true;
  }
  if (norm.toLowerCase().includes(".local/share/keyrings")) return true;
  if (SENSITIVE_FILE_RE.test(baseName) || SENSITIVE_EXT_RE.test(baseName)) return true;
  return false;
}

/**
 * Rozwiąż katalog XDG użytkownika (np. DOWNLOAD -> ~/Pobrane lub ~/Downloads) w granicach $HOME.
 */
function resolveXdgUserDir(kind, fallbackNames = [], opts = {}) {
  const home = resolveHomeDir(opts);
  const k = String(kind || "").toUpperCase().trim();
  const fsImpl = opts.fsImpl || fs;
  const runSync =
    opts.execFileSync ||
    ((cmd, args, execOpts) => execFileSync(cmd, args, execOpts));

  if ((opts.platform || process.platform) === "linux" && ALLOWED_XDG_KINDS.has(k)) {
    try {
      const out = String(
        runSync("xdg-user-dir", [k], {
          timeout: 800,
          encoding: "utf8",
          env: opts.env || process.env,
          windowsHide: true,
        }) || "",
      )
        .trim()
        .split(/\r?\n/)[0]
        .trim();
      if (out && path.isAbsolute(out) && isInsidePath(home, path.resolve(out)) && fsImpl.existsSync(out)) {
        const realHome = fsImpl.realpathSync(home);
        const realOut = fsImpl.realpathSync(out);
        if (isInsidePath(realHome, realOut)) {
          return realOut;
        }
      }
    } catch {
      /* fallback poniżej */
    }
  }

  for (const rel of fallbackNames) {
    const cand = path.join(home, rel);
    try {
      if (fsImpl.existsSync(cand)) return cand;
    } catch {
      /* ignore */
    }
  }
  return fallbackNames.length ? path.join(home, fallbackNames[0]) : home;
}

function resolveSafeHomePath(rawPath, opts = {}) {
  const fsImpl = opts.fsImpl || fs;
  const home = resolveHomeDir(opts);
  let realHome = home;
  try {
    realHome = fsImpl.realpathSync(home);
  } catch {
    return {
      ok: false,
      status: "FAILED",
      channel: "desktop-local",
      error: "Katalog domowy użytkownika jest niedostępny.",
    };
  }

  const raw = String(rawPath || "~").trim();
  if (raw.includes("\0")) {
    return { ok: false, status: "FAILED", channel: "desktop-local", error: "Ścieżka zawiera niedozwolony znak NUL." };
  }
  const low = raw.toLowerCase();
  let candidate;
  if (low === "" || low === "~" || low === "home" || low === "dom" || low === "domowy") {
    candidate = realHome;
  } else if (low === "pobrane" || low === "downloads") {
    candidate = resolveXdgUserDir("DOWNLOAD", ["Pobrane", "Downloads"], opts);
  } else if (low === "pulpit" || low === "desktop") {
    candidate = resolveXdgUserDir("DESKTOP", ["Pulpit", "Desktop"], opts);
  } else if (low === "dokumenty" || low === "documents") {
    candidate = resolveXdgUserDir("DOCUMENTS", ["Dokumenty", "Documents"], opts);
  } else if (low === "obrazy" || low === "pictures" || low === "zdjecia" || low === "zdjęcia") {
    candidate = resolveXdgUserDir("PICTURES", ["Obrazy", "Pictures"], opts);
  } else if (low === "muzyka" || low === "music") {
    candidate = resolveXdgUserDir("MUSIC", ["Muzyka", "Music"], opts);
  } else if (low === "wideo" || low === "videos" || low === "filmy") {
    candidate = resolveXdgUserDir("VIDEOS", ["Wideo", "Videos"], opts);
  } else if (low === "jarvis") {
    const j1 = path.join(realHome, "Jarvis");
    const j2 = path.join(realHome, "Talent620", "Jarvis");
    candidate = fsImpl.existsSync(j1) ? j1 : fsImpl.existsSync(j2) ? j2 : j1;
  } else if (raw.startsWith("~/")) {
    candidate = path.join(realHome, raw.slice(2));
  } else if (low.startsWith("pobrane/") || low.startsWith("downloads/")) {
    const sub = raw.slice(raw.indexOf("/") + 1);
    candidate = path.join(resolveXdgUserDir("DOWNLOAD", ["Pobrane", "Downloads"], opts), sub);
  } else if (path.isAbsolute(raw)) {
    candidate = raw;
  } else {
    candidate = path.join(realHome, raw);
  }

  const absCand = path.resolve(candidate);
  if (!isInsidePath(home, absCand) && !isInsidePath(realHome, absCand)) {
    return {
      ok: false,
      status: "PERMISSION_REQUIRED",
      channel: "desktop-local",
      error: "Dostęp ograniczony do katalogu domowego ($HOME) użytkownika.",
    };
  }

  let realTarget;
  try {
    if (!fsImpl.existsSync(absCand)) {
      return {
        ok: false,
        status: "FAILED",
        channel: "desktop-local",
        error: `Katalog lub plik nie istnieje: ${absCand}`,
      };
    }
    realTarget = fsImpl.realpathSync(absCand);
  } catch (err) {
    return {
      ok: false,
      status: err && err.code === "EACCES" ? "PERMISSION_REQUIRED" : "FAILED",
      channel: "desktop-local",
      error: err && err.message ? err.message : "Nie udało się otworzyć ścieżki.",
    };
  }

  if (!isInsidePath(realHome, realTarget)) {
    return {
      ok: false,
      status: "PERMISSION_REQUIRED",
      channel: "desktop-local",
      error: "Ścieżka wychodzi poza katalog domowy ($HOME) przez dowiązanie symboliczne.",
    };
  }

  const rel = path.relative(realHome, realTarget);
  if (rel && isSensitiveEntry(rel, path.basename(realTarget))) {
    return {
      ok: false,
      status: "PERMISSION_REQUIRED",
      channel: "desktop-local",
      error: "Dostęp do katalogu lub pliku z kluczami/sekretami jest zablokowany.",
    };
  }

  return { ok: true, status: "SUCCESS", channel: "desktop-local", realHome, realTarget, relPath: rel || "." };
}

function listLocalDir(params = {}, opts = {}) {
  const fsImpl = opts.fsImpl || fs;
  const resolved = resolveSafeHomePath(params.path || "pobrane", opts);
  if (!resolved.ok) return resolved;

  let st;
  try {
    st = fsImpl.statSync(resolved.realTarget);
  } catch (err) {
    return {
      ok: false,
      status: err && err.code === "EACCES" ? "PERMISSION_REQUIRED" : "FAILED",
      channel: "desktop-local",
      error: err && err.message ? err.message : "Nie można odczytać katalogu.",
    };
  }
  if (!st.isDirectory()) {
    return {
      ok: false,
      status: "FAILED",
      channel: "desktop-local",
      error: `Wskazana ścieżka nie jest katalogiem: ${resolved.realTarget}`,
    };
  }

  let dirents = [];
  try {
    dirents = fsImpl.readdirSync(resolved.realTarget, { withFileTypes: true });
  } catch (err) {
    return {
      ok: false,
      status: err && err.code === "EACCES" ? "PERMISSION_REQUIRED" : "FAILED",
      channel: "desktop-local",
      error: err && err.message ? err.message : "Brak uprawnień do odczytu katalogu.",
    };
  }

  const onlyDirs = Boolean(params.onlyDirs);
  const pattern = String(params.pattern || "").trim().toLowerCase();
  const sortBy = params.sortBy === "mtime" ? "mtime" : "name";
  const limit = Math.max(1, Math.min(200, Number(params.limit) || 80));

  const items = [];
  for (const d of dirents) {
    const name = d.name;
    const childRel = resolved.relPath === "." ? name : path.join(resolved.relPath, name);
    if (isSensitiveEntry(childRel, name)) continue;
    const childFull = path.join(resolved.realTarget, name);

    let isDir = d.isDirectory();
    let sizeBytes = 0;
    let mtimeMs = 0;
    let mtimeIso = "";
    try {
      const realChild = fsImpl.realpathSync(childFull);
      if (!isInsidePath(resolved.realHome, realChild)) continue;
      const realChildRel = path.relative(resolved.realHome, realChild);
      if (realChildRel && isSensitiveEntry(realChildRel, path.basename(realChild))) continue;
      const cst = fsImpl.statSync(realChild);
      isDir = cst.isDirectory();
      sizeBytes = isDir ? 0 : cst.size;
      mtimeMs = cst.mtimeMs || 0;
      mtimeIso = cst.mtime ? cst.mtime.toISOString() : "";
    } catch {
      continue;
    }
    if (onlyDirs && !isDir) continue;
    if (pattern && !name.toLowerCase().includes(pattern)) continue;
    items.push({
      name,
      type: isDir ? "directory" : "file",
      sizeBytes,
      mtimeIso,
      _mtimeMs: mtimeMs,
    });
  }

  items.sort((a, b) => {
    if (sortBy === "mtime") return b._mtimeMs - a._mtimeMs;
    if (a.type !== b.type) return a.type === "directory" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  const totalCount = items.length;
  const sliced = items.slice(0, limit).map(({ _mtimeMs, ...rest }) => rest);

  return {
    ok: true,
    status: "SUCCESS",
    channel: "desktop-local",
    resolvedPath: resolved.realTarget,
    entries: sliced,
    totalCount,
    truncated: totalCount > limit,
  };
}

function searchLocalFiles(params = {}, opts = {}) {
  const fsImpl = opts.fsImpl || fs;
  const query = String(params.query || "").trim().toLowerCase();
  if (!query) {
    return {
      ok: false,
      status: "FAILED",
      channel: "desktop-local",
      error: "Podaj frazę wyszukiwania (query).",
    };
  }
  const resolved = resolveSafeHomePath(params.path || "~", opts);
  if (!resolved.ok) return resolved;

  const onlyDirs = Boolean(params.onlyDirs);
  const maxDepth = Math.max(1, Math.min(3, Number(params.maxDepth) || 3));
  const limit = Math.max(1, Math.min(50, Number(params.limit) || 25));
  const maxVisited = 1500;

  const matches = [];
  let visited = 0;
  let scannedDirs = 0;
  let truncated = false;

  const queue = [{ dir: resolved.realTarget, relDir: resolved.relPath === "." ? "" : resolved.relPath, depth: 0 }];
  while (queue.length > 0 && matches.length < limit && visited < maxVisited) {
    const cur = queue.shift();
    scannedDirs += 1;
    let dirents = [];
    try {
      dirents = fsImpl.readdirSync(cur.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const d of dirents) {
      if (visited >= maxVisited || matches.length >= limit) {
        truncated = true;
        break;
      }
      visited += 1;
      const name = d.name;
      const childRel = cur.relDir ? path.join(cur.relDir, name) : name;
      if (isSensitiveEntry(childRel, name)) continue;

      const fullPath = path.join(cur.dir, name);
      let realChild = fullPath;
      try {
        realChild = fsImpl.realpathSync(fullPath);
        if (!isInsidePath(resolved.realHome, realChild)) continue;
      } catch {
        continue;
      }

      const isDir = d.isDirectory();
      if (!(onlyDirs && !isDir) && name.toLowerCase().includes(query)) {
        matches.push({
          name,
          relPath: childRel,
          fullPath: realChild,
          type: isDir ? "directory" : "file",
        });
      }

      if (isDir && cur.depth + 1 < maxDepth && !SKIP_SEARCH_DIRS.has(name.toLowerCase()) && !name.startsWith(".")) {
        queue.push({ dir: realChild, relDir: childRel, depth: cur.depth + 1 });
      }
    }
  }
  if (visited >= maxVisited || (matches.length >= limit && queue.length > 0)) {
    truncated = true;
  }

  return {
    ok: true,
    status: "SUCCESS",
    channel: "desktop-local",
    rootPath: resolved.realTarget,
    query: String(params.query || "").trim(),
    matches,
    scannedDirs,
    truncated,
  };
}

module.exports = {
  resolveXdgUserDir,
  resolveSafeHomePath,
  listLocalDir,
  searchLocalFiles,
  isSensitiveEntry,
};
