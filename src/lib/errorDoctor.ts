// === Uniwersalny Doktor Błędów JARVIS (Error Doctor & Instant Auto-Remediation) ===
// Zasada nadrzędna: ŻADEN błąd w całym ekosystemie JARVIS nie zostaje sam.
// Każdy wyjątek (AI, sieć, Ollama, Forge, Site OS, poczta, głos, kamera, pamięć, kod, UI)
// otrzymuje natychmiast:
//   1) zrozumiałą diagnozę przyczyny (bez wycieku sekretów),
//   2) konkretne rozwiązanie krok po kroku,
//   3) podpowiedź naprawczą dla samego agenta AI (by sam obszedł problem w kolejnym kroku),
//   4) wykonalne akcje 1-kliknięciem (Auto-Naprawa, przełączenie trybu, start lokalnej usługi, skrócenie kontekstu, odpowiednie Ustawienia).
// S9 / Chrome 79 (ES2019) safe: brak flagi /u, brak \p{...}, brak lookbehind.

import { sanitizeFailReason } from "./aiHelpers";
import { store } from "./store";
import { requestScreen } from "./navIntent";
import { desktop, isDesktop } from "./desktop";
import { toast } from "./toast";

export type ErrorCode =
  | "ai_no_brain"
  | "ai_gemini_auth"
  | "ai_invalid_key"
  | "ai_quota_or_billing"
  | "ai_rate_limit"
  | "ai_context_overflow"
  | "ai_model_not_found"
  | "ai_tools_unsupported"
  | "ai_vision_unsupported"
  | "ai_on_device_blocked"
  | "ollama_unreachable"
  | "ollama_model_missing"
  | "ollama_oom"
  | "cors_or_mixed_content"
  | "network_offline"
  | "network_timeout"
  | "forge_unreachable"
  | "siteos_unreachable"
  | "salesos_unconfigured"
  | "google_oauth_missing"
  | "smtp_auth_failed"
  | "mic_permission_denied"
  | "camera_permission_denied"
  | "tts_voice_failed"
  | "storage_quota_full"
  | "vault_locked"
  | "desktop_bridge_missing"
  | "android_accessibility_off"
  | "code_syntax_or_type"
  | "git_conflict_or_dirty"
  | "react_render_crash"
  | "general_recoverable";

export type RemedyActionId =
  | "auto_heal"
  | "retry"
  | "trim_and_retry"
  | "enable_free_mode"
  | "switch_cloud_auto"
  | "disable_on_device"
  | "switch_system_voice"
  | "start_local_ollama"
  | "start_local_forge"
  | "start_local_siteos"
  | "free_storage_space"
  | "open_ai_settings"
  | "open_voice_settings"
  | "open_mail_settings"
  | "open_integrations_settings"
  | "open_security_settings"
  | "open_guardian";

export interface RemedyAction {
  id: RemedyActionId;
  label: string;
  icon: string;
  primary?: boolean;
}

export interface ErrorDiagnosis {
  code: ErrorCode;
  severity: "critical" | "warning" | "info";
  title: string;
  cause: string;
  solution: string;
  steps: string[];
  /** Zwięzła instrukcja dla pętli narzędziowej LLM — jak obejść problem bez przerywania zadania. */
  agentRecoveryHint: string;
  /** Gotowe komendy terminalowe (jeśli błąd dotyczy środowiska deweloperskiego / serwera). */
  commands?: string[];
  actions: RemedyAction[];
}

export interface DiagnoseContext {
  tool?: string;
  scope?: string;
  provider?: string;
}

