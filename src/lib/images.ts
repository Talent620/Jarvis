import { orderedKeys, studioKeyList, coolDownKey, primaryKey } from "./keys";
import { store } from "./store";
import { humanize } from "./aiHelpers";
import { fetchTimeout } from "./http";
import { localSdGenerate, type SdOpts } from "./localImage";
import { getColabBaseUrl, getColabStatus, isColabConfigured } from "./colabConnect";

// Szacowany koszt za jeden obraz (USD) — do licznika wydatków. fal.ai liczy za sztukę.
const FAL_COST: Record<string, number> = { "fal-flux-kontext": 0.04, "fal-nano-banana": 0.08 };

export interface GenImage {
  data: string; // base64
  mediaType: string;
}
type Result = GenImage | { error: string };
type Img = { data: string; mediaType: string };

import { localEditPhoto } from "./localPhotoEditor";

// === Modele edycji obrazu (darmowe + Colab GPU bez cenzury + lokalny retusz w telefonie + premium) ===
export type ImageModelId = "colab-gpu" | "pollinations" | "local-photo" | "gemini" | "fal-flux-kontext" | "fal-nano-banana" | "local-sd";

export interface ImageModelMeta {
  id: ImageModelId;
  label: string;
  tier: "free" | "premium";
  note: string;
}

export const IMAGE_MODELS_LIST: ImageModelMeta[] = [
  { id: "colab-gpu", label: "🚀 Colab GPU (bez cenzury, 0 zł)", tier: "free", note: "Tworzy i przerabia obrazy na Twoim Google Colab GPU (SDXL-Turbo / FLUX) — 100% bez cenzury, bez osobnych kluczy." },
  { id: "pollinations", label: "Pollinations (darmowy, bez klucza)", tier: "free", note: "W pełni za darmo — bez klucza i bez logowania. Tworzy obraz z opisu (FLUX). Nie edytuje istniejących zdjęć." },
  { id: "local-photo", label: "📱 Retusz w telefonie (0 zł, bez klucza)", tier: "free", note: "Natychmiastowy retusz dołączonego zdjęcia na urządzeniu (Odśwież, Odnów, Obróć, Packshot, Czarno-białe, Złote światło) — bez kluczy i bez internetu." },
  { id: "gemini", label: "Gemini Nano Banana", tier: "free", note: "Darmowy (klucz Gemini). Topowy edytor opisem — czołówka 2026." },
  { id: "fal-flux-kontext", label: "FLUX.1 Kontext Pro", tier: "premium", note: "Generuje z opisu ORAZ edytuje zdjęcia (FLUX). fal.ai, płatny (~$0.04/obraz). Klucz Gemini niepotrzebny." },
  { id: "fal-nano-banana", label: "Nano Banana Pro", tier: "premium", note: "Generuje z opisu ORAZ edytuje (Nano Banana przez fal.ai). Płatny (~$0.08/obraz). Klucz Gemini niepotrzebny." },
  { id: "local-sd", label: "Lokalny (Stable Diffusion)", tier: "free", note: "Na Twoim PC (A1111/Forge) — za darmo, offline, bez limitów. Wymaga adresu serwera w ⚙ → AI." },
];

/** Koszt jednego obrazu w USD dla danego modelu (0 = darmowy). Do jednoznacznego pokazania ceny w UI. */
export function imageModelCost(id: ImageModelId): number {
  return FAL_COST[id] || 0;
}

// Gemini „Nano Banana" — różne klucze mają dostęp do różnych nazw; próbujemy po kolei.
const GEMINI_MODELS = [
  "gemini-2.5-flash-image",
  "gemini-2.5-flash-image-preview",
  "gemini-2.0-flash-preview-image-generation",
];

async function callGemini(model: string, key: string, parts: any[]): Promise<Result> {
  const res = await fetchTimeout(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ contents: [{ parts }], generationConfig: { responseModalities: ["TEXT", "IMAGE"] } }),
    },
    120000,
  );
  const d = await res.json().catch(() => null);
  if (!res.ok || !d) return { error: d?.error?.message || `Błąd (${res.status}).` };
  const out: any[] = d.candidates?.[0]?.content?.parts || [];
  const imgPart = out.find((p) => p.inlineData);
  if (!imgPart) return { error: "Model nie zwrócił obrazu (spróbuj inny opis)." };
  return { data: imgPart.inlineData.data, mediaType: imgPart.inlineData.mimeType || "image/png" };
}

