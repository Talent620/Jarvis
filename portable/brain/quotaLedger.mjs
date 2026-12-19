/**
 * JARVIS Omni-Owner v3.2 — Trwały Ledger Limitów Darmowych API (`free_quota_ledger`)
 * oraz `probeFreeProviders()` (Faza 1).
 *
 * Przechowuje w `world-brain.sqlite` metryki RPM, RPD, TPM, `max_context_tokens`,
 * `cooldown_until`, `avg_latency_ms`, `success_rate` oraz `privacy_tier`.
 * Gwarantuje politykę kosztów 0.00 PLN (`cost_class = 'free'`).
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DEFAULT_FREE_MODELS = [
  {
    providerId: "gemini",
    modelId: "gemini-2.5-flash",
    privacyTier: "PUBLIC_FREE",
    rpmLimit: 15,
    rpdLimit: 300,
    tpmLimit: 250000,
    maxContextTokens: 1048576,
    probeUrl: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1",
    authType: "x-goog-api-key",
  },
  {
    providerId: "groq",
    modelId: "openai/gpt-oss-120b",
    privacyTier: "ZERO_RETENTION_API",
    rpmLimit: 10,
    rpdLimit: 100,
    tpmLimit: 8000,
    maxContextTokens: 131072,
    probeUrl: "https://api.groq.com/openai/v1/models",
    authType: "bearer",
  },
  {
    providerId: "openrouter",
    modelId: "google/gemma-4-31b-it:free",
    privacyTier: "PUBLIC_FREE",
    rpmLimit: 20,
    rpdLimit: 50,
    tpmLimit: 40000,
    maxContextTokens: 131072,
    probeUrl: "https://openrouter.ai/api/v1/auth/key",
    authType: "bearer",
  },
  {
    providerId: "nvidia",
    modelId: "meta/llama-3.3-70b-instruct",
    privacyTier: "PUBLIC_FREE",
    rpmLimit: 40,
    rpdLimit: 1000,
    tpmLimit: 120000,
    maxContextTokens: 131072,
    probeUrl: "https://integrate.api.nvidia.com/v1/models",
    authType: "bearer",
  },
  {
    providerId: "ollama",
    modelId: "qwen3.5:4b",
    privacyTier: "LOCAL_ONLY",
    rpmLimit: 120,
    rpdLimit: 50000,
    tpmLimit: 200000,
    maxContextTokens: 32768,
    probeUrl: "http://127.0.0.1:11434/api/tags",
    authType: "none",
  },
];

function parseDotEnv(filePath) {
  const out = {};
  try {
    if (!fs.existsSync(filePath)) return out;
    for (const raw of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq <= 0) continue;
      const k = line.slice(0, eq).trim().replace(/^export\s+/, "");
      let v = line.slice(eq + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      if (v) out[k] = v;
    }
  } catch {
    /* ignoruj */
  }
  return out;
}

function parseHeaderMs(headers = {}, now = Date.now(), status = 200) {
  const getH = (name) => {
    const lower = name.toLowerCase();
    for (const [k, v] of Object.entries(headers || {})) {
      if (k.toLowerCase() === lower && v !== undefined && v !== null) return String(v);
    }
    return null;
  };
  const ra = getH("retry-after");
  if (ra) {
    if (/^\d+(?:\.\d+)?$/.test(ra.trim())) return now + Math.round(parseFloat(ra) * 1000);
    const parsedDate = Date.parse(ra);
    if (!Number.isNaN(parsedDate)) return Math.max(now, parsedDate);
  }
  for (const hName of ["x-ratelimit-reset-requests", "x-ratelimit-reset-tokens", "x-ratelimit-reset"]) {
    const raw = getH(hName);
    if (!raw) continue;
    const remName = hName.replace("reset", "remaining");
    const remRaw = getH(remName);
    if (remRaw !== null && Number(remRaw) > 0 && status < 400) continue;
    if (/^\d{12,}$/.test(raw.trim())) return Math.max(now, parseInt(raw, 10));
    if (/^\d+(?:\.\d+)?$/.test(raw.trim())) return now + Math.round(parseFloat(raw) * 1000);
    const m = raw.match(/(\d+(?:\.\d+)?)(ms|s|m|h)/i);
    if (m) {
      const val = parseFloat(m[1]);
      const mult = m[2] === "ms" ? 1 : m[2] === "s" ? 1000 : m[2] === "m" ? 60000 : 3600000;
      return now + Math.round(val * mult);
    }
  }
  if (status === 429) return now + 60000;
  if (status === 413) return now + 15000;
  return 0;
}