function extractRawMessage(err: unknown): string {
  if (!err) return "";
  if (typeof err === "string") return err;
  if (err instanceof Error) return `${err.name ? err.name + ": " : ""}${err.message || ""}`;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

/** Pure: zamień dowolny błąd na kompletną diagnozę i natychmiastowe rozwiązanie. */
export function diagnoseError(rawError: unknown, ctx: DiagnoseContext = {}): ErrorDiagnosis {
  const raw = extractRawMessage(rawError).replace(/^⚠\s*/, "").trim();
  const clean = sanitizeFailReason(raw || "Nieznany błąd wykonania");
  const m = raw.toLowerCase();
  const desktopEnv = isDesktop();

  // 1) Tryb prywatny on-device blokujący sieć
  if (/tryb on-device jest w[łl][aą]czony|ondeviceonly|brak modelu lokalnego/i.test(raw)) {
    return {
      code: "ai_on_device_blocked",
      severity: "warning",
      title: "Tryb On-Device (100% lokalny) blokuje wyjście do sieci",
      cause: clean,
      solution: "Uruchom lokalną Ollamę / WebLLM, aby działać w 100% offline, albo wyłącz blokadę On-Device jednym kliknięciem.",
      steps: [
        "Jeśli chcesz zachować pełny tryb offline — włącz serwer Ollama (http://127.0.0.1:11434) lub WebLLM w ⚙ → AI.",
        "Jeśli potrzebujesz teraz narzędzi internetowych lub chmury — kliknij „Wyłącz blokadę On-Device”.",
      ],
      agentRecoveryHint: "Narzędzie sieciowe jest zablokowane przez tryb onDeviceOnly. Użyj narzędzi lokalnych (notatki, zadania, kalkulatory, pamięć) albo poinformuj użytkownika o przełączniku On-Device.",
      actions: [
        ...(desktopEnv ? [{ id: "start_local_ollama" as const, label: "Uruchom lokalną Ollamę", icon: "🦙", primary: true }] : []),
        { id: "disable_on_device", label: "Wyłącz blokadę On-Device", icon: "🌐", primary: !desktopEnv },
        { id: "open_ai_settings", label: "Ustawienia AI", icon: "⚙" },
      ],
    };
  }

  // 2) Lokalna Ollama nieosiągalna / wyłączona (port 11434)
  if ((/\b11434\b|ollama/i.test(raw)) && /nie mog[eę] po[łl][aą]czy[ćc]|nieosi[aą]galn|failed to connect|connection refused|econnrefused|failed to fetch|timeout|network|could not connect|unable to connect/i.test(raw)) {
    return {
      code: "ollama_unreachable",
      severity: "warning",
      title: "Lokalny serwer Ollama nie odpowiada",
      cause: "Brak połączenia z serwerem modelu lokalnego (port 11434) — proces Ollama nie działa, PC jest uśpiony lub blokuje go CORS.",
      solution: desktopEnv
        ? "Uruchom lokalny serwer Ollama jednym kliknięciem albo przełącz mózg na automatyczną chmurę."
        : "Włącz Ollamę na komputerze (z OLLAMA_ORIGINS=*) / połącz Tailscale albo przełącz mózg na chmurę.",
      steps: [
        "Na komputerze uruchom `ollama serve` (dla dostępu z przeglądarki/telefonu ustaw `OLLAMA_ORIGINS=*`).",
        "Jeśli łączysz się zdalnie z telefonu — sprawdź, czy Tailscale / Wi-Fi LAN jest aktywne.",
        "Możesz też od razu przełączyć JARVIS-a na tryb Auto (chmura) poniżej.",
      ],
      commands: ["OLLAMA_ORIGINS=* ollama serve", "ollama list"],
      agentRecoveryHint: "Serwer Ollama jest niedostępny. Zaproponuj uruchomienie `ollama serve` lub przełączenie na dostawcę chmurowego (`switch_ai` -> `auto`).",
      actions: [
        ...(desktopEnv ? [{ id: "start_local_ollama" as const, label: "Włącz lokalną Ollamę", icon: "🦙", primary: true }] : []),
        { id: "switch_cloud_auto", label: "Przełącz na Chmurę (Auto)", icon: "☁", primary: !desktopEnv },
        { id: "auto_heal", label: "Auto-Naprawa", icon: "🩹" },
      ],
    };
  }

  // 3) Brak modelu w Ollamie (model not found on Ollama)
  if (/ollama/i.test(raw) && /model.*not found|pull|nie znaleziono modelu/i.test(raw)) {
    return {
      code: "ollama_model_missing",
      severity: "warning",
      title: "Wybrany model nie jest jeszcze pobrany w Ollamie",
      cause: clean,
      solution: "Uruchom Auto-Naprawę (wybierze już zainstalowany model lokalny) albo pobierz model w ⚙ → AI.",
      steps: [
        "Kliknij „Auto-Naprawa” — JARVIS sam wykryje zainstalowane modele Ollamy i ustawi właściwy.",
        "Alternatywnie pobierz lekki model komendą `ollama pull qwen2.5:3b` lub z katalogu w ⚙ → AI.",
      ],
      commands: ["ollama list", "ollama pull qwen2.5:3b"],
      agentRecoveryHint: "Brak wskazanego modelu w Ollamie. Użyj modelu `auto` przez `update_jarvis_settings` lub uruchom `system_health_repair`.",
      actions: [
        { id: "auto_heal", label: "Dobierz zainstalowany model", icon: "🩹", primary: true },
        { id: "open_ai_settings", label: "Katalog modeli AI", icon: "⚙" },
      ],
    };
  }

  // 4) Brak pamięci VRAM / RAM w Ollamie
  if (/cuda out of memory|out of memory|unable to allocate|model requires more system memory|ggml_assert/i.test(raw)) {
    return {
      code: "ollama_oom",
      severity: "warning",
      title: "Za mało pamięci RAM/VRAM dla tak dużego modelu",
      cause: clean,
      solution: "Zmniejsz okno kontekstu (`num_ctx`) albo przełącz na lżejszy model 1.7B–3B lub darmową chmurę.",
      steps: [
        "W ⚙ → AI zmniejsz kontekst Ollamy do 2048–4096 lub wybierz mniejszy model (np. `qwen2.5:1.5b` / `qwen3:1.7b`).",
        "Możesz też jednym kliknięciem włączyć Darmowy Tryb Chmurowy (Gemini / Groq).",
      ],
      commands: ["ollama ps", "ollama pull qwen2.5:1.5b"],
      agentRecoveryHint: "Brak pamięci RAM/VRAM dla modelu lokalnego. Zaproponuj mniejszy model 1.5B-3B lub tryb chmurowy.",
      actions: [
        { id: "enable_free_mode", label: "Włącz darmowe modele chmurowe", icon: "🆓", primary: true },
        { id: "open_ai_settings", label: "Zmień model w ⚙ AI", icon: "⚙" },
      ],
    };
  }

  // 5) Przekroczony limit długości kontekstu / 413 / prompt too long
  if (/\b413\b|context.?length|maximum context|prompt is too long|too many tokens|request too large|string too long|exceeds the maximum number of tokens/i.test(raw)) {
    return {
      code: "ai_context_overflow",
      severity: "warning",
      title: "Rozmowa lub wklejony tekst przekroczyły pojemność okna modelu",
      cause: clean,
      solution: "Skróć historię bieżącej rozmowy do ostatnich wiadomości i ponów zapytanie jednym kliknięciem.",
      steps: [
        "Kliknij „Skróć kontekst i ponów” — JARVIS zachowa ostatnie wiadomości i wyśle pytanie ponownie.",
        "Przy gigantycznych plikach podziel materiał na mniejsze części lub wybierz model z dużym oknem (np. Gemini).",
      ],
      agentRecoveryHint: "Przekroczono limit tokenów wejściowych. Przekaż krótszy wycinek danych zamiast całego pliku naraz.",
      actions: [
        { id: "trim_and_retry", label: "Skróć kontekst i ponów", icon: "✂", primary: true },
        { id: "open_ai_settings", label: "Wybierz model z dużym oknem", icon: "⚙" },
      ],
    };
  }

  // 6) Brak jakiegokolwiek skonfigurowanego mózgu AI
  if (/brak skonfigurowanego dostawcy ai|[żz]aden dostawca ai nie ma wpisanego klucza|najpierw skonfiguruj dostawc[eę] ai|nie mam jeszcze m[oó]zgu/i.test(raw)) {
    return {
      code: "ai_no_brain",
      severity: "critical",
      title: "Brak aktywnego mózgu AI (klucza chmury lub lokalnej Ollamy)",
      cause: "Żaden dostawca AI nie ma jeszcze klucza API ani aktywnego adresu lokalnego serwera Ollama.",
      solution: "Uruchom Auto-Naprawę (wykryje lokalną Ollamę na PC) albo wklej darmowy klucz Gemini / Groq w ⚙ → AI.",
      steps: [
        "Najprościej za darmo (30 sekund): wejdź w ⚙ → AI i wklej darmowy klucz z Google AI Studio (Gemini) lub Groq.",
        "Na komputerze z Ollamą kliknij „Auto-Naprawa” — JARVIS sam wykryje `localhost:11434`.",
      ],
      agentRecoveryHint: "Brak skonfigurowanego modelu AI. Skieruj użytkownika do ⚙ → AI lub uruchomienia lokalnej Ollamy.",
      actions: [
        { id: "open_ai_settings", label: "Dodaj darmowy klucz AI", icon: "🔑", primary: true },
        { id: "auto_heal", label: "Wykryj lokalną Ollamę i napraw", icon: "🩹" },
      ],
    };
  }

  // 7) Błąd klucza Gemini / Google AI Studio
  if (/klucz gemini|aistudio|oauth 2 access token|api key not valid|api_key_invalid/i.test(raw)) {
    return {
      code: "ai_gemini_auth",
      severity: "warning",
      title: "Klucz API Gemini jest pusty, niepoprawny lub nieaktywny",
      cause: clean,
      solution: "Wklej świeży klucz z Google AI Studio (`AIza...`) w ⚙ → AI albo przełącz na innego dostawcę.",
      steps: [
        "Otwórz `aistudio.google.com/apikey`, skopiuj klucz zaczynający się od `AIza` (bez spacji) i wklej w ⚙ → AI.",
        "Jeśli masz inne klucze lub Ollamę — kliknij „Auto-Naprawa”, aby JARVIS wybrał działający mózg.",
      ],
      agentRecoveryHint: "Klucz Gemini odrzucony. Przełącz na alternatywnego dostawcę lub poproś o aktualizację klucza w ⚙ → AI.",
      actions: [
        { id: "open_ai_settings", label: "Popraw klucz w ⚙ AI", icon: "🔑", primary: true },
        { id: "auto_heal", label: "Przełącz na działający mózg", icon: "🩹" },
      ],
    };
  }

  // 8) Błąd autoryzacji klucza API (401 / 403)
  if (/\b(401|403)\b|unauthorized|forbidden|invalid.?api|klucz api jest nieprawid[łl]owy|brak klucza api dla/i.test(raw)) {
    return {
      code: "ai_invalid_key",
      severity: "warning",
      title: "Błąd autoryzacji klucza API (401 / 403)",
      cause: clean,
      solution: "Uruchom Auto-Naprawę (przełączy na działającego dostawcę) lub zaktualizuj klucz w ⚙ → AI.",
      steps: [
        "Sprawdź w ⚙ → AI, czy klucz nie wygasł i nie zawiera przypadkowych spacji na początku/końcu.",
        "Kliknij „Auto-Naprawa”, aby automatycznie przełączyć rozmowę na sprawny model.",
      ],
      agentRecoveryHint: "Błąd 401/403 u dostawcy. Użyj innego dostępnego dostawcy albo wskaż aktualizację klucza w ⚙ → AI.",
      actions: [
        { id: "auto_heal", label: "Przełącz na sprawny mózg", icon: "🩹", primary: true },
        { id: "open_ai_settings", label: "Sprawdź klucze w ⚙ AI", icon: "🔑" },
      ],
    };
  }

  // 9) Rate limit / 429 / chwilowe przeciążenie
  if (/\b429\b|rate.?limit|too many requests|resource_exhausted|overloaded|\b529\b/i.test(raw)) {
    return {
      code: "ai_rate_limit",
      severity: "info",
      title: "Chwilowy limit zapytań u dostawcy AI (HTTP 429)",
      cause: clean,
      solution: "Odczekaj kilka sekund i kliknij „Ponów” albo włącz tryb Auto z kilkoma darmowymi kluczami (rotacja bez przestojów).",
      steps: [
        "Darmowe API (Groq / Gemini / OpenRouter) mają limity zapytań na minutę — po ~10 s limit się odnawia.",
        "Dodanie drugiego darmowego klucza w ⚙ → AI pozwala JARVIS-owi przełączać się między nimi bez przerw.",
      ],
      agentRecoveryHint: "Limit zapytań 429. Zwolnij tempo wywołań lub użyj lokalnych narzędzi deterministycznych.",
      actions: [
        { id: "retry", label: "Ponów teraz", icon: "🔄", primary: true },
        { id: "enable_free_mode", label: "Włącz Auto-Rotację darmowych", icon: "🆓" },
        { id: "open_ai_settings", label: "Dodaj zapasowy klucz", icon: "⚙" },
      ],
    };
  }

  // 10) Wyczerpany budżet / brak środków (402 / quota / billing)
  if (/\b402\b|credit|billing|insufficient|payment|nie ma [śs]rodk[oó]w|bud[żz]et ai zosta[łl] wyczerpany/i.test(raw)) {
    return {
      code: "ai_quota_or_billing",
      severity: "warning",
      title: "Wyczerpane środki lub limit budżetu u wybranego dostawcy",
      cause: clean,
      solution: "Przełącz jednym kliknięciem na Darmowe Modele (0 zł) lub lokalną Ollamę.",
      steps: [
        "Kliknij „Przełącz na Darmowe Modele” — JARVIS pominie płatnych dostawców i użyje darmowych/lokalnych.",
        "Jeśli to wewnętrzny bezpiecznik budżetu JARVIS-a — sprawdzisz i zmienisz limit w ⋯ → Koszty.",
      ],
      agentRecoveryHint: "Brak środków na płatnym API. Przełącz na darmowy/lokalny model (`freeMode: true`, `provider: auto`).",
      actions: [
        { id: "enable_free_mode", label: "Przełącz na Darmowe Modele", icon: "🆓", primary: true },
        { id: "auto_heal", label: "Auto-Naprawa mózgu", icon: "🩹" },
        { id: "open_ai_settings", label: "Ustawienia AI", icon: "⚙" },
      ],
    };
  }

  // 11) Model wycofany / 404 / brak endpointu
  if (/\b404\b|model.{0,6}not.{0,6}found|not a valid model|invalid model|no endpoints|does not exist|unsupported model|chwilowo niedost[eę]pny/i.test(raw)) {
    return {
      code: "ai_model_not_found",
      severity: "warning",
      title: "Wybrany model AI został wycofany lub zmienił nazwę (404)",
      cause: clean,
      solution: "Kliknij „Auto-Naprawa” — JARVIS zresetuje przestarzałą nazwę modelu na aktualny model domyślny.",
      steps: [
        "Dostawcy (zwłaszcza OpenRouter i Groq) okresowo zmieniają identyfikatory darmowych modeli.",
        "Ustawienie modelu na `auto` pozwala routerowi AutoCore zawsze wybierać żywy endpoint.",
      ],
      agentRecoveryHint: "Model 404 niedostępny. Zmień `model` na `auto` przez `update_jarvis_settings`.",
      actions: [
        { id: "auto_heal", label: "Ustaw aktualny model (Auto)", icon: "🩹", primary: true },
        { id: "retry", label: "Ponów", icon: "🔄" },
      ],
    };
  }

  // 12) Model nie obsługuje narzędzi (function calling)
  if (/does not support tools|tool.?use.*not supported|function calling is not enabled|tools are not supported/i.test(raw)) {
    return {
      code: "ai_tools_unsupported",
      severity: "info",
      title: "Wybrany model nie obsługuje wywoływania narzędzi (Function Calling)",
      cause: clean,
      solution: "Przełącz model na obsługujący narzędzia (np. `qwen2.5` / `qwen3` / Gemini / Groq Llama 3.3) w ⚙ → AI.",
      steps: [
        "Niektóre starsze lub wyspecjalizowane modele odpowiadają wyłącznie tekstem.",
        "W ⚙ → AI ustaw dostawcę `Auto` lub wybierz model serii Qwen / Gemini / Claude.",
      ],
      agentRecoveryHint: "Model nie wspiera tools — odpowiedz bezpośrednio tekstem bez wywołań funkcyjnych.",
      actions: [
        { id: "auto_heal", label: "Dobierz model z narzędziami", icon: "🩹", primary: true },
        { id: "open_ai_settings", label: "Ustawienia AI", icon: "⚙" },
      ],
    };
  }

  // 13) Model nie obsługuje obrazów / wizji
  if (/vision|image input|multimodal|nie obs[łl]uguje obraz/i.test(raw) && /not supported|unsupported|error|b[łl][aą]d|400/i.test(raw)) {
    return {
      code: "ai_vision_unsupported",
      severity: "warning",
      title: "Aktywny model nie obsługuje analizy obrazów (Wizji)",
      cause: clean,
      solution: "Przełącz dostawcę na `Auto` (automatycznie użyje Gemini / Claude / modelu VL do zdjęć).",
      steps: [
        "Kliknij „Auto-Naprawa”, aby włączyć automatyczny dobór modelu wizyjnego przy załączonym zdjęciu.",
        "Lokalnie w Ollamie do obrazów użyj np. `moondream`, `llava` lub `gemma3:4b`.",
      ],
      agentRecoveryHint: "Brak wsparcia wizji w modelu. Zmień `provider` na `auto` lub model VL.",
      actions: [
        { id: "switch_cloud_auto", label: "Włącz Auto-Router Wizji", icon: "👁", primary: true },
        { id: "open_ai_settings", label: "Modele wizji w ⚙ AI", icon: "⚙" },
      ],
    };
  }

  // 14) Jarvis Forge (:3220) nieosiągalny
  if (/\b3220\b|forge/i.test(raw + " " + (ctx.tool || "") + " " + (ctx.scope || "")) && /nie odpowiada|failed to fetch|econnrefused|connection|token|401|403|offline|uruchom/i.test(raw)) {
    return {
      code: "forge_unreachable",
      severity: "warning",
      title: "Lokalny silnik programistyczny Jarvis Forge (:3220) nie jest uruchomiony",
      cause: clean,
      solution: desktopEnv
        ? "Uruchom lokalny serwer Jarvis Forge jednym kliknięciem poniżej."
        : "Uruchom w terminalu `npm run forge:server` i sprawdź adres/token w ⚙ → Integracje.",
      steps: [
        desktopEnv
          ? "Kliknij „Uruchom Jarvis Forge” — aplikacja desktopowa podniesie serwer na `127.0.0.1:3220` i sparuje token."
          : "W katalogu projektu uruchom `npm run forge:server` (nasłuchuje bezpiecznie na `127.0.0.1:3220`).",
        "Następnie ponów zadanie programistyczne.",
      ],
      commands: ["npm run forge:server", "npm run forge:status"],
      agentRecoveryHint: "Serwer Jarvis Forge (:3220) jest wyłączony. Poinformuj użytkownika o przycisku „Uruchom Jarvis Forge” lub komendzie `npm run forge:server`.",
      actions: [
        ...(desktopEnv ? [{ id: "start_local_forge" as const, label: "Uruchom Jarvis Forge", icon: "⚒", primary: true }] : []),
        { id: "open_integrations_settings", label: "Ustawienia Forge", icon: "⚙", primary: !desktopEnv },
        { id: "retry", label: "Ponów", icon: "🔄" },
      ],
    };
  }

  // 15) Site OS (:3210) nieosiągalny
  if (/\b3210\b|site.?os/i.test(raw + " " + (ctx.tool || "") + " " + (ctx.scope || "")) && /nie odpowiada|failed to fetch|econnrefused|connection|token|401|403|offline|nie uda[łl]o/i.test(raw)) {
    return {
      code: "siteos_unreachable",
      severity: "warning",
      title: "Lokalny serwer Kreatora Stron Site OS (:3210) nie odpowiada",
      cause: clean,
      solution: desktopEnv
        ? "Włącz lokalny Site OS jednym kliknięciem poniżej."
        : "Uruchom `npm run siteos` na komputerze lub użyj wbudowanego generatora stron w aplikacji.",
      steps: [
        desktopEnv
          ? "Kliknij „Uruchom Site OS” — serwer wystartuje automatycznie w tle."
          : "W terminalu uruchom `npm run siteos` i sprawdź token parowania w ⚙ → Integracje.",
        "Pamiętaj: podstawowy Kreator Stron (`WebStudio`) działa również bez zewnętrznego procesu Site OS.",
      ],
      commands: ["npm run siteos"],
      agentRecoveryHint: "Site OS (:3210) nie odpowiada. Możesz wygenerować stronę lokalnie narzędziem `prepare_lead_demo` lub poprosić o start `npm run siteos`.",
      actions: [
        ...(desktopEnv ? [{ id: "start_local_siteos" as const, label: "Uruchom Site OS", icon: "🌐", primary: true }] : []),
        { id: "open_integrations_settings", label: "Parowanie Site OS", icon: "⚙", primary: !desktopEnv },
      ],
    };
  }

  // 16) AI Sales OS nieskonfigurowany
  if (/sales.?os/i.test(raw + " " + (ctx.tool || ""))) {
    return {
      code: "salesos_unconfigured",
      severity: "info",
      title: "Zewnętrzny AI Sales OS wymaga adresu i tokenu lub użyj wbudowanego CRM",
      cause: clean,
      solution: "Skonfiguruj połączenie w ⚙ → Integracje albo korzystaj od razu z wbudowanego Pulpitu Sprzedaży JARVIS-a (`find_leads`).",
      steps: [
        "Wbudowany CRM JARVIS-a (`Pulpit Sprzedaży`) wyszukuje firmy z OpenStreetMap za darmo bez Sales OS.",
        "Jeśli masz instancję AI Sales OS — wpisz jej URL i token w ⚙ → Integracje.",
      ],
      agentRecoveryHint: "AI Sales OS nie jest podłączony. Zamiast `salesos_*` użyj wbudowanych narzędzi `find_leads`, `preview_lead_candidates`, `lead_dossier` i `sales_plan`!",
      actions: [
        { id: "open_integrations_settings", label: "Połącz Sales OS (⚙)", icon: "🔗", primary: true },
      ],
    };
  }

  // 17) Google Gmail / Kalendarz OAuth niepołączone
  if (/google|gmail|gcal|kalendarz google/i.test(raw + " " + (ctx.tool || "")) && /niepo[łl][aą]czon|autoryzacj|zaloguj|token|oauth|client.?id|backend/i.test(raw)) {
    return {
      code: "google_oauth_missing",
      severity: "info",
      title: "Konto Google (Gmail / Kalendarz) wymaga połączenia",
      cause: clean,
      solution: "Połącz konto Google jednym kliknięciem w ⚙ → Integracje (lub skonfiguruj hasło aplikacji SMTP w ⚙ → Poczta).",
      steps: [
        "Otwórz ⚙ → Integracje → sekcja Google i kliknij „Połącz z Google”.",
        "Do samej wysyłki maili możesz też wpisać adres Gmail + 16-znakowe Hasło Aplikacji w ⚙ → Poczta.",
      ],
      agentRecoveryHint: "Konto Google niepołączone. Do lokalnego kalendarza użyj `add_calendar_event`/`list_calendar`, a do przygotowania szkicu wiadomości użyj `openCompose` lub poprowadź do ⚙ → Integracje.",
      actions: [
        { id: "open_integrations_settings", label: "Połącz Google w ⚙", icon: "🔗", primary: true },
        { id: "open_mail_settings", label: "Ustawienia Poczty SMTP", icon: "✉" },
      ],
    };
  }

  // 18) Błąd wysyłki poczty SMTP
  if (/smtp|has[łl]o aplikacji|wysy[łl]ka.*nie wysz[łl]a|skonfiguruj poczt[eę]|eauth|535/i.test(raw)) {
    return {
      code: "smtp_auth_failed",
      severity: "warning",
      title: "Wysyłka e-mail wymaga poprawnej konfiguracji SMTP / Hasła Aplikacji",
      cause: clean,
      solution: "Wpisz 16-znakowe Hasło Aplikacji Google (zamiast zwykłego hasła do konta) w ⚙ → Poczta.",
      steps: [
        "W koncie Google włącz weryfikację dwuetapową → wygeneruj „Hasło aplikacji” (16 znaków).",
        "Wklej je w ⚙ → Poczta i wyślij mail testowy.",
      ],
      agentRecoveryHint: "Błąd autoryzacji SMTP. Zaproponuj sprawdzenie 16-znakowego Hasła Aplikacji w ⚙ → Poczta lub otwarcie gotowego szkicu w programie pocztowym.",
      actions: [
        { id: "open_mail_settings", label: "Konfiguracja Poczty", icon: "✉", primary: true },
      ],
    };
  }

  // 19) Brak dostępu do mikrofonu / rozpoznawania mowy
  if (/mikrofon|not-allowed|permission denied.*audio|audio-capture|mowa wymaga rozpoznawania|rozpoznawani.*mowy|speechrecognition/i.test(raw)) {
    return {
      code: "mic_permission_denied",
      severity: "warning",
      title: "Mikrofon lub silnik rozpoznawania mowy wymaga włączenia",
      cause: clean,
      solution: "Zezwól na dostęp do mikrofonu w przeglądarce/systemie oraz włącz darmowy STT Groq lub lokalny Whisper w ⚙ → Głos.",
      steps: [
        "Sprawdź ikonę kłódki przy pasku adresu (lub Ustawienia Androida → Uprawnienia → Mikrofon).",
        "Jeśli przeglądarka nie ma Web Speech API — wklej darmowy klucz Groq (Whisper) albo włącz „Rozpoznawanie na urządzeniu” w ⚙ → Głos.",
      ],
      agentRecoveryHint: "Brak dostępu do mikrofonu lub STT. Skieruj użytkownika do uprawnień mikrofonu i ⚙ → Głos.",
      actions: [
        { id: "open_voice_settings", label: "Ustawienia Głosu i STT", icon: "🎙", primary: true },
      ],
    };
  }

  // 20) Brak dostępu do kamery
  if (/kamer|aparat|notallowederror|notfounderror.*video|getusermedia/i.test(raw)) {
    return {
      code: "camera_permission_denied",
      severity: "warning",
      title: "Brak dostępu do kamery / aparatu",
      cause: clean,
      solution: "Zezwól aplikacji na dostęp do kamery w ustawieniach systemu/przeglądarki albo dołącz gotowe zdjęcie z pliku (przycisk „Obraz” / Ctrl+V).",
      steps: [
        "Sprawdź, czy inna aplikacja nie blokuje teraz kamery oraz czy przyznano uprawnienie Aparat.",
        "Zawsze możesz też wkleić zrzut ekranu (`Ctrl+V`) lub wybrać zdjęcie z galerii przyciskiem „Obraz”.",
      ],
      agentRecoveryHint: "Kamera niedostępna. Zaproponuj wgranie zdjęcia z pliku lub wklejenie ze schowka.",
      actions: [
        { id: "open_guardian", label: "Diagnostyka Strażnika", icon: "🛡", primary: true },
      ],
    };
  }

  // 21) Błąd syntezy mowy TTS (ElevenLabs / OpenAI TTS / Modal Voice)
  if (/tts|elevenlabs|g[łl]os.*nie odpowiedzia[łl]|synteza mowy/i.test(raw)) {
    return {
      code: "tts_voice_failed",
      severity: "info",
      title: "Zewnętrzny silnik głosu (TTS) nie odpowiedział",
      cause: clean,
      solution: "Przełącz jednym kliknięciem na niezawodny Głos Systemowy PL (działa offline i za 0 zł) albo sprawdź klucz TTS w ⚙ → Głos.",
      steps: [
        "Kliknij „Włącz polski głos systemowy”, aby przywrócić mowę natychmiast.",
        "Jeśli używasz ElevenLabs / OpenAI TTS — sprawdź limit znaków i klucz w ⚙ → Głos.",
      ],
      agentRecoveryHint: "Błąd zewnętrznego TTS. Zaproponuj przełączenie `voiceMode` na `system`.",
      actions: [
        { id: "switch_system_voice", label: "Włącz polski głos systemowy", icon: "🔊", primary: true },
        { id: "open_voice_settings", label: "Ustawienia Głosu", icon: "⚙" },
      ],
    };
  }

  // 22) Pełna pamięć przeglądarki (QuotaExceededError)
  if (/quotaexceeded|pami[eę][ćc].*pe[łl]na|storage.*full|ns_error_dom_quota_reached/i.test(raw)) {
    return {
      code: "storage_quota_full",
      severity: "warning",
      title: "Pamięć podręczna przeglądarki (`localStorage`) jest pełna",
      cause: clean,
      solution: "Kliknij „Oczyść stare bufory (bez utraty danych)” lub pobierz kopię zapasową w ⚙ → Dane.",
      steps: [
        "Duże kolekcje JARVIS trzyma w pojemnym IndexedDB, ale nadmiar starych sesji czatu w `localStorage` może zapełnić limit ~5 MB.",
        "Kliknięcie przycisku poniżej bezpiecznie przytnie wyłącznie najstarsze kopie sesji czatu i przeterminowane wpisy cache.",
      ],
      agentRecoveryHint: "Przekroczono limit localStorage. Zaproponuj wykonanie kopii zapasowej (`backup_data`) i oczyszczenie starych sesji.",
      actions: [
        { id: "free_storage_space", label: "Oczyść stare bufory", icon: "🧹", primary: true },
      ],
    };
  }

  // 23) Sejf kluczy zablokowany hasłem
  if (/odblokuj klucze|sejf.*zablokowan|secretsatrest/i.test(raw)) {
    return {
      code: "vault_locked",
      severity: "info",
      title: "Sejf poświadczeń jest zablokowany hasłem",
      cause: clean,
      solution: "Wprowadź hasło główne sejfu w ⚙ → Bezpieczeństwo, aby odszyfrować klucze API do pamięci sesji.",
      steps: [
        "Twoje klucze są chronione szyfrowaniem AES-GCM w spoczynku.",
        "Otwórz ⚙ → Bezpieczeństwo i odblokuj sejf hasłem.",
      ],
      agentRecoveryHint: "Sejf kluczy jest zablokowany. Poproś użytkownika o odblokowanie hasłem.",
      actions: [
        { id: "open_security_settings", label: "Odblokuj w ⚙ Bezpieczeństwo", icon: "🔐", primary: true },
      ],
    };
  }

  // 24) Narzędzie desktopowe wywołane na telefonie / w zwykłej przeglądarce
  if (/tylko w aplikacji desktopowej|jarvisdesktop|wymaga aplikacji komputerowej|brak mostu desktop/i.test(raw)) {
    return {
      code: "desktop_bridge_missing",
      severity: "info",
      title: "Ta funkcja wymaga natywnej aplikacji JARVIS na komputerze (Linux / Windows)",
      cause: clean,
      solution: "Uruchom aplikację desktopową JARVIS (Electron: AppImage / DEB / EXE) do sterowania systemem i kursorem.",
      steps: [
        "W przeglądarce i na telefonie ze względów bezpieczeństwa piaskownica blokuje bezpośrednie sterowanie pulpitem PC.",
        "Instalator Ubuntu / Windows pobierzesz w oknie „Aktualizuj” (ikona ⬇ na górnym pasku).",
      ],
      agentRecoveryHint: "Brak mostu desktopowego Electron. Zamiast `desktop_*` użyj narzędzi webowych/mobilnych dostępnych na bieżącej platformie.",
      actions: [
        { id: "open_guardian", label: "Sprawdź możliwości platformy", icon: "🖥", primary: true },
      ],
    };
  }

  // 25) Android Usługa Dostępności (Accessibility Service) wyłączona
  if (/us[łl]ug.*dost[eę]pno[śs]ci|accessibility|systemactions/i.test(raw)) {
    return {
      code: "android_accessibility_off",
      severity: "warning",
      title: "Sterowanie ekranem Androida wymaga włączenia Usługi Dostępności JARVIS",
      cause: clean,
      solution: "Otwórz Ustawienia Androida → Dostępność → Zainstalowane usługi → włącz JARVIS.",
      steps: [
        "Android wymaga jednorazowej, ręcznej zgody właściciela na Usługę Dostępności.",
        "Na Androidzie 13+ jeśli przełącznik jest wyszarzony: wejdź w Ustawienia → Aplikacje → JARVIS → menu `⋮` → „Zezwól na ustawienia ograniczone”.",
      ],
      agentRecoveryHint: "Usługa Dostępności Androida wyłączona. Użyj `android_open_settings` lub poinstruuj użytkownika jak ją włączyć.",
      actions: [
        { id: "open_guardian", label: "Instrukcja w Strażniku", icon: "📱", primary: true },
      ],
    };
  }

  // 26) CORS / Mixed Content (HTTPS -> HTTP LAN)
  if (/cors|cross-origin|mixed content|blocked:mixed|insecure resource/i.test(raw)) {
    return {
      code: "cors_or_mixed_content",
      severity: "warning",
      title: "Przeglądarka zablokowała połączenie między domenami (CORS / Mixed Content)",
      cause: clean,
      solution: "Ustaw nagłówki CORS na serwerze docelowym (np. `OLLAMA_ORIGINS=*`) lub użyj aplikacji desktopowej / tunelu HTTPS.",
      steps: [
        "Strona otwarta po `https://` nie może w zwykłej przeglądarce łączyć się z niezabezpieczonym `http://` w sieci LAN (Mixed Content).",
        "Rozwiązanie: użyj aplikacji desktopowej/APK, tunelu Tailscale Funnel / Cloudflare albo skonfiguruj proxy BFF w ⚙ → Synchronizacja.",
      ],
      commands: ["OLLAMA_ORIGINS=* ollama serve"],
      agentRecoveryHint: "Blokada CORS / Mixed Content w przeglądarce. Zaproponuj użycie proxy BFF lub `OLLAMA_ORIGINS=*`.",
      actions: [
        { id: "auto_heal", label: "Auto-Naprawa połączeń", icon: "🩹", primary: true },
        { id: "open_integrations_settings", label: "Ustawienia Proxy / Integracji", icon: "⚙" },
      ],
    };
  }

  // 27) Przekroczenie czasu (Timeout / Stall Watchdog)
  if (/timeout|timed?.?out|aborted|nie odpowiada|milczy — prze[łl][aą]czam/i.test(raw)) {
    return {
      code: "network_timeout",
      severity: "warning",
      title: "Przekroczono czas oczekiwania na odpowiedź usługi",
      cause: clean,
      solution: "Kliknij „Ponów” (krótkie przeciążenie) albo uruchom Auto-Naprawę, by przełączyć na szybszy model.",
      steps: [
        "Przy bardzo długich lub złożonych zadaniach wolniejszy model może przekroczyć limit czasu pierwszego tokenu.",
        "Kliknij „Auto-Naprawa”, aby wybrać najszybszy dostępny dostawca (np. Groq / Gemini Flash).",
      ],
      agentRecoveryHint: "Timeout operacji. Podziel zadanie na mniejsze zapytanie lub użyj szybszego narzędzia lokalnego.",
      actions: [
        { id: "retry", label: "Ponów zapytanie", icon: "🔄", primary: true },
        { id: "auto_heal", label: "Wybierz szybszy mózg", icon: "⚡" },
      ],
    };
  }

  // 28) Ogólny brak połączenia sieciowego / offline
  if (/brak po[łl][aą]czenia|failed to fetch|load failed|networkerror|err_internet_disconnected|offline|enotfound|eai_again/i.test(raw) || (typeof navigator !== "undefined" && navigator.onLine === false)) {
    return {
      code: "network_offline",
      severity: "warning",
      title: "Brak połączenia z Internetem lub serwerem docelowym",
      cause: clean,
      solution: "Sprawdź połączenie Wi-Fi/LTE albo korzystaj dalej z JARVIS-a w trybie offline (zadania, notatki, kalkulatory, lokalna Ollama / WebLLM).",
      steps: [
        "Sprawdź dostęp do sieci i zaporę ogniową / VPN.",
        "Wszystkie lokalne moduły JARVIS-a (Zadania, Finanse, Kompas Życia, Kalkulatory, Szwajcarski Scyzoryk Danych, lokalna Ollama) działają bez Internetu.",
      ],
      agentRecoveryHint: "Brak sieci. Nie wywołuj narzędzi chmurowych — użyj wyłącznie wbudowanych narzędzi lokalnych i danych ze `store`.",
      actions: [
        { id: "retry", label: "Ponów po powrocie sieci", icon: "🔄", primary: true },
        ...(desktopEnv ? [{ id: "start_local_ollama" as const, label: "Przełącz na lokalną Ollamę", icon: "🦙" }] : []),
      ],
    };
  }

  // 29) Błędy składni kodu / TypeScript / Python / JSON (np. wklejony log deweloperski)
  if (/syntaxerror|typeerror|referenceerror|unexpected token|cannot read propert|is not a function|ts\d{4}:|traceback \(most recent call last\)|modulenotfounderror|importerror/i.test(raw)) {
    const isJson = /json|unexpected token/i.test(m);
    return {
      code: "code_syntax_or_type",
      severity: "warning",
      title: isJson ? "Błąd składni JSON / niepoprawny format danych" : "Błąd wykonania kodu (TypeError / SyntaxError / Import)",
      cause: clean,
      solution: isJson
        ? "Sprawdź brakujące cudzysłowy, przecinki na końcu obiektu lub znaki specjalne (możesz użyć narzędzia `data_swiss_knife` do auto-naprawy JSON)."
        : "Sprawdź wartość `undefined`/`null` przed odczytem pola, poprawność importów oraz typy przekazywanych argumentów.",
      steps: [
        isJson
          ? "Usuń wiszące przecinki (`,}` / `,]`) oraz znaczniki markdown ```json wokół surowego obiektu."
          : "Odczytaj pierwszą linię stack trace wskazującą Twój plik i dodaj bezpieczne sprawdzenie (`?.` / wartość domyślną `??`).",
        "W repozytorium uruchom `npm run lint && npx tsc -b`, aby wyłapać wszystkie niezgodności typów naraz.",
      ],
      commands: ["npm run lint", "npx tsc -b"],
      agentRecoveryHint: "Wykryto błąd składni/typu. Zweryfikuj format argumentów JSON i sprawdź typy wejściowe przed ponownym wywołaniem.",
      actions: [
        { id: "auto_heal", label: "Auto-Naprawa JARVIS", icon: "🩹", primary: true },
        { id: "retry", label: "Ponów", icon: "🔄" },
      ],
    };
  }

  // 30) Błędy Git (konflikt merge, brudne drzewo, blokada index.lock)
  if (/git |merge conflict|uncommitted changes|your local changes.*would be overwritten|index\.lock|non-fast-forward/i.test(raw)) {
    return {
      code: "git_conflict_or_dirty",
      severity: "info",
      title: "Operacja Git zatrzymana dla ochrony niezapisanych zmian",
      cause: clean,
      solution: "Zabezpiecz lokalne zmiany przez `git status` / `git stash push -u` lub rozwiąż konflikt przed ponowieniem.",
      steps: [
        "Sprawdź stan drzewa komendą `git status --short --branch`.",
        "Jeśli masz lokalne zmiany robocze — odłóż je bezpiecznie przez `git stash push -u -m \"wip\"` (nigdy `git reset --hard`!).",
        "Jeśli został osierocony plik `.git/index.lock` i żaden proces `git` nie działa — usuń sam plik `index.lock`.",
      ],
      commands: ["git status --short --branch", "git stash push -u -m \"safe-wip\""],
      agentRecoveryHint: "Drzewo Git ma lokalne zmiany lub konflikt. Użyj `system_git` z `status` / `diff` — nigdy nie niszcz niezatwierdzonych zmian.",
      actions: [
        { id: "open_guardian", label: "Otwórz Strażnika", icon: "🛡", primary: true },
      ],
    };
  }

  // 31) Awaria renderowania modułu UI (ErrorBoundary)
  if (ctx.scope?.startsWith("ui:") || /modu[łl] wymaga ponownego uruchomienia|rendered fewer hooks|rendered more hooks/i.test(raw)) {
    return {
      code: "react_render_crash",
      severity: "critical",
      title: "Moduł interfejsu napotkał błąd renderowania",
      cause: clean,
      solution: "Kliknij „Napraw ustawienia i odśwież moduł” — Twoje dane w bazie są w 100% bezpieczne.",
      steps: [
        "Auto-Naprawa oczyści ewentualnie uszkodzone ustawienia widoku, nie ruszając Twoich zadań, notatek ani leadów.",
        "Następnie kliknij „Ponów”, aby przebudować sam ekran bez utraty sesji.",
      ],
      agentRecoveryHint: "Błąd renderu komponentu UI.",
      actions: [
        { id: "auto_heal", label: "Napraw ustawienia", icon: "🩹", primary: true },
        { id: "free_storage_space", label: "Oczyść cache widoku", icon: "🧹" },
      ],
    };
  }

  // 32) Gwarantowany inteligentny fallback — KAŻDY nieznany błąd również ma natychmiastowe rozwiązanie!
  return {
    code: "general_recoverable",
    severity: "warning",
    title: ctx.tool ? `Problem podczas wykonywania narzędzia „${ctx.tool}”` : "Wystąpiła przeszkoda podczas realizacji zadania",
    cause: clean,
    solution: "Uruchom Auto-Naprawę (sprawdzi mózg AI, połączenia i ustawienia) albo kliknij „Ponów”.",
    steps: [
      "Kliknij „Auto-Naprawa” — JARVIS automatycznie zweryfikuje konfigurację dostawców AI, lokalne serwery i ustawienia.",
      "Jeśli problem dotyczy zewnętrznej usługi — otwórz „Strażnika” (pełny skan zdrowia 0–100 wszystkich podsystemów).",
    ],
    agentRecoveryHint: `Operacja nie powiodła się (${clean}). Nie przerywaj bezradnie: spróbuj alternatywnego narzędzia, uprość parametry wejściowe albo podaj użytkownikowi konkretne obejście.`,
    actions: [
      { id: "auto_heal", label: "Auto-Naprawa", icon: "🩹", primary: true },
      { id: "retry", label: "Ponów", icon: "🔄" },
      { id: "open_guardian", label: "Pełna diagnoza (Strażnik)", icon: "🛡" },
    ],
  };
}

/** Zwróć komunikat błędu od razu wzbogacony o krótkie, konkretne rozwiązanie (do czatu/głosu/toastów). */
export function formatErrorWithSolution(rawError: unknown, ctx: DiagnoseContext = {}): string {
  const d = diagnoseError(rawError, ctx);
  const rawStr = extractRawMessage(rawError).trim();
  // Nie duplikuj, jeśli komunikat już zawiera sekcję rozwiązania
  if (/💡 Rozwi[aą]zanie:/i.test(rawStr)) return rawStr;
  return `${d.title}: ${d.cause}\n💡 Rozwiązanie: ${d.solution}`;
}

/** Zwróć ustrukturyzowany blok naprawczy dla samego modelu AI po błędzie narzędzia w `runTool`. */
export function formatAgentErrorRecovery(toolName: string, rawError: unknown): string {
  const d = diagnoseError(rawError, { tool: toolName });
  return [
    `Błąd narzędzia ${toolName}: ${d.cause}`,
    `💡 Rozwiązanie: ${d.solution}`,
    `🧭 Wskazówka dla JARVIS-a: ${d.agentRecoveryHint}`,
  ].join("\n");
}

export interface RemedyHooks {
  onRetry?: () => void;
  onTrimAndRetry?: () => void;
}

/** Wykonaj akcję naprawczą 1-kliknięciem z karty błędu i zwróć komunikat o rezultacie. */
export async function executeRemedyAction(actionId: RemedyActionId, hooks: RemedyHooks = {}): Promise<string> {
  switch (actionId) {
    case "auto_heal": {
      const { runAndFix } = await import("./selfHeal");
      const res = await runAndFix();
      toast(res.summary);
      return res.summary;
    }
    case "retry": {
      if (hooks.onRetry) {
        hooks.onRetry();
        return "Ponawiam zapytanie…";
      }
      toast("Wpisz lub wyślij zapytanie ponownie.");
      return "Gotowe do ponowienia.";
    }
    case "trim_and_retry": {
      if (hooks.onTrimAndRetry) {
        hooks.onTrimAndRetry();
        toast("✂ Skrócono historię rozmowy i ponawiam zapytanie…");
        return "Skrócono kontekst rozmowy i ponowiono zapytanie.";
      }
      if (hooks.onRetry) {
        hooks.onRetry();
        return "Ponawiam zapytanie…";
      }
      return "Rozpocznij nową rozmowę przyciskiem + na górnym pasku.";
    }
    case "enable_free_mode": {
      store.setSettings({ freeMode: true, onDeviceOnly: false, provider: "auto", model: "auto" });
      const msg = "🆓 Włączono Tryb Darmowy i automatyczny dobór modelu.";
      toast(msg);
      return msg;
    }
    case "switch_cloud_auto": {
      store.setSettings({ onDeviceOnly: false, provider: "auto", model: "auto" });
      const msg = "☁ Przełączono mózg na tryb Auto (automatyczny failover dostawców).";
      toast(msg);
      return msg;
    }
    case "disable_on_device": {
      store.setSettings({ onDeviceOnly: false });
      const msg = "🌐 Wyłączono blokadę On-Device — narzędzia sieciowe i chmura są znów dostępne.";
      toast(msg);
      return msg;
    }
    case "switch_system_voice": {
      store.setSettings({ voiceMode: "system", speak: true });
      const msg = "🔊 Przełączono na niezawodny polski głos systemowy.";
      toast(msg);
      return msg;
    }
    case "start_local_ollama": {
      const url = store.settings.ollamaUrl?.trim() || "http://127.0.0.1:11434";
      const bridge = desktop();
      if (bridge?.ensureLocalOllama) {
        const r = await bridge.ensureLocalOllama(url);
        if (r.ok) {
          store.setSettings({ ollamaUrl: url });
          const msg = "🦙 Lokalna Ollama uruchomiona i gotowa.";
          toast(msg);
          return msg;
        }
        const err = `⚠ Nie udało się uruchomić Ollamy: ${r.error || "sprawdź instalację ollama"}`;
        toast(err);
        return err;
      }
      requestScreen("settings");
      return "Otwarto ustawienia AI (wpisz adres lokalnej Ollamy).";
    }
    case "start_local_forge": {
      try {
        const { connectForge } = await import("./forgeClient");
        const sess = await connectForge();
        const msg = `⚒ Lokalny serwer Jarvis Forge połączony (${sess.url}).`;
        toast(msg);
        return msg;
      } catch (e) {
        if (!isDesktop()) requestScreen("forge");
        const err = `⚠ Forge: ${e instanceof Error ? e.message : "uruchom npm run forge:server"}`;
        toast(err);
        return err;
      }
    }
    case "start_local_siteos": {
      const bridge = desktop();
      const url = store.settings.siteOsUrl?.trim() || "http://127.0.0.1:3210";
      if (bridge?.ensureLocalSiteOs) {
        const r = await bridge.ensureLocalSiteOs(url);
        if (r.ok) {
          store.setSettings({ siteOsUrl: url, ...(r.token ? { siteOsToken: r.token } : {}) });
          const msg = "🌐 Lokalny serwer Site OS uruchomiony.";
          toast(msg);
          return msg;
        }
      }
      requestScreen("settings");
      return "Otwarto ustawienia integracji Site OS.";
    }
    case "free_storage_space": {
      let freed = 0;
      try {
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const k = localStorage.key(i);
          if (k && (k.startsWith("cache:") || k.startsWith("jarvis.tmp."))) {
            localStorage.removeItem(k);
            freed++;
          }
        }
        const rawChats = localStorage.getItem("jarvis.chats.v1");
        if (rawChats && rawChats.length > 250_000) {
          const parsed = JSON.parse(rawChats);
          if (Array.isArray(parsed) && parsed.length > 15) {
            localStorage.setItem("jarvis.chats.v1", JSON.stringify(parsed.slice(0, 15)));
            freed++;
          }
        }
      } catch {
        /* ignore */
      }
      const msg = freed > 0
        ? `🧹 Oczyszczono ${freed} bufor(ów) pamięci podręcznej — miejsce zwolnione.`
        : "🧹 Pamięć podręczna jest już czysta.";
      toast(msg);
      return msg;
    }
    case "open_ai_settings":
    case "open_voice_settings":
    case "open_mail_settings":
    case "open_integrations_settings":
    case "open_security_settings": {
      requestScreen("settings");
      return "Otwarto Ustawienia.";
    }
    case "open_guardian": {
      requestScreen("guardian");
      return "Otwarto Strażnika Systemu.";
    }
  }
}
