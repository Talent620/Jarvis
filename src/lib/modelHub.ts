/**
 * JARVIS Model Hub — prosty wybór modeli 1 kliknięciem (Colab GPU hot-swap + chmura + lokalne)
 * oraz bezpieczny eksport prywatnych danych do treningu własnego modelu QLoRA → GGUF.
 *
 * ES2019 / Chrome 79 (Samsung S9) safe — bez lookbehind i bez \p{...}.
 */
import { store } from "./store";
import { setIncognitoActive } from "./incognitoSession";
import { isUncensored, PROVIDERS, PROVIDER_LIST } from "./providers/registry";
import { primaryKey } from "./keys";
import { loadLifeCompass } from "./lifeCompass";
import {
  checkActiveColabHealth,
  getColabBaseUrl,
  getColabStatus,
  isActiveBrainColab,
  isColabConfigured,
  shortModelLabel,
} from "./colabConnect";
import {
  getCloudGpuWakePolicy,
  getModalStatus,
  isModalServerlessUrl,
  startModalWakeInBackground,
  type CloudGpuWakePolicy,
} from "./modalControl";
import type { ProviderId } from "./providers/types";

export const COLAB_TRAINER_NOTEBOOK_URL =
  "https://colab.research.google.com/github/Talent620/Jarvis/blob/main/JARVIS_TRAIN_MY_MODEL_COLAB.ipynb";

export interface ColabCatalogItem {
  id: string;
  label: string;
  badge: string;
  tagline: string;
  paramsB: number;
  estVramGb: number;
  uncensored: boolean;
  vision?: boolean;
  recommendedGpu: "T4" | "L4" | "A100";
  fits?: boolean;
  active?: boolean;
}

/** Wyselekcjonowany katalog najlepszych modeli open-weights dla T4 / L4 / A100 / H100 (w tym bardzo mocne modele 100% bez cenzury i Wizja). */
export const COLAB_MODEL_CATALOG: ColabCatalogItem[] = [
  {
    id: "dphn/Dolphin-Mistral-24B-Venice-Edition",
    label: "Dolphin-24B",
    badge: "🐬",
    tagline: "Król naturalnych rozmów totalnie bez cenzury (L4 / A100)",
    paramsB: 24,
    estVramGb: 16.7,
    uncensored: true,
    recommendedGpu: "L4",
  },
  {
    id: "TheDrummer/Cydonia-24B-v4.3",
    label: "Cydonia-24B",
    badge: "🔥",
    tagline: "Potężny, kreatywny 24B zero filtra i świetny styl (L4 / A100)",
    paramsB: 24,
    estVramGb: 16.7,
    uncensored: true,
    recommendedGpu: "L4",
  },
  {
    id: "huihui-ai/Huihui-Mistral-Small-3.2-24B-Instruct-2506-abliterated",
    label: "Mistral-3.2-24B",
    badge: "⚡",
    tagline: "Świeży Mistral Small 3.2 24B abliterated — szybki i błyskotliwy PL (L4 / A100)",
    paramsB: 24,
    estVramGb: 16.7,
    uncensored: true,
    recommendedGpu: "L4",
  },
  {
    id: "mlabonne/gemma-3-27b-it-abliterated",
    label: "Gemma3-27B",
    badge: "👁",
    tagline: "Google Gemma 3 27B WIZJA + tekst totalnie bez cenzury — wchodzi na L4!",
    paramsB: 27,
    estVramGb: 18.4,
    uncensored: true,
    vision: true,
    recommendedGpu: "L4",
  },
  {
    id: "mlabonne/gemma-3-12b-it-abliterated",
    label: "Gemma3-12B",
    badge: "👁",
    tagline: "Gemma 3 12B WIZJA + tekst bez cenzury — działa nawet na T4 i L4!",
    paramsB: 12.2,
    estVramGb: 9.8,
    uncensored: true,
    vision: true,
    recommendedGpu: "T4",
  },
  {
    id: "huihui-ai/Huihui-Qwen3-VL-32B-Instruct-abliterated",
    label: "Qwen3-VL-32B",
    badge: "👁",
    tagline: "Potwór WIZJI 32B: analiza zdjęć i zrzutów ekranu bez cenzury (A100)",
    paramsB: 32.8,
    estVramGb: 21.6,
    uncensored: true,
    vision: true,
    recommendedGpu: "A100",
  },
  {
    id: "huihui-ai/Qwen3-32B-abliterated",
    label: "Qwen3-32B",
    badge: "⚡",
    tagline: "Potwór 32B: topowa inteligencja, kod i zero cenzury (A100)",
    paramsB: 32.8,
    estVramGb: 21.6,
    uncensored: true,
    recommendedGpu: "A100",
  },
  {
    id: "huihui-ai/DeepSeek-R1-Distill-Qwen-32B-abliterated",
    label: "DeepSeek-R1-32B",
    badge: "🧩",
    tagline: "Głębokie rozumowanie DeepSeek-R1 32B totalnie bez filtra (A100)",
    paramsB: 32.8,
    estVramGb: 21.6,
    uncensored: true,
    recommendedGpu: "A100",
  },
  {
    id: "huihui-ai/Huihui-Qwen3.6-35B-A3B-abliterated",
    label: "Qwen3.6-35B MoE",
    badge: "🚀",
    tagline: "Rakieta A100: wiedza 35B z szybkością 3B, totalnie bez filtra",
    paramsB: 35,
    estVramGb: 24.9,
    uncensored: true,
    recommendedGpu: "A100",
  },
  {
    id: "huihui-ai/Llama-3.3-70B-Instruct-abliterated",
    label: "Llama3.3-70B",
    badge: "🐉",
    tagline: "Gigant 70B totalnie bez cenzury — maksymalna moc (A100 80GB / H100)",
    paramsB: 70.6,
    estVramGb: 42.8,
    uncensored: true,
    recommendedGpu: "A100",
  },
  {
    id: "Sao10K/L3.3-70B-Euryale-v2.3",
    label: "Euryale-70B",
    badge: "👑",
    tagline: "Król długich, ludzkich rozmów i kreatywnej fikcji 18+ 70B (A100 80GB)",
    paramsB: 70.6,
    estVramGb: 42.8,
    uncensored: true,
    recommendedGpu: "A100",
  },
  {
    id: "Qwen/Qwen2.5-72B-Instruct-AWQ",
    label: "Qwen2.5-72B",
    badge: "🏛",
    tagline: "Flagowy gigant 72B AWQ: analityka, strategia, kod i narzędzia (A100 80GB)",
    paramsB: 72.7,
    estVramGb: 43.2,
    uncensored: false,
    recommendedGpu: "A100",
  },
  {
    id: "mlabonne/Qwen3-14B-abliterated",
    label: "Qwen3-14B",
    badge: "🧠",
    tagline: "Złoty środek: logika, wiedza, totalny brak cenzury (T4 / L4)",
    paramsB: 14.8,
    estVramGb: 10.8,
    uncensored: true,
    recommendedGpu: "T4",
  },
  {
    id: "huihui-ai/DeepSeek-R1-Distill-Qwen-14B-abliterated",
    label: "DeepSeek-R1-14B",
    badge: "🔮",
    tagline: "Rozumowanie DeepSeek-R1 14B bez cenzury nawet na T4 / L4",
    paramsB: 14.8,
    estVramGb: 10.8,
    uncensored: true,
    recommendedGpu: "T4",
  },
  {
    id: "huihui-ai/Huihui-Qwen3-8B-abliterated-v2",
    label: "Qwen3-8B Fast",
    badge: "⚡",
    tagline: "Błyskawiczna odpowiedź głosowa bez filtra (T4 / L4)",
    paramsB: 8.2,
    estVramGb: 6.6,
    uncensored: true,
    recommendedGpu: "T4",
  },
  {
    id: "speakleash/Bielik-11B-v2.6-Instruct",
    label: "Bielik-11B PL",
    badge: "🇵🇱",
    tagline: "Najbardziej naturalna polszczyzna (T4 / L4)",
    paramsB: 11,
    estVramGb: 8.6,
    uncensored: false,
    recommendedGpu: "T4",
  },
  {
    id: "Qwen/Qwen2.5-Coder-14B-Instruct",
    label: "Qwen-Coder-14B",
    badge: "💻",
    tagline: "Specjalista kodu, Ubuntu, Python/TS i napraw (T4 / L4)",
    paramsB: 14.8,
    estVramGb: 10.8,
    uncensored: false,
    recommendedGpu: "T4",
  },
  {
    id: "NousResearch/Hermes-4-14B",
    label: "Hermes-4-14B",
    badge: "🔧",
    tagline: "Neutralny architekt do narzędzi i planowania (T4 / L4)",
    paramsB: 14.8,
    estVramGb: 10.8,
    uncensored: false,
    recommendedGpu: "T4",
  },
  {
    id: "Qwen/Qwen3-32B",
    label: "Qwen3-32B Std",
    badge: "📐",
    tagline: "Głęboki polimata: matematyka, inżynieria, kod (A100)",
    paramsB: 32.8,
    estVramGb: 22.6,
    uncensored: false,
    recommendedGpu: "A100",
  },
  {
    id: "NousResearch/Hermes-4.3-36B",
    label: "Hermes-4.3-36B",
    badge: "👑",
    tagline: "Strategia, długie analizy i trudne decyzje (A100)",
    paramsB: 36,
    estVramGb: 25.5,
    uncensored: false,
    recommendedGpu: "A100",
  },
  {
    id: "RedHatAI/Qwen3.8-27B-MXFP4",
    label: "Qwen3.8-27B MXFP4 (Normal/A100-40)",
    badge: "🧬",
    tagline: "Główny kandydat Qwen3.8 27B vLLM (>=0.17.0): A100 40 GB oraz ciasny tryb tekstowy L4 24 GB (UNVERIFIED_NEEDS_LIVE_GPU)",
    paramsB: 27,
    estVramGb: 19.8,
    uncensored: false,
    recommendedGpu: "A100",
  },
  {
    id: "Qwen/Qwen3.8-27B-FP8",
    label: "Qwen3.8-27B FP8 (Deep A100-80)",
    badge: "👑",
    tagline: "Oficjalny Qwen3.8-27B FP8 dla profilu DEEP na A100 80 GB (UNVERIFIED_NEEDS_LIVE_GPU)",
    paramsB: 27,
    estVramGb: 32.5,
    uncensored: false,
    vision: true,
    recommendedGpu: "A100",
  },
  {
    id: "Qwen/Qwen3.8-27B",
    label: "Qwen3.8-27B BF16 (A100-80GB ONLY)",
    badge: "🏛",
    tagline: "Oficjalny BF16 (51.75 GiB) wyłącznie na A100 80 GB — NIE wchodzi na L4 ani A100 40 GB",
    paramsB: 27,
    estVramGb: 58.0,
    uncensored: false,
    vision: true,
    recommendedGpu: "A100",
  },
  {
    id: "unsloth/Qwen3.8-27B-GGUF",
    label: "Qwen3.8-27B GGUF (L4 Fallback)",
    badge: "🦺",
    tagline: "Najbezpieczniejszy fallback llama.cpp (UD-Q4_K_M 15.43 GiB) dla L4 24 GB (UNVERIFIED_NEEDS_LIVE_GPU)",
    paramsB: 27,
    estVramGb: 17.8,
    uncensored: false,
    vision: true,
    recommendedGpu: "L4",
  },
];

