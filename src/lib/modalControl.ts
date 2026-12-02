/**
 * JARVIS Modal Control — pełne uruchamianie, wybudzanie, zmiana flagowych modeli i 1-klik
 * parowanie Modal Serverless GPU (deploy/modal_brain.py + deploy/modal_voice.py)
 * BEZ WYCHODZENIA Z APLIKACJI JARVIS (Android APK + Ubuntu Desktop).
 *
 * - 100% ES2019 / Chrome 79 (Samsung S9) safe — bez lookbehind i bez \p{...}.
 * - Zero sekretów w kodzie i logach (tokeny tylko z lokalnych ustawień użytkownika).
 */
import { store } from "./store";
import { primaryKey } from "./keys";
import { normalizeModalEndpoint, isUncensored } from "./providers/registry";
import { normalizeModalVoiceUrl } from "./modalVoice";
import { resetHealth } from "./autocore/health";

export type ModalGpuChoice = "auto" | "L4" | "L40S" | "A100-40GB" | "A100-80GB";
export type ModalTtsEngineChoice = "auto" | "chatterbox" | "edge";
export type ModalRuntimeConnState = "unconfigured" | "sleeping" | "waking" | "online" | "error";

export interface ModalBrainPresetMeta {
  id: string;
  model: string;
  label: string;
  badge: string;
  gpu: Exclude<ModalGpuChoice, "auto">;
  uncensored: boolean;
  estHourlyUsd: number;
  estFreeHoursPerMonth: number;
  tagline: string;
}

/** Kuratorowana lista najmocniejszych modeli na Modal Serverless (scale-to-zero po 60 s = $0 na postoju). */
export const MODAL_BRAIN_PRESET_CATALOG: ModalBrainPresetMeta[] = [
  {
    id: "qwen2.5-72b-awq",
    model: "Qwen/Qwen2.5-72B-Instruct-AWQ",
    label: "Qwen2.5 72B AWQ (Najlepszy do wszystkiego)",
    badge: "🏛",
    gpu: "A100-80GB",
    uncensored: false,
    estHourlyUsd: 2.5,
    estFreeHoursPerMonth: 12,
    tagline: "Domyślny gigant 72B (32K ctx + narzędzia + polski + kod + głos) na A100-80GB",
  },
  {
    id: "qwen3-32b-awq",
    model: "Qwen/Qwen3-32B-AWQ",
    label: "Qwen3 32B AWQ (Szybki + Oszczędny L4)",
    badge: "🧠",
    gpu: "L4",
    uncensored: false,
    estHourlyUsd: 0.8,
    estFreeHoursPerMonth: 37,
    tagline: "Najmocniejszy agent z pełnym tool-callingiem na L4 (~37h/mies. w $30)",
  },
  {
    id: "dolphin-24b-uncensored",
    model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
    label: "Dolphin 24B Venice",
    badge: "🐬",
    gpu: "L4",
    uncensored: true,
    estHourlyUsd: 0.8,
    estFreeHoursPerMonth: 37,
    tagline: "Król naturalnych rozmów 0 cenzury — mieści się w darmowych $30/mies. (L4)",
  },
  {
    id: "cydonia-24b-uncensored",
    model: "TheDrummer/Cydonia-24B-v4.3",
    label: "Cydonia 24B v4.3",
    badge: "🔥",
    gpu: "L4",
    uncensored: true,
    estHourlyUsd: 0.8,
    estFreeHoursPerMonth: 37,
    tagline: "Kreatywny 18+ i roleplay 0 odmów — świetny stosunek mocy do ceny (L4)",
  },
  {
    id: "mistral-small-3.2-24b-uncensored",
    model: "huihui-ai/Huihui-Mistral-Small-3.2-24B-Instruct-2506-abliterated",
    label: "Mistral Small 3.2 24B",
    badge: "⚡",
    gpu: "L4",
    uncensored: true,
    estHourlyUsd: 0.8,
    estFreeHoursPerMonth: 37,
    tagline: "Świeży Mistral 3.2 24B abliterated — szybki, błyskotliwy po polsku (L4)",
  },
  {
    id: "qwen3.6-35b-moe-uncensored",
    model: "huihui-ai/Huihui-Qwen3.6-35B-A3B-abliterated",
    label: "Qwen3.6 35B MoE",
    badge: "🚀",
    gpu: "A100-40GB",
    uncensored: true,
    estHourlyUsd: 2.1,
    estFreeHoursPerMonth: 14,
    tagline: "Rakieta głosowa 80–120 tok/s (wiedza 35B, prędkość 3B), 0 cenzury (A100-40GB)",
  },
  {
    id: "qwen3-32b-uncensored",
    model: "huihui-ai/Qwen3-32B-abliterated",
    label: "Qwen3 32B Uncensored",
    badge: "🛡",
    gpu: "A100-40GB",
    uncensored: true,
    estHourlyUsd: 2.1,
    estFreeHoursPerMonth: 14,
    tagline: "Głęboka logika, kod i wiedza 32B totalnie bez cenzury (A100-40GB)",
  },
  {
    id: "euryale-70b-uncensored",
    model: "Sao10K/L3.3-70B-Euryale-v2.3",
    label: "Euryale 70B v2.3",
    badge: "👑",
    gpu: "A100-80GB",
    uncensored: true,
    estHourlyUsd: 2.5,
    estFreeHoursPerMonth: 12,
    tagline: "Flagowy gigant 70B — najbardziej ludzkie rozmowy i fikcja 18+ (A100-80GB)",
  },
  {
    id: "llama3.3-70b-uncensored",
    model: "huihui-ai/Llama-3.3-70B-Instruct-abliterated",
    label: "Llama 3.3 70B",
    badge: "🐉",
    gpu: "A100-80GB",
    uncensored: true,
    estHourlyUsd: 2.5,
    estFreeHoursPerMonth: 12,
    tagline: "Wszechstronny kolos 70B bez cenzury (A100-80GB)",
  },
];

