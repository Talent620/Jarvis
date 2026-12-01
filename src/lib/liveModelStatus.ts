/**
 * JARVIS Live Model Status — lekki, bieżący monitor stanu wszystkich skonfigurowanych mózgów AI
 * (Google Colab GPU, lokalna Ollama, JARVIS Live :3230, modele chmurowe z kluczami, WebLLM).
 *
 * - Działa wyłącznie na żądanie lub w tle, gdy okno aplikacji jest widoczne (zero marnowania baterii).
 * - Dostarcza realny ping (ms), żywy stan (online/offline/idle), liczbę modeli i etykietę świeżości.
 * - ES2019 / Chrome 79 (Samsung S9) safe — bez lookbehind i bez \p{...}.
 */
import { store } from "./store";
import { PROVIDER_LIST, isUncensored } from "./providers/registry";
import {
  checkActiveColabHealth,
  getColabStatus,
  isColabConfigured,
  shortGpuLabel,
  shortModelLabel,
} from "./colabConnect";
import { probeJarvisLiveHealth } from "./jarvisLiveClient";
import { detectOllama } from "./privateMode";

export type LiveBackendKind = "colab" | "ollama" | "live" | "cloud" | "webllm";
export type LiveBackendState = "online" | "offline" | "checking" | "ready";

export interface LiveBackendStatus {
  id: string;
  kind: LiveBackendKind;
  label: string;
  state: LiveBackendState;
  model?: string;
  detail?: string;
  latencyMs?: number;
  uncensored?: boolean;
  checkedAt: number;
}

export interface LiveModelsSnapshot {
  items: LiveBackendStatus[];
  updatedAt: number;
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
 * Aktywnie sprawdź na żywo wszystkie skonfigurowane silniki AI użytkownika (Colab GPU, Ollama, Live :3230, Chmura, WebLLM).
 * Każda sonda ma krótki timeout i nigdy nie rzuca wyjątku ani nie blokuje interfejsu.
 */
export async function probeAllConfiguredModelsLive(timeoutMs = 3000): Promise<LiveModelsSnapshot> {
  if (inFlightProbe) return inFlightProbe;

  inFlightProbe = (async () => {
    const s = store.settings;
    const now = Date.now();
    const tasks: Promise<LiveBackendStatus | null>[] = [];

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
            label: `Colab ${shortGpuLabel(st.gpu)}`,
            state: st.state === "online" ? "online" : st.state === "checking" ? "checking" : "offline",
            model: shortModelLabel(m),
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
            label: "Ollama (lokalna)",
            state: det?.ok ? "online" : "offline",
            model: shortModelLabel(activeModel),
            detail: det?.ok ? `${det.models.length} modeli gotowych` : "Serwer nie odpowiada",
            latencyMs: det?.ok ? latencyMs : undefined,
            uncensored: isUncensored(activeModel),
            checkedAt: Date.now(),
          };
        })(),
      );
    }

    // 3) JARVIS Live Voice (:3230 — Ubuntu / LAN)
    if (s.liveVoiceUrl?.trim()) {
      const lvUrl = s.liveVoiceUrl.trim();
      tasks.push(
        (async () => {
          const t0 = Date.now();
          const probe = await probeJarvisLiveHealth(lvUrl, Math.min(2200, timeoutMs), s.liveVoiceToken || "");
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

    const resolvedAsync = (await Promise.all(tasks)).filter((x): x is LiveBackendStatus => Boolean(x));

    // 4) Skonfigurowane modele chmurowe (tylko z wpisanym kluczem — bez zbędnych płatnych requestów, stan na podstawie sieci + konfiguracji)
    const isNetOnline = typeof navigator === "undefined" ? true : navigator.onLine !== false;
    const cloudItems: LiveBackendStatus[] = [];
    for (const meta of PROVIDER_LIST) {
      if (meta.id === "modal" || meta.id === "ollama" || meta.id === "webllm") continue;
      if (!(s.keys?.[meta.id] || "").trim()) continue;
      const activeModel = s.provider === meta.id && s.model && s.model !== "auto" ? s.model : meta.defaultModel;
      cloudItems.push({
        id: `cloud:${meta.id}`,
        kind: "cloud",
        label: meta.label.split("(")[0].trim(),
        state: isNetOnline ? "ready" : "offline",
        model: shortModelLabel(activeModel),
        detail: isNetOnline ? "Klucz aktywny · gotowy" : "Brak sieci",
        uncensored: isUncensored(activeModel),
        checkedAt: now,
      });
    }

    // 5) WebLLM on-device (offline w urządzeniu)
    if (s.webllmEnabled) {
      cloudItems.push({
        id: "webllm",
        kind: "webllm",
        label: "WebLLM (Offline)",
        state: "ready",
        model: shortModelLabel(s.webllmModel || "auto"),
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

  try {
    return await inFlightProbe;
  } finally {
    inFlightProbe = null;
  }
}
