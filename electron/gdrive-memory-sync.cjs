"use strict";

/**
 * JARVIS 7.0 — Autonomiczna Synchronizacja Pamięci na Google Drive (`JARVIS_Autonomous_Memory_Vault`).
 *
 * Zasady bezpieczeństwa:
 * - Zero powłoki shell (`execFile("gdrive", [...])` odporny na command injection).
 * - Bezwzględna redakcja wszystkich sekretów z `mainEnvVault` oraz wzorców kluczy API PRZED zapisem.
 * - Pliki robocze zapisywane wyłącznie w RAM (`/dev/shm/jarvis-runtime`, `0700`) i usuwane po użyciu.
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { ensureRamRuntimeDir } = require("./main-env-vault.cjs");

const DEFAULT_VAULT_FOLDER_NAME = "JARVIS_Autonomous_Memory_Vault";
const DEFAULT_STATE_FILE_NAME = "jarvis-memory-state.json";
const DEFAULT_SQLITE_FILE_NAME = "memory.sqlite";
const DEFAULT_QUOTA_PROJECT = "quantum-flow-497601-p7";

const SECRET_PATTERN_RE =
  /(?:nvapi-[A-Za-z0-9_-]{16,}|xai-[A-Za-z0-9_-]{16,}|csk-[A-Za-z0-9_-]{16,}|mstrl_[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|ya29\.[0-9A-Za-z_.-]{20,}|1\/\/[0-9A-Za-z_-]{20,}|__jarvis_main_vault__:[a-z]+:\d+)/g;

function defaultExecGdrive(args, timeoutMs = 25000) {
  return new Promise((resolve) => {
    execFile(
      "gdrive",
      args,
      { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout, stderr) => {
        resolve({
          ok: !err,
          stdout: String(stdout || ""),
          stderr: String(stderr || ""),
          error: err ? String(err.message || err) : "",
        });
      },
    );
  });
}

function parseJsonSafe(raw) {
  try {
    return JSON.parse(String(raw || ""));
  } catch {
    return null;
  }
}

function extractDriveItems(rawStdout) {
  const parsed = parseJsonSafe(rawStdout);
  if (Array.isArray(parsed)) return parsed;
  if (parsed && Array.isArray(parsed.files)) return parsed.files;
  if (parsed && Array.isArray(parsed.items)) return parsed.items;
  return [];
}

function extractDriveId(rawStdout) {
  const parsed = parseJsonSafe(rawStdout);
  if (parsed && typeof parsed === "object" && typeof parsed.id === "string" && parsed.id.trim()) {
    return parsed.id.trim();
  }
  const m = String(rawStdout || "").match(/(?:ID|id)[:=\s]+"?([A-Za-z0-9_-]{15,})"?/);
  return m ? m[1] : "";
}

function sanitizeMemoryText(text, mainEnvVault) {
  let out = String(text || "");
  if (mainEnvVault && typeof mainEnvVault.redactText === "function") {
    out = mainEnvVault.redactText(out);
  }
  out = out.replace(SECRET_PATTERN_RE, "[REDACTED]");
  return out;
}

function hasRawEnvSecret(text, mainEnvVault) {
  if (!mainEnvVault || typeof mainEnvVault.getLoadedSecrets !== "function") return false;
  const secrets = mainEnvVault.getLoadedSecrets();
  if (!Array.isArray(secrets)) return false;
  for (const s of secrets) {
    if (typeof s === "string" && s.length >= 10 && text.includes(s)) return true;
  }
  return false;
}

function countMemoryRecords(snapshot) {
  if (!snapshot || typeof snapshot !== "object") return 0;
  const keys = ["memory", "notes", "tasks", "projects", "reminders", "journal", "leads", "user_lessons", "open_loops"];
  let total = 0;
  for (const k of keys) {
    if (Array.isArray(snapshot[k])) total += snapshot[k].length;
  }
  return total;
}

function createGdriveMemorySync(opts = {}) {
  const runGdrive = opts.execGdrive || defaultExecGdrive;
  const mainEnvVault = opts.mainEnvVault || null;
  const userDataDir = opts.userDataDir || path.join(os.homedir(), ".config", "jarvis");
  const sqliteSourcePath =
    opts.sqliteSourcePath || path.join(path.resolve(__dirname, ".."), ".jarvis-live", "memory.sqlite");
  const metaPath = path.join(userDataDir, "gdrive-memory-vault-meta.json");
  const folderName = opts.folderName || DEFAULT_VAULT_FOLDER_NAME;

  const getQuotaProject = () => {
    try {
      if (mainEnvVault && typeof mainEnvVault.getValues === "function") {
        const vals = mainEnvVault.getValues();
        if (vals && vals.COLAB_QUOTA_PROJECT) return String(vals.COLAB_QUOTA_PROJECT).trim();
      }
    } catch {
      /* ignore */
    }
    return String(process.env.COLAB_QUOTA_PROJECT || opts.quotaProject || DEFAULT_QUOTA_PROJECT).trim();
  };

  const readMeta = () => {
    try {
      if (!fs.existsSync(metaPath)) return {};
      const parsed = JSON.parse(fs.readFileSync(metaPath, "utf8"));
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  };

  const writeMeta = (next) => {
    try {
      fs.mkdirSync(path.dirname(metaPath), { recursive: true });
      const tmp = `${metaPath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { encoding: "utf8", mode: 0o600 });
      fs.renameSync(tmp, metaPath);
    } catch {
      /* ignore */
    }
  };

  const ensureFolderId = async (quotaProject) => {
    const meta = readMeta();
    if (meta.folderId) return meta.folderId;

    const listRes = await runGdrive([
      "readonly", "ls", "--max", "0", "--quota_project_id", quotaProject, "--json",
    ]);
    if (!listRes.ok) {
      throw new Error(listRes.stderr || listRes.error || "Nie udało się odczytać katalogu Google Drive.");
    }
    const items = extractDriveItems(listRes.stdout);
    const existing = items.find(
      (it) =>
        it &&
        it.name === folderName &&
        String(it.mimeType || "") === "application/vnd.google-apps.folder",
    );
    if (existing && existing.id) {
      writeMeta({ ...meta, folderId: existing.id });
      return String(existing.id);
    }

    const mkdirRes = await runGdrive([
      "mutate", "mkdir", folderName, "--quota_project_id", quotaProject, "--json",
    ]);
    if (!mkdirRes.ok) {
      throw new Error(mkdirRes.stderr || mkdirRes.error || `Nie udało się utworzyć folderu ${folderName}.`);
    }
    let folderId = extractDriveId(mkdirRes.stdout);
    if (!folderId) {
      const recheck = await runGdrive([
        "readonly", "ls", "--max", "0", "--quota_project_id", quotaProject, "--json",
      ]);
      const found = extractDriveItems(recheck.stdout).find(
        (it) => it && it.name === folderName && String(it.mimeType || "") === "application/vnd.google-apps.folder",
      );
      if (found && found.id) folderId = String(found.id);
    }
    if (!folderId) throw new Error(`Brak ID utworzonego folderu ${folderName}.`);
    writeMeta({ ...meta, folderId });
    return folderId;
  };

  const listFolderItems = async (folderId, quotaProject) => {
    const res = await runGdrive([
      "readonly", "ls", folderId, "--max", "0", "--quota_project_id", quotaProject, "--json",
    ]);
    if (!res.ok) return [];
    return extractDriveItems(res.stdout);
  };

  const status = async () => {
    const quotaProject = getQuotaProject();
    const meta = readMeta();
    try {
      const folderId = await ensureFolderId(quotaProject);
      const items = await listFolderItems(folderId, quotaProject);
      const stateItem = items.find((it) => it && it.name === DEFAULT_STATE_FILE_NAME);
      const sqliteItem = items.find((it) => it && it.name === DEFAULT_SQLITE_FILE_NAME);
      const nextMeta = {
        ...meta,
        folderId,
        fileId: stateItem ? String(stateItem.id) : meta.fileId || "",
        sqliteFileId: sqliteItem ? String(sqliteItem.id) : meta.sqliteFileId || "",
      };
      writeMeta(nextMeta);
      return {
        ok: true,
        connected: true,
        folderName,
        folderId,
        fileId: nextMeta.fileId || null,
        sqliteFileId: nextMeta.sqliteFileId || null,
        remoteModifiedTime: stateItem ? stateItem.modifiedTime || null : null,
        remoteSize: stateItem ? Number(stateItem.size || 0) : 0,
        lastSyncedAt: Number(meta.lastSyncedAt || 0) || null,
        recordsCount: Number(meta.lastRecordsCount || 0),
        quotaProject,
      };
    } catch (err) {
      return {
        ok: false,
        connected: false,
        folderName,
        folderId: meta.folderId || null,
        lastSyncedAt: Number(meta.lastSyncedAt || 0) || null,
        error: sanitizeMemoryText(err && err.message ? err.message : String(err), mainEnvVault),
      };
    }
  };

  const push = async (snapshot) => {
    const quotaProject = getQuotaProject();
    const safeObj = snapshot && typeof snapshot === "object" ? snapshot : {};
    const envelope = {
      schemaVersion: 1,
      source: "JARVIS 7.0 Ultimate Owner Edition",
      updatedAt: Date.now(),
      updatedAtIso: new Date().toISOString(),
      memory: Array.isArray(safeObj.memory) ? safeObj.memory : [],
      notes: Array.isArray(safeObj.notes) ? safeObj.notes : [],
      tasks: Array.isArray(safeObj.tasks) ? safeObj.tasks : [],
      projects: Array.isArray(safeObj.projects) ? safeObj.projects : [],
      reminders: Array.isArray(safeObj.reminders) ? safeObj.reminders : [],
      journal: Array.isArray(safeObj.journal) ? safeObj.journal : [],
      leads: Array.isArray(safeObj.leads) ? safeObj.leads : [],
      world: safeObj.world && typeof safeObj.world === "object" ? safeObj.world : {},
      user_lessons: Array.isArray(safeObj.user_lessons) ? safeObj.user_lessons : [],
      open_loops: Array.isArray(safeObj.open_loops) ? safeObj.open_loops : [],
      lifeCompass: safeObj.lifeCompass && typeof safeObj.lifeCompass === "object" ? safeObj.lifeCompass : null,
      safePrefs: safeObj.safePrefs && typeof safeObj.safePrefs === "object" ? safeObj.safePrefs : {},
    };

    const rawJson = JSON.stringify(envelope, null, 2);
    const cleanJson = sanitizeMemoryText(rawJson, mainEnvVault);
    if (hasRawEnvSecret(cleanJson, mainEnvVault)) {
      return { ok: false, error: "Zablokowano upload: wykryto niesanitowany sekret z .env." };
    }

    const ramDir = ensureRamRuntimeDir("gdrive-memory");
    const tmpJsonPath = path.join(ramDir.dir, DEFAULT_STATE_FILE_NAME);
    try {
      const folderId = await ensureFolderId(quotaProject);
      const items = await listFolderItems(folderId, quotaProject);
      const meta = readMeta();
      const existingState = items.find((it) => it && it.name === DEFAULT_STATE_FILE_NAME);
      const existingSqlite = items.find((it) => it && it.name === DEFAULT_SQLITE_FILE_NAME);

      fs.writeFileSync(tmpJsonPath, cleanJson, { encoding: "utf8", mode: 0o600 });

      let uploadRes;
      let fileId = existingState ? String(existingState.id) : "";
      if (fileId) {
        uploadRes = await runGdrive([
          "mutate", "update", fileId, tmpJsonPath, "--quota_project_id", quotaProject,
        ], 45000);
      } else {
        uploadRes = await runGdrive([
          "mutate", "upload", "--parent", folderId, tmpJsonPath, "--quota_project_id", quotaProject,
        ], 45000);
        if (uploadRes.ok) {
          fileId = extractDriveId(uploadRes.stdout);
          if (!fileId) {
            const refreshed = await listFolderItems(folderId, quotaProject);
            const found = refreshed.find((it) => it && it.name === DEFAULT_STATE_FILE_NAME);
            if (found && found.id) fileId = String(found.id);
          }
        }
      }
      if (!uploadRes.ok) {
        throw new Error(uploadRes.stderr || uploadRes.error || "Upload pamięci na Google Drive nie powiódł się.");
      }

      // Opcjonalna kopia `.jarvis-live/memory.sqlite` tylko gdy się zmieniła
      let sqliteFileId = existingSqlite ? String(existingSqlite.id) : meta.sqliteFileId || "";
      let sqliteSynced = false;
      try {
        if (fs.existsSync(sqliteSourcePath)) {
          const stat = fs.statSync(sqliteSourcePath);
          const sqliteSig = `${stat.size}:${Math.floor(stat.mtimeMs)}`;
          if (stat.size > 0 && stat.size <= 32 * 1024 * 1024 && (sqliteSig !== meta.lastSqliteSig || !sqliteFileId)) {
            const tmpSqlite = path.join(ramDir.dir, DEFAULT_SQLITE_FILE_NAME);
            fs.copyFileSync(sqliteSourcePath, tmpSqlite);
            try {
              const sqRes = sqliteFileId
                ? await runGdrive(["mutate", "update", sqliteFileId, tmpSqlite, "--quota_project_id", quotaProject], 45000)
                : await runGdrive(["mutate", "upload", "--parent", folderId, tmpSqlite, "--quota_project_id", quotaProject], 45000);
              if (sqRes.ok) {
                sqliteSynced = true;
                if (!sqliteFileId) {
                  sqliteFileId = extractDriveId(sqRes.stdout) || sqliteFileId;
                }
                meta.lastSqliteSig = sqliteSig;
              }
            } finally {
              try { if (fs.existsSync(tmpSqlite)) fs.unlinkSync(tmpSqlite); } catch { /* ignore */ }
            }
          }
        }
      } catch {
        /* nie blokuj głównego JSON */
      }

      const recordsCount = countMemoryRecords(envelope);
      const now = Date.now();
      writeMeta({
        ...meta,
        folderId,
        fileId,
        sqliteFileId,
        lastSyncedAt: now,
        lastRecordsCount: recordsCount,
      });

      return {
        ok: true,
        folderName,
        folderId,
        fileId: fileId || null,
        sqliteFileId: sqliteFileId || null,
        sqliteSynced,
        bytes: Buffer.byteLength(cleanJson, "utf8"),
        recordsCount,
        syncedAt: now,
        redactedChanged: cleanJson !== rawJson,
      };
    } catch (err) {
      return {
        ok: false,
        error: sanitizeMemoryText(err && err.message ? err.message : String(err), mainEnvVault),
      };
    } finally {
      try { if (fs.existsSync(tmpJsonPath)) fs.unlinkSync(tmpJsonPath); } catch { /* ignore */ }
    }
  };

  const pull = async () => {
    const quotaProject = getQuotaProject();
    const ramDir = ensureRamRuntimeDir("gdrive-memory");
    const tmpJsonPath = path.join(ramDir.dir, `pull_${Date.now()}_${DEFAULT_STATE_FILE_NAME}`);
    try {
      const folderId = await ensureFolderId(quotaProject);
      const items = await listFolderItems(folderId, quotaProject);
      const stateItem = items.find((it) => it && it.name === DEFAULT_STATE_FILE_NAME);
      if (!stateItem || !stateItem.id) {
        return { ok: true, found: false, folderName, folderId, snapshot: null };
      }
      const dlRes = await runGdrive([
        "readonly", "download", String(stateItem.id), "--output", tmpJsonPath, "--quota_project_id", quotaProject,
      ], 45000);
      if (!dlRes.ok || !fs.existsSync(tmpJsonPath)) {
        throw new Error(dlRes.stderr || dlRes.error || "Nie udało się pobrać pliku pamięci z Google Drive.");
      }
      const raw = fs.readFileSync(tmpJsonPath, "utf8");
      const snapshot = parseJsonSafe(raw);
      if (!snapshot || typeof snapshot !== "object") {
        throw new Error("Uszkodzony JSON pamięci pobrany z Google Drive.");
      }
      return {
        ok: true,
        found: true,
        folderName,
        folderId,
        fileId: String(stateItem.id),
        remoteModifiedTime: stateItem.modifiedTime || null,
        snapshot,
      };
    } catch (err) {
      return {
        ok: false,
        found: false,
        error: sanitizeMemoryText(err && err.message ? err.message : String(err), mainEnvVault),
      };
    } finally {
      try { if (fs.existsSync(tmpJsonPath)) fs.unlinkSync(tmpJsonPath); } catch { /* ignore */ }
    }
  };

  return {
    folderName,
    status,
    push,
    pull,
    sanitizeMemoryText: (text) => sanitizeMemoryText(text, mainEnvVault),
  };
}

module.exports = {
  DEFAULT_VAULT_FOLDER_NAME,
  DEFAULT_STATE_FILE_NAME,
  createGdriveMemorySync,
};