export type QuickModelCategory = "auto" | "fast" | "reasoning" | "local" | "gpu";

export interface QuickModelChoice {
  id: string;
  kind: "auto" | "colab" | "modal" | "cloud" | "local";
  category?: QuickModelCategory;
  metaTag?: string;
  provider: "auto" | ProviderId;
  model: string;
  label: string;
  badge: string;
  subtitle: string;
  active: boolean;
}

function classifyCloudModelChoice(
  provider: ProviderId,
  modelId: string,
  uncensored: boolean,
): { category: QuickModelCategory; metaTag: string } {
  if (
    provider === "anthropic" ||
    /pro|sonnet|opus|o3|o1|deepseek-r1|reasoning|qwen-?3|70b|72b/i.test(modelId)
  ) {
    return {
      category: "reasoning",
      metaTag: uncensored ? "Kod / 18+" : "Głębokie / Kod",
    };
  }
  return {
    category: "fast",
    metaTag: provider === "groq" || provider === "cerebras" ? "Ultra szybki" : "Codzienny",
  };
}

/**
 * Zwróć czystą, gotową do kliknięcia listę TYLKO działających/skonfigurowanych mózgów użytkownika
 * (bez śmieciowych opcji, dla których brak klucza).
 */
export function listReadyQuickModels(): QuickModelChoice[] {
  const s = store.settings;
  const colab = getColabStatus();
  const gpuPolicy = getCloudGpuWakePolicy(s);
  const out: QuickModelChoice[] = [];

  // 1) Tryb AUTO (najprostszy domyślny)
  out.push({
    id: "auto:auto",
    kind: "auto",
    category: "auto",
    metaTag: "Router",
    provider: "auto",
    model: "auto",
    label: "Auto (najlepszy)",
    badge: "✨",
    subtitle: gpuPolicy === "manual"
      ? "Sam dobiera najszybszy gotowy mózg (bez wybudzania GPU)"
      : "Sam dobiera najszybszy dostępny mózg",
    active: s.provider === "auto",
  });

  // 2) Aktywny Google Colab GPU (jeśli skonfigurowany)
  if (isColabConfigured(s)) {
    const m = colab.model || s.model || "dphn/Dolphin-Mistral-24B-Venice-Edition";
    const isUnc = colab.uncensored ?? isUncensored(m);
    out.push({
      id: `colab:${m}`,
      kind: "colab",
      category: "gpu",
      metaTag: isUnc
        ? colab.state === "online"
          ? "NSFW · GPU ON"
          : "NSFW · Na żądanie"
        : colab.state === "online"
          ? "GPU ON"
          : "Na żądanie",
      provider: "modal",
      model: m,
      label: isUnc ? `Colab NSFW: ${shortModelLabel(m)} (0 cenzury)` : `Colab: ${shortModelLabel(m)}`,
      badge: isUnc ? "🔓" : "🚀",
      subtitle: colab.gpu
        ? `${colab.gpu}${colab.vramGb ? ` (${colab.vramGb} GB)` : ""}`
        : gpuPolicy === "manual"
          ? "Google Colab GPU (na żądanie)"
          : "Google Colab GPU",
      active: isActiveBrainColab(s),
    });
  }

  // 2b) Stały Modal Serverless GPU (*.modal.run — flagowe modele 24B/32B/35B/70B/72B)
  const isModalServerless =
    Boolean(s.modalUrl && /\.modal\.run(?:\/|$|\?)/i.test(s.modalUrl) && !/trycloudflare\.com|ngrok/i.test(s.modalUrl)) &&
    Boolean(primaryKey("modal"));
  if (isModalServerless) {
    const modalSt = getModalStatus();
    const mm =
      modalSt.activeModel ||
      (s.provider === "modal" && s.model && s.model !== "auto" ? s.model : "Qwen/Qwen2.5-72B-Instruct-AWQ");
    out.push({
      id: `modal:${mm}`,
      kind: "modal",
      category: "gpu",
      metaTag: modalSt.state === "online" ? "GPU ON" : gpuPolicy === "auto" ? "Auto-budzenie" : "Na żądanie",
      provider: "modal",
      model: mm,
      label: `Modal 72B: ${shortModelLabel(mm)}`,
      badge: "⚡",
      subtitle:
        modalSt.state === "online"
          ? "Modal GPU aktywny"
          : modalSt.state === "waking"
            ? `Budzi się (${modalSt.pct || 20}%)…`
            : gpuPolicy === "auto"
              ? "Modal GPU (włączy się sam)"
              : "GPU na żądanie ($0 gdy śpi)",
      active: s.provider === "modal" && !isActiveBrainColab(s),
    });
  }

  // 3) Skonfigurowane modele chmurowe (tylko z wpisanym kluczem!)
  for (const meta of PROVIDER_LIST) {
    if (meta.id === "modal" || meta.id === "ollama" || meta.id === "webllm") continue;
    const key = (s.keys?.[meta.id] || "").trim();
    if (!key) continue;
    const veniceFree = {
      id: "cognitivecomputations/dolphin-mistral-24b-venice-edition:free",
      label: "Dolphin 24B Venice (:free · 0 zł · 0 cenzury)",
    };
    const topModels = meta.id === "openrouter"
      ? [
          ...meta.models.slice(0, 2),
          meta.models.find((m) => m.id === veniceFree.id) || veniceFree,
          ...meta.models.filter((m) => /cydonia-24b|euryale-70b/i.test(m.id)),
        ].filter((m, idx, arr) => arr.findIndex((x) => x.id === m.id) === idx)
      : meta.models.slice(0, 2);
    for (const m of topModels) {
      const unc = /abliterated|uncensored|dolphin|cydonia|rocinante|euryale|lumimaid|valkyrie|skyfall|venice-edition/i.test(m.id);
      const isPaidOpenRouter = meta.id === "openrouter" && !/:free$/i.test(m.id);
      const cls = classifyCloudModelChoice(meta.id, m.id, unc);
      out.push({
        id: `${meta.id}:${m.id}`,
        kind: "cloud",
        category: cls.category,
        metaTag: cls.metaTag,
        provider: meta.id,
        model: m.id,
        label: `${meta.label}: ${shortModelLabel(m.id)}${unc ? " 🔓" : ""}${isPaidOpenRouter && unc ? " ($ kredyty)" : ""}`,
        badge: unc ? "🔓" : meta.id === "groq" || meta.id === "cerebras" ? "⚡" : cls.category === "reasoning" ? "🧠" : "☁",
        subtitle: m.label,
        active: s.provider === meta.id && (s.model === m.id || (s.model === "auto" && m.id === meta.defaultModel)),
      });
    }
  }

  // 3b) Wbudowane AI bez kluczy (gdy włączone 1 kliknięciem)
  if (s.zeroKeyCloudEnabled && !s.onDeviceOnly && !(s.keys?.openrouter || "").trim()) {
    out.push({
      id: "builtin:zero-key",
      kind: "cloud",
      category: "fast",
      metaTag: "0 zł",
      provider: "openrouter",
      model: "auto",
      label: "Wbudowane AI (bez kluczy)",
      badge: "⚡",
      subtitle: "Działa od razu bez rejestracji · 0 zł",
      active: s.provider === "openrouter",
    });
  }

  // 4) Lokalna Ollama (jeśli skonfigurowany adres)
  if (s.ollamaUrl?.trim()) {
    const om = s.ollamaModelComplex || s.ollamaModelSimple || "auto";
    out.push({
      id: `ollama:${om}`,
      kind: "local",
      category: "local",
      metaTag: "Offline 0 zł",
      provider: "ollama",
      model: om,
      label: `Ollama: ${shortModelLabel(om)}`,
      badge: "🏠",
      subtitle: "Lokalny PC (0 zł, offline)",
      active: s.provider === "ollama" && (!s.unfilteredLocal || !s.ollamaModelUncensored),
    });
    if (s.ollamaModelUncensored?.trim() && s.ollamaModelUncensored.trim() !== om) {
      const um = s.ollamaModelUncensored.trim();
      out.push({
        id: `ollama:${um}`,
        kind: "local",
        category: "local",
        metaTag: "Offline 18+",
        provider: "ollama",
        model: um,
        label: `Ollama 18+: ${shortModelLabel(um)} 🔓`,
        badge: "🔓",
        subtitle: "Lokalny model bez cenzury (0 zł, offline)",
        active: s.provider === "ollama" && s.model === um,
      });
    }
  }

  // 5) WebLLM on-device (jeśli włączony)
  if (s.webllmEnabled) {
    const wm = s.webllmModel || "auto";
    out.push({
      id: `webllm:${wm}`,
      kind: "local",
      category: "local",
      metaTag: "On-device",
      provider: "webllm",
      model: wm,
      label: `WebLLM: ${shortModelLabel(wm)}`,
      badge: "📱",
      subtitle: "Lokalnie w urządzeniu (offline)",
      active: s.provider === "webllm",
    });
  }

  return out;
}

