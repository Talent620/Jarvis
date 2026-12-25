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
  } else if (low === "mojedane" || low === "moje dane") {
    candidate = path.join(realHome, "MojeDane");
  } else if (low === "jarvis") {
    const j0 = path.join(realHome, "Jarvis-latest");
    const j1 = path.join(realHome, "Jarvis");
    const j2 = path.join(realHome, "Talent620", "Jarvis");
    candidate = fsImpl.existsSync(j0) ? j0 : fsImpl.existsSync(j1) ? j1 : fsImpl.existsSync(j2) ? j2 : j1;
  } else if (raw.startsWith("~/")) {
    candidate = path.join(realHome, raw.slice(2));
  } else if (low.startsWith("pobrane/") || low.startsWith("downloads/")) {
    const sub = raw.slice(raw.indexOf("/") + 1);
    candidate = path.join(resolveXdgUserDir("DOWNLOAD", ["Pobrane", "Downloads"], opts), sub);
  } else if (low.startsWith("pulpit/") || low.startsWith("desktop/")) {
    const sub = raw.slice(raw.indexOf("/") + 1);
    candidate = path.join(resolveXdgUserDir("DESKTOP", ["Pulpit", "Desktop"], opts), sub);
  } else if (low.startsWith("dokumenty/") || low.startsWith("documents/")) {
    const sub = raw.slice(raw.indexOf("/") + 1);
    candidate = path.join(resolveXdgUserDir("DOCUMENTS", ["Dokumenty", "Documents"], opts), sub);
  } else if (low.startsWith("obrazy/") || low.startsWith("pictures/")) {
    const sub = raw.slice(raw.indexOf("/") + 1);
    candidate = path.join(resolveXdgUserDir("PICTURES", ["Obrazy", "Pictures"], opts), sub);
  } else if (low.startsWith("muzyka/") || low.startsWith("music/")) {
    const sub = raw.slice(raw.indexOf("/") + 1);
    candidate = path.join(resolveXdgUserDir("MUSIC", ["Muzyka", "Music"], opts), sub);
  } else if (low.startsWith("wideo/") || low.startsWith("videos/")) {
    const sub = raw.slice(raw.indexOf("/") + 1);
    candidate = path.join(resolveXdgUserDir("VIDEOS", ["Wideo", "Videos"], opts), sub);
  } else if (low.startsWith("mojedane/")) {
    const sub = raw.slice(raw.indexOf("/") + 1);
    candidate = path.join(realHome, "MojeDane", sub);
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

function expandHomeAliasCandidate(rawPath, realHome, opts = {}) {
  const fsImpl = opts.fsImpl || fs;
  const raw = String(rawPath || "").trim();
  if (!raw || raw.includes("\0")) return null;
  const low = raw.toLowerCase();
  if (low === "~" || low === "home" || low === "dom" || low === "domowy") return realHome;
  if (low === "pobrane" || low === "downloads") return resolveXdgUserDir("DOWNLOAD", ["Pobrane", "Downloads"], opts);
  if (low === "pulpit" || low === "desktop") return resolveXdgUserDir("DESKTOP", ["Pulpit", "Desktop"], opts);
  if (low === "dokumenty" || low === "documents") return resolveXdgUserDir("DOCUMENTS", ["Dokumenty", "Documents"], opts);
  if (low === "obrazy" || low === "pictures" || low === "zdjecia" || low === "zdjęcia") return resolveXdgUserDir("PICTURES", ["Obrazy", "Pictures"], opts);
  if (low === "muzyka" || low === "music") return resolveXdgUserDir("MUSIC", ["Muzyka", "Music"], opts);
  if (low === "wideo" || low === "videos" || low === "filmy") return resolveXdgUserDir("VIDEOS", ["Wideo", "Videos"], opts);
  if (low === "mojedane" || low === "moje dane") return path.join(realHome, "MojeDane");
  if (low === "jarvis") {
    const j0 = path.join(realHome, "Jarvis-latest");
    const j1 = path.join(realHome, "Jarvis");
    return fsImpl.existsSync(j0) ? j0 : j1;
  }
  if (raw.startsWith("~/")) return path.join(realHome, raw.slice(2));
  if (low.startsWith("pobrane/") || low.startsWith("downloads/")) return path.join(resolveXdgUserDir("DOWNLOAD", ["Pobrane", "Downloads"], opts), raw.slice(raw.indexOf("/") + 1));
  if (low.startsWith("pulpit/") || low.startsWith("desktop/")) return path.join(resolveXdgUserDir("DESKTOP", ["Pulpit", "Desktop"], opts), raw.slice(raw.indexOf("/") + 1));
  if (low.startsWith("dokumenty/") || low.startsWith("documents/")) return path.join(resolveXdgUserDir("DOCUMENTS", ["Dokumenty", "Documents"], opts), raw.slice(raw.indexOf("/") + 1));
  if (low.startsWith("obrazy/") || low.startsWith("pictures/")) return path.join(resolveXdgUserDir("PICTURES", ["Obrazy", "Pictures"], opts), raw.slice(raw.indexOf("/") + 1));
  if (low.startsWith("muzyka/") || low.startsWith("music/")) return path.join(resolveXdgUserDir("MUSIC", ["Muzyka", "Music"], opts), raw.slice(raw.indexOf("/") + 1));
  if (low.startsWith("wideo/") || low.startsWith("videos/")) return path.join(resolveXdgUserDir("VIDEOS", ["Wideo", "Videos"], opts), raw.slice(raw.indexOf("/") + 1));
  if (low.startsWith("mojedane/")) return path.join(realHome, "MojeDane", raw.slice(raw.indexOf("/") + 1));
  if (path.isAbsolute(raw)) return raw;
  return path.join(realHome, raw);
}

/**
 * Rozwiąż ścieżkę docelową zapisu/tworzenia wewnątrz $HOME (nawet gdy plik lub podkatalogi jeszcze nie istnieją),
 * z twardą weryfikacją realpathSync najbliższego istniejącego przodka oraz ochroną plików/katalogów wrażliwych.
 */
function resolveSafeHomeWriteTarget(rawPath, opts = {}) {
  const fsImpl = opts.fsImpl || fs;
  const home = resolveHomeDir(opts);
  let realHome = home;
  try {
    realHome = fsImpl.realpathSync(home);
  } catch {
    return { ok: false, status: "FAILED", channel: "desktop-local", error: "Katalog domowy użytkownika jest niedostępny." };
  }

  const raw = String(rawPath || "").trim();
  if (!raw || raw.includes("\0")) {
    return { ok: false, status: "FAILED", channel: "desktop-local", error: "Podaj poprawną ścieżkę pliku lub katalogu." };
  }
  const cand = expandHomeAliasCandidate(raw, realHome, opts);
  if (!cand) {
    return { ok: false, status: "FAILED", channel: "desktop-local", error: "Ścieżka jest pusta lub nieprawidłowa." };
  }
  const absCand = path.resolve(cand);
  if (!isInsidePath(home, absCand) && !isInsidePath(realHome, absCand)) {
    return {
      ok: false,
      status: "PERMISSION_REQUIRED",
      channel: "desktop-local",
      error: "Zapis ograniczony do katalogu domowego ($HOME) użytkownika.",
    };
  }

  // Znajdź najbliższego istniejącego przodka i sprawdź realpathSync (blokada ucieczki przez dowiązania symboliczne).
  let probe = absCand;
  const trailing = [];
  while (!fsImpl.existsSync(probe)) {
    const parent = path.dirname(probe);
    if (parent === probe) break;
    trailing.unshift(path.basename(probe));
    probe = parent;
  }
  let realAncestor;
  try {
    realAncestor = fsImpl.realpathSync(probe);
  } catch (err) {
    return {
      ok: false,
      status: err && err.code === "EACCES" ? "PERMISSION_REQUIRED" : "FAILED",
      channel: "desktop-local",
      error: err && err.message ? err.message : "Nie udało się zweryfikować katalogu nadrzędnego.",
    };
  }
  if (!isInsidePath(realHome, realAncestor)) {
    return {
      ok: false,
      status: "PERMISSION_REQUIRED",
      channel: "desktop-local",
      error: "Ścieżka docelowa wychodzi poza $HOME przez dowiązanie symboliczne.",
    };
  }

  const resolvedTarget = trailing.length ? path.join(realAncestor, ...trailing) : realAncestor;
  const rel = path.relative(realHome, resolvedTarget);
  if (!rel || rel === ".") {
    return { ok: false, status: "PERMISSION_REQUIRED", channel: "desktop-local", error: "Nie można nadpisać samego katalogu domowego $HOME." };
  }
  if (isSensitiveEntry(rel, path.basename(resolvedTarget))) {
    return {
      ok: false,
      status: "PERMISSION_REQUIRED",
      channel: "desktop-local",
      error: "Operacje zapisu w katalogach lub plikach z kluczami/sekretami są zablokowane.",
    };
  }
  return {
    ok: true,
    status: "SUCCESS",
    channel: "desktop-local",
    realHome,
    realTarget: resolvedTarget,
    relPath: rel,
    exists: fsImpl.existsSync(resolvedTarget),
  };
}

function readLocalFile(params = {}, opts = {}) {
  const fsImpl = opts.fsImpl || fs;
  const resolved = resolveSafeHomePath(params.path || "", opts);
  if (!resolved.ok) return resolved;

  let st;
  try {
    st = fsImpl.statSync(resolved.realTarget);
  } catch (err) {
    return {
      ok: false,
      status: err && err.code === "EACCES" ? "PERMISSION_REQUIRED" : "FAILED",
      channel: "desktop-local",
      error: err && err.message ? err.message : "Nie można odczytać pliku.",
    };
  }
  if (st.isDirectory()) {
    return { ok: false, status: "FAILED", channel: "desktop-local", error: `Wskazana ścieżka jest katalogiem: ${resolved.realTarget}` };
  }

  const maxBytes = Math.max(1024, Math.min(524288, Number(params.maxBytes) || 131072));
  try {
    const rawBuf = fsImpl.readFileSync(resolved.realTarget);
    const probeLen = Math.min(rawBuf.length, 4096);
    for (let i = 0; i < probeLen; i += 1) {
      if (rawBuf[i] === 0) {
        return {
          ok: false,
          status: "FAILED",
          channel: "desktop-local",
          error: `Plik binarny nie może być odczytany jako tekst: ${resolved.relPath}`,
        };
      }
    }
    const truncated = rawBuf.length > maxBytes;
    const content = (truncated ? rawBuf.subarray(0, maxBytes) : rawBuf).toString("utf8");
    return {
      ok: true,
      status: "SUCCESS",
      channel: "desktop-local",
      path: resolved.realTarget,
      relPath: resolved.relPath,
      size: rawBuf.length,
      truncated,
      content,
    };
  } catch (err) {
    return {
      ok: false,
      status: err && err.code === "EACCES" ? "PERMISSION_REQUIRED" : "FAILED",
      channel: "desktop-local",
      error: err && err.message ? err.message : "Nie udało się odczytać pliku.",
    };
  }
}

function writeLocalFile(params = {}, opts = {}) {
  const fsImpl = opts.fsImpl || fs;
  const target = resolveSafeHomeWriteTarget(params.path || "", opts);
  if (!target.ok) return target;

  const content = String(params.content ?? "");
  const buf = Buffer.from(content, "utf8");
  if (buf.length > 524288) {
    return { ok: false, status: "FAILED", channel: "desktop-local", error: "Przekroczono limit 512 KiB na pojedynczy zapis pliku." };
  }
  const mode = params.mode === "append" || params.mode === "create_only" ? params.mode : "overwrite";
  if (mode === "create_only" && target.exists) {
    return { ok: false, status: "FAILED", channel: "desktop-local", error: `Plik już istnieje (tryb create_only): ${target.relPath}` };
  }

  try {
    const parent = path.dirname(target.realTarget);
    if (!fsImpl.existsSync(parent)) {
      fsImpl.mkdirSync(parent, { recursive: true });
    }
    if (target.exists && typeof opts.onBeforeModifyFile === "function") {
      try {
        opts.onBeforeModifyFile(target.realTarget, { actionId: "desktop_files_write", tool: "desktop_files_write", mode });
      } catch {
        /* snapshot best-effort nie blokuje zapisu */
      }
    }
    if (mode === "append" && target.exists) {
      fsImpl.appendFileSync(target.realTarget, content, "utf8");
    } else {
      fsImpl.writeFileSync(target.realTarget, content, "utf8");
    }
    const after = fsImpl.statSync(target.realTarget);
    return {
      ok: true,
      status: "SUCCESS",
      channel: "desktop-local",
      verified: true,
      mode,
      path: target.realTarget,
      relPath: target.relPath,
      bytes: after.size,
      detail: `Zapisano plik ${target.relPath} (${after.size} B).`,
    };
  } catch (err) {
    return {
      ok: false,
      status: err && err.code === "EACCES" ? "PERMISSION_REQUIRED" : "FAILED",
      channel: "desktop-local",
      error: err && err.message ? err.message : "Nie udało się zapisać pliku.",
    };
  }
}

function isProtectedRootEntry(realHome, targetPath, opts = {}) {
  const protectedPaths = new Set([
    realHome,
    resolveXdgUserDir("DOWNLOAD", ["Pobrane", "Downloads"], opts),
    resolveXdgUserDir("DESKTOP", ["Pulpit", "Desktop"], opts),
    resolveXdgUserDir("DOCUMENTS", ["Dokumenty", "Documents"], opts),
    resolveXdgUserDir("PICTURES", ["Obrazy", "Pictures"], opts),
    resolveXdgUserDir("MUSIC", ["Muzyka", "Music"], opts),
    resolveXdgUserDir("VIDEOS", ["Wideo", "Videos"], opts),
    path.join(realHome, "MojeDane"),
    path.join(realHome, "Jarvis"),
    path.join(realHome, "Jarvis-latest"),
    path.join(realHome, "Applications"),
  ]);
  return protectedPaths.has(path.resolve(targetPath));
}

function manageLocalPath(params = {}, opts = {}) {
  const fsImpl = opts.fsImpl || fs;
  const action = String(params.action || "").toLowerCase().trim();
  if (!["mkdir", "copy", "move", "rename", "trash"].includes(action)) {
    return { ok: false, status: "FAILED", channel: "desktop-local", error: "Obsługiwane akcje: mkdir, copy, move, rename, trash." };
  }

  if (action === "mkdir") {
    const dest = resolveSafeHomeWriteTarget(params.path || params.destination || "", opts);
    if (!dest.ok) return dest;
    try {
      fsImpl.mkdirSync(dest.realTarget, { recursive: true });
      const st = fsImpl.statSync(dest.realTarget);
      if (!st.isDirectory()) {
        return { ok: false, status: "FAILED", channel: "desktop-local", error: `Ścieżka istnieje i nie jest katalogiem: ${dest.relPath}` };
      }
      return {
        ok: true,
        status: "SUCCESS",
        channel: "desktop-local",
        verified: true,
        action,
        path: dest.realTarget,
        relPath: dest.relPath,
        detail: `Katalog gotowy: ${dest.relPath}`,
      };
    } catch (err) {
      return { ok: false, status: "FAILED", channel: "desktop-local", error: err && err.message ? err.message : "Nie udało się utworzyć katalogu." };
    }
  }

  const src = resolveSafeHomePath(params.path || params.source || "", opts);
  if (!src.ok) return src;
  if (isProtectedRootEntry(src.realHome, src.realTarget, opts)) {
    return {
      ok: false,
      status: "PERMISSION_REQUIRED",
      channel: "desktop-local",
      error: `Główny katalog chroniony nie może zostać przeniesiony ani usunięty: ${src.relPath}`,
    };
  }

  if (action === "trash") {
    try {
      const trashRoot = path.join(src.realHome, ".local", "share", "Trash");
      const filesDir = path.join(trashRoot, "files");
      const infoDir = path.join(trashRoot, "info");
      fsImpl.mkdirSync(filesDir, { recursive: true });
      fsImpl.mkdirSync(infoDir, { recursive: true });
      const base = path.basename(src.realTarget);
      let trashName = base;
      let idx = 1;
      while (fsImpl.existsSync(path.join(filesDir, trashName)) || fsImpl.existsSync(path.join(infoDir, `${trashName}.trashinfo`))) {
        trashName = `${base}.${Date.now()}_${idx}`;
        idx += 1;
      }
      const trashedPath = path.join(filesDir, trashName);
      const infoPath = path.join(infoDir, `${trashName}.trashinfo`);
      const nowIso = new Date().toISOString().slice(0, 19);
      const infoContent = `[Trash Info]\nPath=${encodeURI(src.realTarget)}\nDeletionDate=${nowIso}\n`;
      fsImpl.writeFileSync(infoPath, infoContent, "utf8");
      try {
        fsImpl.renameSync(src.realTarget, trashedPath);
      } catch (err) {
        if (err && err.code === "EXDEV") {
          fsImpl.cpSync(src.realTarget, trashedPath, { recursive: true });
          fsImpl.rmSync(src.realTarget, { recursive: true, force: true });
        } else {
          try { fsImpl.unlinkSync(infoPath); } catch { /* ignore */ }
          throw err;
        }
      }
      return {
        ok: true,
        status: "SUCCESS",
        channel: "desktop-local",
        verified: true,
        action: "trash",
        originalPath: src.realTarget,
        trashedPath,
        trashInfoPath: infoPath,
        detail: `Przeniesiono do kosza systemowego: ${src.relPath} → ~/.local/share/Trash/files/${trashName}`,
      };
    } catch (err) {
      return {
        ok: false,
        status: err && err.code === "EACCES" ? "PERMISSION_REQUIRED" : "FAILED",
        channel: "desktop-local",
        error: err && err.message ? err.message : "Nie udało się przenieść elementu do kosza.",
      };
    }
  }

  // copy | move | rename
  let destRaw = String(params.destination || "").trim();
  if (action === "rename" && destRaw && !destRaw.includes("/") && !destRaw.includes("\\")) {
    destRaw = path.join(path.dirname(src.realTarget), destRaw);
  }
  const dest = resolveSafeHomeWriteTarget(destRaw, opts);
  if (!dest.ok) return dest;
  if (src.realTarget === dest.realTarget) {
    return { ok: false, status: "FAILED", channel: "desktop-local", error: "Ścieżka źródłowa i docelowa są identyczne." };
  }
  try {
    const parent = path.dirname(dest.realTarget);
    if (!fsImpl.existsSync(parent)) fsImpl.mkdirSync(parent, { recursive: true });
    if (action === "copy") {
      fsImpl.cpSync(src.realTarget, dest.realTarget, { recursive: true, force: false, errorOnExist: Boolean(params.noOverwrite) });
    } else {
      if (dest.exists && typeof opts.onBeforeModifyFile === "function") {
        try {
          opts.onBeforeModifyFile(dest.realTarget, { actionId: "desktop_files_move", tool: "desktop_files_move" });
        } catch {
          /* snapshot best-effort */
        }
      }
      try {
        fsImpl.renameSync(src.realTarget, dest.realTarget);
      } catch (err) {
        if (err && err.code === "EXDEV") {
          fsImpl.cpSync(src.realTarget, dest.realTarget, { recursive: true });
          fsImpl.rmSync(src.realTarget, { recursive: true, force: true });
        } else {
          throw err;
        }
      }
    }
    return {
      ok: true,
      status: "SUCCESS",
      channel: "desktop-local",
      verified: fsImpl.existsSync(dest.realTarget),
      action,
      sourcePath: src.realTarget,
      targetPath: dest.realTarget,
      relPath: dest.relPath,
      detail: `${action === "copy" ? "Skopiowano" : action === "rename" ? "Zmieniono nazwę" : "Przeniesiono"}: ${src.relPath} → ${dest.relPath}`,
    };
  } catch (err) {
    return {
      ok: false,
      status: err && err.code === "EACCES" ? "PERMISSION_REQUIRED" : "FAILED",
      channel: "desktop-local",
      error: err && err.message ? err.message : `Operacja ${action} nie powiodła się.`,
    };
  }
}

module.exports = {
  resolveXdgUserDir,
  resolveSafeHomePath,
  resolveSafeHomeWriteTarget,
  listLocalDir,
  searchLocalFiles,
  readLocalFile,
  writeLocalFile,
  manageLocalPath,
  isSensitiveEntry,
};
