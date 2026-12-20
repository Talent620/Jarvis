/**
 * JARVIS CredentialVault + GeminiKeyPool + SilentTokenRefresher
 *
 * Centralny skarbiec poświadczeń dla Zero-Touch Autonomous AI Gateway:
 *  - Hydratuje klucze z `.env` (przez bezpieczny Electron IPC / Node env / Vite `VITE_*`) oraz `store.settings`.
 *  - Zarządza rotacją puli wielu kluczy (w szczególności `GEMINI_API_KEYS=key1,key2,...`) w trybie
 *    round-robin ze śledzeniem RPM/RPD i stanów `ACTIVE` / `RATE_LIMITED` / `INVALID_AUTH` / `NO_CREDITS`.
 *  - Uruchamia `SilentTokenRefresher`, który co 60 s w tle odświeża wygasające sesje OAuth
 *    na 5 minut przed wygaśnięciem (`exp - 300s`) — bez żadnych wyskakujących okienek logowania.
 *
 * ES2019 / Chrome 79 safe — zero lookbehind i zero Unicode property escapes.
 */

import { store } from "./store";
import { isMainVaultHandle, keyList, parseKeys, registerEnvKeySource, ZERO_KEY_SENTINEL } from "./keys";
import { registerSecretForRedaction } from "./aiHelpers";
import { keyFingerprint } from "./autocore/health";
import { dedupe } from "./resilience";
import type { ProviderId } from "./providers/types";

export type CredentialStatus = "ACTIVE" | "RATE_LIMITED" | "INVALID_AUTH" | "NO_CREDITS" | "BILLING_QUARANTINE";

export interface VaultProviderMeta {
  provider: ProviderId;
  hasKey: boolean;
  poolSize: number;
  maskedHints: string[];
  keyHashesSha256?: string[];
  handles: string[];
  status: string;
}

export interface CredentialVaultConfig {
  maxDailyBudgetUsd: number;
  colabTailscaleHost: string;
  colabHeartbeatUrl: string;
  colabHeartbeatPath: string;
  ollamaUrl: string;
  colabQuotaProject?: string;
  colabRefreshToken?: string;
  colabClientId?: string;
  colabClientSecret?: string;
}

export interface KeyPoolState {
  key: string;
  fingerprint: string;
  provider: ProviderId;
  source: "env" | "settings" | "studio";
  status: CredentialStatus;
  cooldownUntil: number;
  rpmTimestamps: number[];
  rpdCount: number;
  rpdDay: string;
  lastError?: string;
}

export interface EnvAuditItem {
  name: string;
  active: boolean;
  count: number;
  source: "env" | "settings" | "none";
}

export interface RefreshableTokenSpec {
  provider?: string;
  getToken: () => { token: string; expiresAtMs?: number } | null;
  refresh: () => Promise<{ token: string; expiresAtMs?: number } | null>;
}

const DEFAULT_DAILY_BUDGET_USD = 2.0;
const REFRESH_CHECK_INTERVAL_MS = 60_000;
const REFRESH_LEAD_TIME_MS = 300_000; // 5 minut przed exp (exp - 300s)
const NO_CREDITS_COOLDOWN_MS = 30 * 60_000; // 30 minut

const DEFAULT_FREE_RPM_LIMIT = 15;
const DEFAULT_FREE_RPD_LIMIT = 1500;

let vaultHydrated = false;
let hydratedEnvKeys: Partial<Record<ProviderId, string[]>> = {};
let hydratedVaultMeta: Partial<Record<ProviderId, VaultProviderMeta>> = {};
let envFilesLoaded: string[] = [];
let cachedConfig: CredentialVaultConfig = {
  maxDailyBudgetUsd: DEFAULT_DAILY_BUDGET_USD,
  colabTailscaleHost: "",
  colabHeartbeatUrl: "",
  colabHeartbeatPath: "",
  ollamaUrl: "",
};

const keyStates = new Map<string, KeyPoolState>();
const roundRobinCursor = new Map<ProviderId, number>();
const refreshRegistry = new Map<string, RefreshableTokenSpec>();
let refresherTimer: ReturnType<typeof setInterval> | null = null;
let googleOAuthSpecRegistered = false;

function stateKey(provider: ProviderId, key: string): string {
  return `${provider}::${keyFingerprint(key)}`;
}

