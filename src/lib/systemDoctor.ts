/**
 * JARVIS SystemDoctor — Autonomiczny auto-naprawiacz startowy (< 500 ms)
 *
 * Uruchamia się automatycznie przy starcie aplikacji w tle bez przerywania użytkownika:
 *  1. Czyści uszkodzone wpisy JSON (`jarvis.lock.v1`, `jarvis.lock.att.v1`, `jarvis.autocore.*`, `jarvis.colab.*`).
 *  2. Wygasza stare flagi bootowania Colab (`jarvis.colab.bootPendingUntil`) i wygasłe tokeny sesyjne OAuth.
 *  3. Odblokowuje martwe konfiguracje dostawców (`unblockConfigurationTraps`).
 *  4. Hydratuje `CredentialVault` z `.env` i uruchamia `SilentTokenRefresher` (co 60 s, `exp - 300s`).
 *  5. Na desktopie czyści osierocone `connection.json` / `.lock` po martwych procesach (PID ESRCH).
 *  6. Weryfikuje w ramach budżetu < 500 ms przestarzałe tunele Colab i odłącza martwe bez błędu.
 *
 * ES2019 / Chrome 79 (Samsung S9) safe.
 */

import { store } from "./store";
import { unblockConfigurationTraps } from "./autoSetup";
import {
  checkExpiringTokensNow,
  getCredentialVaultConfig,
  hydrateCredentialVault,
  startSilentTokenRefresher,
} from "./credentialVault";
import { disconnectColab } from "./colabConnect";
import {
  getColabZeroTouchSnapshot,
  markColabSleepingOnFailure,
  probeColabEndpointFast,
  refreshColabZeroTouchDiscovery,
} from "./colabZeroTouchDiscovery";
import { computeAutopilotBadge } from "./autopilotStatus";
import { isDesktop } from "./desktop";
import { MCP_CATALOG_PRESETS } from "./mcpCatalog";

export interface SystemDoctorReport {
  ok: boolean;
  durationMs: number;
  timedOut: boolean;
  networkOnline: boolean;
  healedActions: string[];
  deadSessionsCleaned: number;
  staleLocksCleaned: number;
  activeBadgeText: string;
  timestamp: number;
}

const DEFAULT_DOCTOR_BUDGET_MS = 450;
const EPHEMERAL_TUNNEL_RE = /trycloudflare\.com|ngrok(?:-free)?\.(?:app|io|dev)|127\.0\.0\.1:8765/i;

let lastReport: SystemDoctorReport | null = null;

function sanitizeLocalStorageJson(keys: string[], healedActions: string[]): number {
  let cleaned = 0;
  if (typeof localStorage === "undefined") return 0;
  for (const k of keys) {
    try {
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (parsed === null || typeof parsed !== "object") {
        localStorage.removeItem(k);
        cleaned += 1;
        healedActions.push(`Usunięto uszkodzony wpis sesji (${k})`);
        continue;
      }
      if (k === "jarvis.lock.v1") {
        const rec = parsed as { salt?: unknown; hash?: unknown };
        if (typeof rec.salt !== "string" || typeof rec.hash !== "string" || !rec.salt || !rec.hash) {
          localStorage.removeItem(k);
          cleaned += 1;
          healedActions.push("Usunięto uszkodzony plik blokady PIN (jarvis.lock.v1)");
        }
      }
    } catch {
      try { localStorage.removeItem(k); } catch { /* ignore */ }
      cleaned += 1;
      healedActions.push(`Wyczyszczono uszkodzony JSON (${k})`);
    }
  }
  return cleaned;
}

/**
 * Uruchamia pełną diagnostykę i samonaprawę startową z twardym budżetem czasu (< 500 ms).
 */
