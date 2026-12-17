// === W2: Kreator Integracji JARVIS — czysty silnik detekcji, sprawdzania i prostych werdyktów (Chrome 79 / S9 safe) ===
// Pokazuje użytkownikowi prosty status (Działa / Gotowy / Wykryto lokalnie / Do połączenia / Błąd),
// a techniczne szczegóły (adresy, porty, czasy odpowiedzi) udostępnia w zwijanym raporcie.

import { store } from "./store";
import { PROVIDER_LIST } from "./providers/registry";
import { desktop, isDesktop } from "./desktop";
import { getColabStatus, isColabConfigured } from "./colabConnect";
import { hasColabApiCredentials } from "./colabAutoLauncher";
import { getModalStatus, isModalServerlessUrl } from "./modalControl";
import { findOllamaServer } from "./privateMode";
import { fetchTimeout } from "./http";
import { getHydratedEnvKeys } from "./credentialVault";

export type IntegrationId =
  | "colab"
  | "modal"
  | "ollama"
  | "cloud"
  | "mail"
  | "salesos"
  | "siteos"
  | "mcp";

export type IntegrationState = "online" | "ready" | "detected" | "unconfigured" | "error";

export interface IntegrationSnapshot {
  id: IntegrationId;
  title: string;
  subtitle: string;
  state: IntegrationState;
  stateLabel: string;
  userVerdict: string;
  technicalReport: string[];
  latencyMs?: number;
}

const STATE_LABELS: Record<IntegrationState, string> = {
  online: "Działa",
  ready: "Gotowy",
  detected: "Wykryto lokalnie",
  unconfigured: "Do połączenia",
  error: "Wymaga uwagi",
};

