// === „Uruchom i napraw" — samonaprawa, żeby JARVIS ZAWSZE odpowiadał ===
// Jeden ruch: stosuje bezpieczne poprawki ustawień, wykrywa/sprawdza serwer Ollama, AUTONOMICZNIE
// wybiera dostawcę+model, który faktycznie odpowie, rozgrzewa model i zwraca czytelny status.
import { store } from "./store";
import { settingsFixes } from "./healthCheck";
import { detectOllama, findOllamaServer } from "./privateMode";
import { findSdServer } from "./localImage";
import { warmNow } from "./prewarm";
import { isDesktop } from "./desktop";
import { PROVIDER_LIST } from "./providers/registry";
import { probeColabHealth } from "./jarvisLiveClient";

const COLAB_URL_RE = /trycloudflare\.com|ngrok(?:-free)?\.(?:app|io|dev)|127\.0\.0\.1:8765/i;

export interface BrainPick { provider: string; model: string }

/**
 * Wybierz dostawcę+model, który ZADZIAŁA — czysta, testowalna.
 * Zasada: jeśli obecny wybór da się obsłużyć, zostaw go (popraw tylko zły model Ollamy);
 * w przeciwnym razie weź cokolwiek działa: Ollama (lokalnie) > auto (chmura z kluczem).
 */
export function pickWorkingBrain(opts: {
  current: BrainPick;
  ollamaOk: boolean;
  webllmOk?: boolean;
  installedModels: string[];
  cloudKeyProviders: string[];
}): BrainPick | null {
  const { current, ollamaOk, webllmOk = false, installedModels, cloudKeyProviders } = opts;
  const hasCloud = cloudKeyProviders.length > 0;

  // Czy obecny wybór jest obsługiwalny?
  if (current.provider === "ollama" && ollamaOk) {
    const model = current.model && current.model !== "auto" && installedModels.includes(current.model) ? current.model : "auto";
    return { provider: "ollama", model };
  }
  if (current.provider === "webllm" && webllmOk) {
    return current;
  }
  if (current.provider === "auto" && (ollamaOk || webllmOk || hasCloud)) return { provider: "auto", model: "auto" };
  if (current.provider !== "auto" && current.provider !== "ollama" && current.provider !== "webllm" && cloudKeyProviders.includes(current.provider)) {
    return current; // ręczny dostawca chmurowy z kluczem — zostaje
  }

  // Obecny nie zadziała → autonomicznie bierzemy to, co działa.
  if (ollamaOk) return { provider: "ollama", model: "auto" };
  if (webllmOk) return { provider: "webllm", model: current.model || "auto" };
  if (hasCloud) return { provider: "auto", model: "auto" };
  return null; // nic nie skonfigurowane
}

export interface HealResult {
  ok: boolean;
  steps: string[];
  brain: string | null; // wybrany dostawca (etykieta) albo null
  summary: string;
}

