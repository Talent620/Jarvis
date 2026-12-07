/**
 * JARVIS Ubuntu ↔ Android QR Bridge (`jarvis-ubuntu://pair?...`)
 *
 * Parowanie 1 skanem aparatu między Ubuntu PC i Android APK:
 *  - Ubuntu generuje zwięzły kod QR z adresem LAN/Tailscale, tokenem JARVIS Live (:3230),
 *    opcjonalną lokalną Ollamą (:11434), Jarvis Forge (:3220) oraz (opcjonalnie) aktywnym Colab GPU.
 *  - Telefon skanuje QR i w 2 sekundy konfiguruje cały ekosystem bez przepisywania IP ani tokenów.
 *
 * ES2019 / Chrome 79 (Samsung S9) safe — bez lookbehind i bez \p{...}.
 */
import { store } from "./store";
import { desktop } from "./desktop";
import { primaryKey } from "./keys";
import { connectColabFromInput, getColabBaseUrl, getColabStatus, isColabConfigured } from "./colabConnect";
import { connectModalFromInput, isModalServerlessUrl, startModalWakeInBackground } from "./modalControl";
import { probeJarvisLiveHealth } from "./jarvisLiveClient";
import { detectOllama, pickLocalModel } from "./privateMode";
import {
  buildBridgeAuthHeaders,
  getPreferredLiveBridgeUrl,
  isStandaloneMobileRuntime,
  saveHostBridgeEndpoints,
} from "./hostBridgeResolver";

export interface UbuntuPairPayload {
  host: string;
  tailscaleHost?: string;
  livePort?: number;
  liveToken?: string;
  ollamaPort?: number;
  forgePort?: number;
  colabPairing?: string;
  modalPairing?: string;
  label?: string;
}

export interface UbuntuPairParsed {
  ok: boolean;
  payload?: UbuntuPairPayload;
  error?: string;
}

export interface UbuntuLanOffer {
  ok: boolean;
  allowLan: boolean;
  hostname: string;
  lanIps: string[];
  tailscaleIps?: string[];
  tailscaleUrls?: string[];
  magicLink?: string;
  livePort: number;
  liveToken: string;
  ollamaPort: number;
  forgePort: number;
  hasActiveColab: boolean;
  hasActiveModal?: boolean;
  error?: string;
}

