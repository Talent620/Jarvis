"use strict";

/**
 * JARVIS 7.0 — Żywy Radar Aplikacji, Nowych Instalacji i Danych PC (`electron/pc-knowledge-radar.cjs`).
 *
 * Bezpieczny skaner tylko-do-odczytu:
 * - Zero powłoki shell (`execFile`, zero `sh -c`).
 * - Nigdy nie czyta zawartości `.env`, `.ssh`, `.gnupg`, haseł ani `node_modules`.
 * - Wykrywa nowo zainstalowane aplikacje (`.desktop`, Flatpak, Snap, `~/.local/bin`, `~/Applications`)
 *   przez porównanie z baseline w `userData/pc-apps-baseline.json` i emituje powiadomienie.
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

const SENSITIVE_NAME_RE = /^(?:\.env.*|\.ssh|\.gnupg|\.aws|\.netrc|node_modules|id_rsa.*|id_ed25519.*|\.git)$/i;

function getDefaultAppDirs(homeDir) {
  return [
    path.join(homeDir, ".local", "share", "applications"),
    "/usr/share/applications",
    "/var/lib/flatpak/exports/share/applications",
    "/var/lib/snapd/desktop/applications",
  ];
}

function getDefaultBinDirs(homeDir) {
  return [
    path.join(homeDir, ".local", "bin"),
    path.join(homeDir, "Applications"),
  ];
}

function parseDesktopFile(fullPath, fileName) {
  try {
    const raw = fs.readFileSync(fullPath, "utf8");
    const lines = raw.split(/\r?\n/);
    let inDesktopEntry = false;
    let name = "";
    let namePl = "";
    let exec = "";
    let comment = "";
    let categories = "";
    let noDisplay = false;
    let hidden = false;
    let type = "";

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      if (line.startsWith("[")) {
        inDesktopEntry = line === "[Desktop Entry]";
        continue;
      }
      if (!inDesktopEntry) continue;
      const eq = line.indexOf("=");
      if (eq < 0) continue;
      const key = line.slice(0, eq).trim();
      const val = line.slice(eq + 1).trim();
      if (key === "Name" && !name) name = val;
      else if (key === "Name[pl]" && !namePl) namePl = val;
      else if (key === "Exec" && !exec) exec = val;
      else if (key === "Comment" && !comment) comment = val;
      else if (key === "Categories" && !categories) categories = val;
      else if (key === "NoDisplay" && val.toLowerCase() === "true") noDisplay = true;
      else if (key === "Hidden" && val.toLowerCase() === "true") hidden = true;
      else if (key === "Type") type = val;
    }

    if (noDisplay || hidden || (type && type !== "Application")) return null;
    const displayName = namePl || name;
    if (!displayName || !exec) return null;
    const cleanExec = exec.replace(/\s+%[fFuUdDnNickvm]/g, "").trim();
    const id = `desktop:${fileName}`;
    return {
      id,
      name: displayName,
      englishName: name || displayName,
      exec: cleanExec,
      comment: comment.slice(0, 140),
      categories: categories.split(";").filter(Boolean).slice(0, 5),
      source: "desktop",
      desktopFile: fullPath,
    };
  } catch {
    return null;
  }
}

function scanBinApps(binDirs) {
  const out = [];
  const seen = new Set();
  for (const dir of binDirs) {
    try {
      if (!fs.existsSync(dir)) continue;
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const ent of entries) {
        if (!ent || !ent.name || ent.name.startsWith(".")) continue;
        const full = path.join(dir, ent.name);
        let st;
        try {
          st = fs.statSync(full);
        } catch {
          continue;
        }
        if (st.isDirectory()) {
          // Przejrzyj 1 poziom głęboko w ~/Applications (np. Antigravity/antigravity)
          try {
            const subEntries = fs.readdirSync(full, { withFileTypes: true });
            for (const sub of subEntries) {
              if (!sub || !sub.name || sub.name.startsWith(".")) continue;
              const subFull = path.join(full, sub.name);
              try {
                const sst = fs.statSync(subFull);
                if (sst.isFile() && (/\.appimage$/i.test(sub.name) || (sst.mode & 0o111) !== 0)) {
                  const id = `bin:${sub.name.toLowerCase()}`;
                  if (seen.has(id)) continue;
                  seen.add(id);
                  out.push({
                    id,
                    name: sub.name.replace(/\.AppImage$/i, ""),
                    englishName: sub.name,
                    exec: subFull,
                    comment: `Lokalny program z ${path.basename(dir)}/${ent.name}`,
                    categories: ["Local"],
                    source: /\.appimage$/i.test(sub.name) ? "appimage" : "local-bin",
                    installedAtMs: Math.floor(sst.mtimeMs),
                  });
                }
              } catch { /* ignore */ }
            }
          } catch { /* ignore */ }
          continue;
        }
        if (!st.isFile()) continue;
        const isExec = (st.mode & 0o111) !== 0 || /\.appimage$/i.test(ent.name);
        if (!isExec) continue;
        const id = `bin:${ent.name.toLowerCase()}`;
        if (seen.has(id)) continue;
        seen.add(id);
        out.push({
          id,
          name: ent.name.replace(/\.AppImage$/i, ""),
          englishName: ent.name,
          exec: full,
          comment: `Program użytkownika z ${path.basename(dir)}`,
          categories: ["Local"],
          source: /\.appimage$/i.test(ent.name) ? "appimage" : "local-bin",
          installedAtMs: Math.floor(st.mtimeMs),
        });
      }
    } catch { /* ignore */ }
  }
  return out;
}

