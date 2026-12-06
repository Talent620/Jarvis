/**
 * JARVIS Live Model Status — lekki, bieżący monitor stanu wszystkich skonfigurowanych mózgów AI
 * (Google Colab GPU, lokalna Ollama, JARVIS Live :3230, modele chmurowe z kluczami, WebLLM).
 *
 * - Działa wyłącznie na żądanie lub w tle, gdy okno aplikacji jest widoczne (zero marnowania baterii).
 * - Dostarcza realny ping (ms), żywy stan (online/offline/idle), liczbę modeli i etykietę świeżości.
 * - ES2019 / Chrome 79 (Samsung S9) safe — bez lookbehind i bez \p{...}.
 */
import { store } from "./store";
import { PROVIDER_LIST, isUncensored, normalizeModalEndpoint } from "./providers/registry";
import { primaryKey } from "./keys";
import { testProvider } from "./brain";
import {
  checkActiveColabHealth,
  getColabStatus,
  isColabConfigured,
  shortGpuLabel,
  shortModelLabel,
} from "./colabConnect";
import { isModalServerlessUrl } from "./modalControl";
import { normalizeModalVoiceUrl } from "./modalVoice";
import { probeJarvisLiveHealth } from "./jarvisLiveClient";
import { detectOllama } from "./privateMode";
import type { ProviderId } from "./providers/types";

export type LiveBackendKind = "modal" | "colab" | "ollama" | "live" | "cloud" | "webllm";
export type LiveBackendState = "online" | "sleeping" | "offline" | "checking" | "ready" | "error";

export interface LiveBackendStatus {
  id: string;
  kind: LiveBackendKind;
  provider?: ProviderId;
  label: string;
  state: LiveBackendState;
  model?: string;
  /** Pełny identyfikator modelu (np. Qwen/Qwen2.5-72B-Instruct-AWQ) do 1-klik aktywacji. */
  modelId?: string;
  detail?: string;
  latencyMs?: number;
  uncensored?: boolean;
  checkedAt: number;
}

export interface LiveModelsSnapshot {
  items: LiveBackendStatus[];
  updatedAt: number;
}

export interface ProbeModelsOptions {
  /** Gdy true — wykonuje realny lekki test kluczy chmurowych (Gemini, Groq, OpenRouter, Claude…), wykrywając błędne klucze lub limity. */
  deepCloudCheck?: boolean;
}

const listeners = new Set<(snap: LiveModelsSnapshot) => void>();
let snapshot: LiveModelsSnapshot = { items: [], updatedAt: 0 };
let inFlightProbe: Promise<LiveModelsSnapshot> | null = null;

function notify(): void {
  const copy: LiveModelsSnapshot = {
    updatedAt: snapshot.updatedAt,
    items: snapshot.items.map((x) => ({ ...x })),
  };
  for (const fn of listeners) {
    try {
      fn(copy);
    } catch {
      /* ignore */
    }
  }
}

export function getLiveModelStatuses(): LiveModelsSnapshot {
  return {
    updatedAt: snapshot.updatedAt,
    items: snapshot.items.map((x) => ({ ...x })),
  };
}

export function subscribeLiveModelStatuses(fn: (snap: LiveModelsSnapshot) => void): () => void {
  listeners.add(fn);
  fn(getLiveModelStatuses());
  return () => {
    listeners.delete(fn);
  };
}