// Limit/wyczerpana pula danego klucza → próbujemy następnego klucza (rotacja).
const isQuota = (m: string) => /quota|exceeded|rate.?limit|resource exhausted|too many requests|\b429\b/i.test(m);
// Brak/niewłaściwy model → próbujemy kolejnej nazwy modelu (ten sam klucz).
const isModelMiss = (m: string) => /not found|not supported|unknown|404|invalid model|permission|unavailable/i.test(m);

// Kotwica edycji: terse polecenia („wyczyść", „usuń rysy") potrafią zepchnąć Nano Banana
// w stronę tworzenia NOWEGO obrazu zamiast wiernej edycji. Gdy jest zdjęcie wejściowe,
// wyraźnie zakotwiczamy je jako materiał do PRZERÓBKI (zachowaj kadr i resztę bez zmian).
/** Pure: zbuduj prompt dla Gemini — z kotwicą edycji, gdy dołączono zdjęcie. */
export function geminiEditPrompt(prompt: string, hasInput: boolean): string {
  if (!hasInput) return prompt;
  return `Przerób DOŁĄCZONE zdjęcie według polecenia. Zachowaj ten sam przedmiot, kadr i kompozycję — zmień TYLKO to, o co proszę, fotorealistycznie, bez śladu edycji. Nie twórz nowej, niepowiązanej sceny. Polecenie: ${prompt}`;
}

async function geminiEdit(prompt: string, inputs: Img[]): Promise<Result> {
  const { budgetGate } = await import("./autocore/budget");
  const { keyUsable, modelUsable } = await import("./autocore/health");
  const { reportOutcome } = await import("./autocore/gateway");
  // Studio ma WŁASNĄ pulę kluczy (studioKeys). Gdy pusta — używa zwykłych kluczy Gemini.
  const keys = (studioKeyList().length ? studioKeyList() : orderedKeys("gemini")).filter((k) => keyUsable("gemini", k));
  if (!keys.length) return { error: "Dodaj darmowy klucz Gemini (w Studiu: 🔑 albo ⚙ → AI) — edytor obrazów korzysta z Gemini (Nano Banana)." };
  const parts: any[] = [{ text: geminiEditPrompt(prompt, inputs.length > 0) }];
  for (const im of inputs) parts.push({ inlineData: { mimeType: im.mediaType, data: im.data } });
  let lastErr = "Nie udało się wygenerować obrazu.";
  for (const key of keys) {
    let quotaHit = false;
    for (const model of GEMINI_MODELS) {
      if (!modelUsable("gemini", model)) continue;
      const g = budgetGate("gemini", model);
      if (!g.allowed) { lastErr = g.reason || "Budżet zatrzymany."; continue; }
      const t0 = Date.now();
      try {
        const r = await callGemini(model, key, parts);
        if (!("error" in r)) {
          reportOutcome("gemini", model, key, true, { latencyMs: Date.now() - t0, units: 1 });
          return r;
        }
        lastErr = r.error;
        reportOutcome("gemini", model, key, false, { error: new Error(r.error) });
        if (isQuota(r.error)) { coolDownKey("gemini", key); quotaHit = true; break; } // → następny klucz
        if (!isModelMiss(r.error)) return r; // twardy błąd (np. zły opis) — nie ma sensu rotować
        // model nieobsługiwany tym kluczem → spróbuj kolejnej nazwy modelu
      } catch (e) {
        reportOutcome("gemini", model, key, false, { error: e });
        lastErr = `Błąd połączenia: ${e instanceof Error ? e.message : e}`;
      }
    }
    if (!quotaHit) break; // wyczerpaliśmy modele bez limitu — kolejny klucz nic nie da
  }
  return { error: lastErr };
}

// --- fal.ai (premium) ---
// Endpointy EDYCJI (ze zdjęciem) i osobne endpointy GENEROWANIA Z OPISU (bez zdjęcia), żeby fal.ai
// był pełnym studiem (text→image + edycja) — wtedy klucz Gemini jest niepotrzebny.
const FAL_ENDPOINT: Record<string, string> = {
  "fal-flux-kontext": "fal-ai/flux-pro/kontext",
  "fal-nano-banana": "fal-ai/nano-banana/edit",
};
const FAL_TXT2IMG: Record<string, string> = {
  "fal-flux-kontext": "fal-ai/flux/dev",
  "fal-nano-banana": "fal-ai/nano-banana",
};

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onloadend = () => resolve(String(r.result).split(",")[1] || "");
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

function viaProxy(url: string): string {
  const proxy = store.settings.proxyUrl?.trim();
  return proxy ? `${proxy.replace(/\/$/, "")}/passthrough?u=${encodeURIComponent(url)}` : url;
}