async function probeHttpJson(url: string, timeoutMs = 1800): Promise<{ ok: boolean; status?: number; latencyMs: number; error?: string }> {
  const t0 = Date.now();
  try {
    const res = await fetchTimeout(url, { method: "GET" }, timeoutMs);
    return { ok: res.ok, status: res.status, latencyMs: Math.max(1, Date.now() - t0) };
  } catch (e) {
    return {
      ok: false,
      latencyMs: Math.max(1, Date.now() - t0),
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

export async function probeIntegration(id: IntegrationId): Promise<IntegrationSnapshot> {
  const s = store.settings;

  if (id === "colab") {
    const st = getColabStatus();
    const configured = isColabConfigured();
    const hasAuto = hasColabApiCredentials();
    const state: IntegrationState =
      st.state === "online"
        ? "online"
        : hasAuto || configured
          ? "ready"
          : "unconfigured";
    return {
      id,
      title: "Google Colab GPU",
      subtitle: "Darmowe / 1150 CU karty L4, A100 i T4 bez limitów cenzury",
      state,
      stateLabel: STATE_LABELS[state],
      userVerdict:
        st.state === "online"
          ? `Połączono z ${st.gpu || "GPU"} (${st.model || "aktywny model"}).`
          : hasAuto
            ? "Token Google Colab zapisany — kliknij „Uruchom”, aby automatycznie włączyć GPU w chmurze."
            : configured
              ? "Adres Colab zapisany (serwer aktualnie uśpiony). Uruchom 1 kliknięciem."
              : "Wklej plik token.json albo link jarvis-colab://, aby korzystać z mocnego GPU.",
      technicalReport: [
        `URL: ${s.modalUrl && !isModalServerlessUrl(s.modalUrl) ? s.modalUrl : "(brak aktywnego tunelu)"}`,
        `Auto-Start API (MCP): ${hasAuto ? "skonfigurowany" : "brak tokenu OAuth"}`,
        `Preferowane GPU: ${s.colabPreferredGpu || "AUTO"}`,
        ...(st.latencyMs != null ? [`Opóźnienie: ${st.latencyMs} ms`] : []),
      ],
      latencyMs: st.latencyMs ?? undefined,
    };
  }

  if (id === "modal") {
    const mst = getModalStatus();
    const isMod = isModalServerlessUrl(s.modalUrl);
    const state: IntegrationState =
      mst.state === "online" ? "online" : isMod ? "ready" : "unconfigured";
    return {
      id,
      title: "Modal Serverless GPU",
      subtitle: "Stały URL w chmurze · scale-to-zero ($0 na postoju)",
      state,
      stateLabel: STATE_LABELS[state],
      userVerdict:
        mst.state === "online"
          ? "Kontener Modal GPU wybudzony i gotowy do natychmiastowej rozmowy."
          : isMod
            ? "Stały adres Modal podpięty (kontener śpi za $0 — wybudzi się przy pytaniu)."
            : "Opcjonalny stały serwer GPU bez konieczności odnawiania sesji.",
      technicalReport: [
        `Modal Brain URL: ${isMod ? s.modalUrl : "(nieustawiony)"}`,
        `Modal Voice URL: ${s.modalVoiceUrl || "(opcjonalny)"}`,
        `Stan: ${mst.state}`,
      ],
      latencyMs: mst.latencyMs,
    };
  }

  if (id === "ollama") {
    const det = await findOllamaServer();
    const configured = Boolean(s.ollamaUrl?.trim());
    const state: IntegrationState =
      det?.ok
        ? configured
          ? "online"
          : "detected"
        : configured
          ? "error"
          : "unconfigured";
    return {
      id,
      title: "AI Lokalne (Ollama)",
      subtitle: "100% prywatnie na Twoim komputerze · 0 zł · działa bez internetu",
      state,
      stateLabel: STATE_LABELS[state],
      userVerdict: det?.ok
        ? configured
          ? `Ollama działa lokalnie (${det.models.length} modeli gotowych).`
          : `Wykryto działającą Ollamę (${det.models.length} modeli) — kliknij „Połącz”, aby jej używać!`
        : configured
          ? "Zapisany serwer Ollama nie odpowiada (uruchom aplikację Ollama na komputerze)."
          : "Zainstaluj darmową Ollamę, jeśli chcesz używać modeli AI całkowicie offline.",
      technicalReport: [
        `Zapisany adres: ${s.ollamaUrl || "(brak — domyślnie http://127.0.0.1:11434)"}`,
        `Wykryty serwer: ${det?.url || "brak odpowiedzi"}`,
        `Modele lokalne: ${det?.models?.length ? det.models.slice(0, 6).join(", ") : "brak"}`,
        `Tryb tylko lokalny (onDeviceOnly): ${s.onDeviceOnly ? "WŁ" : "WYŁ"}`,
      ],
    };
  }

  if (id === "cloud") {
    const activeKeys = PROVIDER_LIST.filter(
      (p) =>
        p.id !== "modal" &&
        p.id !== "ollama" &&
        p.id !== "webllm" &&
        (Boolean((s.keys?.[p.id] || "").trim()) || getHydratedEnvKeys(p.id).length > 0),
    );
    const zeroKeyActive = Boolean(s.zeroKeyCloudEnabled);
    const state: IntegrationState = activeKeys.length > 0 || zeroKeyActive ? "online" : "unconfigured";
    return {
      id,
      title: "AI Chmurowe (Gemini / Groq / OpenRouter / Zero-Key)",
      subtitle: "Darmowe klucze bez karty lub darmowa chmura Zero-Key (0 zł)",
      state,
      stateLabel: STATE_LABELS[state],
      userVerdict:
        activeKeys.length > 0
          ? `Skonfigurowano ${activeKeys.length} dostawców: ${activeKeys.map((p) => p.label.split("(")[0].trim()).join(", ")}.`
          : zeroKeyActive
            ? "Darmowa Chmura Zero-Key aktywna (0 zł, bez karty) — opcjonalnie dodaj darmowy klucz Gemini/Groq/OpenRouter dla wyższych limitów."
            : "Dodaj darmowy klucz Gemini lub Groq (zajmuje 30 sekund, bez karty płatniczej).",
      technicalReport: [
        `Aktywny wybór dostawcy: ${s.provider || "auto"}`,
        `Aktywne klucze: ${activeKeys.map((k) => k.id).join(", ") || "brak"}`,
        `Chmura Zero-Key (0 zł): ${zeroKeyActive ? "WŁ" : "WYŁ"}`,
        `WebLLM w przeglądarce: ${s.webllmEnabled ? "WŁ" : "WYŁ"}`,
      ],
    };
  }

  if (id === "mail") {
    const hasSmtp = Boolean(s.smtpUser?.trim() && s.smtpPass?.trim());
    const hasGoogle = Boolean(s.googleClientId?.trim());
    const state: IntegrationState = hasSmtp || hasGoogle ? "ready" : "unconfigured";
    return {
      id,
      title: "Poczta & Kalendarz",
      subtitle: "Wysyłka ofert z CRM, Gmail, SMTP oraz synchronizacja spotkań",
      state,
      stateLabel: STATE_LABELS[state],
      userVerdict: hasSmtp
        ? `Poczta SMTP gotowa (${s.smtpUser}).`
        : hasGoogle
          ? "Połączono konto Google (Gmail / Kalendarz)."
          : "Podłącz Gmail lub hasło aplikacji SMTP, aby wysyłać maile i oferty wprost z JARVIS-a.",
      technicalReport: [
        `Konto SMTP: ${s.smtpUser || "(nieustawione)"}`,
        `Serwer SMTP: ${s.smtpHost || "smtp.gmail.com"}:${s.smtpPort || 465}`,
        `Google OAuth Client: ${hasGoogle ? "ustawiony" : "brak"}`,
        `Dzienny limit wysyłki: ${s.mailDailyLimit || "bez limitu"}`,
      ],
    };
  }

  if (id === "salesos") {
    const targetUrl = (s.salesOsUrl || "http://127.0.0.1:3000").replace(/\/+$/, "");
    const configured = Boolean(s.salesOsUrl?.trim());
    const probe = await probeHttpJson(`${targetUrl}/api/health`, 1400);
    const state: IntegrationState = probe.ok
      ? configured
        ? "online"
        : "detected"
      : configured
        ? "error"
        : "unconfigured";
    return {
      id,
      title: "AI Sales OS (Zewnętrzny CRM)",
      subtitle: "Dwukierunkowa synchronizacja leadów i kampanii outbound",
      state,
      stateLabel: STATE_LABELS[state],
      userVerdict: probe.ok
        ? configured
          ? "AI Sales OS odpowiada i synchronizuje leady."
          : "Wykryto lokalną instancję AI Sales OS na porcie :3000 — kliknij „Połącz”!"
        : configured
          ? `Serwer ${targetUrl} nie odpowiada (wbudowany Pulpit Sprzedaży działa niezależnie).`
          : "Opcjonalne — JARVIS ma wbudowany Pulpit Sprzedaży CRM działający od razu bez serwera.",
      technicalReport: [
        `Adres Sales OS: ${s.salesOsUrl || "(nieustawiony — sprawdzono :3000)"}`,
        `Token X-Ingest-Token: ${s.salesOsToken ? "ustawiony" : "brak"}`,
        `Status sondy HTTP: ${probe.ok ? `OK (${probe.latencyMs} ms)` : probe.error || `HTTP ${probe.status || "brak"}`}`,
      ],
      latencyMs: probe.ok ? probe.latencyMs : undefined,
    };
  }

  if (id === "siteos") {
    const targetUrl = (s.siteOsUrl || "http://127.0.0.1:3210").replace(/\/+$/, "");
    const configured = Boolean(s.siteOsUrl?.trim());
    const probe = await probeHttpJson(`${targetUrl}/api/health`, 1500);
    const state: IntegrationState = probe.ok
      ? configured
        ? "online"
        : "detected"
      : isDesktop()
        ? "ready"
        : configured
          ? "error"
          : "unconfigured";
    return {
      id,
      title: "JARVIS Site OS (Kreator Stron 2.0)",
      subtitle: "Lokalny serwer publikacji WWW, formularzy leadów i tuneli Cloudflare",
      state,
      stateLabel: STATE_LABELS[state],
      userVerdict: probe.ok
        ? `Serwer Site OS działa pod ${targetUrl} (${probe.latencyMs} ms).`
        : isDesktop()
          ? "Aplikacja Desktop uruchomi Site OS automatycznie jednym kliknięciem."
          : "Wbudowany Kreator Stron działa od razu; serwer Site OS (:3210) dodaje publikację w tunelu.",
      technicalReport: [
        `Adres Site OS: ${targetUrl}`,
        `Tryb Desktop auto-launcher: ${isDesktop() ? "dostępny" : "przeglądarka/mobile"}`,
        `Sonda /api/health: ${probe.ok ? `OK (${probe.latencyMs} ms)` : "uśpiony"}`,
      ],
      latencyMs: probe.ok ? probe.latencyMs : undefined,
    };
  }

  // id === "mcp"
  let mcpCount = 0;
  try {
    const parsed = JSON.parse(s.mcpServers || "[]");
    if (Array.isArray(parsed)) mcpCount = parsed.length;
  } catch {
    mcpCount = 0;
  }
  const bridgeRes = await desktop()?.browserBridge?.({ action: "status" }).catch(() => null);
  const bridgeConnected = Boolean(bridgeRes?.connected);
  const state: IntegrationState =
    bridgeConnected || mcpCount > 0 ? "online" : bridgeRes?.listening ? "ready" : "unconfigured";

  return {
    id: "mcp",
    title: "MCP & BrowserBridge (Twoja Przeglądarka)",
    subtitle: "Zewnętrzne narzędzia MCP oraz bezpieczny most do aktywnej karty Chrome/Firefox",
    state,
    stateLabel: STATE_LABELS[state],
    userVerdict: bridgeConnected
      ? `Połączono z przeglądarką (${bridgeRes?.browser || "extension"})${bridgeRes?.currentTab?.title ? ` · Karta: ${bridgeRes.currentTab.title.slice(0, 42)}` : ""}.`
      : mcpCount > 0
        ? `Skonfigurowano ${mcpCount} serwerów MCP.`
        : bridgeRes?.listening
          ? `Most przeglądarki nasłuchuje na 127.0.0.1:${bridgeRes.port || 47823} — wygeneruj kod 6-cyfrowy, aby sparować wtyczkę.`
          : "Dodaj serwery narzędzi MCP albo sparuj wtyczkę BrowserBridge na komputerze.",
    technicalReport: [
      `Serwery MCP: ${mcpCount}`,
      `BrowserBridge: ${bridgeRes?.listening ? `aktywny (127.0.0.1:${bridgeRes.port})` : "tylko w aplikacji Desktop"}`,
      `Sparowana wtyczka: ${bridgeConnected ? `${bridgeRes?.browser} (${bridgeRes?.extensionId})` : "brak"}`,
      ...(bridgeRes?.extensionPath ? [`Katalog wtyczki: ${bridgeRes.extensionPath}`] : []),
    ],
  };
}

export async function probeAllIntegrations(): Promise<IntegrationSnapshot[]> {
  const ids: IntegrationId[] = ["colab", "modal", "ollama", "cloud", "mail", "salesos", "siteos", "mcp"];
  return Promise.all(ids.map((id) => probeIntegration(id)));
}

/** O3: Lekki profil lokalny — ustawia bezpieczne, oszczędne parametry pod lokalną Ollamę na słabszym CPU/GPU. */
export function applyLightweightLocalProfile(ollamaUrl?: string, model?: string): string {
  const targetUrl = (ollamaUrl || store.settings.ollamaUrl || "http://127.0.0.1:11434").trim();
  const chosenModel = (model || (store.settings.provider === "ollama" ? store.settings.model : "") || "qwen2.5:1.5b").trim();
  store.setSettings({
    ollamaUrl: targetUrl,
    provider: "ollama",
    model: chosenModel,
    localEmbeddings: false, // nie obciążaj RAM-u podwójnym modelem embeddingów
  });
  return `Włączono Lekki Profil Lokalny (${chosenModel} @ ${targetUrl}) — oszczędność RAM i szybki czas reakcji.`;
}