/** Zwróć zwięzły opis świeżości ostatniego sprawdzenia (np. "przed chwilą", "12 s temu", "2 min temu"). */
export function formatFreshnessAge(checkedAt?: number, now = Date.now()): string {
  if (!checkedAt || checkedAt <= 0) return "jeszcze nie sprawdzano";
  const sec = Math.max(0, Math.round((now - checkedAt) / 1000));
  if (sec < 5) return "na żywo (przed chwilą)";
  if (sec < 60) return `${sec} s temu`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min temu`;
  return `${Math.floor(min / 60)} h temu`;
}

/**
 * Aktywnie sprawdź na żywo wszystkie skonfigurowane silniki AI użytkownika
 * (Modal Serverless GPU, Google Colab GPU, Ollama, Live :3230, Chmura, WebLLM).
 * Każda sonda ma krótki timeout i nigdy nie rzuca wyjątku ani nie blokuje interfejsu.
 */
export async function probeAllConfiguredModelsLive(
  timeoutMs = 3000,
  opts: ProbeModelsOptions = {},
): Promise<LiveModelsSnapshot> {
  if (inFlightProbe && !opts.deepCloudCheck) return inFlightProbe;

  const runProbe = (async () => {
    const s = store.settings;
    const now = Date.now();
    const tasks: Promise<LiveBackendStatus | null>[] = [];

    // 0) Modal Serverless GPU (*.modal.run — Qwen2.5 72B / Qwen3 32B / Dolphin 24B + Modal Voice PL)
    if (isModalServerlessUrl(s.modalUrl)) {
      tasks.push(
        (async () => {
          const t0 = Date.now();
          const modalKey = primaryKey("modal") || "";
          const base = normalizeModalEndpoint(s.modalUrl || "").replace(/\/v1\/chat\/completions$/i, "");
          const voiceUrl = normalizeModalVoiceUrl(s.modalVoiceUrl || "");
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), Math.max(3500, timeoutMs));
          let state: LiveBackendState = "sleeping";
          let detail = "Śpi ($0/h) — obudzi się przy 1. wiadomości";
          let activeModel =
            s.provider === "modal" && s.model && s.model !== "auto"
              ? s.model
              : "Qwen/Qwen2.5-72B-Instruct-AWQ";
          let latencyMs: number | undefined;

          try {
            const headers: Record<string, string> = modalKey ? { authorization: `Bearer ${modalKey}` } : {};
            const res = await fetch(`${base}/v1/models`, { method: "GET", headers, signal: ctrl.signal });
            latencyMs = Math.max(1, Date.now() - t0);
            if (res.ok) {
              const data = (await res.json().catch(() => null)) as { data?: Array<{ id?: string }> } | null;
              if (data?.data?.[0]?.id) activeModel = data.data[0].id;
              state = "online";
              detail = `A100/L4 aktywny${voiceUrl ? " · 🎙 Modal Voice PL" : ""}`;
            } else if (res.status === 401 || res.status === 403) {
              state = "error";
              detail = "Nieprawidłowy klucz VLLM_API_KEY (sprawdź klucz Modal)";
            } else if (res.status === 503 || res.status === 502 || res.status === 504) {
              state = "sleeping";
              detail = "Budzi się ze snu ($0/h) — spróbuj za chwilę";
            } else {
              state = "error";
              detail = `Błąd serwera Modal (HTTP ${res.status})`;
            }
          } catch {
            // Timeout na serverless Modal oznacza zwykle, że kontener śpi na $0 i dopiero wstaje
            state = modalKey ? "sleeping" : "error";
            detail = modalKey
              ? `Śpi ($0/h) — gotowy do wybudzenia${voiceUrl ? " · 🎙 Voice PL" : ""}`
              : "Brak klucza VLLM_API_KEY";
          } finally {
            clearTimeout(timer);
          }

          return {
            id: "modal",
            kind: "modal",
            provider: "modal",
            label: "Modal GPU",
            state,
            model: shortModelLabel(activeModel),
            modelId: activeModel,
            detail,
            latencyMs,
            uncensored: isUncensored(activeModel),
            checkedAt: Date.now(),
          };
        })(),
      );
    }

    // 1) Google Colab GPU (jeśli skonfigurowany)
    if (isColabConfigured(s)) {
      tasks.push(
        (async () => {
          const st = await checkActiveColabHealth(Math.max(2500, timeoutMs), { silent: true });
          const m = st.model || s.model || "Colab";
          const details: string[] = [];
          if (st.state === "online") {
            if (st.vramUsedGb != null && st.vramGb != null) details.push(`VRAM ${st.vramUsedGb}/${st.vramGb} GB`);
            else if (st.vramGb != null) details.push(`${st.vramGb} GB VRAM`);
            if (st.tokensPerSec != null && st.tokensPerSec > 0) details.push(`${st.tokensPerSec} tok/s`);
            if (st.voiceTts) details.push("🎙 PL TTS");
            if (st.voiceAsr) details.push("Whisper");
          } else {
            details.push(st.error || "Tunel offline");
          }
          return {
            id: "colab",
            kind: "colab",
            provider: "modal",
            label: `Colab ${shortGpuLabel(st.gpu)}`,
            state: st.state === "online" ? "online" : st.state === "checking" ? "checking" : "offline",
            model: shortModelLabel(m),
            modelId: st.model || undefined,
            detail: details.join(" · "),
            latencyMs: st.latencyMs,
            uncensored: st.uncensored ?? isUncensored(m),
            checkedAt: st.checkedAt || Date.now(),
          };
        })(),
      );
    }

    // 2) Lokalna Ollama (jeśli wpisany adres)
    if (s.ollamaUrl?.trim()) {
      const ollamaUrl = s.ollamaUrl.trim();
      tasks.push(
        (async () => {
          const t0 = Date.now();
          const det = await Promise.race([
            detectOllama(ollamaUrl).catch(() => null),
            new Promise<null>((r) => setTimeout(() => r(null), Math.min(2500, timeoutMs))),
          ]);
          const latencyMs = Math.max(1, Date.now() - t0);
          const activeModel = s.ollamaModelComplex || s.ollamaModelSimple || (det?.models?.[0] || "auto");
          return {
            id: "ollama",
            kind: "ollama",
            provider: "ollama",
            label: "Ollama (lokalna)",
            state: det?.ok ? "online" : "offline",
            model: shortModelLabel(activeModel),
            modelId: activeModel,
            detail: det?.ok ? `${det.models.length} modeli gotowych` : "Serwer nie odpowiada",
            latencyMs: det?.ok ? latencyMs : undefined,
            uncensored: isUncensored(activeModel),
            checkedAt: Date.now(),
          };
        })(),
      );
    }

    // 3) JARVIS Live Voice (:3230 — Ubuntu / LAN)
    // Domyślnego lokalnego 127.0.0.1:3230 NIE pokazujemy na czerwono, gdy offline (na telefonie nie działa lokalny serwer PC).
    if (s.liveVoiceUrl?.trim()) {
      const lvUrl = s.liveVoiceUrl.trim();
      const isDefaultLoopback = /^https?:\/\/(?:127\.0\.0\.1|localhost):3230\/?$/i.test(lvUrl);
      tasks.push(
        (async () => {
          const t0 = Date.now();
          const probe = await probeJarvisLiveHealth(lvUrl, Math.min(2200, timeoutMs), s.liveVoiceToken || "");
          if (!probe.ok && isDefaultLoopback) return null;
          const latencyMs = Math.max(1, Date.now() - t0);
          return {
            id: "live",
            kind: "live",
            label: "JARVIS Live (:3230)",
            state: probe.ok ? "online" : "offline",
            model: probe.data?.mode ? `tryb ${String(probe.data.mode).toUpperCase()}` : undefined,
            detail: probe.ok ? "Głos Full-Duplex gotowy" : "Nie odpowiada",
            latencyMs: probe.ok ? latencyMs : undefined,
            checkedAt: Date.now(),
          };
        })(),
      );
    }

    // 4) Skonfigurowane modele chmurowe (tylko z wpisanym kluczem!)
    const isNetOnline = typeof navigator === "undefined" ? true : navigator.onLine !== false;
    const cloudProviders = PROVIDER_LIST.filter(
      (meta) => meta.id !== "modal" && meta.id !== "ollama" && meta.id !== "webllm" && Boolean((s.keys?.[meta.id] || "").trim()),
    );

    if (opts.deepCloudCheck && isNetOnline) {
      for (const meta of cloudProviders) {
        const key = primaryKey(meta.id) || (s.keys?.[meta.id] || "").trim();
        const activeModel = s.provider === meta.id && s.model && s.model !== "auto" ? s.model : meta.defaultModel;
        tasks.push(
          (async () => {
            const t0 = Date.now();
            try {
              const res = await Promise.race([
                testProvider(meta.id, key, activeModel),
                new Promise<string>((r) => setTimeout(() => r("⚠ Timeout sprawdzenia"), Math.max(4500, timeoutMs))),
              ]);
              const latencyMs = Math.max(1, Date.now() - t0);
              const ok = res.startsWith("✅");
              const cleanDetail = res.replace(/^[✅❌⚠]\s*/, "").slice(0, 96);
              return {
                id: `cloud:${meta.id}`,
                kind: "cloud",
                provider: meta.id,
                label: meta.label.split("(")[0].trim(),
                state: ok ? "online" : "error",
                model: shortModelLabel(activeModel),
                modelId: activeModel,
                detail: ok ? `Działa · ${cleanDetail || "OK"}` : cleanDetail || "Błąd klucza lub limitu",
                latencyMs: ok ? latencyMs : undefined,
                uncensored: isUncensored(activeModel),
                checkedAt: Date.now(),
              };
            } catch (e) {
              return {
                id: `cloud:${meta.id}`,
                kind: "cloud",
                provider: meta.id,
                label: meta.label.split("(")[0].trim(),
                state: "error",
                model: shortModelLabel(activeModel),
                modelId: activeModel,
                detail: e instanceof Error ? e.message.slice(0, 90) : "Błąd połączenia",
                uncensored: isUncensored(activeModel),
                checkedAt: Date.now(),
              };
            }
          })(),
        );
      }
    }

    const resolvedAsync = (await Promise.all(tasks)).filter((x): x is LiveBackendStatus => Boolean(x));

    const cloudItems: LiveBackendStatus[] = [];
    if (!opts.deepCloudCheck || !isNetOnline) {
      for (const meta of cloudProviders) {
        const activeModel = s.provider === meta.id && s.model && s.model !== "auto" ? s.model : meta.defaultModel;
        cloudItems.push({
          id: `cloud:${meta.id}`,
          kind: "cloud",
          provider: meta.id,
          label: meta.label.split("(")[0].trim(),
          state: isNetOnline ? "ready" : "offline",
          model: shortModelLabel(activeModel),
          modelId: activeModel,
          detail: isNetOnline ? "Klucz aktywny · gotowy" : "Brak sieci",
          uncensored: isUncensored(activeModel),
          checkedAt: now,
        });
      }
    }

    // 4b) Wbudowane AI JARVIS bez kluczy
    if (s.zeroKeyCloudEnabled && !s.onDeviceOnly) {
      cloudItems.unshift({
        id: "builtin:zero-key",
        kind: "cloud",
        provider: "openrouter",
        label: "Wbudowane AI JARVIS",
        state: isNetOnline ? "online" : "offline",
        model: "Szybki model startowy",
        modelId: "auto",
        detail: isNetOnline ? "Gotowe bez kluczy · 0 zł" : "Brak sieci",
        checkedAt: now,
      });
    }

    // 5) WebLLM on-device (offline w urządzeniu)
    if (s.webllmEnabled) {
      cloudItems.push({
        id: "webllm",
        kind: "webllm",
        provider: "webllm",
        label: "WebLLM (Offline)",
        state: "ready",
        model: shortModelLabel(s.webllmModel || "auto"),
        modelId: s.webllmModel || "auto",
        detail: "Lokalnie w urządzeniu (0 zł)",
        uncensored: isUncensored(s.webllmModel || ""),
        checkedAt: now,
      });
    }

    // Jeśli Colab nie był w tasks, sprawdź stan w pamięci (np. w trakcie łączenia)
    if (!resolvedAsync.some((x) => x.id === "colab") && getColabStatus().state === "checking") {
      resolvedAsync.unshift({
        id: "colab",
        kind: "colab",
        provider: "modal",
        label: "Colab GPU",
        state: "checking",
        detail: "Łączę…",
        checkedAt: now,
      });
    }

    snapshot = {
      items: [...resolvedAsync, ...cloudItems],
      updatedAt: Date.now(),
    };
    notify();
    return getLiveModelStatuses();
  })();

  if (!opts.deepCloudCheck) {
    inFlightProbe = runProbe;
    try {
      return await inFlightProbe;
    } finally {
      inFlightProbe = null;
    }
  }
  return runProbe;
}