function readRecentDpkgInstalls(dpkgLogPath = "/var/log/dpkg.log", limit = 20) {
  try {
    if (!fs.existsSync(dpkgLogPath)) return [];
    const st = fs.statSync(dpkgLogPath);
    const readBytes = Math.min(st.size, 256 * 1024);
    const fd = fs.openSync(dpkgLogPath, "r");
    let tail = "";
    try {
      const buf = Buffer.alloc(readBytes);
      fs.readSync(fd, buf, 0, readBytes, Math.max(0, st.size - readBytes));
      tail = buf.toString("utf8");
    } finally {
      fs.closeSync(fd);
    }
    const found = [];
    const lines = tail.split(/\r?\n/);
    for (let i = lines.length - 1; i >= 0 && found.length < limit; i--) {
      const line = lines[i];
      const m = line.match(/^(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})\s+status\s+installed\s+([^\s:]+)(?::[^\s]+)?\s+(\S+)/);
      if (m) {
        found.push({ at: m[1], pkg: m[2], version: m[3] });
      }
    }
    return found;
  } catch {
    return [];
  }
}

function scanUserWorkspace(homeDir, maxPerDir = 25) {
  const dirsToScan = [
    { key: "MojeDane", dir: path.join(homeDir, "MojeDane") },
    { key: "Pulpit", dir: path.join(homeDir, "Pulpit") },
    { key: "Desktop", dir: path.join(homeDir, "Desktop") },
    { key: "Dokumenty", dir: path.join(homeDir, "Dokumenty") },
    { key: "Documents", dir: path.join(homeDir, "Documents") },
    { key: "Pobrane", dir: path.join(homeDir, "Pobrane") },
    { key: "Downloads", dir: path.join(homeDir, "Downloads") },
  ];
  const folders = {};
  const gitRepos = [];

  try {
    const homeEntries = fs.readdirSync(homeDir, { withFileTypes: true });
    for (const ent of homeEntries) {
      if (!ent || !ent.isDirectory() || ent.name.startsWith(".") || SENSITIVE_NAME_RE.test(ent.name)) continue;
      const full = path.join(homeDir, ent.name);
      if (fs.existsSync(path.join(full, ".git"))) {
        gitRepos.push({ name: ent.name, path: full });
      }
    }
  } catch { /* ignore */ }

  const seenDir = new Set();
  for (const item of dirsToScan) {
    try {
      if (!fs.existsSync(item.dir)) continue;
      const real = fs.realpathSync(item.dir);
      if (seenDir.has(real)) continue;
      seenDir.add(real);
      const entries = fs.readdirSync(item.dir, { withFileTypes: true });
      const rows = [];
      for (const ent of entries) {
        if (!ent || !ent.name || ent.name.startsWith(".") || SENSITIVE_NAME_RE.test(ent.name)) continue;
        const full = path.join(item.dir, ent.name);
        try {
          const st = fs.statSync(full);
          rows.push({
            name: ent.name,
            kind: ent.isDirectory() ? "dir" : "file",
            size: st.isFile() ? st.size : 0,
            modifiedAt: Math.floor(st.mtimeMs),
          });
        } catch { /* ignore */ }
      }
      rows.sort((a, b) => b.modifiedAt - a.modifiedAt);
      folders[item.key] = rows.slice(0, maxPerDir);
    } catch { /* ignore */ }
  }

  return { folders, gitRepos: gitRepos.slice(0, 20) };
}