/** Uruchom i napraw: bezpieczne poprawki + wykrycie serwera + sprawdzenie Colab GPU + wybór działającego mózgu + rozgrzewka. */
export async function runAndFix(onStep?: (msg: string) => void): Promise<HealResult> {
  const steps: string[] = [];
  const note = (m: string) => { steps.push(m); onStep?.(m); };

  // 1) Bezpieczne, deterministyczne poprawki ustawień (zły dostawca → auto, brudny adres, zły model…).
  for (const f of settingsFixes()) {
    if (f.fix) { f.fix.apply(); note(`✓ ${f.fix.label}`); }
  }

  // 2) Sprawdź tymczasowy tunel Google Colab GPU (jeśli ustawiony) — wygasła sesja nie może blokować czatu!
  let colabDead = false;
  const modalUrl = (store.settings.modalUrl || "").trim();
  const modalKey = (store.settings.keys.modal || "").trim();
  if (modalUrl && modalKey && COLAB_URL_RE.test(modalUrl)) {
    note("Sprawdzam sesję Google Colab GPU…");
    const colabBase = modalUrl.replace(/\/v1(?:\/chat\/completions)?\/?$/i, "");
    const probe = await probeColabHealth(colabBase, modalKey, 3500);
    if (probe.ok) {
      note(`✓ Google Colab GPU aktywny (${probe.gpu || "GPU"}${probe.model ? ` · ${probe.model}` : ""})`);
    } else {
      colabDead = true;
      note("• Sesja Google Colab GPU wygasła lub nie odpowiada — przełączam na inny działający mózg");
    }
  }

  // 2b) Serwer Ollama: na desktopie bez adresu — znajdź (localhost); z adresem — sprawdź.
  let ollamaOk = false;
  let installed: string[] = [];
  const url = store.settings.ollamaUrl?.trim();
  if (!url && isDesktop()) {
    note("Szukam lokalnego serwera Ollama…");
    const r = await findOllamaServer(["http://localhost:11434", "http://127.0.0.1:11434"]);
    if (r.ok) { store.setSettings({ ollamaUrl: r.url }); ollamaOk = true; installed = r.models; note(`✓ Znaleziono serwer Ollama (${r.url})`); }
  } else if (url) {
    note("Sprawdzam serwer Ollama…");
    const d = await detectOllama(url);
    ollamaOk = d.ok; installed = d.models;
    note(ollamaOk ? `✓ Serwer Ollama działa (${installed.length} model(i))` : "• Ollama nieosiągalna — spróbuję chmury");
  }

  // 3) Autonomiczny wybór mózgu, który odpowie (z pominięciem wygasłej sesji Google Colab).
  const builtInReady = Boolean(store.settings.zeroKeyCloudEnabled && !store.settings.onDeviceOnly);
  const cloudKeyProviders = PROVIDER_LIST
    .filter((p) => {
      if (p.id === "ollama" || p.id === "webllm") return false;
      if (p.id === "modal" && colabDead) return false;
      if (p.id === "openrouter" && builtInReady) return true;
      return Boolean(store.settings.keys[p.id]?.trim());
    })
    .map((p) => p.id);
  let pick = pickWorkingBrain({
    current: { provider: store.settings.provider, model: store.settings.model },
    ollamaOk,
    webllmOk: Boolean(store.settings.webllmEnabled),
    installedModels: installed,
    cloudKeyProviders,
  });
  let activatedBuiltIn = false;
  const isOnline = typeof navigator === "undefined" || navigator.onLine !== false;
  if (!pick && isOnline && !store.settings.onDeviceOnly) {
    store.setSettings({
      provider: "auto",
      model: "auto",
      zeroKeyCloudEnabled: true,
      ...(colabDead ? { modalUrl: "", keys: { ...store.settings.keys, modal: "" } } : {}),
    });
    pick = { provider: "auto", model: "auto" };
    activatedBuiltIn = true;
    note("✓ Włączono wbudowane AI JARVIS (bez kluczy · 0 zł)");
    try {
      const { verifyActiveBrainLive } = await import("./readinessGate");
      await verifyActiveBrainLive({ force: true });
    } catch {
      /* opcjonalny live check */
    }
  } else if (colabDead && pick) {
    store.setSettings({
      provider: pick.provider,
      model: pick.model,
      modalUrl: "",
      keys: { ...store.settings.keys, modal: "" },
    });
    note(`✓ Odłączono wygasłą sesję Colab i ustawiono mózg: ${pick.provider === "auto" ? "auto (chmura)" : pick.provider}`);
  } else if (pick && (pick.provider !== store.settings.provider || pick.model !== store.settings.model)) {
    store.setSettings({ provider: pick.provider, model: pick.model });
    note(`✓ Ustawiłem mózg: ${pick.provider} / ${pick.model}`);
  }

  // 3b) Serwer obrazów (Stable Diffusion): na desktopie bez adresu — spróbuj znaleźć (localhost:7860).
  if (!store.settings.sdUrl?.trim() && isDesktop()) {
    const sd = await findSdServer(["http://localhost:7860", "http://127.0.0.1:7860"]);
    if (sd.ok) { store.setSettings({ sdUrl: sd.url }); note(`✓ Znaleziono serwer obrazów (${sd.url})`); }
  }

  // 4) Rozgrzej model lokalny — pierwsza odpowiedź od ręki.
  if (ollamaOk) void warmNow();

  const brainLabel = activatedBuiltIn
    ? "Wbudowane AI JARVIS"
    : pick
      ? (PROVIDER_LIST.find((p) => p.id === pick.provider)?.label || pick.provider)
      : null;
  const ok = !!pick;
  const summary = ok
    ? `✅ Naprawiono! Aktywny mózg: ${activatedBuiltIn ? "⚡ Wbudowane AI JARVIS (bez kluczy)" : pick!.provider === "auto" ? "auto (najszybszy dostępny)" : brainLabel}.`
    : "⚠ Brak połączenia z internetem i lokalnego silnika AI — połącz się z Wi-Fi/LTE i kliknij ponownie.";
  return { ok, steps, brain: brainLabel, summary };
}