async function falEdit(modelId: ImageModelId, prompt: string, inputs: Img[]): Promise<Result> {
  const { budgetGateExternal } = await import("./autocore/budget");
  const { reportOutcome } = await import("./autocore/gateway");
  const gate = budgetGateExternal("fal");
  if (!gate.allowed) return { error: gate.reason || "Budżet AI został zatrzymany — płatne generowanie fal.ai wstrzymane." };
  // Oczyść klucz z UKRYTYCH znaków nie-ASCII (zero-width, BOM, miękki łącznik) — przy kopiowaniu
  // z czatu/zrzutu wkradają się i wywalają budowę nagłówka HTTP („non ISO-8859-1 code point").
  const key = (store.settings.falApiKey || "").replace(/[^\x20-\x7E]/g, "").trim();
  if (!key) return { error: "Model premium wymaga klucza fal.ai — dodaj go w ⚙ → AI (Studio premium)." };
  // Bez zdjęcia → GENEROWANIE Z OPISU (text→image) na osobnym endpoincie fal.ai; ze zdjęciem → EDYCJA.
  const isEdit = inputs.length > 0;
  const endpoint = isEdit ? FAL_ENDPOINT[modelId] : (FAL_TXT2IMG[modelId] || FAL_TXT2IMG["fal-flux-kontext"]);
  // Kotwica edycji — TAKA SAMA jak dla Gemini: zachowaj przedmiot/kadr/kompozycję, zmień tylko to,
  // o co proszono. Bez tego fal.ai (premium) dostawał surowy prompt i „rozjeżdżał" geometrię/kadr.
  const editText = geminiEditPrompt(prompt, true);
  const body: any = isEdit
    ? { prompt: editText, image_url: `data:${inputs[0].mediaType};base64,${inputs[0].data}`, num_images: 1 }
    : { prompt, num_images: 1, image_size: "square_hd" };
  // FLUX Kontext (edycja) przyjmuje pojedynczy obraz; Nano Banana edit — listę.
  if (isEdit && modelId === "fal-nano-banana") body.image_urls = inputs.map((i) => `data:${i.mediaType};base64,${i.data}`);
  try {
    const res = await fetchTimeout(viaProxy(`https://fal.run/${endpoint}`), {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Key ${key}` },
      body: JSON.stringify(body),
    }, 120000);
    const d = await res.json().catch(() => null);
    if (!res.ok || !d) {
      const raw = d?.detail?.[0]?.msg || d?.detail || d?.error || `Błąd fal.ai (${res.status}).`;
      const auth = res.status === 401 || res.status === 403 || /auth|access|unauthor/i.test(String(raw));
      return {
        error: auth
          ? `${raw}\n\nNano Banana Pro / FLUX to modele PŁATNE (fal.ai) — wymagają WAŻNEGO klucza fal.ai z włączonym billingiem. Do DARMOWEJ edycji zdjęć wybierz „🆓 Gemini Nano Banana” w wyborze modelu wyżej.`
          : raw,
      };
    }
    const imgUrl = d.images?.[0]?.url || d.image?.url;
    if (!imgUrl) return { error: "fal.ai nie zwrócił obrazu." };
    const ir = await fetchTimeout(viaProxy(imgUrl), {}, 60000);
    if (!ir.ok) return { error: "Nie udało się pobrać wyniku z fal.ai." };
    const blob = await ir.blob();
    // Zalicz koszt do AutoCore (jednego licznika wydatków: fal.ai = za obraz).
    const n = Array.isArray(d.images) ? d.images.length : 1;
    reportOutcome("fal", FAL_ENDPOINT[modelId] || modelId, key, true, { costUsd: (FAL_COST[modelId] || 0.04) * n, units: n });
    return { data: await blobToBase64(blob), mediaType: blob.type || "image/png" };
  } catch (e) {
    return { error: `Błąd fal.ai: ${e instanceof Error ? e.message : e}` };
  }
}

// --- Test klucza fal.ai (BEZ kosztu) ---
// Wysyłamy celowo PUSTE body do endpointu fal.ai: walidacja schematu odrzuci je (422) ZANIM
// cokolwiek się policzy. Po statusie poznajemy, czy klucz jest ważny i autoryzowany, bez generacji.

/** Pure: zinterpretuj status HTTP z testu klucza fal.ai na czytelny werdykt. */
export function interpretFalKeyStatus(status: number, detail?: string): { ok: boolean; message: string } {
  const extra = detail ? ` — ${detail}` : "";
  if (status === 401) return { ok: false, message: "❌ Klucz fal.ai nieprawidłowy (401). Sprawdź, czy skopiowałeś CAŁY klucz z fal.ai/dashboard/keys." };
  if (status === 402 || status === 403)
    return { ok: false, message: `❌ Klucz rozpoznany, ale brak dostępu/środków (${status})${extra}. Włącz billing i doładuj konto na fal.ai/dashboard/billing — wtedy edycja/generacja premium ruszy.` };
  if (status === 422 || status === 400 || (status >= 200 && status < 300))
    return { ok: true, message: "✅ Klucz fal.ai działa i ma dostęp. Modele premium (FLUX Kontext / Nano Banana Pro) są gotowe — bez klucza Gemini." };
  return { ok: false, message: `⚠ Niejasna odpowiedź fal.ai (${status})${extra}. Spróbuj ponownie za chwilę.` };
}

/** Sprawdź klucz fal.ai bez generowania (i bez kosztu). */
export async function checkFalKey(): Promise<{ ok: boolean; message: string }> {
  const key = (store.settings.falApiKey || "").replace(/[^\x20-\x7E]/g, "").trim();
  if (!key) return { ok: false, message: "Brak klucza fal.ai — wklej go w polu wyżej, potem sprawdź." };
  try {
    const res = await fetchTimeout(viaProxy("https://fal.run/fal-ai/flux/dev"), {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Key ${key}` },
      body: JSON.stringify({}), // celowo puste — schemat odrzuci (422) bez naliczenia kosztu
    }, 30000);
    const d = await res.json().catch(() => null);
    const detail = typeof d?.detail === "string" ? d.detail : typeof d?.error === "string" ? d.error : undefined;
    return interpretFalKeyStatus(res.status, detail);
  } catch (e) {
    return { ok: false, message: `⚠ Błąd połączenia z fal.ai: ${e instanceof Error ? e.message : e}` };
  }
}