function getDirsSignature(dirs) {
  const parts = [];
  for (const dir of dirs) {
    try {
      if (!fs.existsSync(dir)) {
        parts.push(`${dir}:0`);
        continue;
      }
      const st = fs.statSync(dir);
      const count = fs.readdirSync(dir).length;
      parts.push(`${dir}:${Math.floor(st.mtimeMs)}:${count}`);
    } catch {
      parts.push(`${dir}:err`);
    }
  }
  return parts.join("|");
}

function createPcKnowledgeRadar(opts = {}) {
  const homeDir = opts.homeDir || os.homedir() || "/";
  const userDataDir = opts.userDataDir || path.join(homeDir, ".config", "jarvis");
  const appDirs = opts.appDirs || getDefaultAppDirs(homeDir);
  const binDirs = opts.binDirs || getDefaultBinDirs(homeDir);
  const dpkgLogPath = opts.dpkgLogPath || "/var/log/dpkg.log";
  const baselinePath = path.join(userDataDir, "pc-apps-baseline.json");
  const onNewApps = typeof opts.onNewApps === "function" ? opts.onNewApps : null;

  let lastScan = null;
  let lastWatchSig = "";
  let watchTimer = null;

  function readBaseline() {
    try {
      if (!fs.existsSync(baselinePath)) return null;
      const parsed = JSON.parse(fs.readFileSync(baselinePath, "utf8"));
      return parsed && Array.isArray(parsed.appIds) ? new Set(parsed.appIds.map(String)) : null;
    } catch {
      return null;
    }
  }

  function writeBaseline(ids) {
    try {
      fs.mkdirSync(path.dirname(baselinePath), { recursive: true });
      const tmp = `${baselinePath}.tmp`;
      fs.writeFileSync(
        tmp,
        JSON.stringify({ updatedAt: Date.now(), appIds: Array.from(ids).sort() }, null, 2),
        { encoding: "utf8", mode: 0o600 },
      );
      fs.renameSync(tmp, baselinePath);
    } catch { /* ignore */ }
  }

  function scan(scanOpts = {}) {
    const byId = new Map();
    for (const dir of appDirs) {
      try {
        if (!fs.existsSync(dir)) continue;
        const files = fs.readdirSync(dir);
        for (const fileName of files) {
          if (!fileName.endsWith(".desktop")) continue;
          const parsed = parseDesktopFile(path.join(dir, fileName), fileName);
          if (parsed && !byId.has(parsed.id)) byId.set(parsed.id, parsed);
        }
      } catch { /* ignore */ }
    }
    for (const app of scanBinApps(binDirs)) {
      if (!byId.has(app.id)) byId.set(app.id, app);
    }

    const apps = Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name, "pl"));
    const currentIds = new Set(apps.map((a) => a.id));
    const prevIds = readBaseline();
    const newlyInstalledApps = [];
    if (prevIds) {
      for (const app of apps) {
        if (!prevIds.has(app.id)) newlyInstalledApps.push(app);
      }
    }
    if (!prevIds || newlyInstalledApps.length > 0 || scanOpts.forceSaveBaseline) {
      writeBaseline(currentIds);
    }

    const recentPackages = readRecentDpkgInstalls(dpkgLogPath, 20);
    const workspace = scanUserWorkspace(homeDir, 25);

    const summaryLines = [
      `Zainstalowane aplikacje: ${apps.length}`,
      newlyInstalledApps.length > 0
        ? `Nowo wykryte: ${newlyInstalledApps.map((a) => a.name).slice(0, 8).join(", ")}`
        : "",
      workspace.gitRepos.length > 0
        ? `Repozytoria Git: ${workspace.gitRepos.map((r) => r.name).slice(0, 8).join(", ")}`
        : "",
    ].filter(Boolean);

    const result = {
      ok: true,
      scannedAt: Date.now(),
      totalApps: apps.length,
      apps,
      newlyInstalledApps,
      recentPackages,
      workspace,
      summary: summaryLines.join(" · "),
    };
    lastScan = result;

    if (newlyInstalledApps.length > 0 && onNewApps && !scanOpts.silent) {
      try {
        onNewApps(newlyInstalledApps, result);
      } catch { /* ignore */ }
    }
    return result;
  }

  function findApp(query) {
    const data = lastScan || scan({ silent: true });
    const q = String(query || "").toLowerCase().trim();
    if (!q) return null;
    const exact = data.apps.find(
      (a) => a.name.toLowerCase() === q || a.englishName.toLowerCase() === q || path.basename(a.exec.split(/\s+/)[0] || "").toLowerCase() === q,
    );
    if (exact) return exact;
    return data.apps.find(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.englishName.toLowerCase().includes(q) ||
        a.exec.toLowerCase().includes(q) ||
        a.comment.toLowerCase().includes(q),
    ) || null;
  }

  function launchSmart(query) {
    const hit = findApp(query);
    if (!hit) {
      return { ok: false, error: `Nie znaleziono aplikacji „${query}” w radarze zainstalowanych programów.` };
    }
    const tokens = [];
    const execStr = hit.exec;
    const re = /"([^"]+)"|'([^']+)'|(\S+)/g;
    let m;
    while ((m = re.exec(execStr)) !== null) {
      tokens.push(m[1] || m[2] || m[3]);
    }
    const bin = tokens[0];
    const args = tokens.slice(1);
    if (!bin) return { ok: false, error: `Nieprawidłowe polecenie Exec dla „${hit.name}”.` };
    try {
      const child = spawn(bin, args, {
        detached: true,
        stdio: "ignore",
        env: { ...process.env, DISPLAY: process.env.DISPLAY || ":0" },
      });
      child.on("error", () => {});
      child.unref();
      return { ok: true, app: hit, pid: child.pid || null, message: `Uruchomiono ${hit.name} (${bin}).` };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  }

  function startWatcher(intervalMs = 45_000) {
    if (watchTimer) return;
    const allDirs = [...appDirs, ...binDirs];
    lastWatchSig = getDirsSignature(allDirs);
    watchTimer = setInterval(() => {
      const nextSig = getDirsSignature(allDirs);
      if (nextSig !== lastWatchSig) {
        lastWatchSig = nextSig;
        scan({ silent: false });
      }
    }, Math.max(10_000, intervalMs));
    if (watchTimer.unref) watchTimer.unref();
  }

  function stopWatcher() {
    if (watchTimer) {
      clearInterval(watchTimer);
      watchTimer = null;
    }
  }

  return {
    scan,
    findApp,
    launchSmart,
    startWatcher,
    stopWatcher,
    getLastScan: () => lastScan,
  };
}

module.exports = {
  createPcKnowledgeRadar,
  parseDesktopFile,
};