/** Zastosuj wybrany model chmurowy / lokalny / auto w 1 kliknięciu. */
export function applyQuickModelChoice(
  choice: Pick<QuickModelChoice, "provider" | "model" | "label">,
  opts: { wakeGpu?: boolean } = {},
): string {
  const unc = /abliterated|uncensored|dolphin|cydonia|rocinante|euryale|lumimaid|valkyrie|skyfall|venice-edition/i.test(
    choice.model || "",
  );
  store.setSettings({
    provider: choice.provider,
    model: choice.model,
    onDeviceOnly: false,
    unfilteredLocal: unc,
    ...(choice.provider === "modal" || (choice.provider === "openrouter" && !/:free$/i.test(choice.model)) ? { freeMode: false } : {}),
  });
  if (choice.provider === "modal" && isModalServerlessUrl(store.settings.modalUrl) && getModalStatus().state !== "online") {
    if (opts.wakeGpu === false) {
      return `⚡ Wybrano ${choice.label} (GPU czeka — kliknij Uruchom, gdy będzie potrzebny)`;
    }
    void startModalWakeInBackground();
    return `⚡ Aktywowano ${choice.label} — budzę serwer na Twoje żądanie!`;
  }
  return `✅ Aktywny model: ${choice.label}`;
}

/**
 * Pobierz listę modeli dostępnych na aktywnym serwerze Google Colab GPU (/api/catalog)
 * z realną oceną dopasowania do VRAM karty (T4/L4/A100/H100). Fallback: lokalny katalog + VRAM ze statusu.
 */
