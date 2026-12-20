// === 🆓 Tryb darmowy — JARVIS bez płatnego API (prawie ta sama klasa, 0 zł) ===
// Wymusza, by mózg działał WYŁĄCZNIE na dostawcach z darmowym tierem (Gemini, Groq,
// Cerebras, Mistral, Cohere, OpenRouter:free — w tym DeepSeek V3, NVIDIA) oraz lokalnie
// (Ollama/WebLLM). Płatny Claude (Anthropic) jest pomijany. Auto-router + Liga i tak
// wybiorą najmocniejszy dostępny darmowy model, więc jakość zostaje wysoka.
import type { ProviderId } from "./providers/types";
import { FREE_TIER_PROVIDERS, costClassOf } from "./autocore/catalog";

// Dostawcy z realnym darmowym tierem (lub w pełni lokalni).
// AUTOCORE: wyprowadzone z katalogu (costClass != "paid") — bez własnej, konkurencyjnej listy.
export const FREE_PROVIDERS: ReadonlySet<ProviderId> = FREE_TIER_PROVIDERS;

export const isFreeProvider = (id: ProviderId): boolean => FREE_PROVIDERS.has(id);

/** Odfiltruj łańcuch dostawców do samych darmowych (zachowuje kolejność, chroni przed płatnym OpenRouterem bez `:free`). */
export function freeOnly<T extends { provider: ProviderId; model?: string }>(order: T[]): T[] {
  return order.filter((o) => {
    if (!isFreeProvider(o.provider)) return false;
    if (typeof o.model === "string" && o.model.trim() && costClassOf(o.provider, o.model) === "paid") return false;
    return true;
  });
}

// Rekomendowany darmowy zestaw — kolejność wg jakości/niezawodności dla JARVISA.
// (Pierwszy z kluczem zadziała jako główny; reszta to automatyczny failover.)
export const FREE_STACK: { provider: ProviderId; why: string }[] = [
  { provider: "nvidia", why: "NVIDIA NIM (0 zł, 2× klucz) — Nemotron-3.5-Lightning-30B (~410 ms refleks), Qwen4-35B (narzędzia/kod), Super-VL-120B (wizja ekranu)" },
  { provider: "cohere", why: "Cohere Command-A 03-2025 (~505 ms) — niezawodny failover narzędziowy po polsku" },
  { provider: "gemini", why: "Gemini 2.5 Flash — #1 tool-calling + Gemini Live audio↔audio, darmowy limit bez karty (aistudio.google.com)" },
  { provider: "groq", why: "Groq (LPU) — ultraszybki darmowy tier bez karty (console.groq.com)" },
  { provider: "openrouter", why: "OpenRouter (openrouter/free) — automatyczny wybór najlepszego darmowego modelu bez karty (openrouter.ai)" },
];
