// Krótkie, ludzkie nazwy dostawców — WYDZIELONE do modułu BEZ zależności, by rdzeniowe komponenty
// (np. Conversation) mogły z nich korzystać bez wciągania cyklu providers↔tools↔brain (TDZ przy
// niekorzystnej kolejności ładowania bundla). Czyste, samowystarczalne.
const PROVIDER_SHORT: Record<string, string> = {
  modal: "Modal Brain", anthropic: "Claude", gemini: "Gemini", xai: "Grok (xAI)", groq: "Groq", cerebras: "Cerebras", mistral: "Mistral",
  cohere: "Cohere", together: "Together AI", openrouter: "OpenRouter", nvidia: "NVIDIA", github: "GitHub Models",
  ollama: "lokalny (Ollama)", webllm: "lokalny (przeglądarka)",
};

/** Pure: krótka nazwa dostawcy (do etykiety „via …" pod odpowiedzią). Pusty wkład → "". */
export function providerShortName(id?: string): string {
  return id ? (PROVIDER_SHORT[id] || id) : "";
}

/** Pure: czy URL wskazuje na tymczasowy tunel Google Colab GPU (bez zależności runtime). */
export function isColabEndpointUrl(url?: string): boolean {
  return /trycloudflare\.com|ngrok(?:-free)?\.(?:app|io|dev)|127\.0\.0\.1:8765/i.test(String(url || "").trim());
}

/** Pure: czy URL wskazuje na stały serverless endpoint Modal.com (*.modal.run). */
export function isModalServerlessUrl(url?: string): boolean {
  const s = String(url || "").trim();
  if (!s) return false;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:") return false;
    if (u.username || u.password) return false;
    const host = u.hostname.toLowerCase().replace(/\.+$/, "");
    return host.endsWith(".modal.run") && host.length > ".modal.run".length;
  } catch {
    return false;
  }
}

export type ReportedColabConnState = "disconnected" | "checking" | "online" | "offline";
let reportedColabConnState: ReportedColabConnState = "disconnected";

export function setReportedColabConnState(state: ReportedColabConnState): void {
  reportedColabConnState = state;
}

export function getReportedColabConnState(): ReportedColabConnState {
  return reportedColabConnState;
}

/** Pure: czytelna nazwa dostawcy odpowiedzi (rozróżnia Google Colab GPU i Wbudowane AI od zewnętrznych dostawców). */
export function formatReplyProviderLabel(via?: string, modalUrl?: string, model?: string): string {
  if (!via) return "";
  if (via === "modal" && isColabEndpointUrl(modalUrl)) return "Google Colab GPU";
  if (via === "openrouter" && model === "Wbudowane AI") return "Wbudowane AI JARVIS";
  return providerShortName(via);
}

/** Pure: zwięzły podpis źródła odpowiedzi (faktyczny dostawca + model + ewentualny fallback i powód). */
export function formatReplyProvenance(
  msg: { via?: string; model?: string; fellBack?: boolean; fellBackReason?: string },
  modalUrl?: string,
): string {
  const prov = formatReplyProviderLabel(msg.via, modalUrl, msg.model);
  if (!prov && !msg.model) return "";
  const parts: string[] = [];
  if (prov) parts.push(`via ${prov}`);
  if (msg.model && msg.model.trim() && msg.model !== "Wbudowane AI") parts.push(msg.model.trim());
  if (msg.fellBack) {
    parts.push(msg.fellBackReason ? `↪ zapasowy (${msg.fellBackReason})` : "↪ zapasowy");
  }
  return parts.join(" · ");
}