function todayIsoDay(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

function readNodeProcessEnv(): Record<string, string | undefined> {
  try {
    const g = globalThis as { process?: { env?: Record<string, string | undefined> } };
    return g.process?.env || {};
  } catch {
    return {};
  }
}

function readViteImportMetaEnv(): Record<string, string | undefined> {
  try {
    return ((import.meta as { env?: Record<string, string | undefined> })?.env) || {};
  } catch {
    return {};
  }
}

function splitEnvKeysRaw(raw: string | undefined): string[] {
  return parseKeys(String(raw || ""));
}

function pickFirstNonEmpty(...vals: Array<string | undefined>): string {
  for (const v of vals) {
    const s = String(v || "").trim();
    if (s) return s;
  }
  return "";
}

function buildEnvMap(
  explicitOverride?: Record<string, string | undefined>,
  ipcValues?: Record<string, string | undefined>,
  includeProcessEnv = true,
): Record<string, string | undefined> {
  const proc = includeProcessEnv ? readNodeProcessEnv() : {};
  const vite = readViteImportMetaEnv();
  return {
    ...proc,
    ...(ipcValues || {}),
    ...(explicitOverride || {}),
    GEMINI_API_KEYS: pickFirstNonEmpty(explicitOverride?.GEMINI_API_KEYS, ipcValues?.GEMINI_API_KEYS, vite.VITE_GEMINI_API_KEYS, proc.GEMINI_API_KEYS),
    GEMINI_API_KEY: pickFirstNonEmpty(explicitOverride?.GEMINI_API_KEY, ipcValues?.GEMINI_API_KEY, vite.VITE_GEMINI_API_KEY, proc.GEMINI_API_KEY),
    OPENROUTER_API_KEY: pickFirstNonEmpty(explicitOverride?.OPENROUTER_API_KEY, ipcValues?.OPENROUTER_API_KEY, vite.VITE_OPENROUTER_API_KEY, proc.OPENROUTER_API_KEY),
    GROQ_API_KEY: pickFirstNonEmpty(explicitOverride?.GROQ_API_KEY, ipcValues?.GROQ_API_KEY, vite.VITE_GROQ_API_KEY, proc.GROQ_API_KEY),
    CEREBRAS_API_KEY: pickFirstNonEmpty(explicitOverride?.CEREBRAS_API_KEY, ipcValues?.CEREBRAS_API_KEY, vite.VITE_CEREBRAS_API_KEY, proc.CEREBRAS_API_KEY),
    ANTHROPIC_API_KEY: pickFirstNonEmpty(explicitOverride?.ANTHROPIC_API_KEY, ipcValues?.ANTHROPIC_API_KEY, vite.VITE_ANTHROPIC_API_KEY, proc.ANTHROPIC_API_KEY),
    XAI_API_KEY: pickFirstNonEmpty(explicitOverride?.XAI_API_KEY, ipcValues?.XAI_API_KEY, vite.VITE_XAI_API_KEY, proc.XAI_API_KEY),
    MISTRAL_API_KEY: pickFirstNonEmpty(explicitOverride?.MISTRAL_API_KEY, ipcValues?.MISTRAL_API_KEY, vite.VITE_MISTRAL_API_KEY, proc.MISTRAL_API_KEY),
    COHERE_API_KEY: pickFirstNonEmpty(explicitOverride?.COHERE_API_KEY, ipcValues?.COHERE_API_KEY, vite.VITE_COHERE_API_KEY, proc.COHERE_API_KEY),
    NVIDIA_API_KEYS: pickFirstNonEmpty(explicitOverride?.NVIDIA_API_KEYS, ipcValues?.NVIDIA_API_KEYS, vite.VITE_NVIDIA_API_KEYS, proc.NVIDIA_API_KEYS),
    NVIDIA_API_KEY: pickFirstNonEmpty(explicitOverride?.NVIDIA_API_KEY, ipcValues?.NVIDIA_API_KEY, vite.VITE_NVIDIA_API_KEY, proc.NVIDIA_API_KEY),
    TOGETHER_API_KEY: pickFirstNonEmpty(explicitOverride?.TOGETHER_API_KEY, ipcValues?.TOGETHER_API_KEY, vite.VITE_TOGETHER_API_KEY, proc.TOGETHER_API_KEY),
    GITHUB_MODELS_KEY: pickFirstNonEmpty(explicitOverride?.GITHUB_MODELS_KEY, ipcValues?.GITHUB_MODELS_KEY, vite.VITE_GITHUB_MODELS_KEY, proc.GITHUB_MODELS_KEY),
    COLAB_REFRESH_TOKEN: pickFirstNonEmpty(explicitOverride?.COLAB_REFRESH_TOKEN, ipcValues?.COLAB_REFRESH_TOKEN, vite.VITE_COLAB_REFRESH_TOKEN, proc.COLAB_REFRESH_TOKEN),
    COLAB_CLIENT_ID: pickFirstNonEmpty(explicitOverride?.COLAB_CLIENT_ID, ipcValues?.COLAB_CLIENT_ID, vite.VITE_COLAB_CLIENT_ID, proc.COLAB_CLIENT_ID),
    COLAB_CLIENT_SECRET: pickFirstNonEmpty(explicitOverride?.COLAB_CLIENT_SECRET, ipcValues?.COLAB_CLIENT_SECRET, vite.VITE_COLAB_CLIENT_SECRET, proc.COLAB_CLIENT_SECRET),
    COLAB_QUOTA_PROJECT: pickFirstNonEmpty(explicitOverride?.COLAB_QUOTA_PROJECT, ipcValues?.COLAB_QUOTA_PROJECT, vite.VITE_COLAB_QUOTA_PROJECT, proc.COLAB_QUOTA_PROJECT),
    COLAB_TAILSCALE_HOST: pickFirstNonEmpty(explicitOverride?.COLAB_TAILSCALE_HOST, ipcValues?.COLAB_TAILSCALE_HOST, vite.VITE_COLAB_TAILSCALE_HOST, proc.COLAB_TAILSCALE_HOST),
    COLAB_HEARTBEAT_URL: pickFirstNonEmpty(explicitOverride?.COLAB_HEARTBEAT_URL, ipcValues?.COLAB_HEARTBEAT_URL, vite.VITE_COLAB_HEARTBEAT_URL, proc.COLAB_HEARTBEAT_URL),
    COLAB_HEARTBEAT_PATH: pickFirstNonEmpty(explicitOverride?.COLAB_HEARTBEAT_PATH, ipcValues?.COLAB_HEARTBEAT_PATH, vite.VITE_COLAB_HEARTBEAT_PATH, proc.COLAB_HEARTBEAT_PATH),
    MAX_DAILY_BUDGET_USD: pickFirstNonEmpty(explicitOverride?.MAX_DAILY_BUDGET_USD, ipcValues?.MAX_DAILY_BUDGET_USD, vite.VITE_MAX_DAILY_BUDGET_USD, proc.MAX_DAILY_BUDGET_USD),
    OLLAMA_URL: pickFirstNonEmpty(explicitOverride?.OLLAMA_URL, ipcValues?.OLLAMA_URL, vite.VITE_OLLAMA_URL, proc.OLLAMA_URL),
  };
}

function applyMergedEnvMap(merged: Record<string, string | undefined>): CredentialVaultConfig {
  const nextEnvKeys: Partial<Record<ProviderId, string[]>> = {};

  const gemPool = [
    ...splitEnvKeysRaw(merged.GEMINI_API_KEYS),
    ...splitEnvKeysRaw(merged.GEMINI_API_KEY),
  ].filter((v, idx, arr) => arr.indexOf(v) === idx);
  if (gemPool.length) nextEnvKeys.gemini = gemPool;

  const nvidiaPool = [
    ...splitEnvKeysRaw(merged.NVIDIA_API_KEYS),
    ...splitEnvKeysRaw(merged.NVIDIA_API_KEY),
  ].filter((v, idx, arr) => arr.indexOf(v) === idx);
  if (nvidiaPool.length) nextEnvKeys.nvidia = nvidiaPool;

  const singleMap: Array<[ProviderId, string | undefined]> = [
    ["openrouter", merged.OPENROUTER_API_KEY],
    ["groq", merged.GROQ_API_KEY],
    ["cerebras", merged.CEREBRAS_API_KEY],
    ["anthropic", merged.ANTHROPIC_API_KEY],
    ["xai", merged.XAI_API_KEY],
    ["mistral", merged.MISTRAL_API_KEY],
    ["cohere", merged.COHERE_API_KEY],
    ["together", merged.TOGETHER_API_KEY],
    ["github", merged.GITHUB_MODELS_KEY],
  ];
  for (const [pid, raw] of singleMap) {
    const parsed = splitEnvKeysRaw(raw);
    if (parsed.length) nextEnvKeys[pid] = parsed;
  }

  const envRawEntries: Array<[ProviderId, string | undefined]> = [
    ["gemini", merged.GEMINI_API_KEYS],
    ["gemini", merged.GEMINI_API_KEY],
    ["nvidia", merged.NVIDIA_API_KEYS],
    ["nvidia", merged.NVIDIA_API_KEY],
    ["openrouter", merged.OPENROUTER_API_KEY],
    ["groq", merged.GROQ_API_KEY],
    ["cerebras", merged.CEREBRAS_API_KEY],
    ["anthropic", merged.ANTHROPIC_API_KEY],
    ["xai", merged.XAI_API_KEY],
    ["mistral", merged.MISTRAL_API_KEY],
    ["cohere", merged.COHERE_API_KEY],
    ["together", merged.TOGETHER_API_KEY],
    ["github", merged.GITHUB_MODELS_KEY],
  ];
  for (const [, rawVal] of envRawEntries) {
    for (const sec of splitEnvKeysRaw(rawVal)) registerSecretForRedaction(sec);
  }
  if (merged.COLAB_REFRESH_TOKEN) registerSecretForRedaction(merged.COLAB_REFRESH_TOKEN);
  if (merged.COLAB_CLIENT_SECRET) registerSecretForRedaction(merged.COLAB_CLIENT_SECRET);

  // Jeśli `vaultMeta` z bezpiecznego IPC Electrona jest obecne, zachowaj jego uchwyty `__jarvis_main_vault__:*`
  // zamiast pustej mapy — zero surowych sekretów w Rendererze!
  for (const [pid, meta] of Object.entries(hydratedVaultMeta) as Array<[ProviderId, VaultProviderMeta | undefined]>) {
    if (meta?.handles?.length && (!nextEnvKeys[pid] || nextEnvKeys[pid]!.length === 0)) {
      nextEnvKeys[pid] = [...meta.handles];
    }
  }

  hydratedEnvKeys = nextEnvKeys;
  vaultHydrated = true;
  registerEnvKeySource(getHydratedEnvKeys);

  const rawMax = Number(merged.MAX_DAILY_BUDGET_USD);
  const maxDailyBudgetUsd =
    Number.isFinite(rawMax) && rawMax > 0 ? rawMax : DEFAULT_DAILY_BUDGET_USD;

  cachedConfig = {
    maxDailyBudgetUsd,
    colabTailscaleHost: String(merged.COLAB_TAILSCALE_HOST || "").trim(),
    colabHeartbeatUrl: String(merged.COLAB_HEARTBEAT_URL || "").trim(),
    colabHeartbeatPath: String(merged.COLAB_HEARTBEAT_PATH || "").trim(),
    ollamaUrl: String(merged.OLLAMA_URL || "").trim(),
    colabQuotaProject: String(merged.COLAB_QUOTA_PROJECT || "").trim(),
    colabRefreshToken: String(merged.COLAB_REFRESH_TOKEN || "").trim(),
    colabClientId: String(merged.COLAB_CLIENT_ID || "").trim(),
    colabClientSecret: String(merged.COLAB_CLIENT_SECRET || "").trim(),
  };

  return { ...cachedConfig };
}

/**
 * Synchroniczna hydratacja ze wskazanego obiektu env / `import.meta.env` / `process.env`.
 */
export function syncCredentialVaultConfigSync(opts: {
  envOverride?: Record<string, string | undefined>;
  includeProcessEnv?: boolean;
} = {}): CredentialVaultConfig {
  const merged = buildEnvMap(opts.envOverride, undefined, opts.includeProcessEnv !== false);
  return applyMergedEnvMap(merged);
}

/**
 * Pełna asynchroniczna hydratacja CredentialVault (Electron `.env` IPC + Vite env + `process.env`).
 * Bezpieczna: brak kluczy nie rzuca błędów i nie pokazuje ekranów logowania.
 */
export async function hydrateCredentialVault(opts: {
  envOverride?: Record<string, string | undefined>;
  includeProcessEnv?: boolean;
} = {}): Promise<CredentialVaultConfig> {
  let ipcValues: Record<string, string | undefined> | undefined;
  const nextVaultMeta: Partial<Record<ProviderId, VaultProviderMeta>> = {};
  try {
    const desk =
      typeof window !== "undefined"
        ? (window as {
            jarvisDesktop?: {
              readEnvConfig?: () => Promise<{
                ok: boolean;
                values?: Record<string, string>;
                vaultMeta?: Record<string, VaultProviderMeta>;
                filesLoaded?: string[];
              }>;
            };
          }).jarvisDesktop
        : undefined;
    if (desk?.readEnvConfig) {
      const res = await desk.readEnvConfig();
      if (res?.ok) {
        if (res.values) ipcValues = res.values;
        if (res.vaultMeta && typeof res.vaultMeta === "object") {
          for (const [pid, meta] of Object.entries(res.vaultMeta)) {
            if (meta && Array.isArray(meta.handles) && meta.handles.length > 0) {
              nextVaultMeta[pid as ProviderId] = { ...meta, provider: pid as ProviderId };
            }
          }
        }
        if (Array.isArray(res.filesLoaded)) envFilesLoaded = res.filesLoaded;
      }
    }
  } catch {
    /* ignore */
  }
  hydratedVaultMeta = nextVaultMeta;
  const merged = buildEnvMap(opts.envOverride, ipcValues, opts.includeProcessEnv !== false);
  const cfg = applyMergedEnvMap(merged);
  ensureGoogleOAuthRefresherRegistered();
  return cfg;
}

export function getVaultMetaSnapshot(): Partial<Record<ProviderId, VaultProviderMeta>> {
  return { ...hydratedVaultMeta };
}

export function getCredentialVaultConfig(): CredentialVaultConfig {
  return { ...cachedConfig };
}

/** Czy asynchroniczna hydratacja sejfu `.env` z procesu głównego Electrona została już zakończona? */
export function isCredentialVaultHydrated(): boolean {
  return vaultHydrated;
}

/** Zwraca dodatkowe klucze wstrzyknięte ze środowiska `.env` po hydratacji vaulta. */
export function getHydratedEnvKeys(provider: ProviderId): string[] {
  if (!vaultHydrated) return [];
  return [...(hydratedEnvKeys[provider] || [])];
}

function getOrCreateKeyState(
  provider: ProviderId,
  key: string,
  source: "env" | "settings" | "studio",
  now = Date.now(),
): KeyPoolState {
  const sk = stateKey(provider, key);
  let entry = keyStates.get(sk);
  const day = todayIsoDay(now);
  if (!entry) {
    entry = {
      key,
      fingerprint: keyFingerprint(key),
      provider,
      source,
      status: "ACTIVE",
      cooldownUntil: 0,
      rpmTimestamps: [],
      rpdCount: 0,
      rpdDay: day,
    };
    keyStates.set(sk, entry);
  }
  if (entry.rpdDay !== day) {
    entry.rpdDay = day;
    entry.rpdCount = 0;
  }
  entry.rpmTimestamps = entry.rpmTimestamps.filter((ts) => now - ts < 60_000);
  if (entry.status !== "INVALID_AUTH" && entry.status !== "BILLING_QUARANTINE" && entry.cooldownUntil > 0 && entry.cooldownUntil <= now) {
    entry.status = "ACTIVE";
    entry.cooldownUntil = 0;
    entry.lastError = undefined;
  }
  return entry;
}

function collectRawProviderEntries(provider: ProviderId): Array<{ key: string; source: "env" | "settings" | "studio" }> {
  const out: Array<{ key: string; source: "env" | "settings" | "studio" }> = [];
  const seen = new Set<string>();
  const push = (key: string, source: "env" | "settings" | "studio") => {
    const clean = String(key || "").trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    out.push({ key: clean, source });
  };

  for (const k of parseKeys(store.settings.keys?.[provider] || "")) {
    push(k, "settings");
  }
  if (provider === "gemini") {
    for (const sk of parseKeys(store.settings.studioKeys || "")) {
      if (/^AIza/i.test(sk)) push(sk, "studio");
    }
  }
  for (const ek of getHydratedEnvKeys(provider)) {
    push(ek, "env");
  }
  return out;
}

/**
 * Zwraca listę kluczy w kolejności round-robin, filtrując `INVALID_AUTH` / `NO_CREDITS` / `RATE_LIMITED`.
 */
export function getOrderedPoolKeys(
  provider: ProviderId,
  now = Date.now(),
  opts: { includeCooled?: boolean; rpmLimit?: number; rpdLimit?: number } = {},
): string[] {
  const raw = collectRawProviderEntries(provider);
  if (!raw.length) return [];

  const rpmLimit = opts.rpmLimit ?? (provider === "gemini" ? DEFAULT_FREE_RPM_LIMIT : 60);
  const rpdLimit = opts.rpdLimit ?? (provider === "gemini" ? DEFAULT_FREE_RPD_LIMIT : 10_000);

  const states = raw.map((item) => getOrCreateKeyState(provider, item.key, item.source, now));
  const activeFresh = states.filter(
    (s) => s.status === "ACTIVE" && s.rpmTimestamps.length < rpmLimit && s.rpdCount < rpdLimit,
  );
  const softRpmLimited = states.filter(
    (s) => s.status === "ACTIVE" && (s.rpmTimestamps.length >= rpmLimit || s.rpdCount >= rpdLimit),
  );
  const cooled = states
    .filter((s) => s.status === "RATE_LIMITED")
    .sort((a, b) => a.cooldownUntil - b.cooldownUntil);

  const cursor = roundRobinCursor.get(provider) || 0;
  const rotate = (list: KeyPoolState[]): KeyPoolState[] => {
    if (list.length <= 1) return list;
    const shift = cursor % list.length;
    return [...list.slice(shift), ...list.slice(0, shift)];
  };

  const orderedActive = rotate(activeFresh).map((s) => s.key);
  const orderedSoft = softRpmLimited.map((s) => s.key);
  if (!opts.includeCooled) {
    return [...orderedActive, ...orderedSoft];
  }
  return [...orderedActive, ...orderedSoft, ...cooled.map((s) => s.key)];
}

/** Pobiera następny zdrowy klucz dla dostawcy (rotacja round-robin). */
export function acquireNextKey(
  provider: ProviderId,
  opts: { now?: number; rpmLimit?: number; rpdLimit?: number; includeCooled?: boolean; advanceCursor?: boolean } = {},
): string | null {
  const now = opts.now ?? Date.now();
  const list = getOrderedPoolKeys(provider, now, opts);
  if (!list.length) return null;
  if (opts.advanceCursor !== false) {
    const cur = roundRobinCursor.get(provider) || 0;
    roundRobinCursor.set(provider, cur + 1);
  }
  return list[0];
}

export function recordKeyUsageHit(provider: ProviderId, key: string, now = Date.now()): void {
  const clean = String(key || "").trim();
  if (!clean || clean === "local" || clean === ZERO_KEY_SENTINEL) return;
  const st = getOrCreateKeyState(provider, clean, "settings", now);
  st.rpmTimestamps.push(now);
  st.rpdCount += 1;
}

export function markKeyInvalidAuth(provider: ProviderId, key: string, reason = "401/403 Unauthorized"): void {
  const clean = String(key || "").trim();
  if (!clean || clean === "local" || clean === ZERO_KEY_SENTINEL) return;
  const st = getOrCreateKeyState(provider, clean, "settings");
  st.status = "INVALID_AUTH";
  st.cooldownUntil = Number.MAX_SAFE_INTEGER;
  st.lastError = reason;
}

export function markKeyRateLimited(provider: ProviderId, key: string, retryAfterSec = 60, now = Date.now()): void {
  const clean = String(key || "").trim();
  if (!clean || clean === "local" || clean === ZERO_KEY_SENTINEL) return;
  const st = getOrCreateKeyState(provider, clean, "settings", now);
  const sec = Number.isFinite(retryAfterSec) && retryAfterSec > 0 ? retryAfterSec : 60;
  st.status = "RATE_LIMITED";
  st.cooldownUntil = now + Math.min(sec, 3600) * 1000;
  st.lastError = `429 Rate Limit (${sec}s)`;
}

export function markKeyNoCredits(
  provider: ProviderId,
  key: string,
  cooldownMs = NO_CREDITS_COOLDOWN_MS,
  now = Date.now(),
): void {
  const clean = String(key || "").trim();
  if (!clean || clean === "local" || clean === ZERO_KEY_SENTINEL) return;
  const st = getOrCreateKeyState(provider, clean, "settings", now);
  st.status = "NO_CREDITS";
  st.cooldownUntil = now + Math.max(60_000, cooldownMs);
  st.lastError = "402 Brak środków / niski limit";
}

/**
 * Kwarantanna BILLING_QUARANTINE (HTTP 402 / 403): trzyma klucz wykluczony w sesji aż do zmiany
 * klucza/odcisku albo jawnego wywołania `retestQuarantinedKey` — nie traci czasu w `discovery.ts`.
 */
export function markKeyBillingQuarantine(
  provider: ProviderId,
  key: string,
  statusCode: number = 402,
  reason?: string,
  now = Date.now(),
): void {
  const clean = String(key || "").trim();
  if (!clean || clean === "local" || clean === ZERO_KEY_SENTINEL) return;
  const st = getOrCreateKeyState(provider, clean, isMainVaultHandle(clean) ? "env" : "settings", now);
  st.status = "BILLING_QUARANTINE";
  st.cooldownUntil = Number.MAX_SAFE_INTEGER;
  st.lastError = reason || `HTTP ${statusCode} BILLING_QUARANTINE`;
}

export function isKeyBillingQuarantined(provider: ProviderId, key: string): boolean {
  const clean = String(key || "").trim();
  if (!clean) return false;
  const st = keyStates.get(stateKey(provider, clean));
  return st?.status === "BILLING_QUARANTINE";
}

export function retestQuarantinedKey(provider: ProviderId, key?: string): number {
  let cleared = 0;
  for (const st of keyStates.values()) {
    if (st.provider !== provider) continue;
    if (key && st.key !== key.trim()) continue;
    if (st.status === "BILLING_QUARANTINE" || st.status === "NO_CREDITS" || st.status === "INVALID_AUTH") {
      st.status = "ACTIVE";
      st.cooldownUntil = 0;
      st.lastError = undefined;
      cleared += 1;
    }
  }
  return cleared;
}

export function markKeyRecovered(provider: ProviderId, key: string): void {
  const clean = String(key || "").trim();
  if (!clean) return;
  const st = getOrCreateKeyState(provider, clean, "settings");
  st.status = "ACTIVE";
  st.cooldownUntil = 0;
  st.lastError = undefined;
}

export function getKeyStatusSnapshot(provider: ProviderId, now = Date.now()): Array<{
  fingerprint: string;
  status: CredentialStatus;
  cooldownUntil: number;
  rpm: number;
  rpd: number;
}> {
  return collectRawProviderEntries(provider).map((item) => {
    const st = getOrCreateKeyState(provider, item.key, item.source, now);
    return {
      fingerprint: st.fingerprint,
      status: st.status,
      cooldownUntil: st.cooldownUntil,
      rpm: st.rpmTimestamps.length,
      rpd: st.rpdCount,
    };
  });
}

// ───────────────────── SilentTokenRefresher (OAuth `exp - 300s`) ─────────────────────

function ensureGoogleOAuthRefresherRegistered(): void {
  if (googleOAuthSpecRegistered) return;
  googleOAuthSpecRegistered = true;
  refreshRegistry.set("colab-oauth", {
    provider: "modal",
    getToken: () => {
      const s = store.settings;
      const hasRefresh = Boolean(String(s.colabOAuthRefreshToken || "").trim() && String(s.colabOAuthClientId || s.googleClientId || "").trim());
      if (!hasRefresh) return null;
      let expMs = 0;
      try {
        if (typeof localStorage !== "undefined") {
          expMs = Number(localStorage.getItem("jarvis.colab.oauthExp.v1") || 0);
        }
      } catch { /* ignore */ }
      const tok = String(s.colabOAuthAccessToken || "").trim();
      if (!tok && !expMs) return null;
      return { token: tok, expiresAtMs: expMs || undefined };
    },
    refresh: async () => {
      const mod = await import("./colabAutoLauncher");
      const out = await mod.resolveColabAccessToken({ forceRefresh: true });
      if (!out?.accessToken) return null;
      return { token: out.accessToken, expiresAtMs: Date.now() + 50 * 60_000 };
    },
  });
}

export function registerRefreshableToken(id: string, spec: RefreshableTokenSpec): void {
  refreshRegistry.set(id, spec);
}

export async function checkExpiringTokensNow(now = Date.now()): Promise<{ checked: number; refreshed: string[] }> {
  ensureGoogleOAuthRefresherRegistered();
  const refreshed: string[] = [];
  let checked = 0;
  for (const [id, spec] of refreshRegistry.entries()) {
    try {
      const cur = spec.getToken();
      if (!cur) continue;
      checked += 1;
      if (typeof cur.expiresAtMs === "number" && cur.expiresAtMs > 0 && now >= cur.expiresAtMs - REFRESH_LEAD_TIME_MS) {
        const res = await dedupe(`silent-refresh:${id}`, () => spec.refresh()).catch(() => null);
        if (res?.token) refreshed.push(id);
      }
    } catch {
      /* ciche odświeżanie nigdy nie rzuca do UI */
    }
  }
  return { checked, refreshed };
}

export function startSilentTokenRefresher(intervalMs = REFRESH_CHECK_INTERVAL_MS): void {
  ensureGoogleOAuthRefresherRegistered();
  if (refresherTimer) return;
  const ms = Math.max(1000, intervalMs);
  refresherTimer = setInterval(() => {
    void checkExpiringTokensNow().catch(() => {});
  }, ms);
  const t = refresherTimer as unknown as { unref?: () => void };
  if (typeof t?.unref === "function") t.unref();
}

export function stopSilentTokenRefresher(): void {
  if (refresherTimer) {
    clearInterval(refresherTimer);
    refresherTimer = null;
  }
}

/** Jednorazowa próba cichego odświeżenia tokenu przy HTTP 401/403 (bez żadnego popupu UI). */
export async function trySilentRefreshOnce(providerOrId: string): Promise<string | null> {
  ensureGoogleOAuthRefresherRegistered();
  const targetKey = String(providerOrId || "").trim().toLowerCase();
  for (const [id, spec] of refreshRegistry.entries()) {
    if (id.toLowerCase() === targetKey || (spec.provider && spec.provider.toLowerCase() === targetKey)) {
      try {
        const res = await dedupe(`silent-refresh:${id}:401`, () => spec.refresh());
        if (res?.token) return res.token;
      } catch {
        return null;
      }
    }
  }
  return null;
}

/**
 * Zwraca bezpieczne podsumowanie wykrytych zmiennych `.env` i kluczy (ZERO wartości sekretów!).
 */
export function getDetectedEnvKeysSummary(includeProcessEnv = false): {
  envFilesLoaded: string[];
  items: EnvAuditItem[];
} {
  const proc = includeProcessEnv ? readNodeProcessEnv() : {};
  const vite = readViteImportMetaEnv();
  const sKeys = store.settings.keys || {};

  const checkVar = (name: string, provider?: ProviderId): EnvAuditItem => {
    const envRaw = pickFirstNonEmpty(vite[`VITE_${name}`], proc[name]);
    const hydratedList = provider ? getHydratedEnvKeys(provider) : [];
    const envCount = Math.max(splitEnvKeysRaw(envRaw).length, hydratedList.length);
    const settingsCount = provider ? parseKeys(sKeys[provider] || "").length : 0;
    if (envCount > 0) {
      return { name, active: true, count: envCount + settingsCount, source: "env" };
    }
    if (settingsCount > 0) {
      return { name, active: true, count: settingsCount, source: "settings" };
    }
    return { name, active: false, count: 0, source: "none" };
  };

  const items: EnvAuditItem[] = [
    checkVar("GEMINI_API_KEYS", "gemini"),
    checkVar("GEMINI_API_KEY", "gemini"),
    checkVar("OPENROUTER_API_KEY", "openrouter"),
    checkVar("GROQ_API_KEY", "groq"),
    checkVar("CEREBRAS_API_KEY", "cerebras"),
    checkVar("ANTHROPIC_API_KEY", "anthropic"),
    checkVar("XAI_API_KEY", "xai"),
    checkVar("MISTRAL_API_KEY", "mistral"),
    checkVar("COHERE_API_KEY", "cohere"),
    checkVar("NVIDIA_API_KEYS", "nvidia"),
    checkVar("NVIDIA_API_KEY", "nvidia"),
    {
      name: "COLAB_TAILSCALE_HOST",
      active: Boolean(cachedConfig.colabTailscaleHost || proc.COLAB_TAILSCALE_HOST || vite.VITE_COLAB_TAILSCALE_HOST),
      count: cachedConfig.colabTailscaleHost || proc.COLAB_TAILSCALE_HOST ? 1 : 0,
      source: cachedConfig.colabTailscaleHost || proc.COLAB_TAILSCALE_HOST ? "env" : "none",
    },
    {
      name: "MAX_DAILY_BUDGET_USD",
      active: Boolean(proc.MAX_DAILY_BUDGET_USD || vite.VITE_MAX_DAILY_BUDGET_USD || cachedConfig.maxDailyBudgetUsd > 0),
      count: 1,
      source: proc.MAX_DAILY_BUDGET_USD || vite.VITE_MAX_DAILY_BUDGET_USD ? "env" : "settings",
    },
  ];
  return { envFilesLoaded: [...envFilesLoaded], items };
}

export async function hydratePermanentOwnerDefaults(): Promise<{
  hydratedProviders: ProviderId[];
  switchedProvider?: ProviderId;
  switchedModel?: string;
  scrubbedLeakedCount?: number;
}> {
  const cfg = await hydrateCredentialVault();
  const s = store.settings;
  type KeyedProvider =
    | "gemini"
    | "openrouter"
    | "groq"
    | "cerebras"
    | "anthropic"
    | "xai"
    | "mistral"
    | "nvidia"
    | "cohere"
    | "together"
    | "github";
  const curKeys = { ...(s.keys || {}) } as Record<string, string>;
  let keysChanged = false;
  let scrubbedLeakedCount = 0;

  // Migracja czyszcząca Zero-Renderer-Leak: usuń z `localStorage` / `store.settings.keys` surowe klucze `.env`
  // oraz przypadkowo utrwalone uchwyty `__jarvis_main_vault__:*`
  try {
    const desk =
      typeof window !== "undefined"
        ? (window as {
            jarvisDesktop?: {
              scrubLeakedKeys?: (keys: Record<string, string>) => Promise<{
                ok: boolean;
                scrubbedCount?: number;
                cleanedKeys?: Record<string, string>;
              }>;
            };
          }).jarvisDesktop
        : undefined;
    if (desk?.scrubLeakedKeys) {
      const sc = await desk.scrubLeakedKeys(curKeys).catch(() => null);
      if (sc?.ok && sc.cleanedKeys) {
        for (const [k, v] of Object.entries(sc.cleanedKeys)) {
          if (curKeys[k] !== v) {
            curKeys[k] = v;
            keysChanged = true;
          }
        }
        scrubbedLeakedCount += Number(sc.scrubbedCount || 0);
      }
    }
  } catch {
    /* ignore */
  }

  // Usuń też lokalnie klucze pasujące dokładnie do hydratedEnvKeys (tryb testów/legacy) oraz uchwyty sejfu
  for (const pid of Object.keys(curKeys)) {
    const envRawSet = new Set((hydratedEnvKeys[pid as ProviderId] || []).filter((v) => !isMainVaultHandle(v)));
    const curList = parseKeys(curKeys[pid] || "");
    const kept = curList.filter((item) => {
      if (isMainVaultHandle(item) || envRawSet.has(item)) {
        scrubbedLeakedCount += 1;
        return false;
      }
      return true;
    });
    const nextJoined = kept.join("\n");
    if (nextJoined !== (curKeys[pid] || "")) {
      curKeys[pid] = nextJoined;
      keysChanged = true;
    }
  }

  const providersToMerge: KeyedProvider[] = [
    "gemini",
    "openrouter",
    "groq",
    "cerebras",
    "anthropic",
    "xai",
    "mistral",
    "nvidia",
    "cohere",
    "together",
    "github",
  ];
  const hydratedProviders: ProviderId[] = [];
  for (let i = 0; i < providersToMerge.length; i++) {
    const pid = providersToMerge[i];
    const envList = hydratedEnvKeys[pid] || [];
    if (envList.length > 0) {
      hydratedProviders.push(pid);
    }
  }

  const patch: Partial<typeof store.settings> = {};
  if (keysChanged) patch.keys = curKeys as typeof s.keys;
  if (cfg.colabQuotaProject && !String(s.colabQuotaProject || "").trim()) {
    patch.colabQuotaProject = cfg.colabQuotaProject;
  }
  if (cfg.colabClientId && !String(s.colabOAuthClientId || "").trim()) {
    patch.colabOAuthClientId = cfg.colabClientId;
  }

  let switchedProvider: ProviderId | undefined;
  let switchedModel: string | undefined;
  const activeProv = s.provider;
  const isLocalActive = activeProv === "ollama" || activeProv === "webllm";
  const isModalActive = activeProv === "modal" && Boolean(String(s.modalUrl || "").trim());
  const activeKeyCount = activeProv !== "auto" ? keyList(activeProv as ProviderId).length : 0;
  const activeHealthyPoolCount =
    activeProv !== "auto" && !isLocalActive && !isModalActive
      ? getOrderedPoolKeys(activeProv as ProviderId).length
      : 0;
  const activeEnvMissing =
    activeProv === "auto" ||
    (activeProv === "gemini" &&
      (hydratedEnvKeys.gemini || []).length === 0 &&
      parseKeys(curKeys.gemini || "").length === 0);
  const isKnownBlockedDefault =
    (activeProv === "xai" || activeProv === "cerebras" || activeProv === "mistral") &&
    parseKeys(curKeys[activeProv] || "").length === 0;
  const hasNvidiaEnv = (hydratedEnvKeys.nvidia || []).length > 0;

  if (
    !isLocalActive &&
    !isModalActive &&
    hasNvidiaEnv &&
    (activeHealthyPoolCount === 0 || isKnownBlockedDefault || activeEnvMissing)
  ) {
    patch.provider = "nvidia";
    patch.model = "qwen/qwen4-35b-a3b";
    switchedProvider = "nvidia";
    switchedModel = "qwen/qwen4-35b-a3b";
  } else if (!isLocalActive && !isModalActive && activeProv !== "auto" && activeKeyCount === 0) {
    const fallbackOrder: Array<{ id: KeyedProvider; model: string }> = [
      { id: "nvidia", model: "qwen/qwen4-35b-a3b" },
      { id: "cohere", model: "command-a-03-2025" },
      { id: "anthropic", model: "claude-sonnet-4-6" },
      { id: "gemini", model: "gemini-2.5-flash" },
      { id: "groq", model: "meta-llama/llama-4-scout-17b-16e-instruct" },
      { id: "openrouter", model: "meta-llama/llama-3.3-70b-instruct:free" },
      { id: "cerebras", model: "qwen-3.8-27b" },
      { id: "xai", model: "grok-3-mini" },
      { id: "mistral", model: "mistral-small-latest" },
      { id: "together", model: "meta-llama/Llama-3.3-70B-Instruct-Turbo" },
    ];
    for (let i = 0; i < fallbackOrder.length; i++) {
      const cand = fallbackOrder[i];
      if (parseKeys(curKeys[cand.id] || "").length > 0 || (hydratedEnvKeys[cand.id] || []).length > 0) {
        patch.provider = cand.id;
        patch.model = cand.model;
        switchedProvider = cand.id;
        switchedModel = cand.model;
        break;
      }
    }
  }

  if (Object.keys(patch).length > 0) {
    store.setSettings(patch);
  }
  return { hydratedProviders, switchedProvider, switchedModel, scrubbedLeakedCount };
}

export function resetCredentialVaultForTests(): void {
  stopSilentTokenRefresher();
  registerEnvKeySource(null);
  vaultHydrated = false;
  hydratedEnvKeys = {};
  hydratedVaultMeta = {};
  envFilesLoaded = [];
  cachedConfig = {
    maxDailyBudgetUsd: DEFAULT_DAILY_BUDGET_USD,
    colabTailscaleHost: "",
    colabHeartbeatUrl: "",
    colabHeartbeatPath: "",
    ollamaUrl: "",
  };
  keyStates.clear();
  roundRobinCursor.clear();
  refreshRegistry.clear();
  googleOAuthSpecRegistered = false;
}