export async function runSystemDoctor(opts: {
  budgetMs?: number;
  envOverride?: Record<string, string | undefined>;
  includeProcessEnv?: boolean;
  probeFn?: (url: string, timeoutMs: number) => Promise<boolean>;
  now?: number;
} = {}): Promise<SystemDoctorReport> {
  const t0 = Date.now();
  const now = opts.now ?? t0;
  const budgetMs = Math.max(50, Math.min(480, opts.budgetMs ?? DEFAULT_DOCTOR_BUDGET_MS));
  const healedActions: string[] = [];
  let deadSessionsCleaned = 0;
  let staleLocksCleaned = 0;
  let timedOut = false;

  // Faza A (synchroniczna < 15 ms): naprawa uszkodzonych wpisów JSON i wygasłych flag sesji
  deadSessionsCleaned += sanitizeLocalStorageJson(
    [
      "jarvis.lock.v1",
      "jarvis.lock.att.v1",
      "jarvis.autocore.health.v1",
      "jarvis.autocore.budget.v1",
      "jarvis.colab.heartbeat.v1",
    ],
    healedActions,
  );

  try {
    if (typeof localStorage !== "undefined") {
      const bootUntil = Number(localStorage.getItem("jarvis.colab.bootPendingUntil") || 0);
      if (bootUntil > 0 && bootUntil <= now) {
        localStorage.removeItem("jarvis.colab.bootPendingUntil");
        deadSessionsCleaned += 1;
        healedActions.push("Wyczyszczono przeterminowaną flagę startu Colab");
      }
      const oauthExp = Number(localStorage.getItem("jarvis.colab.oauthExp.v1") || 0);
      if (oauthExp > 0 && now >= oauthExp && !String(store.settings.colabOAuthRefreshToken || "").trim()) {
        localStorage.removeItem("jarvis.colab.oauthExp.v1");
        if (String(store.settings.colabOAuthAccessToken || "").trim()) {
          store.setSettings({ colabOAuthAccessToken: "" });
        }
        deadSessionsCleaned += 1;
        healedActions.push("Wyczyszczono wygasły jednorazowy token Google Colab");
      }
    }
  } catch {
    /* ignore */
  }

  // Faza B: Odblokuj pułapki konfiguracyjne (martwy przypięty dostawca / kolidujący freeMode)
  const trapFixes = unblockConfigurationTraps({ respectOnDevicePrivacy: true });
  for (const f of trapFixes) healedActions.push(f);

  // Faza C: Hydratacja CredentialVault + start SilentTokenRefresher (60s)
  try {
    const cfg = await hydrateCredentialVault({
      envOverride: opts.envOverride,
      includeProcessEnv: opts.includeProcessEnv,
    });
    if (cfg.ollamaUrl && !store.settings.ollamaUrl?.trim()) {
      store.setSettings({ ollamaUrl: cfg.ollamaUrl });
      healedActions.push(`Ustawiono OLLAMA_URL z .env (${cfg.ollamaUrl})`);
    }
    if (isDesktop() && !opts.envOverride && typeof localStorage !== "undefined") {
      try {
        if (!localStorage.getItem("jarvis.freeIntegrationsBootstrap.v1")) {
          const cur = store.settings;
          const patch: Partial<typeof cur> = {};
          if (!cur.zeroKeyCloudEnabled && !cur.onDeviceOnly) {
            patch.zeroKeyCloudEnabled = true;
          }
          if (!String(cur.siteOsUrl || "").trim()) {
            patch.siteOsUrl = "http://127.0.0.1:3210";
          }
          if (!String(cur.liveVoiceUrl || "").trim()) {
            patch.liveVoiceUrl = "http://127.0.0.1:3230";
          }
          const rawMcp = String(cur.mcpServers || "").trim();
          if (!rawMcp || rawMcp === "[]") {
            patch.mcpServers = JSON.stringify(MCP_CATALOG_PRESETS.map((p) => p.config), null, 2);
          }
          if (Object.keys(patch).length > 0) {
            store.setSettings(patch);
            healedActions.push("Aktywowano darmowe integracje lokalne i Zero-Key (0 zł)");
          }
          localStorage.setItem("jarvis.freeIntegrationsBootstrap.v1", "1");
        }
      } catch {
        /* ignoruj brak localStorage */
      }
    }
    startSilentTokenRefresher(60_000);
    // Nieblokujący przegląd tokenów bliskich wygaśnięcia
    void checkExpiringTokensNow(now).catch(() => {});
  } catch {
    /* ignore */
  }

  // Faza D (asynchroniczna z twardym budżetem pozostałego czasu < 500 ms)
  const elapsedBeforeNetwork = Date.now() - t0;
  const remainMs = Math.max(25, budgetMs - elapsedBeforeNetwork);

  const asyncTasks = async () => {
    // 1) Zamiecenie osieroconych lockfile i connection.json + cichy auto-import lokalnych kont Google/Kaggle na Ubuntu Desktop
    try {
      const desk =
        typeof window !== "undefined"
          ? (window as {
              jarvisDesktop?: {
                systemDoctorSweep?: () => Promise<{ ok: boolean; cleaned?: string[] }>;
                colabReadLocalToken?: () => Promise<{
                  ok: boolean;
                  clientId?: string;
                  clientSecret?: string;
                  refreshToken?: string;
                  quotaProject?: string;
                  source?: string;
                }>;
                kaggleStatus?: () => Promise<{ ok: boolean }>;
              };
            }).jarvisDesktop
          : undefined;
      if (desk?.systemDoctorSweep) {
        const sw = await desk.systemDoctorSweep();
        if (sw?.ok && Array.isArray(sw.cleaned) && sw.cleaned.length > 0) {
          staleLocksCleaned += sw.cleaned.length;
          healedActions.push(`Wyczyszczono osierocone pliki runtime: ${sw.cleaned.join(", ")}`);
        }
      }
      if (
        desk?.colabReadLocalToken &&
        !store.settings.colabOAuthRefreshToken?.trim() &&
        !store.settings.colabOAuthAccessToken?.trim()
      ) {
        const tok = await desk.colabReadLocalToken().catch(() => null);
        if (tok?.ok && tok.refreshToken && tok.clientId) {
          store.setSettings({
            colabOAuthClientId: tok.clientId,
            colabOAuthClientSecret: tok.clientSecret || "",
            colabOAuthRefreshToken: tok.refreshToken,
            ...(tok.quotaProject ? { colabQuotaProject: tok.quotaProject } : {}),
            colabAutoStart: true,
          });
          healedActions.push(`Zaimportowano lokalne logowanie Google (${tok.source || "colab-cli"})`);
          void import("./colabAutoLauncher").then((m) => m.syncKeysFromGoogleAccount({ silent: true })).catch(() => null);
        }
      }
      if (desk?.kaggleStatus && !store.settings.kaggleApiToken?.trim()) {
        void import("./kaggleProvider").then((m) => m.checkKaggleAvailability()).catch(() => null);
      }
    } catch {
      /* ignore */
    }

    // 2) Weryfikacja przestarzałego tunelu Colab (`trycloudflare.com` / `ngrok` / `127.0.0.1:8765`)
    const curModalUrl = String(store.settings.modalUrl || "").trim();
    if (curModalUrl && EPHEMERAL_TUNNEL_RE.test(curModalUrl)) {
      const cleanBase = curModalUrl.replace(/\/v1(?:\/chat\/completions)?\/?$/i, "");
      let alive = false;
      const pingBudget = Math.min(280, Math.max(40, budgetMs - (Date.now() - t0) - 20));
      if (opts.probeFn) {
        alive = await opts.probeFn(cleanBase, pingBudget).catch(() => false);
      } else {
        const res = await probeColabEndpointFast(cleanBase, store.settings.keys?.modal || "", pingBudget).catch(() => ({
          ok: false,
          latencyMs: pingBudget,
        }));
        alive = res.ok;
      }
      if (!alive) {
        markColabSleepingOnFailure("doctor_dead_tunnel", now);
        deadSessionsCleaned += 1;
        const hasOtherKeys = Object.entries(store.settings.keys || {}).some(
          ([k, v]) => k !== "modal" && String(v || "").trim().length > 0,
        );
        if (store.settings.provider === "modal" || hasOtherKeys || store.settings.zeroKeyCloudEnabled) {
          disconnectColab();
          healedActions.push("Odłączono wygasły tunel Google Colab (automatyczny failover aktywny)");
        }
      }
    }

    // 3) Odśwież Zero-Touch Colab Discovery jeśli mamy Tailscale / Heartbeat i mieścimy się w budżecie
    const cfg = getCredentialVaultConfig();
    if (cfg.colabTailscaleHost || cfg.colabHeartbeatUrl || getColabZeroTouchSnapshot(now).channel !== "none") {
      await refreshColabZeroTouchDiscovery({ now }).catch(() => null);
    }
  };

  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    await Promise.race([
      asyncTasks(),
      new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          timedOut = true;
          resolve();
        }, remainMs);
        const t = timer as unknown as { unref?: () => void };
        if (typeof t?.unref === "function") t.unref();
      }),
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }

  const networkOnline = typeof navigator === "undefined" || navigator.onLine !== false;
  const badge = computeAutopilotBadge({ online: networkOnline, now });
  const durationMs = Math.max(1, Date.now() - t0);

  lastReport = {
    ok: true,
    durationMs,
    timedOut,
    networkOnline,
    healedActions,
    deadSessionsCleaned,
    staleLocksCleaned,
    activeBadgeText: badge.text,
    timestamp: Date.now(),
  };
  return lastReport;
}

export function getLastSystemDoctorReport(): SystemDoctorReport | null {
  return lastReport;
}

export function resetSystemDoctorForTests(): void {
  lastReport = null;
}