// --- Pollinations.ai (darmowy, BEZ klucza) — generowanie z opisu (text-to-image, FLUX) ---
const POLLINATIONS = "https://image.pollinations.ai/prompt/";

/** Pure: zbuduj URL Pollinations (do testów i podglądu). */
export function pollinationsUrl(prompt: string, opts?: SdOpts, seed = 0): string {
  const w = opts?.width || 1024;
  const h = opts?.height || 1024;
  const p = encodeURIComponent((prompt || "").slice(0, 1500));
  return `${POLLINATIONS}${p}?width=${w}&height=${h}&seed=${seed}&model=flux&nologo=true`;
}

async function pollinationsGenerate(prompt: string, inputs: Img[], opts?: SdOpts): Promise<Result> {
  // STRAŻNIK EDYCJI: darmowy generator robi text-to-image i NIE przerobi dołączonego zdjęcia.
  // Bez tej bramki tworzył z opisu zupełnie niepasujący obraz (np. „wyczyść" → losowy obraz),
  // udając edycję. Lepiej jasno pokierować niż oddać zmyślony wynik.
  if (inputs.length) return { error: "Darmowy generator bez klucza tworzy NOWY obraz z opisu i NIE przerobi dołączonego zdjęcia — dlatego wynik nie pasuje do oryginału. Aby PRZEROBIĆ to zdjęcie: dodaj darmowy klucz Gemini (🔑 w Studiu lub ⚙ → AI) i wybierz model „Gemini Nano Banana”, albo użyj lokalnego Stable Diffusion lub modelu premium (fal.ai)." };
  if (!prompt.trim()) return { error: "Podaj opis obrazu." };
  const seed = Math.floor(Math.random() * 1_000_000_000);
  try {
    const res = await fetchTimeout(viaProxy(pollinationsUrl(prompt, opts, seed)), {}, 120000);
    if (!res.ok) return { error: `Darmowy generator zwrócił błąd (${res.status}). Spróbuj ponownie za chwilę.` };
    const blob = await res.blob();
    if (!blob.size || !/^image\//i.test(blob.type || "")) {
      return { error: "Darmowy generator nie zwrócił obrazu — spróbuj ponownie albo zmień opis." };
    }
    return { data: await blobToBase64(blob), mediaType: blob.type || "image/jpeg" };
  } catch (e) {
    return { error: `Błąd połączenia z darmowym generatorem: ${e instanceof Error ? e.message : e}` };
  }
}