const SAFE_HOST_RE = /^[a-z0-9][a-z0-9.-]{0,252}$/i;
const UBUNTU_URI_IN_TEXT_RE = /\b(jarvis-ubuntu:\/\/[^\s"'<>]+)/i;

export function isValidPairHost(raw: string): boolean {
  const h = String(raw || "").trim().toLowerCase();
  if (!h || h.length > 253) return false;
  if (!SAFE_HOST_RE.test(h)) return false;
  if (h.includes("..")) return false;
  return true;
}

export function extractUbuntuPairUri(raw?: string): string | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  if (/^jarvis-ubuntu:\/\//i.test(s)) return s;
  const m = s.match(UBUNTU_URI_IN_TEXT_RE);
  return m ? m[1].trim() : null;
}

/** Zbuduj kompaktowy link `jarvis-ubuntu://pair?...` gotowy do zakodowania w QR. */
export function buildUbuntuPairUri(payload: UbuntuPairPayload): string {
  const host = String(payload.host || "").trim();
  if (!isValidPairHost(host)) {
    throw new Error("Podaj poprawny adres IP sieci Wi-Fi/Tailscale lub nazwę hosta Ubuntu.");
  }
  const params = new URLSearchParams();
  params.set("host", host);
  if (payload.tailscaleHost && isValidPairHost(payload.tailscaleHost)) {
    params.set("ts", payload.tailscaleHost.trim());
  }
  if (payload.livePort && payload.livePort > 0 && payload.livePort < 65536) {
    params.set("lp", String(Math.round(payload.livePort)));
  }
  if (payload.liveToken && payload.liveToken.trim()) {
    params.set("lt", payload.liveToken.trim());
  }
  if (payload.ollamaPort && payload.ollamaPort > 0 && payload.ollamaPort < 65536) {
    params.set("op", String(Math.round(payload.ollamaPort)));
  }
  if (payload.forgePort && payload.forgePort > 0 && payload.forgePort < 65536) {
    params.set("fp", String(Math.round(payload.forgePort)));
  }
  if (payload.colabPairing && payload.colabPairing.trim()) {
    params.set("cb", payload.colabPairing.trim());
  }
  if (payload.modalPairing && payload.modalPairing.trim()) {
    params.set("md", payload.modalPairing.trim());
  }
  if (payload.label && payload.label.trim()) {
    params.set("name", payload.label.trim().slice(0, 48));
  }
  return `jarvis-ubuntu://pair?${params.toString()}`;
}

/** Sparsuj i zwaliduj kod QR `jarvis-ubuntu://pair?...`. */
export function parseUbuntuPairUri(raw: string): UbuntuPairParsed {
  const extracted = extractUbuntuPairUri(raw);
  if (!extracted) {
    return { ok: false, error: "To nie jest kod parowania Ubuntu (jarvis-ubuntu://pair?...)." };
  }
  try {
    const u = new URL(extracted.replace(/^jarvis-ubuntu:\/\//i, "https://"));
    const host = (u.searchParams.get("host") || (u.hostname !== "pair" ? u.hostname : "")).trim();
    if (!isValidPairHost(host)) {
      return { ok: false, error: "Kod QR nie zawiera poprawnego adresu IP/hosta Ubuntu." };
    }
    const rawTs = (u.searchParams.get("ts") || u.searchParams.get("tailscale") || u.searchParams.get("tailscaleHost") || "").trim();
    const tailscaleHost = rawTs && isValidPairHost(rawTs) ? rawTs : undefined;
    const toPort = (v: string | null) => {
      const n = Number(v || 0);
      return Number.isFinite(n) && n > 0 && n < 65536 ? Math.round(n) : undefined;
    };
    const livePort = toPort(u.searchParams.get("lp") || u.searchParams.get("livePort") || u.searchParams.get("live"));
    const liveToken = (u.searchParams.get("lt") || u.searchParams.get("liveToken") || u.searchParams.get("token") || "").trim() || undefined;
    const ollamaPort = toPort(u.searchParams.get("op") || u.searchParams.get("ollamaPort"));
    const forgePort = toPort(u.searchParams.get("fp") || u.searchParams.get("forgePort"));
    const colabPairing = (u.searchParams.get("cb") || u.searchParams.get("colab") || "").trim() || undefined;
    const modalPairing = (u.searchParams.get("md") || u.searchParams.get("modal") || "").trim() || undefined;
    const label = (u.searchParams.get("name") || "").trim() || undefined;

    if (!livePort && !ollamaPort && !forgePort && !colabPairing && !modalPairing) {
      return { ok: false, error: "Kod QR Ubuntu nie zawiera żadnej usługi do podłączenia." };
    }
    return {
      ok: true,
      payload: { host, tailscaleHost, livePort, liveToken, ollamaPort, forgePort, colabPairing, modalPairing, label },
    };
  } catch {
    return { ok: false, error: "Nieprawidłowy format kodu parowania Ubuntu." };
  }
}

/** Zbuduj opcjonalny kod parowania aktywnego Colaba (gdy użytkownik chce przekazać Colab razem z Ubuntu QR). */
export function buildActiveColabPairingForQr(): string | undefined {
  if (!isColabConfigured()) return undefined;
  const base = getColabBaseUrl();
  const tok = String(store.settings.keys?.modal || "").trim().split(/[\r\n,]+/)[0]?.trim() || primaryKey("modal");
  if (!base || !tok) return undefined;
  const model = getColabStatus().model || store.settings.model || "";
  const scheme = base.startsWith("http://") ? "jarvis-colab-http://" : "jarvis-colab://";
  const hostPart = base.replace(/^https?:\/\//i, "");
  const q = new URLSearchParams({ token: tok });
  if (model && model !== "auto") q.set("model", model);
  return `${scheme}${hostPart}?${q.toString()}`;
}

/** Zbuduj kod parowania Modal 72B + Voice PL do przekazania w QR (zero ręcznego wpisywania kluczy na telefonie). */
export function buildActiveModalPairingForQr(): string | undefined {
  const brainUrl = String(store.settings.modalUrl || "").trim();
  const voiceUrl = String(store.settings.modalVoiceUrl || "").trim();
  if (!isModalServerlessUrl(brainUrl) && !isModalServerlessUrl(voiceUrl)) return undefined;
  const tok = String(store.settings.keys?.modal || "").trim().split(/[\r\n,]+/)[0]?.trim() || primaryKey("modal");
  if (!tok) return undefined;
  const q = new URLSearchParams();
  if (isModalServerlessUrl(brainUrl)) q.set("url", brainUrl);
  if (isModalServerlessUrl(voiceUrl)) q.set("voice", voiceUrl);
  q.set("token", tok);
  const model = store.settings.provider === "modal" && store.settings.model && store.settings.model !== "auto"
    ? store.settings.model
    : "Qwen/Qwen2.5-72B-Instruct-AWQ";
  q.set("model", model);
  return `jarvis-modal://pair?${q.toString()}`;
}

/** Pobierz lokalną ofertę LAN z działającego Ubuntu JARVIS Live (:3230/api/lan-pair). */
export async function fetchUbuntuLanPairOffer(): Promise<UbuntuLanOffer> {
  const hasActiveColab = isColabConfigured() && getColabStatus().state !== "offline";
  const hasActiveModal = Boolean(buildActiveModalPairingForQr());
  const bridge = desktop();

  if (bridge?.ensureLocalLive) {
    await bridge.ensureLocalLive("http://127.0.0.1:3230").catch(() => {});
  }

  const targetBase = getPreferredLiveBridgeUrl() || (!isStandaloneMobileRuntime() ? "http://127.0.0.1:3230" : "");
  if (targetBase) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3000);
      try {
        const res = await fetch(`${targetBase}/api/lan-pair`, {
          headers: buildBridgeAuthHeaders(store.settings.liveVoiceToken, true),
          signal: ctrl.signal,
        });
        if (res.ok) {
          const d = (await res.json()) as {
            ok?: boolean;
            allowLan?: boolean;
            port?: number;
            token?: string;
            hostname?: string;
            lanIps?: string[];
            tailscaleIps?: string[];
            tailscaleUrls?: string[];
            magicLink?: string;
            services?: { livePort?: number; ollamaPort?: number; forgePort?: number };
          };
          if (d?.ok) {
            return {
              ok: true,
              allowLan: Boolean(d.allowLan),
              hostname: d.hostname || "Ubuntu PC",
              lanIps: Array.isArray(d.lanIps) ? d.lanIps : [],
              tailscaleIps: Array.isArray(d.tailscaleIps) ? d.tailscaleIps : [],
              tailscaleUrls: Array.isArray(d.tailscaleUrls) ? d.tailscaleUrls : [],
              magicLink: d.magicLink,
              livePort: d.services?.livePort || d.port || 3230,
              liveToken: d.token || store.settings.liveVoiceToken || "",
              ollamaPort: d.services?.ollamaPort || 11434,
              forgePort: d.services?.forgePort || 3220,
              hasActiveColab,
              hasActiveModal,
            };
          }
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      /* serwer :3230 może nie być uruchomiony — pozwalamy wygenerować QR ręcznie */
    }
  }

  return {
    ok: false,
    allowLan: false,
    hostname: "Ubuntu PC",
    lanIps: [],
    tailscaleIps: [],
    tailscaleUrls: [],
    livePort: 3230,
    liveToken: store.settings.liveVoiceToken || "",
    ollamaPort: 11434,
    forgePort: 3220,
    hasActiveColab,
    hasActiveModal,
    error: "Lokalny serwer JARVIS Live (:3230) nie działa — uruchom ./scripts/start-jarvis-live.sh --lan albo wpisz IP swojego Ubuntu ręcznie poniżej.",
  };
}

/** Zastosuj zeskanowany kod QR z Ubuntu na telefonie (Live Voice + Ollama + Forge + opcjonalny Modal / Colab). */
export async function applyUbuntuPairUri(raw: string): Promise<{ ok: boolean; connected: string[]; message: string }> {
  const parsed = parseUbuntuPairUri(raw);
  if (!parsed.ok || !parsed.payload) {
    return { ok: false, connected: [], message: parsed.error || "Niepoprawny kod QR Ubuntu." };
  }
  const p = parsed.payload;
  const connected: string[] = [];
  const patch: Record<string, unknown> = {};

  // 1) JARVIS Live Voice (:3230) — zapisz zarówno LAN jak i Tailscale (multi-homing)
  let activeLiveBase = "";
  if (p.livePort || p.tailscaleHost) {
    const port = p.livePort || 3230;
    const liveUrl = `http://${p.host}:${port}`;
    const tsUrl = p.tailscaleHost ? `http://${p.tailscaleHost}:${port}` : undefined;
    patch.liveVoiceUrl = liveUrl;
    if (p.liveToken) patch.liveVoiceToken = p.liveToken;
    saveHostBridgeEndpoints({
      lanUrl: liveUrl,
      tailscaleUrl: tsUrl,
      token: p.liveToken,
      hostName: p.label,
      liveVoiceUrl: liveUrl,
    });
    const probe = await probeJarvisLiveHealth(liveUrl, 2500, p.liveToken).catch(() => ({ ok: false }));
    const tsProbe = !probe.ok && tsUrl
      ? await probeJarvisLiveHealth(tsUrl, 2500, p.liveToken).catch(() => ({ ok: false }))
      : { ok: false };
    if (probe.ok) {
      activeLiveBase = liveUrl;
      connected.push(`🟢 JARVIS Live (${liveUrl})`);
    } else if (tsProbe.ok && tsUrl) {
      activeLiveBase = tsUrl;
      patch.liveVoiceUrl = tsUrl;
      connected.push(`🟢 JARVIS Live Tailscale (${tsUrl})`);
    } else {
      activeLiveBase = liveUrl;
      connected.push(`🔗 Zapisano JARVIS Live (${tsUrl ? `${liveUrl} / ${tsUrl}` : liveUrl})`);
    }
  }

  // 2) Lokalna Ollama z Ubuntu (:11434)
  if (p.ollamaPort) {
    const ollamaUrl = `http://${p.host}:${p.ollamaPort}`;
    patch.ollamaUrl = ollamaUrl;
    const det = await detectOllama(ollamaUrl).catch(() => null);
    if (det?.ok) {
      const best = pickLocalModel(det.models);
      if (best) {
        patch.ollamaModelSimple = best;
        patch.ollamaModelComplex = best;
      }
      connected.push(`🦙 Ollama Ubuntu (${det.models.length} modeli${best ? `, ${best}` : ""})`);
    } else {
      connected.push(`🦙 Zapisano adres Ollamy (${ollamaUrl})`);
    }
  }

  // 3) Jarvis Forge (:3220)
  if (p.forgePort) {
    patch.forgeUrl = `http://${p.host}:${p.forgePort}`;
    connected.push(`⚒ Jarvis Forge (:${p.forgePort})`);
  }

  if (Object.keys(patch).length > 0) {
    store.setSettings(patch);
  }

  // 4) Opcjonalny Modal 72B + Voice PL przekazany z komputera (1 skan QR, zero wpisywania kluczy)
  if (p.modalPairing) {
    const md = await connectModalFromInput(p.modalPairing).catch(() => ({ ok: false, message: "" }));
    if (md.ok) {
      void startModalWakeInBackground();
      connected.push("⚡ Modal 72B + Głos PL");
    }
  }

  // 5) Opcjonalny aktywny Google Colab GPU przekazany z Ubuntu
  if (p.colabPairing) {
    const cb = await connectColabFromInput(p.colabPairing).catch(() => ({ ok: false, message: "" }));
    if (cb.ok) {
      connected.push("🚀 Google Colab GPU (aktywny)");
    }
  }

  // 6) Pełna synchronizacja poświadczeń z Ubuntu PC → Android APK (Colab OAuth, Kaggle T4x2, klucze .env)
  if (activeLiveBase && p.liveToken && typeof fetch === "function") {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 2500) : null;
    try {
      const expRes = await fetch(`${activeLiveBase}/api/credentials/export-for-mobile`, {
        method: "POST",
        headers: {
          ...buildBridgeAuthHeaders(p.liveToken, false),
          "X-Jarvis-Confirm-Sync": "1",
        },
        ...(ctrl ? { signal: ctrl.signal } : {}),
      });
      if (expRes.ok) {
        const exp = (await expRes.json().catch(() => null)) as {
          ok?: boolean;
          colabToken?: {
            clientId?: string;
            clientSecret?: string;
            refreshToken?: string;
            quotaProject?: string;
            source?: string;
          } | null;
          kaggle?: {
            username?: string;
            credentialPayload?: string;
          } | null;
          envKeys?: Record<string, string>;
        } | null;
        if (exp?.ok) {
          if (
            exp.colabToken?.refreshToken &&
            exp.colabToken?.clientId &&
            !store.settings.colabOAuthRefreshToken?.trim()
          ) {
            store.setSettings({
              colabOAuthClientId: exp.colabToken.clientId,
              colabOAuthClientSecret: exp.colabToken.clientSecret || "",
              colabOAuthRefreshToken: exp.colabToken.refreshToken,
              ...(exp.colabToken.quotaProject ? { colabQuotaProject: exp.colabToken.quotaProject } : {}),
              colabAutoStart: true,
              zeroKeyCloudEnabled: true,
            });
            connected.push("☁ Konto Google (Colab + Gemini)");
            void import("./colabAutoLauncher").then((m) => m.syncKeysFromGoogleAccount({ silent: true })).catch(() => null);
          }

          if (exp.kaggle?.credentialPayload && !store.settings.kaggleApiToken?.trim()) {
            const { configureKaggleCredentials } = await import("./kaggleProvider");
            const kag = await configureKaggleCredentials(exp.kaggle.credentialPayload, {
              username: exp.kaggle.username || "",
              syncToHostBridge: false,
            }).catch(() => ({ ok: false }));
            if (kag?.ok) {
              connected.push("🏁 Kaggle T4×2");
            }
          }

          if (exp.envKeys && typeof exp.envKeys === "object") {
            const cur = store.settings;
            const mergedKeys = { ...(cur.keys || {}) } as Record<string, string>;
            const syncedNames: string[] = [];
            for (const field of ["gemini", "openrouter", "groq", "cerebras", "mistral", "anthropic", "xai", "nvidia"] as const) {
              const incoming = String(exp.envKeys[field] || "").trim();
              if (incoming && !String(mergedKeys[field] || "").trim()) {
                mergedKeys[field] = incoming;
                syncedNames.push(field);
              }
            }
            const extraPatch: Record<string, unknown> = {};
            if (exp.envKeys.modalUrl && !cur.modalUrl?.trim()) extraPatch.modalUrl = String(exp.envKeys.modalUrl).trim();
            if (exp.envKeys.modalKey && !String(mergedKeys.modal || "").trim()) {
              mergedKeys.modal = String(exp.envKeys.modalKey).trim();
              syncedNames.push("modal");
            }
            if (syncedNames.length > 0 || Object.keys(extraPatch).length > 0) {
              store.setSettings({
                keys: mergedKeys as typeof cur.keys,
                zeroKeyCloudEnabled: true,
                ...extraPatch,
              });
              connected.push(`🔑 Klucze API z Ubuntu (${syncedNames.join(", ") || "Modal"})`);
            }
          }
        }
      }
    } catch {
      /* serwer Ubuntu mógł nie eksportować kluczy lub timeout — parowanie LAN nadal OK */
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  const label = p.label ? ` (${p.label})` : "";
  return {
    ok: connected.length > 0,
    connected,
    message: `✅ Sparowano z komputerem${label}: ${connected.join(" · ")}`,
  };
}