export interface ModalRuntimeStatus {
  state: ModalRuntimeConnState;
  brainUrl: string;
  voiceUrl: string;
  brainOnline: boolean;
  voiceOnline: boolean;
  activeModel?: string;
  latencyMs?: number;
  checkedAt?: number;
  message?: string;
}

export interface ModalPairingPayload {
  brainUrl?: string;
  voiceUrl?: string;
  token?: string;
  model?: string;
  preset?: string;
}

export interface ModalDeployResult {
  ok: boolean;
  message: string;
  runUrl?: string;
  runId?: number;
  status?: string;
  conclusion?: string | null;
}

const DEFAULT_MODAL_REPO = "Talent620/Jarvis";
const DEFAULT_MODAL_REF = "feat/jarvis-live-voice";
const DEFAULT_WORKFLOW_FILE = "deploy-modal.yml";

const statusListeners = new Set<(st: ModalRuntimeStatus) => void>();
let modalStatus: ModalRuntimeStatus = {
  state: "unconfigured",
  brainUrl: "",
  voiceUrl: "",
  brainOnline: false,
  voiceOnline: false,
};

function emitStatus(next: ModalRuntimeStatus): ModalRuntimeStatus {
  modalStatus = next;
  for (const fn of statusListeners) {
    try {
      fn(getModalStatus());
    } catch {
      /* ignore */
    }
  }
  return getModalStatus();
}

/** Pure: czy URL wskazuje na stały serverless endpoint Modal.com (*.modal.run). */
export function isModalServerlessUrl(url?: string): boolean {
  const s = String(url || "").trim();
  if (!s) return false;
  return /\.modal\.run(?:\/|$|\?)/i.test(s) && !/trycloudflare\.com|ngrok/i.test(s);
}

/** Pobierz aktualny stan połączenia z Modal Serverless GPU. */
export function getModalStatus(): ModalRuntimeStatus {
  const brainUrl = String(store.settings.modalUrl || "").trim();
  const voiceUrl = String(store.settings.modalVoiceUrl || "").trim();
  if (!isModalServerlessUrl(brainUrl) && !isModalServerlessUrl(voiceUrl)) {
    return {
      state: "unconfigured",
      brainUrl: "",
      voiceUrl: "",
      brainOnline: false,
      voiceOnline: false,
    };
  }
  return {
    ...modalStatus,
    brainUrl: isModalServerlessUrl(brainUrl) ? brainUrl : modalStatus.brainUrl,
    voiceUrl: isModalServerlessUrl(voiceUrl) ? voiceUrl : modalStatus.voiceUrl,
  };
}

export function subscribeModalStatus(fn: (st: ModalRuntimeStatus) => void): () => void {
  statusListeners.add(fn);
  fn(getModalStatus());
  return () => {
    statusListeners.delete(fn);
  };
}