/** Generuj lub edytuj obraz bez cenzury bezpośrednio na podpiętym Google Colab GPU (/v1/images/generations). */
export async function colabImageGenerate(prompt: string, inputs: Img[], opts?: SdOpts): Promise<Result> {
  if (!isColabConfigured()) {
    return { error: "Google Colab GPU nie jest podłączony — połącz Colab (1 klik) w pasku górnym lub wybierz Pollinations/Gemini." };
  }
  const base = getColabBaseUrl();
  const token = String(store.settings.keys?.modal || "").trim().split(/[\r\n,]+/)[0]?.trim() || primaryKey("modal");
  if (!base || !token) return { error: "Brak adresu lub tokenu sesji Google Colab GPU." };
  if (!prompt.trim()) return { error: "Podaj opis obrazu." };

  const w = opts?.width || 768;
  const h = opts?.height || 768;
  const body: Record<string, unknown> = {
    prompt: prompt.trim(),
    size: `${w}x${h}`,
    ...(opts?.steps ? { steps: opts.steps } : {}),
    ...(inputs.length > 0 ? { image_b64: inputs[0].data, strength: opts?.denoising ?? 0.65 } : {}),
  };

  try {
    const res = await fetchTimeout(
      `${base}/v1/images/generations`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "X-Colab-Token": token,
        },
        body: JSON.stringify(body),
      },
      120000,
    );
    const data = (await res.json().catch(() => null)) as {
      data?: Array<{ b64_json?: string }>;
      detail?: string;
      error?: string;
    } | null;
    if (!res.ok || !data) {
      return { error: data?.detail || data?.error || `Błąd generowania obrazu na Colab GPU (HTTP ${res.status}).` };
    }
    const b64 = data.data?.[0]?.b64_json;
    if (!b64) return { error: "Serwer Colab GPU nie zwrócił danych obrazu (b64_json)." };
    return { data: b64, mediaType: "image/png" };
  } catch (e) {
    return { error: `Błąd połączenia z Colab GPU (obrazy): ${e instanceof Error ? e.message : e}` };
  }
}

/** Pure: dobierz najlepszy DOSTĘPNY model wg konfiguracji (SD > Colab GPU > fal.ai edit > Gemini > darmowy bez klucza). */
export function bestImageModel(forEdit = false): ImageModelId {
  const s = store.settings;
  if (s.sdUrl?.trim()) return "local-sd"; // własny serwer — najlepsza jakość, bez limitów
  if (isColabConfigured(s) && getColabStatus().state === "online" && getColabStatus().imageGenReady) {
    return "colab-gpu"; // aktywny Colab GPU — obrazy bez cenzury, 0 zł dodatkowych kluczy
  }
  // Masz skonfigurowany płatny fal.ai → to Twój domyślny EDYTOR (po to dodałeś klucz + kartę).
  // Dotyczy TYLKO edycji: fal edytuje istniejące zdjęcie; do generowania z opisu zostają darmowe modele.
  if (forEdit && s.falApiKey?.trim()) return "fal-flux-kontext";
  if (studioKeyList().length || orderedKeys("gemini").length) return "gemini"; // darmowy z kluczem, edytuje zdjęcia
  if (forEdit) return "local-photo"; // bez kluczy: prawdziwy retusz w urządzeniu zamiast odrzucenia
  return "pollinations"; // zawsze działa, bez klucza
}

/**
 * Generowanie / precyzyjna edycja obrazu. Na Twoim Colab GPU (bez cenzury), darmowo bez klucza (Pollinations),
 * lokalny retusz w telefonie (local-photo), z kluczem Gemini (Nano Banana), lokalnie (SD) albo premium (fal.ai).
 */
export async function generateImage(prompt: string, input?: Img | Img[], model: ImageModelId = "gemini", sdOpts?: SdOpts, onSdProgress?: (pct: number) => void): Promise<Result> {
  const inputs = input ? (Array.isArray(input) ? input : [input]) : [];
  if (model === "colab-gpu") return colabImageGenerate(prompt, inputs, sdOpts);
  if (model === "local-photo") return localEditPhoto(prompt, inputs);
  if (model === "pollinations") return pollinationsGenerate(prompt, inputs, sdOpts);
  if (model === "gemini") return geminiEdit(prompt, inputs);
  if (model === "local-sd") return localSdGenerate(prompt, inputs, sdOpts, onSdProgress);
  return falEdit(model, prompt, inputs);
}

/**
 * Zamień techniczny błąd z API na zrozumiały, polski komunikat do pokazania w Studiu.
 * Specjalny przypadek: wyczerpany darmowy limit Gemini → jasna podpowiedź (a nie
 * surowy angielski „You exceeded your current quota…").
 */
export function humanizeImageError(msg: string, model: ImageModelId): string {
  if (model === "gemini" && /quota|exceeded|rate.?limit|resource exhausted|\b429\b/i.test(msg))
    return "Darmowy limit Gemini wyczerpał się na teraz. Spróbuj za chwilę, dodaj drugi klucz Gemini w ⚙ → AI, albo wybierz model premium (fal.ai).";
  return humanize(msg);
}