export function createQuotaLedger(db) {
  async function init() {
    await db.exec(`
      CREATE TABLE IF NOT EXISTS free_quota_ledger (
        provider_id TEXT NOT NULL,
        model_id TEXT NOT NULL,
        cost_class TEXT NOT NULL DEFAULT 'free',
        privacy_tier TEXT NOT NULL DEFAULT 'PUBLIC_FREE',
        rpm_limit INTEGER NOT NULL DEFAULT 15,
        rpm_used INTEGER NOT NULL DEFAULT 0,
        rpd_limit INTEGER NOT NULL DEFAULT 100,
        rpd_used INTEGER NOT NULL DEFAULT 0,
        tpm_limit INTEGER NOT NULL DEFAULT 30000,
        tpm_estimated INTEGER NOT NULL DEFAULT 0,
        max_context_tokens INTEGER NOT NULL DEFAULT 32768,
        cooldown_until INTEGER NOT NULL DEFAULT 0,
        quota_precision TEXT NOT NULL DEFAULT 'ESTIMATED',
        avg_latency_ms REAL NOT NULL DEFAULT 0,
        success_rate REAL NOT NULL DEFAULT 1.0,
        total_calls INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'NEEDS_AUTHORIZATION',
        last_error TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (provider_id, model_id)
      );
    `);
    await seedFromCatalog();
  }

  async function seedFromCatalog() {
    const nowIso = new Date().toISOString();
    return db.transaction((tx) => {
      for (const m of DEFAULT_FREE_MODELS) {
        tx.run(
          `INSERT OR IGNORE INTO free_quota_ledger
           (provider_id, model_id, cost_class, privacy_tier, rpm_limit, rpd_limit, tpm_limit, max_context_tokens, status, updated_at)
           VALUES (?, ?, 'free', ?, ?, ?, ?, ?, ?, ?)`,
          m.providerId,
          m.modelId,
          m.privacyTier,
          m.rpmLimit,
          m.rpdLimit,
          m.tpmLimit,
          m.maxContextTokens,
          m.providerId === "ollama" ? "NEEDS_CONFIGURATION" : "NEEDS_AUTHORIZATION",
          nowIso,
        );
      }
      return true;
    });
  }

  async function recordCallOutcome({
    providerId,
    modelId,
    costClass = "free",
    statusCode = 200,
    headers = {},
    tokens = 0,
    latencyMs = 0,
    error = "",
    now = Date.now(),
  }) {
    if (costClass !== "free") {
      const err = new Error("BLOKADA_0_PLN: Odrzucono zapis płatnego dostawcy w free_quota_ledger.");
      err.code = "PAID_API_FORBIDDEN";
      throw err;
    }
    const cooldown = parseHeaderMs(headers, now, statusCode);
    const hasExactHeaders = Object.keys(headers || {}).some((h) => h.toLowerCase().includes("ratelimit") || h.toLowerCase() === "retry-after");
    const ok = statusCode >= 200 && statusCode < 400;

    return db.transaction((tx) => {
      const existing = tx.get(
        "SELECT * FROM free_quota_ledger WHERE provider_id = ? AND model_id = ?",
        providerId,
        modelId,
      );
      const prevCalls = existing ? Number(existing.total_calls) : 0;
      const prevSuccessCount = existing ? Math.round(Number(existing.success_rate) * prevCalls) : 0;
      const nextCalls = prevCalls + 1;
      const nextSuccessRate = Number(((prevSuccessCount + (ok ? 1 : 0)) / nextCalls).toFixed(4));
      const prevLat = existing ? Number(existing.avg_latency_ms) : 0;
      const nextLat = latencyMs > 0 ? Number((((prevLat * prevCalls) + latencyMs) / nextCalls).toFixed(2)) : prevLat;
      const precision = hasExactHeaders ? "EXACT" : existing ? existing.quota_precision : "ESTIMATED";
      const nextStatus =
        ok
          ? "ACTIVE_VERIFIED"
          : statusCode === 401 || statusCode === 403
            ? "NEEDS_AUTHORIZATION"
            : statusCode === 429 || statusCode === 413
              ? "COOLDOWN"
              : "ERROR";

      tx.run(
        `INSERT INTO free_quota_ledger
         (provider_id, model_id, cost_class, privacy_tier, rpm_used, rpd_used, tpm_estimated, cooldown_until, quota_precision, avg_latency_ms, success_rate, total_calls, status, last_error, updated_at)
         VALUES (?, ?, 'free', 'PUBLIC_FREE', 1, 1, ?, ?, ?, ?, ?, 1, ?, ?, ?)
         ON CONFLICT(provider_id, model_id) DO UPDATE SET
           rpm_used = rpm_used + 1,
           rpd_used = rpd_used + 1,
           tpm_estimated = tpm_estimated + excluded.tpm_estimated,
           cooldown_until = CASE WHEN excluded.cooldown_until > cooldown_until THEN excluded.cooldown_until ELSE cooldown_until END,
           quota_precision = excluded.quota_precision,
           avg_latency_ms = excluded.avg_latency_ms,
           success_rate = excluded.success_rate,
           total_calls = total_calls + 1,
           status = excluded.status,
           last_error = excluded.last_error,
           updated_at = excluded.updated_at`,
        providerId,
        modelId,
        Math.max(0, Number(tokens) || 0),
        cooldown,
        precision,
        nextLat,
        nextSuccessRate,
        nextStatus,
        ok ? null : String(error || `HTTP ${statusCode}`).slice(0, 200),
        new Date(now).toISOString(),
      );
      return tx.get("SELECT * FROM free_quota_ledger WHERE provider_id = ? AND model_id = ?", providerId, modelId);
    });
  }

  async function canHarvesterConsume(providerId, modelId, { reserveRatio = 0.35, tokens = 500, now = Date.now() } = {}) {
    const row = await db.get(
      "SELECT * FROM free_quota_ledger WHERE provider_id = ? AND model_id = ?",
      providerId,
      modelId,
    );
    if (!row) return { allowed: false, reason: "UNKNOWN_MODEL_LEDGER" };
    if (row.cost_class !== "free") return { allowed: false, reason: "PAID_API_FORBIDDEN" };
    if (Number(row.cooldown_until) > now) return { allowed: false, reason: "IN_COOLDOWN", cooldownUntil: row.cooldown_until };

    const minRpm = Math.ceil(row.rpm_limit * reserveRatio);
    const minRpd = Math.ceil(row.rpd_limit * reserveRatio);
    const minTpm = Math.ceil(row.tpm_limit * reserveRatio);
    if (row.rpm_limit - (row.rpm_used + 1) < minRpm || row.rpd_limit - (row.rpd_used + 1) < minRpd) {
      return { allowed: false, reason: "RESERVE_35_PCT_PROTECTED" };
    }
    if (row.tpm_limit - (row.tpm_estimated + tokens) < minTpm) {
      return { allowed: false, reason: "RESERVE_35_PCT_TPM_PROTECTED" };
    }
    return { allowed: true, reason: "HARVESTER_BUDGET_OK" };
  }

  async function getSnapshot() {
    const rows = await db.all(
      "SELECT * FROM free_quota_ledger ORDER BY CASE status WHEN 'ACTIVE_VERIFIED' THEN 0 WHEN 'COOLDOWN' THEN 1 ELSE 2 END, provider_id, model_id",
    );
    return rows;
  }

  /**
   * Lekki ping autoryzacyjny (0.00 PLN, bez obciążania limitów rozmów) dla kluczy darmowych dostawców.
   */
  async function probeFreeProviders({ envValues, fetchImpl = fetch, timeoutMs = 4000 } = {}) {
    const isIsolatedVitest = Boolean(process.env.VITEST) && !envValues;
    const mergedEnv = isIsolatedVitest
      ? {}
      : {
          ...parseDotEnv(path.join(os.homedir(), ".config", "jarvis", ".env")),
          ...process.env,
          ...(envValues || {}),
        };
    const keyMap = {
      gemini: mergedEnv.GEMINI_API_KEY || mergedEnv.GEMINI_API_KEYS?.split(/[\n,;]+/)[0] || "",
      groq: mergedEnv.GROQ_API_KEY || "",
      openrouter: mergedEnv.OPENROUTER_API_KEY || "",
      nvidia: mergedEnv.NVIDIA_API_KEY || mergedEnv.NVIDIA_API_KEYS?.split(/[\n,;]+/)[0] || "",
      ollama: "__local__",
    };

    const results = [];
    for (const m of DEFAULT_FREE_MODELS) {
      const apiKey = String(keyMap[m.providerId] || "").trim();
      if (!apiKey) {
        await db.run(
          "UPDATE free_quota_ledger SET status = 'NEEDS_AUTHORIZATION', last_error = ?, updated_at = ? WHERE provider_id = ? AND model_id = ?",
          "Brak klucza API w Sejfie lub .env",
          new Date().toISOString(),
          m.providerId,
          m.modelId,
        );
        results.push({ providerId: m.providerId, modelId: m.modelId, status: "NEEDS_AUTHORIZATION", detail: "Brak klucza (0 zł)" });
        continue;
      }

      const headers = {};
      if (m.authType === "bearer") headers.Authorization = `Bearer ${apiKey}`;
      else if (m.authType === "x-goog-api-key") headers["x-goog-api-key"] = apiKey;

      const t0 = Date.now();
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), timeoutMs);
      try {
        const res = await fetchImpl(m.probeUrl, { method: "GET", headers, signal: ac.signal });
        const latencyMs = Math.max(1, Date.now() - t0);
        const hObj = {};
        if (res.headers && typeof res.headers.forEach === "function") {
          res.headers.forEach((v, k) => {
            hObj[k] = v;
          });
        }
        if (m.providerId === "ollama" && res.ok) {
          let modelsCount = 0;
          try {
            const payload = await res.json();
            modelsCount = Array.isArray(payload?.models) ? payload.models.length : 0;
          } catch {
            modelsCount = 0;
          }
          const st = modelsCount > 0 ? "ACTIVE_VERIFIED" : "NEEDS_CONFIGURATION";
          const note = modelsCount > 0 ? `Demon Ollama gotowy (${modelsCount} modeli)` : "Demon Ollama działa (0 pobranych modeli)";
          await db.run(
            "UPDATE free_quota_ledger SET status = ?, avg_latency_ms = ?, last_error = ?, updated_at = ? WHERE provider_id = ? AND model_id = ?",
            st,
            latencyMs,
            modelsCount > 0 ? null : note,
            new Date().toISOString(),
            m.providerId,
            m.modelId,
          );
          results.push({ providerId: m.providerId, modelId: m.modelId, status: st, latencyMs, detail: note });
        } else {
          const updated = await recordCallOutcome({
            providerId: m.providerId,
            modelId: m.modelId,
            costClass: "free",
            statusCode: res.status,
            headers: hObj,
            tokens: 0,
            latencyMs,
            error: res.ok ? "" : `HTTP ${res.status}`,
          });
          results.push({
            providerId: m.providerId,
            modelId: m.modelId,
            status: updated.status,
            latencyMs,
            detail: res.ok ? "Klucz zweryfikowany (ACTIVE_VERIFIED)" : `HTTP ${res.status}`,
          });
        }
      } catch (err) {
        const msg = err?.name === "AbortError" ? "TIMEOUT" : String(err?.message || "NETWORK_ERROR").slice(0, 120);
        await db.run(
          "UPDATE free_quota_ledger SET status = 'UNAVAILABLE', last_error = ?, updated_at = ? WHERE provider_id = ? AND model_id = ?",
          msg,
          new Date().toISOString(),
          m.providerId,
          m.modelId,
        );
        results.push({ providerId: m.providerId, modelId: m.modelId, status: "UNAVAILABLE", detail: msg });
      } finally {
        clearTimeout(timer);
      }
    }
    return { checkedAt: new Date().toISOString(), results };
  }

  return { init, seedFromCatalog, recordCallOutcome, canHarvesterConsume, getSnapshot, probeFreeProviders };
}