function getModalToken(): string {
  const direct = String(store.settings.keys?.modal || "").trim().split(/[\r\n,]+/)[0]?.trim() || "";
  return direct || primaryKey("modal") || "";
}

function getGitHubToken(): string {
  const direct = String(store.settings.keys?.github || "").trim().split(/[\r\n,]+/)[0]?.trim() || "";
  return direct || primaryKey("github") || "";
}

/**
 * Pure: rozparsuj link parowania Modala (`jarvis-modal://pair?url=...&voice=...&token=...&model=...`),
 * blok JSON lub surowy adres `https://...modal.run`.
 */
export function parseModalPairingInput(raw: string): ModalPairingPayload | null {
  const text = String(raw || "").trim();
  if (!text) return null;

  // 1) Deep-link jarvis-modal://pair?url=...&voice=...&token=...&model=...&preset=...
  const deepMatch = text.match(/jarvis-modal:\/\/[^\s"'<>]+/i);
  if (deepMatch) {
    try {
      const normalized = deepMatch[0].replace(/^jarvis-modal:\/\//i, "https://jarvis-modal.local/");
      const u = new URL(normalized);
      const brainRaw = u.searchParams.get("url") || u.searchParams.get("brain") || "";
      const voiceRaw = u.searchParams.get("voice") || u.searchParams.get("voiceUrl") || "";
      const token = (u.searchParams.get("token") || u.searchParams.get("key") || "").trim();
      const preset = (u.searchParams.get("preset") || "").trim();
      const presetMeta = MODAL_BRAIN_PRESET_CATALOG.find((p) => p.id === preset);
      const model = (u.searchParams.get("model") || presetMeta?.model || "").trim();
      if (brainRaw || voiceRaw) {
        return {
          ...(brainRaw ? { brainUrl: brainRaw.trim() } : {}),
          ...(voiceRaw ? { voiceUrl: voiceRaw.trim() } : {}),
          ...(token ? { token } : {}),
          ...(model ? { model } : {}),
          ...(preset ? { preset } : {}),
        };
      }
    } catch {
      /* spróbuj innych formatów poniżej */
    }
  }

  // 2) Blok JSON z modalUrl / modalVoiceUrl / token
  if (text.startsWith("{") && text.endsWith("}")) {
    try {
      const obj = JSON.parse(text) as Record<string, unknown>;
      const brainRaw = String(obj.modalUrl || obj.brainUrl || obj.url || "").trim();
      const voiceRaw = String(obj.modalVoiceUrl || obj.voiceUrl || "").trim();
      const token = String(obj.token || obj.apiKey || obj.key || "").trim();
      const model = String(obj.model || "").trim();
      if (isModalServerlessUrl(brainRaw) || isModalServerlessUrl(voiceRaw)) {
        return {
          ...(isModalServerlessUrl(brainRaw) ? { brainUrl: brainRaw } : {}),
          ...(isModalServerlessUrl(voiceRaw) ? { voiceUrl: voiceRaw } : {}),
          ...(token ? { token } : {}),
          ...(model ? { model } : {}),
        };
      }
    } catch {
      /* ignore */
    }
  }

  // 3) Jeden lub dwa surowe adresy https://...modal.run w tekście (odróżnia brain vs voice)
  const urls = text.match(/https?:\/\/[^\s"'<>]*\.modal\.run[^\s"'<>]*/gi) || [];
  if (urls.length > 0) {
    let brainUrl = "";
    let voiceUrl = "";
    for (const u of urls) {
      const clean = u.replace(/[),.;]+$/, "");
      if (/voice/i.test(clean) && !voiceUrl) {
        voiceUrl = clean;
      } else if (!brainUrl) {
        brainUrl = clean;
      } else if (!voiceUrl) {
        voiceUrl = clean;
      }
    }
    // Opcjonalny token obok adresu (np. "token=jvllm_..." lub "jvllm_...")
    const tokMatch = text.match(/(?:token|key)\s*[:=]\s*([A-Za-z0-9_.-]{8,})/i) || text.match(/\b(jvllm_[A-Za-z0-9_.-]{8,})\b/);
    return {
      ...(brainUrl ? { brainUrl } : {}),
      ...(voiceUrl ? { voiceUrl } : {}),
      ...(tokMatch?.[1] ? { token: tokMatch[1].trim() } : {}),
    };
  }

  return null;
}

/**
 * Wybudź i rozgrzej Modal Serverless GPU (Brain + Voice) jednym kliknięciem z wnętrza JARVIS-a.
 * Ponieważ Modal zasypia po 60 s do $0, ten przycisk podnosi kontener z GPU Snapshotem
 * zanim zaczniesz mówić (0 s czekania w pierwszej turze rozmowy!).
 */
export async function wakeModalGpu(opts: {
  brainUrl?: string;
  voiceUrl?: string;
  token?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
} = {}): Promise<ModalRuntimeStatus> {
  const doFetch = opts.fetchImpl || fetch;
  const rawBrain = String(opts.brainUrl ?? store.settings.modalUrl ?? "").trim();
  const rawVoice = String(opts.voiceUrl ?? store.settings.modalVoiceUrl ?? "").trim();
  const token = String(opts.token ?? getModalToken()).trim();
  const hasBrain = isModalServerlessUrl(rawBrain);
  const hasVoice = isModalServerlessUrl(rawVoice);

  if (!hasBrain && !hasVoice) {
    return emitStatus({
      state: "unconfigured",
      brainUrl: "",
      voiceUrl: "",
      brainOnline: false,
      voiceOnline: false,
      message: "Brak adresu Modal (*.modal.run). Wklej adres lub użyj „🚀 Wdróż Modal z JARVIS-a”.",
    });
  }

  const timeoutMs = opts.timeoutMs ?? 25_000;
  emitStatus({
    ...modalStatus,
    state: "waking",
    brainUrl: hasBrain ? rawBrain : "",
    voiceUrl: hasVoice ? rawVoice : "",
    message: "⚡ Budzę GPU na Modal Serverless (GPU Snapshot)…",
  });

  const t0 = Date.now();
  const fetchWithLimit = async (url: string, headers: Record<string, string>) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      return await doFetch(url, { method: "GET", headers, signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
  };

  let brainOnline = false;
  let voiceOnline = false;
  let activeModel: string | undefined;

  const brainCheck = async () => {
    if (!hasBrain) return;
    const base = normalizeModalEndpoint(rawBrain).replace(/\/v1\/chat\/completions$/i, "");
    const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
    try {
      const res = await fetchWithLimit(`${base}/v1/models`, headers);
      if (res.ok) {
        brainOnline = true;
        const data = (await res.json().catch(() => null)) as { data?: Array<{ id?: string }> } | null;
        const firstId = data?.data?.[0]?.id;
        if (firstId) activeModel = firstId;
        return;
      }
      // 401 oznacza, że serwer GPU JUŻ żyje, ale klucz API jest inny
      if (res.status === 401 || res.status === 403) {
        brainOnline = true;
        return;
      }
    } catch {
      /* sprawdź /health jako zapas */
    }
    try {
      const hRes = await fetchWithLimit(`${base}/health`, headers);
      if (hRes.ok) brainOnline = true;
    } catch {
      /* nadal śpi lub niedostępny */
    }
  };

  const voiceCheck = async () => {
    if (!hasVoice) return;
    const vBase = normalizeModalVoiceUrl(rawVoice);
    try {
      const res = await fetchWithLimit(`${vBase}/health`, {});
      if (res.ok) voiceOnline = true;
    } catch {
      /* ignore */
    }
  };

  await Promise.all([brainCheck(), voiceCheck()]);
  const latencyMs = Math.max(1, Date.now() - t0);

  if (brainOnline || voiceOnline) {
    if (activeModel && store.settings.provider === "modal") {
      store.setSettings({ model: activeModel });
    }
    return emitStatus({
      state: "online",
      brainUrl: hasBrain ? rawBrain : "",
      voiceUrl: hasVoice ? rawVoice : "",
      brainOnline,
      voiceOnline,
      activeModel: activeModel || store.settings.model,
      latencyMs,
      checkedAt: Date.now(),
      message: `🟢 Modal GPU gotowy (${latencyMs} ms)${activeModel ? ` · ${activeModel.split("/").pop()}` : ""}${voiceOnline ? " · Głos ON" : ""}`,
    });
  }

  return emitStatus({
    state: "sleeping",
    brainUrl: hasBrain ? rawBrain : "",
    voiceUrl: hasVoice ? rawVoice : "",
    brainOnline: false,
    voiceOnline: false,
    latencyMs,
    checkedAt: Date.now(),
    message: "⚪ Modal GPU jeszcze się budzi albo śpi ($0) — wyślij wiadomość lub kliknij ponownie za 10 s.",
  });
}

/** 1-klik podłączenie Modala z linku `jarvis-modal://`, JSON albo surowego URL `*.modal.run`. */
export async function connectModalFromInput(
  raw: string,
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<{ ok: boolean; status: ModalRuntimeStatus; message: string }> {
  const parsed = parseModalPairingInput(raw);
  if (!parsed || (!parsed.brainUrl && !parsed.voiceUrl)) {
    return {
      ok: false,
      status: getModalStatus(),
      message: "Nie rozpoznano adresu Modal. Wklej link jarvis-modal://… albo adres https://…modal.run.",
    };
  }

  const nextKeys = { ...store.settings.keys };
  if (parsed.token) nextKeys.modal = parsed.token;

  const patch: Record<string, unknown> = {
    keys: nextKeys,
    freeMode: false,
    onDeviceOnly: false,
  };
  if (parsed.brainUrl) {
    const cleanBrain = parsed.brainUrl.replace(/\/+$/, "");
    patch.modalUrl = /\/v1$/i.test(cleanBrain) ? cleanBrain : `${cleanBrain}/v1`;
    patch.provider = "modal";
  }
  if (parsed.voiceUrl) {
    patch.modalVoiceUrl = normalizeModalVoiceUrl(parsed.voiceUrl);
  }
  if (parsed.model) {
    patch.model = parsed.model;
    if (isUncensored(parsed.model)) patch.unfilteredLocal = true;
  }

  store.setSettings(patch as Partial<typeof store.settings>);
  try {
    resetHealth();
  } catch {
    /* ignore */
  }

  const st = await wakeModalGpu({
    brainUrl: typeof patch.modalUrl === "string" ? patch.modalUrl : store.settings.modalUrl,
    voiceUrl: typeof patch.modalVoiceUrl === "string" ? patch.modalVoiceUrl : store.settings.modalVoiceUrl,
    token: parsed.token || getModalToken(),
    timeoutMs: opts.timeoutMs ?? 12_000,
    fetchImpl: opts.fetchImpl,
  });

  if (st.state === "online") {
    return {
      ok: true,
      status: st,
      message: `⚡ Połączono z Modal Serverless GPU${st.activeModel ? ` (${st.activeModel.split("/").pop()})` : ""}${st.voiceOnline ? " + Modal Voice" : ""} — stały URL zapisany!`,
    };
  }
  return {
    ok: true,
    status: st,
    message: "✅ Stały URL Modal zapisany! GPU obudzi się automatycznie przy pierwszej wiadomości (0 zł na postoju).",
  };
}

/**
 * Odpal lub zmień model na Modal Serverless BEZ WYCHODZENIA Z JARVIS-a!
 * Wywołuje GitHub Actions workflow `deploy-modal.yml` przez REST API przy użyciu tokena GitHub
 * zapisanego w `⚙ → Klucze API → GitHub`.
 */
export async function dispatchModalDeployFromApp(opts: {
  preset: string;
  gpu?: ModalGpuChoice;
  ttsEngine?: ModalTtsEngineChoice;
  deployVoice?: boolean;
  deploySleep?: boolean;
  repo?: string;
  ref?: string;
  githubToken?: string;
  fetchImpl?: typeof fetch;
}): Promise<ModalDeployResult> {
  const token = String(opts.githubToken ?? getGitHubToken()).trim();
  if (!token) {
    return {
      ok: false,
      message: "Brak tokena GitHub — wklej swój GitHub PAT (z uprawnieniem Actions: Read & Write) w ⚙ → Klucze API → GitHub, aby odpalać Modal 1 klikiem z JARVIS-a.",
    };
  }

  const presetMeta = MODAL_BRAIN_PRESET_CATALOG.find((p) => p.id === opts.preset) || MODAL_BRAIN_PRESET_CATALOG[0];
  const repo = (opts.repo || DEFAULT_MODAL_REPO).trim();
  const ref = (opts.ref || DEFAULT_MODAL_REF).trim();
  const doFetch = opts.fetchImpl || fetch;

  const url = `https://api.github.com/repos/${repo}/actions/workflows/${DEFAULT_WORKFLOW_FILE}/dispatches`;
  try {
    const res = await doFetch(url, {
      method: "POST",
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        "x-github-api-version": "2022-11-28",
      },
      body: JSON.stringify({
        ref,
        inputs: {
          brain_preset: presetMeta.id,
          gpu_override: opts.gpu || "auto",
          tts_engine: opts.ttsEngine || "auto",
          deploy_voice: opts.deployVoice !== false,
          deploy_sleep: opts.deploySleep !== false,
        },
      }),
    });

    if (res.status === 204 || res.ok) {
      // Od razu ustaw docelowy model w ustawieniach, by po wdrożeniu JARVIS był zgrany z presetem
      store.setSettings({
        model: presetMeta.model,
        ...(presetMeta.uncensored ? { unfilteredLocal: true } : {}),
      });
      return {
        ok: true,
        status: "queued",
        runUrl: `https://github.com/${repo}/actions/workflows/${DEFAULT_WORKFLOW_FILE}`,
        message: `🚀 Uruchomiono wdrożenie Modal: ${presetMeta.badge} ${presetMeta.label} (${opts.gpu && opts.gpu !== "auto" ? opts.gpu : presetMeta.gpu}). Potrwa ok. 1–2 min — kliknij „Sprawdź status”, aby śledzić postęp.`,
      };
    }

    const errData = (await res.json().catch(() => null)) as { message?: string } | null;
    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        message: `Brak uprawnień tokena GitHub (HTTP ${res.status}): upewnij się, że PAT ma zakres „workflow” / Actions: Write.`,
      };
    }
    return {
      ok: false,
      message: `Nie udało się uruchomić wdrożenia Modal (HTTP ${res.status}${errData?.message ? `: ${errData.message}` : ""}).`,
    };
  } catch (e) {
    return {
      ok: false,
      message: `Błąd połączenia z GitHub Actions: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
}

/** Sprawdź na żywo status najnowszego uruchomienia `deploy-modal.yml` bez wychodzenia z JARVIS-a. */
export async function pollLatestModalDeployRun(opts: {
  repo?: string;
  githubToken?: string;
  fetchImpl?: typeof fetch;
} = {}): Promise<ModalDeployResult> {
  const token = String(opts.githubToken ?? getGitHubToken()).trim();
  const repo = (opts.repo || DEFAULT_MODAL_REPO).trim();
  const doFetch = opts.fetchImpl || fetch;

  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
  };
  if (token) headers.authorization = `Bearer ${token}`;

  try {
    const res = await doFetch(
      `https://api.github.com/repos/${repo}/actions/workflows/${DEFAULT_WORKFLOW_FILE}/runs?per_page=1`,
      { method: "GET", headers },
    );
    if (!res.ok) {
      return { ok: false, message: `Nie udało się pobrać statusu wdrożenia Modal (HTTP ${res.status}).` };
    }
    const data = (await res.json().catch(() => null)) as {
      workflow_runs?: Array<{
        id?: number;
        status?: string;
        conclusion?: string | null;
        html_url?: string;
        created_at?: string;
      }>;
    } | null;
    const run = data?.workflow_runs?.[0];
    if (!run) {
      return { ok: false, message: "Brak wcześniejszych uruchomień workflow Deploy JARVIS on Modal." };
    }
    const st = run.status || "unknown";
    const conc = run.conclusion ?? null;
    const label =
      st === "completed"
        ? conc === "success"
          ? "✅ Modal wdrożony pomyślnie! Możesz kliknąć „⚡ Wybudź Modal GPU” i rozmawiać."
          : `⚠ Ostatnie wdrożenie zakończyło się statusem: ${conc || "failure"} (sprawdź sekrety MODAL_TOKEN_ID / MODAL_TOKEN_SECRET / VLLM_API_KEY w GitHub).`
        : st === "in_progress"
          ? "⏳ Trwa wdrażanie Modal Brain + Voice w chmurze (~1–2 min)…"
          : "🕒 Wdrożenie Modal w kolejce GitHub Actions…";

    return {
      ok: st !== "completed" || conc === "success",
      runId: run.id,
      runUrl: run.html_url,
      status: st,
      conclusion: conc,
      message: label,
    };
  } catch (e) {
    return {
      ok: false,
      message: `Błąd odczytu statusu wdrożenia: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
}