export async function fetchColabModelCatalog(timeoutMs = 4500): Promise<ColabCatalogItem[]> {
  const st = getColabStatus();
  const activeId = st.model || store.settings.model || "";
  const usableVram = st.vramGb ? st.vramGb * 0.9 : 21.6;

  const fallbackList = () =>
    COLAB_MODEL_CATALOG.map((item) => ({
      ...item,
      fits: item.estVramGb <= usableVram,
      active: item.id === activeId,
    }));

  if (!isColabConfigured()) return fallbackList();
  const baseUrl = getColabBaseUrl();
  const token = primaryKey("modal");
  if (!baseUrl || !token) return fallbackList();

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}/api/catalog`, {
      headers: { Authorization: `Bearer ${token}`, "X-Colab-Token": token },
      signal: ctrl.signal,
    });
    if (!res.ok) return fallbackList();
    const data = (await res.json().catch(() => null)) as {
      models?: Array<{ id: string; fits?: boolean; est_vram_gb?: number; active?: boolean; total_params_b?: number }>;
    } | null;
    if (!data?.models?.length) return fallbackList();

    const byId = new Map(COLAB_MODEL_CATALOG.map((c) => [c.id, c]));
    return data.models.map((srv) => {
      const known = byId.get(srv.id);
      return {
        id: srv.id,
        label: known?.label || shortModelLabel(srv.id),
        badge: known?.badge || "🧠",
        tagline: known?.tagline || "Model na Google Colab GPU",
        paramsB: known?.paramsB || Number(srv.total_params_b || 14),
        estVramGb: typeof srv.est_vram_gb === "number" ? srv.est_vram_gb : known?.estVramGb || 10,
        uncensored: Boolean(known?.uncensored),
        recommendedGpu: known?.recommendedGpu || "L4",
        fits: srv.fits !== false,
        active: Boolean(srv.active || srv.id === activeId),
      };
    });
  } catch {
    return fallbackList();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Hot-swap modelu bezpośrednio na działającym GPU Google Colab (POST /api/switch-model) —
 * bez restartowania tunelu Cloudflare i bez ponownego parowania telefonu!
 */
export async function switchColabModelLive(
  modelId: string,
  timeoutMs = 150_000,
): Promise<{ ok: boolean; model?: string; loadSec?: number; message: string }> {
  const target = String(modelId || "").trim();
  if (!target) return { ok: false, message: "Nie podano nazwy modelu." };
  if (!isColabConfigured()) {
    return { ok: false, message: "Najpierw połącz serwer Google Colab GPU (1 klik)." };
  }
  const baseUrl = getColabBaseUrl();
  const token = primaryKey("modal");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}/api/switch-model`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "X-Colab-Token": token,
      },
      body: JSON.stringify({ model_id: target }),
      signal: ctrl.signal,
    });
    const data = (await res.json().catch(() => null)) as { ok?: boolean; model?: string; load_sec?: number; detail?: string; error?: string } | null;
    if (!res.ok || !data?.ok) {
      const reason = data?.detail || data?.error || `HTTP ${res.status}`;
      if (res.status === 404) {
        return {
          ok: false,
          message: "Twój uruchomiony notebook Colab jest starszą wersją bez przełączania na żywo. Otwórz najnowszy link Google Colab 1-KLIK.",
        };
      }
      return { ok: false, message: `Nie udało się przełączyć modelu na Colab GPU: ${reason}` };
    }
    const resolved = data.model || target;
    store.setSettings({ provider: "modal", model: resolved });
    await checkActiveColabHealth(4500).catch(() => {});
    const secPart = typeof data.load_sec === "number" ? ` (${data.load_sec} s)` : "";
    return {
      ok: true,
      model: resolved,
      loadSec: data.load_sec,
      message: `✅ Przełączono Colab GPU na ${shortModelLabel(resolved)}${secPart}!`,
    };
  } catch (e) {
    return {
      ok: false,
      message: `Błąd przełączania modelu na Colab GPU: ${e instanceof Error ? e.message : "timeout sieci"}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Oczyść tekst z potencjalnych kluczy API / tokenów przed eksportem do zestawu treningowego JSONL. */
function redactSecretsForTraining(text: string): string {
  return String(text || "")
    .replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|gsk_[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,}|hf_[A-Za-z0-9]{16,})\b/g, "[REDACTED]")
    .replace(/(token|api[_-]?key|password|haslo)\s*[:=]\s*\S+/gi, "$1=[REDACTED]")
    .trim();
}

/**
 * Wygeneruj czysty, zredagowany z sekretów plik treningowy `.jsonl` (format ChatML messages)
 * z preferencji, Kompasu Życia i pamięci użytkownika — gotowy do wgrania do `JARVIS_TRAIN_MY_MODEL_COLAB.ipynb`.
 */
export function buildPersonalTrainingDatasetJsonl(): { jsonl: string; examplesCount: number } {
  const sys =
    "Jesteś osobistym JARVIS-em użytkownika — mówisz naturalną, błyskotliwą polszczyzną, konkretnie, bez korpo-wstępów i bez moralizowania.";
  const rows: { messages: { role: "system" | "user" | "assistant"; content: string }[] }[] = [];

  // 1) Rdzeń stylu JARVIS-a (wysoka jakość mówionej polszczyzny, polimata, brak klisz ChatGPT)
  rows.push(
    {
      messages: [
        { role: "system", content: sys },
        { role: "user", content: "Jak najlepiej uczyć się trudnych rzeczy w elektronice i programowaniu?" },
        {
          role: "assistant",
          content:
            "Zacznij od małego działającego układu albo skryptu, który psujesz i naprawiasz — mózg zapamiętuje błędy dziesięć razy mocniej niż bierne czytanie dokumentacji. Jaką konkretnie rzecz chcesz teraz ogarnąć na pierwszy ogień?",
        },
      ],
    },
    {
      messages: [
        { role: "system", content: sys },
        { role: "user", content: "Mam wrażenie, że rozpraszam się na pięć projektów naraz." },
        {
          role: "assistant",
          content:
            "Pięć otwartych projektów naraz daje zero dowiezionych efektów, bo koszt przełączania kontekstu zjada Ci połowę energii. Wybierz dziś jeden projekt z największą dźwignią, a pozostałe cztery zaparkuj na liście na tydzień — od którego zaczynamy?",
        },
      ],
    },
  );

  // 2) Kompas Życia (cele i wartości — bez prywatnych sekretów)
  try {
    const compass = loadLifeCompass();
    if (compass.northStar?.trim()) {
      rows.push({
        messages: [
          { role: "system", content: sys },
          { role: "user", content: "Przypomnij mi mój główny kierunek, gdy stracę fokus." },
          {
            role: "assistant",
            content: `Twój główny cel to: ${redactSecretsForTraining(compass.northStar)}. Trzymaj dzisiejsze decyzje przy tym kursie zamiast rozdrabniać się na poboczne tematy.`,
          },
        ],
      });
    }
    if (compass.selectedValues?.length) {
      rows.push({
        messages: [
          { role: "system", content: sys },
          { role: "user", content: "Według jakich wartości chcę podejmować decyzje?" },
          {
            role: "assistant",
            content: `Twoje kluczowe wartości to: ${compass.selectedValues.slice(0, 6).join(", ")}. Jeśli jakaś propozycja stoi w sprzeczności z którąś z nich, od razu powiem Ci to wprost.`,
          },
        ],
      });
    }
  } catch {
    /* ignore */
  }

  // 3) Zapamiętane fakty (z automatyczną redakcją sekretów)
  try {
    const facts = (store.data.memory || []).slice(-30);
    for (const f of facts) {
      const k = redactSecretsForTraining(f.key || "");
      const v = redactSecretsForTraining(f.value || "");
      if (!k || !v || v.includes("[REDACTED]")) continue;
      rows.push({
        messages: [
          { role: "system", content: sys },
          { role: "user", content: `Co pamiętasz o: ${k}?` },
          { role: "assistant", content: `Pamiętam, że ${k} to ${v}.` },
        ],
      });
    }
  } catch {
    /* ignore */
  }

  // 4) Informacja o skonfigurowanych dostawcach (bez kluczy!)
  const userName = redactSecretsForTraining(store.settings.userName || "Szefie") || "Szefie";
  rows.push({
    messages: [
      { role: "system", content: sys },
      { role: "user", content: "Cześć Jarvis, jak się do mnie zwracasz?" },
      {
        role: "assistant",
        content: `Cześć ${userName}! Zwracam się do Ciebie naturalnie i wprost — nad czym dzisiaj pracujemy?`,
      },
    ],
  });

  const jsonl = rows.map((r) => JSON.stringify(r)).join("\n") + "\n";
  return { jsonl, examplesCount: rows.length };
}

/** Szybki label wybranego dostawcy z rejestru (do UI). */
export function providerLabelOf(provider: "auto" | ProviderId): string {
  if (provider === "auto") return "Auto";
  return PROVIDERS[provider]?.label || provider;
}

export type ModelProfile =
  | "FAST"
  | "REASONING"
  | "CODING"
  | "VISION"
  | "REALTIME_VOICE"
  | "RESEARCH"
  | "ELECTRONICS"
  | "BROWSER"
  | "LOCAL"
  | "HEAVY";

export const ALL_MODEL_PROFILES: ModelProfile[] = [
  "FAST",
  "REASONING",
  "CODING",
  "VISION",
  "REALTIME_VOICE",
  "RESEARCH",
  "ELECTRONICS",
  "BROWSER",
  "LOCAL",
  "HEAVY",
];

export interface ProfileModelSelection {
  provider: ProviderId;
  model: string;
  profile: ModelProfile;
  supportsTools: boolean;
  contextWindow: number;
  estimatedUsdPer1kTokens: number | null;
  pricingKnown: boolean;
  gpuWakeBlocked: boolean;
  reason: string;
}

const PROFILE_PREFERENCES: Record<ModelProfile, { providers: ProviderId[]; defaultModels: Partial<Record<ProviderId, string>>; context: number }> = {
  FAST: { providers: ["groq", "cerebras", "gemini", "ollama"], defaultModels: { groq: "llama-3.3-70b-versatile", cerebras: "qwen-3-32b", gemini: "gemini-2.5-flash", ollama: "qwen3:1.7b" }, context: 32768 },
  REASONING: { providers: ["anthropic", "gemini", "openrouter", "github", "ollama"], defaultModels: { anthropic: "claude-sonnet-4-20250514", gemini: "gemini-2.5-pro", openrouter: "deepseek/deepseek-r1", github: "openai/gpt-4o", ollama: "phi4-mini" }, context: 128000 },
  CODING: { providers: ["anthropic", "openrouter", "github", "nvidia", "ollama"], defaultModels: { anthropic: "claude-sonnet-4-20250514", openrouter: "qwen/qwen3-coder:free", github: "openai/gpt-4o", nvidia: "qwen/qwen2.5-coder-32b-instruct", ollama: "qwen2.5-coder:3b" }, context: 128000 },
  VISION: { providers: ["gemini", "github", "anthropic", "ollama"], defaultModels: { gemini: "gemini-2.5-flash", github: "openai/gpt-4o", anthropic: "claude-sonnet-4-20250514", ollama: "gemma3:4b-it-qat" }, context: 65536 },
  REALTIME_VOICE: { providers: ["gemini", "groq", "cerebras", "ollama"], defaultModels: { gemini: "gemini-2.5-flash", groq: "llama-3.3-70b-versatile", cerebras: "qwen-3-32b", ollama: "qwen3:1.7b" }, context: 32768 },
  RESEARCH: { providers: ["gemini", "openrouter", "anthropic", "nvidia", "ollama"], defaultModels: { gemini: "gemini-2.5-pro", openrouter: "meta-llama/llama-3.1-405b-instruct", anthropic: "claude-sonnet-4-20250514", ollama: "qwen3.5:4b" }, context: 128000 },
  ELECTRONICS: { providers: ["anthropic", "gemini", "github", "openrouter", "ollama"], defaultModels: { anthropic: "claude-sonnet-4-20250514", gemini: "gemini-2.5-pro", github: "openai/gpt-4o", ollama: "phi4-mini" }, context: 65536 },
  BROWSER: { providers: ["gemini", "groq", "github", "ollama"], defaultModels: { gemini: "gemini-2.5-flash", groq: "llama-3.3-70b-versatile", github: "openai/gpt-4o-mini", ollama: "qwen3.5:4b" }, context: 65536 },
  LOCAL: { providers: ["ollama", "webllm"], defaultModels: { ollama: "qwen3.5:4b", webllm: "Qwen2.5-3B-Instruct" }, context: 32768 },
  HEAVY: { providers: ["anthropic", "openrouter", "github", "modal", "ollama"], defaultModels: { anthropic: "claude-sonnet-4-20250514", openrouter: "qwen/qwen-2.5-72b-instruct:free", github: "openai/gpt-4o", ollama: "qwen3.5:4b" }, context: 128000 },
};

const EST_USD_PER_1K: Partial<Record<ProviderId, number | null>> = {
  ollama: 0,
  webllm: 0,
  groq: 0,
  cerebras: 0,
  nvidia: 0,
  github: 0,
  gemini: 0.0004,
  anthropic: 0.009,
  openrouter: 0.002,
  modal: null,
};

/**
 * Intelligent Model Router (10 profili zadaniowych).
 * Respektuje politykę GPU (`manual` nigdy nie wybudza uśpionego Colab/Modal)
 * oraz dobiera dostępnego dostawcę wg kontekstu, obsługi narzędzi i kosztów.
 */
export function selectModelForProfile(
  profile: ModelProfile,
  opts: {
    requireTools?: boolean;
    minContextTokens?: number;
    preferLocal?: boolean;
    gpuPolicy?: CloudGpuWakePolicy;
    availableProviders?: ProviderId[];
  } = {},
): ProfileModelSelection {
  const pref = PROFILE_PREFERENCES[profile] || PROFILE_PREFERENCES.FAST;
  const gpuPolicy = opts.gpuPolicy ?? getCloudGpuWakePolicy();
  const colabOnline = getColabStatus().state === "online";
  const modalOnline = getModalStatus().state === "online";
  const gpuOnline = colabOnline || modalOnline;

  let gpuWakeBlocked = false;
  const configuredSet = new Set<ProviderId>(opts.availableProviders || []);
  if (!opts.availableProviders) {
    for (const pid of pref.providers) {
      if (pid === "ollama") {
        configuredSet.add("ollama");
      } else if (pid === "webllm") {
        configuredSet.add("webllm");
      } else if (pid === "modal") {
        const hasGpu = isColabConfigured() || isModalServerlessUrl(store.settings.modalUrl || "");
        if (hasGpu && (gpuOnline || gpuPolicy === "auto" || (gpuPolicy === "heavy_only" && profile === "HEAVY"))) {
          configuredSet.add("modal");
        } else if (hasGpu) {
          gpuWakeBlocked = true;
        }
      } else if (primaryKey(pid)) {
        configuredSet.add(pid);
      }
    }
  }

  const order = opts.preferLocal ? (["ollama", ...pref.providers.filter((p) => p !== "ollama")] as ProviderId[]) : pref.providers;
  let chosen: ProviderId = "ollama";
  for (let i = 0; i < order.length; i++) {
    const pid = order[i];
    if (pid === "modal" && gpuPolicy === "manual" && !gpuOnline) {
      gpuWakeBlocked = true;
      continue;
    }
    if (configuredSet.has(pid)) {
      chosen = pid;
      break;
    }
  }

  const provMeta = PROVIDERS[chosen];
  const model = pref.defaultModels[chosen] || provMeta?.defaultModel || "qwen3.5:4b";
  const price = EST_USD_PER_1K[chosen] === undefined ? null : EST_USD_PER_1K[chosen]!;
  return {
    provider: chosen,
    model,
    profile,
    supportsTools: chosen !== "webllm",
    contextWindow: Math.max(pref.context, opts.minContextTokens || 0),
    estimatedUsdPer1kTokens: price,
    pricingKnown: price !== null,
    gpuWakeBlocked,
    reason: chosen === "ollama" && !opts.preferLocal
      ? `Fallback lokalny 0 USD (profil ${profile})`
      : `Dobór dla profilu ${profile}: ${provMeta?.label || chosen} (${model})`,
  };
}

export interface RealtimeVoiceCandidate {
  engine: "gemini" | "loop";
  provider: string;
  reason: string;
}

/**
 * Dobiera i szereguje kandydatów pod profil REALTIME_VOICE:
 *  1) Gemini Native Audio (najniższe opóźnienie pełnego dupleksu, gdy dostępny);
 *  2) szybkie API chmurowe przez pętlę (Groq, Cerebras, Gemini Flash);
 *  3) Modal / Colab GPU wyłącznie gdy jest już online LUB polityka GPU to "auto";
 *  4) lokalna Ollama (offline 0 zł).
 * Nigdy nie zwraca uśpionego GPU przy polityce "manual" lub "heavy_only".
 */
export function rankRealtimeVoiceCandidates(input: {
  geminiKey: boolean;
  geminiLiveAccess?: string;
  groqKey: boolean;
  cerebrasKey: boolean;
  ollamaReady: boolean;
  modalOnline: boolean;
  colabOnline: boolean;
  gpuPolicy: CloudGpuWakePolicy;
}): RealtimeVoiceCandidate[] {
  const out: RealtimeVoiceCandidate[] = [];

  if (input.geminiKey && input.geminiLiveAccess !== "none") {
    out.push({
      engine: "gemini",
      provider: "gemini",
      reason: "Natywny streaming audio↔audio (full-duplex + barge-in)",
    });
  }
  if (input.groqKey) {
    out.push({
      engine: "loop",
      provider: "groq",
      reason: "Bardzo niskie opóźnienie TTFT przez pętlę głosową",
    });
  }
  if (input.cerebrasKey) {
    out.push({
      engine: "loop",
      provider: "cerebras",
      reason: "Błyskawiczna odpowiedź tekstowa do pętli głosowej",
    });
  }
  if (input.geminiKey) {
    out.push({
      engine: "loop",
      provider: "gemini",
      reason: "Szybki Flash + narzędzia w pętli głosowej",
    });
  }

  const allowAutoGpu = input.gpuPolicy === "auto";
  if (input.colabOnline) {
    out.push({
      engine: "loop",
      provider: "colab",
      reason: "Google Colab GPU jest już uruchomiony (online)",
    });
  } else if (allowAutoGpu) {
    out.push({
      engine: "loop",
      provider: "colab",
      reason: "Polityka GPU = Auto (dozwolone automatyczne wybudzenie Colab)",
    });
  }

  if (input.modalOnline) {
    out.push({
      engine: "loop",
      provider: "modal",
      reason: "Modal Serverless GPU jest już wybudzony (online)",
    });
  } else if (allowAutoGpu) {
    out.push({
      engine: "loop",
      provider: "modal",
      reason: "Polityka GPU = Auto (dozwolone automatyczne wybudzenie Modal)",
    });
  }

  if (input.ollamaReady) {
    out.push({
      engine: "loop",
      provider: "ollama",
      reason: "Lokalna Ollama na komputerze (offline 0 zł)",
    });
  }

  return out;
}

// === Katalog darmowych modeli (0,00 PLN) + 1-klik tryb bez cenzury 18+ ===

export interface FreeModelPreset {
  id: string;
  provider: ProviderId;
  model: string;
  label: string;
  badge: string;
  uncensored: boolean;
  localOffline: boolean;
  availableNow: boolean;
  notePl: string;
}

export function listFreeModelPresets(): FreeModelPreset[] {
  const s = store.settings;
  const keys = s.keys || {};
  const hasOr = Boolean((keys.openrouter || "").trim());
  const hasNv = Boolean((keys.nvidia || "").trim());
  const hasCo = Boolean((keys.cohere || "").trim());
  const hasGroq = Boolean((keys.groq || "").trim());
  const hasOllama = Boolean((s.ollamaUrl || "").trim());

  const colabConfigured = isColabConfigured(s);
  const colabSt = getColabStatus();
  const colabModelId = colabSt.model || s.model || "dphn/Dolphin-Mistral-24B-Venice-Edition";
  const presets: FreeModelPreset[] = [];
  if (colabConfigured) {
    presets.push({
      id: "colab-active-nsfw",
      provider: "modal",
      model: colabModelId,
      label: `Colab GPU: ${shortModelLabel(colabModelId)} (0 cenzury)`,
      badge: colabSt.state === "online" ? "🟢 🔓" : "🚀 🔓",
      uncensored: true,
      localOffline: false,
      availableNow: colabSt.state === "online",
      notePl: colabSt.state === "online"
        ? `AKTYWNY TERAZ na ${colabSt.gpu || "Google Colab GPU"} — pełny tryb 18+ bez cenzury`
        : "Uruchom Google Colab GPU w Ustawieniach lub poproś Jarvisa o start Colaba",
    });
  }

  return [
    ...presets,
    {
      id: "or-dolphin-venice-free",
      provider: "openrouter",
      model: "cognitivecomputations/dolphin-mistral-24b-venice-edition:free",
      label: "Dolphin Mistral 24B Venice (:free)",
      badge: "🔓 18+",
      uncensored: true,
      localOffline: false,
      availableNow: hasOr,
      notePl: hasOr
        ? "Gotowy (0 zł, chmura bez standardowej cenzury)"
        : "Wymaga darmowego klucza OpenRouter (openrouter.ai)",
    },
    {
      id: "ollama-dolphin-mistral",
      provider: "ollama",
      model: "dolphin-mistral",
      label: "Ollama: Dolphin-Mistral (offline)",
      badge: "🔓 18+ PC",
      uncensored: true,
      localOffline: true,
      availableNow: hasOllama,
      notePl: "100% lokalnie bez cenzury: ollama pull dolphin-mistral",
    },
    {
      id: "ollama-dolphin-llama3",
      provider: "ollama",
      model: "dolphin-llama3:8b",
      label: "Ollama: Dolphin-Llama3 8B (offline)",
      badge: "🔓 18+ PL",
      uncensored: true,
      localOffline: true,
      availableNow: hasOllama,
      notePl: "Lepszy polski bez cenzury na mocniejszy PC: ollama pull dolphin-llama3:8b",
    },
    {
      id: "nv-lightning-30b",
      provider: "nvidia",
      model: "nvidia/nemotron-3.5-lightning-30b-a3b",
      label: "NVIDIA: Nemotron 3.5 Lightning 30B",
      badge: "⚡ 0 zł",
      uncensored: false,
      localOffline: false,
      availableNow: hasNv,
      notePl: "Błyskawiczny (~410 ms), zweryfikowany HTTP 200",
    },
    {
      id: "nv-nano-omni-30b",
      provider: "nvidia",
      model: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
      label: "NVIDIA: Nemotron 3 Nano Omni 30B",
      badge: "⚡ 0 zł",
      uncensored: false,
      localOffline: false,
      availableNow: hasNv,
      notePl: "Ultraszybki (~290–540 ms), świetny do rozmowy na żywo",
    },
    {
      id: "nv-super-vl-120b",
      provider: "nvidia",
      model: "nvidia/nemotron-3.5-super-vl-120b-a12b",
      label: "NVIDIA: Nemotron 3.5 Super VL 120B",
      badge: "👁 0 zł",
      uncensored: false,
      localOffline: false,
      availableNow: hasNv,
      notePl: "Duży model 120B z wizją obrazu (~620 ms)",
    },
    {
      id: "cohere-command-a",
      provider: "cohere",
      model: "command-a-03-2025",
      label: "Cohere: Command-A (PL)",
      badge: "🇵🇱 0 zł",
      uncensored: false,
      localOffline: false,
      availableNow: hasCo,
      notePl: "Świetna, naturalna polszczyzna (~460 ms)",
    },
    {
      id: "or-deepseek-v3-free",
      provider: "openrouter",
      model: "deepseek/deepseek-chat-v3-0324:free",
      label: "OpenRouter: DeepSeek V3 (:free)",
      badge: "🆓 0 zł",
      uncensored: false,
      localOffline: false,
      availableNow: hasOr,
      notePl: hasOr ? "Darmowy (:free) przez OpenRouter" : "Wymaga darmowego klucza OpenRouter",
    },
    {
      id: "groq-llama-33-70b",
      provider: "groq",
      model: "llama-3.3-70b-versatile",
      label: "Groq: Llama 3.3 70B (LPU)",
      badge: "⚡ 0 zł",
      uncensored: false,
      localOffline: false,
      availableNow: hasGroq,
      notePl: hasGroq ? "Ultraszybkie LPU (darmowy limit)" : "Wymaga darmowego klucza Groq",
    },
  ];
}

export function enableOneClickUnfilteredFreeMode(opts: { withIncognito?: boolean } = {}): {
  ok: boolean;
  provider: ProviderId;
  model: string;
  label: string;
  isTrulyUncensored: boolean;
  message: string;
} {
  const s = store.settings;
  const keys = s.keys || {};
  if (opts.withIncognito) setIncognitoActive(true);

  if (isColabConfigured() && getColabStatus().state === "online") {
    const colabModel = getColabStatus().model || s.model || "auto";
    store.setSettings({
      provider: "modal",
      model: colabModel,
      unfilteredLocal: true,
      freeMode: false,
      onDeviceOnly: false,
    });
    return {
      ok: true,
      provider: "modal",
      model: colabModel,
      label: `Colab GPU: ${shortModelLabel(colabModel)}`,
      isTrulyUncensored: true,
      message: `🔓 Tryb 18+ bez cenzury aktywny na Google Colab GPU (${shortModelLabel(colabModel)})${opts.withIncognito ? " + 🕶 Incognito" : ""}.`,
    };
  }

  if ((keys.openrouter || "").trim()) {
    const model = "cognitivecomputations/dolphin-mistral-24b-venice-edition:free";
    store.setSettings({
      provider: "openrouter",
      model,
      unfilteredLocal: true,
      freeMode: true,
      onDeviceOnly: false,
    });
    return {
      ok: true,
      provider: "openrouter",
      model,
      label: "Dolphin Mistral 24B Venice (:free)",
      isTrulyUncensored: true,
      message: `🔓 Tryb 18+ bez cenzury aktywny: Dolphin Mistral 24B Venice (:free, 0 zł)${opts.withIncognito ? " + 🕶 Incognito" : ""}.`,
    };
  }

  if ((s.ollamaUrl || "").trim() && (s.ollamaModelUncensored || "").trim()) {
    const model = (s.ollamaModelUncensored || "dolphin-mistral").trim();
    store.setSettings({
      provider: "ollama",
      model,
      unfilteredLocal: true,
      freeMode: true,
    });
    return {
      ok: true,
      provider: "ollama",
      model,
      label: `Ollama 18+: ${model}`,
      isTrulyUncensored: true,
      message: `🔓 Tryb 18+ lokalnie (offline, 0 zł): ${model}${opts.withIncognito ? " + 🕶 Incognito" : ""}.`,
    };
  }

  const fallbackProvider: ProviderId = (keys.nvidia || "").trim()
    ? "nvidia"
    : (keys.cohere || "").trim()
      ? "cohere"
      : "ollama";
  const fallbackModel =
    fallbackProvider === "nvidia"
      ? "nvidia/nemotron-3.5-lightning-30b-a3b"
      : fallbackProvider === "cohere"
        ? "command-a-03-2025"
        : "dolphin-mistral";
  store.setSettings({
    provider: fallbackProvider,
    model: fallbackModel,
    unfilteredLocal: true,
    freeMode: true,
  });
  return {
    ok: true,
    provider: fallbackProvider,
    model: fallbackModel,
    label: `${fallbackProvider}: ${shortModelLabel(fallbackModel)}`,
    isTrulyUncensored: fallbackProvider === "ollama",
    message:
      `🔓 Tryb 18+ (0 zł${opts.withIncognito ? " + 🕶 Incognito" : ""}) włączony na ${shortModelLabel(fallbackModel)}. ` +
      "Uwaga: NVIDIA/Cohere mają własne filtry serwerowe — dla pełnego NSFW bez cenzury dodaj darmowy klucz OpenRouter (dolphin-mistral-24b-venice-edition:free) albo uruchom lokalnie: ollama pull dolphin-mistral.",
  };
}

// === Czytelny katalog standardowych modeli według kategorii (foto / wideo / wizja / kod / głos) ===

export type ModelDirectoryCategoryId =
  | "image_gen_edit"
  | "video_gen"
  | "vision_vlm"
  | "coding_reasoning"
  | "chat_voice";

export interface ModelDirectoryCategory {
  id: ModelDirectoryCategoryId;
  badge: string;
  title: string;
  description: string;
}

export interface ModelDirectoryEntry {
  id: string;
  category: ModelDirectoryCategoryId;
  label: string;
  providerLabel: string;
  costLabel: string;
  hardwareNote: string;
  strengths: string;
  bestFor: string;
  colabSwitchId?: string;
  noteTag?: string;
}

export const MODEL_DIRECTORY_CATEGORIES: ModelDirectoryCategory[] = [
  {
    id: "image_gen_edit",
    badge: "🖼",
    title: "Obrazy i edycja",
    description: "Tworzenie grafik z opisu, retusz zdjęć, packshoty produktowe, stylizacja i spójne fikcyjne ilustracje.",
  },
  {
    id: "video_gen",
    badge: "🎬",
    title: "Wideo i animacje",
    description: "Generowanie krótkich ujęć wideo z tekstu lub obrazu (text/image-to-video) i prostych animacji scen.",
  },
  {
    id: "vision_vlm",
    badge: "👁",
    title: "Wizja i analiza obrazu",
    description: "Rozpoznawanie zawartości zdjęć, odczyt zrzutów ekranu, OCR paragonów/dokumentów oraz schematów.",
  },
  {
    id: "coding_reasoning",
    badge: "💻",
    title: "Kodowanie i logika",
    description: "Pisanie i naprawa kodu, analiza repozytoriów, matematyka, planowanie zadań i wywoływanie narzędzi.",
  },
  {
    id: "chat_voice",
    badge: "🗣",
    title: "Rozmowa i głos PL",
    description: "Szybkie i naturalne dialogi po polsku w czacie oraz rozmowie głosowej na żywo (Live).",
  },
];

export const MODEL_DIRECTORY_ENTRIES: ModelDirectoryEntry[] = [
  // Obrazy i edycja
  {
    id: "black-forest-labs/FLUX.2-klein-4B",
    category: "image_gen_edit",
    label: "FLUX.2-klein-4B",
    providerLabel: "Google Colab GPU",
    costLabel: "Colab CU (L4/A100)",
    hardwareNote: "L4 / A100 · wbudowany w notebook",
    strengths: "Wysoka jakość światła, detali i kompozycji z opisu; działa bezpośrednio na Twoim GPU Colab.",
    bestFor: "Grafiki promocyjne, ilustracje, tła i koncepty.",
    noteTag: "Wbudowany w Colab",
  },
  {
    id: "black-forest-labs/FLUX.1-schnell",
    category: "image_gen_edit",
    label: "FLUX.1-schnell",
    providerLabel: "Google Colab GPU",
    costLabel: "Colab CU (L4/A100)",
    hardwareNote: "L4 / A100 · 4 kroki",
    strengths: "Bardzo szybkie generowanie czystych obrazów z krótkiego opisu (mało kroków próbkowania).",
    bestFor: "Szybkie iteracje pomysłów i miniatur.",
    noteTag: "Wbudowany w Colab",
  },
  {
    id: "stabilityai/sdxl-turbo",
    category: "image_gen_edit",
    label: "SDXL-Turbo",
    providerLabel: "Google Colab GPU",
    costLabel: "Colab CU (T4/L4)",
    hardwareNote: "T4 / L4 · bardzo lekki",
    strengths: "Natychmiastowe szkice i warianty kadrów (1–4 kroki), małe wymagania pamięci VRAM.",
    bestFor: "Błyskawiczne podglądy koncepcji i testowanie promptów.",
    noteTag: "Wbudowany w Colab",
  },
  {
    id: "gemini-2.5-flash-image",
    category: "image_gen_edit",
    label: "Gemini Nano Banana",
    providerLabel: "Google Gemini (Studio)",
    costLabel: "0 zł (limit darmowy API)",
    hardwareNote: "Chmura Google · bez GPU",
    strengths: "Świetna edycja istniejących zdjęć poleceniem tekstowym z zachowaniem kadru i oświetlenia.",
    bestFor: "Retusz, poprawa tła, zdjęcia produktowe i szybkie przeróbki.",
  },
  {
    id: "fal-flux-kontext",
    category: "image_gen_edit",
    label: "FLUX.1 Kontext Pro",
    providerLabel: "fal.ai (Studio)",
    costLabel: "Płatny (~0,04 USD/obraz)",
    hardwareNote: "Chmura fal.ai · wymaga klucza",
    strengths: "Bardzo precyzyjna edycja wieloetapowa z zachowaniem spójności obiektu, stylu i kompozycji.",
    bestFor: "Kolejne poprawki tej samej grafiki i projekty reklamowe.",
  },
  {
    id: "pollinations-flux",
    category: "image_gen_edit",
    label: "Pollinations (FLUX)",
    providerLabel: "Chmura bez klucza",
    costLabel: "0 zł (bez logowania)",
    hardwareNote: "Brak GPU i brak klucza",
    strengths: "Działa od ręki bez żadnej konfiguracji; wyłącznie generowanie z opisu (bez edycji plików).",
    bestFor: "Szybkie testy i proste grafiki na start.",
  },
  {
    id: "local-photo-editor",
    category: "image_gen_edit",
    label: "Retusz w urządzeniu",
    providerLabel: "Lokalny (Studio)",
    costLabel: "0 zł · offline",
    hardwareNote: "Działa na PC i telefonie",
    strengths: "Natychmiastowe filtry i korekty bez internetu: Odśwież, Odnów, Obróć, Packshot, Czarno-białe, Złote światło.",
    bestFor: "Prywatna, błyskawiczna obróbka zdjęć bez wysyłania do chmury.",
  },
  {
    id: "local-sd-a1111",
    category: "image_gen_edit",
    label: "Lokalny Stable Diffusion",
    providerLabel: "A1111 / Forge (PC)",
    costLabel: "0 zł · offline",
    hardwareNote: "Własne GPU (np. 8–16 GB VRAM)",
    strengths: "Pełna kontrola nad lokalnymi wagami, brak limitów i brak opłat za obraz.",
    bestFor: "Praca offline na własnym mocniejszym komputerze.",
  },

  // Wideo i animacje
  {
    id: "Wan-AI/Wan2.2-TI2V-5B-Diffusers",
    category: "video_gen",
    label: "Wan 2.2 TI2V 5B",
    providerLabel: "Google Colab GPU",
    costLabel: "Colab CU (L4/A100)",
    hardwareNote: "Min. L4 22,5 GB lub A100 40 GB · włącz ENABLE_COLAB_VIDEO_GEN=True",
    strengths: "Tworzy krótkie płynne klipy z opisu tekstowego lub klatki początkowej (image-to-video).",
    bestFor: "Animacje produktowe, ujęcia koncepcyjne, klipy do prezentacji i rolek.",
    noteTag: "Wbudowany w Colab",
  },

  // Wizja i analiza obrazu
  {
    id: "mlabonne/gemma-3-12b-it-abliterated",
    category: "vision_vlm",
    label: "Gemma3-12B Vision",
    providerLabel: "Google Colab GPU",
    costLabel: "Colab CU (T4/L4)",
    hardwareNote: "T4 / L4 · ~9,8 GB VRAM (lekki)",
    strengths: "Łączy sprawną analizę obrazów i dobrą polszczyznę z dużym zapasem VRAM na długą rozmowę.",
    bestFor: "Zrzuty ekranu, OCR dokumentów, opisy zdjęć i prywatna praca z obrazem.",
    colabSwitchId: "mlabonne/gemma-3-12b-it-abliterated",
  },
  {
    id: "mlabonne/gemma-3-27b-it-abliterated",
    category: "vision_vlm",
    label: "Gemma3-27B Vision",
    providerLabel: "Google Colab GPU",
    costLabel: "Colab CU (L4/A100)",
    hardwareNote: "L4 / A100 · ~18,4 GB VRAM",
    strengths: "Wyraźnie wyższa precyzja języka polskiego i opisu złożonych zdjęć niż w wersji 12B.",
    bestFor: "Dokładniejsza analiza zdjęć, prezentacji i ekranów na L4.",
    colabSwitchId: "mlabonne/gemma-3-27b-it-abliterated",
  },
  {
    id: "huihui-ai/Huihui-Qwen3-VL-32B-Instruct-abliterated",
    category: "vision_vlm",
    label: "Qwen3-VL-32B",
    providerLabel: "Google Colab GPU",
    costLabel: "Colab CU (A100)",
    hardwareNote: "A100 · ~21,6 GB VRAM",
    strengths: "Najmocniejszy otwarty model wizyjny w katalogu: drobny tekst, schematy, wykresy i detale techniczne.",
    bestFor: "Trudne zrzuty ekranu, schematy elektroniczne, dokumenty i precyzyjny OCR.",
    colabSwitchId: "huihui-ai/Huihui-Qwen3-VL-32B-Instruct-abliterated",
  },
  {
    id: "nvidia/nemotron-3.5-super-vl-120b-a12b",
    category: "vision_vlm",
    label: "Nemotron 3.5 Super VL 120B",
    providerLabel: "NVIDIA NIM",
    costLabel: "0 zł (limit API)",
    hardwareNote: "Chmura NVIDIA · bez GPU",
    strengths: "Duży model 120B MoE z wizją — działa błyskawicznie bez zajmowania pamięci Twojego GPU.",
    bestFor: "Codzienne pytania o zrzuty ekranu i zdjęcia przy wyłączonym Colabie.",
  },

  // Kodowanie i logika
  {
    id: "Qwen/Qwen2.5-Coder-14B-Instruct",
    category: "coding_reasoning",
    label: "Qwen2.5-Coder-14B",
    providerLabel: "Google Colab GPU",
    costLabel: "Colab CU (T4/L4)",
    hardwareNote: "T4 / L4 · ~10,8 GB VRAM",
    strengths: "Specjalista od TypeScript, Pythona, komend Ubuntu, refaktoryzacji i napraw błędów.",
    bestFor: "Programowanie, debugowanie i automatyzacja na L4/T4.",
    colabSwitchId: "Qwen/Qwen2.5-Coder-14B-Instruct",
  },
  {
    id: "Qwen/Qwen3-32B",
    category: "coding_reasoning",
    label: "Qwen3-32B",
    providerLabel: "Google Colab GPU",
    costLabel: "Colab CU (A100)",
    hardwareNote: "A100 · ~22,6 GB VRAM",
    strengths: "Mocne rozumowanie wieloetapowe, matematyka, architektura systemów i inżynieria.",
    bestFor: "Trudne problemy projektowe, kod i analiza techniczna.",
    colabSwitchId: "Qwen/Qwen3-32B",
  },
  {
    id: "Qwen/Qwen2.5-72B-Instruct-AWQ",
    category: "coding_reasoning",
    label: "Qwen2.5-72B AWQ",
    providerLabel: "Google Colab / Modal GPU",
    costLabel: "Colab A100 80 GB / Modal",
    hardwareNote: "A100 80 GB · ~43,2 GB VRAM",
    strengths: "Flagowa jakość do strategii, biznesu, narzędzi JSON i złożonych analiz dokumentów.",
    bestFor: "Najważniejsze zadania analityczne i praca agentowa.",
    colabSwitchId: "Qwen/Qwen2.5-72B-Instruct-AWQ",
  },
  {
    id: "NousResearch/Hermes-4-14B",
    category: "coding_reasoning",
    label: "Hermes-4-14B",
    providerLabel: "Google Colab GPU",
    costLabel: "Colab CU (T4/L4)",
    hardwareNote: "T4 / L4 · ~10,8 GB VRAM",
    strengths: "Świetna dyscyplina w wywoływaniu narzędzi i trzymaniu struktury planów.",
    bestFor: "Zadania wielokrokowe i orkiestracja narzędzi na L4/T4.",
    colabSwitchId: "NousResearch/Hermes-4-14B",
  },
  {
    id: "qwen/qwen4-35b-a3b",
    category: "coding_reasoning",
    label: "Qwen4 35B A3B",
    providerLabel: "NVIDIA NIM",
    costLabel: "0 zł (limit API)",
    hardwareNote: "Chmura NVIDIA · bez GPU",
    strengths: "Szybki, nowoczesny model MoE dostępny od ręki w puli darmowej NVIDIA.",
    bestFor: "Codzienny kod, narzędzia i zadania bez uruchamiania Colaba.",
  },

  // Rozmowa i głos PL
  {
    id: "speakleash/Bielik-11B-v2.6-Instruct",
    category: "chat_voice",
    label: "Bielik-11B PL",
    providerLabel: "Google Colab GPU",
    costLabel: "Colab CU (T4/L4)",
    hardwareNote: "T4 / L4 · ~8,6 GB VRAM",
    strengths: "Polski model o wyjątkowo naturalnej składni, idiomach i płynnym stylu wypowiedzi.",
    bestFor: "Rozmowy po polsku, redakcja maili i treści firmowych.",
    colabSwitchId: "speakleash/Bielik-11B-v2.6-Instruct",
  },
  {
    id: "command-a-03-2025",
    category: "chat_voice",
    label: "Cohere Command-A",
    providerLabel: "Cohere API",
    costLabel: "0 zł (limit API)",
    hardwareNote: "Chmura Cohere · bez GPU",
    strengths: "Bardzo naturalna polszczyzna, dobra pamięć kontekstu i pewne działanie narzędzi.",
    bestFor: "Codzienny czat po polsku, podsumowania i obsługa maili.",
  },
  {
    id: "nvidia/nemotron-3.5-lightning-30b-a3b",
    category: "chat_voice",
    label: "Nemotron 3.5 Lightning 30B",
    providerLabel: "NVIDIA NIM",
    costLabel: "0 zł (limit API)",
    hardwareNote: "Chmura NVIDIA · bez GPU",
    strengths: "Bardzo niski czas reakcji (~0,4 s), świetny do płynnej rozmowy głosowej Live.",
    bestFor: "Szybkie pytania i rozmowa głosowa bez zużywania CU.",
  },
  {
    id: "dphn/Dolphin-Mistral-24B-Venice-Edition",
    category: "chat_voice",
    label: "Dolphin-24B Venice",
    providerLabel: "Google Colab GPU",
    costLabel: "Colab CU (L4/A100)",
    hardwareNote: "L4 / A100 · ~16,7 GB VRAM",
    strengths: "Naturalna, swobodna konwersacja i kreatywne pisanie bez sztywnego stylu korporacyjnego.",
    bestFor: "Dłuższe rozmowy i kreatywne teksty na prywatnym GPU.",
    colabSwitchId: "dphn/Dolphin-Mistral-24B-Venice-Edition",
  },
];

export function listModelDirectory(category?: ModelDirectoryCategoryId): ModelDirectoryEntry[] {
  if (!category) return MODEL_DIRECTORY_ENTRIES.slice();
  return MODEL_DIRECTORY_ENTRIES.filter((entry) => entry.category === category);
}
