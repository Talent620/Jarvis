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
import { stripImages, type ChatSession } from "./chats";

export type ErrorCode =
  | "ai_no_brain"
  | "ai_gemini_auth"
  | "ai_invalid_key"
  | "ai_quota_or_billing"
  | "ai_rate_limit"
  | "ai_server_error"
  | "ai_context_overflow"
  | "ai_model_not_found"
  | "ai_tools_unsupported"
  | "ai_vision_unsupported"
  | "ai_on_device_blocked"
  | "ollama_unreachable"
  | "ollama_model_missing"
  | "ollama_oom"
  | "colab_unreachable"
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
  | "wayland_portal_or_wm"
  | "android_adb_channel_error"
  | "android_accessibility_off"
  | "code_syntax_or_type"
  | "git_conflict_or_dirty"
  | "react_render_crash"
  | "stale_chunk_or_update"
  | "live_voice_unreachable"
  | "general_recoverable";

export type RemedyActionId =
  | "auto_heal"
  | "run_auto_setup"
  | "reconnect_colab_clipboard"
  | "enable_local_stt"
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
  const combinedCtx = `${raw} ${ctx.tool || ""} ${ctx.scope || ""} ${ctx.provider || ""}`;
  const isOllamaCtx = ctx.provider === "ollama" || /\b11434\b|ollama/i.test(combinedCtx);
  const isAiToolOrPlainCtx = !ctx.tool || /^(?:expert_council|deep_solve|live_vision|suggest_ai|switch_ai)$/.test(ctx.tool);

  // 0) Awaria renderowania modułu UI (ErrorBoundary) — MUSI wyprzedzać TypeError oraz navigator.onLine===false!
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

  // 0b) Nieaktualny chunk JS/CSS po aktualizacji (ChunkLoadError / vite preload / dynamic import)
  if (/chunkloaderror|loading chunk\s+\S+\s+failed|failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module|unable to preload css/i.test(raw)) {
    return {
      code: "stale_chunk_or_update",
      severity: "warning",
      title: "Wykryto nieaktualny moduł aplikacji po wydaniu nowej wersji",
      cause: clean,
      solution: "Odśwież aplikację — pamięć podręczna zostanie bezpiecznie oczyszczona bez utraty Twoich danych.",
      steps: [
        "Przeglądarka lub WebView odwołała się do starego pliku sprzed aktualizacji.",
        "Kliknij „Auto-Naprawa” lub odśwież stronę — zapisane rozmowy, notatki i zadania zostają bezpieczne.",
      ],
      agentRecoveryHint: "Błąd nieaktualnego chunku JS/CSS. Odśwież interfejs i oczyść cache.",
      actions: [
        { id: "auto_heal", label: "Auto-Naprawa", icon: "🩹", primary: true },
        { id: "retry", label: "Ponów", icon: "🔄" },
      ],
    };
  }

  // 1) Tryb prywatny on-device / LOCALITY_BLOCKED blokujący sieć
  if (/tryb on-device jest w[łl][aą]czony|ondeviceonly|brak modelu lokalnego|locality_blocked/i.test(raw)) {
    return {
      code: "ai_on_device_blocked",
      severity: "warning",
      title: "Tryb „Tylko mój komputer” (LOCALITY_BLOCKED) blokuje wyjście do chmury",
      cause: clean,
      solution: "Uruchom lokalną Ollamę (127.0.0.1:11434), aby działać w 100% lokalnie, albo przełącz tryb na „Za darmo (0 zł)”.",
      steps: [
        "Jeśli chcesz zachować pełny tryb offline — włącz serwer Ollama (http://127.0.0.1:11434) lub WebLLM w ⚙ → AI.",
        "Jeśli potrzebujesz teraz narzędzi internetowych lub chmury — kliknij „Wyłącz blokadę On-Device” albo przełącz tryb na „Za darmo (0 zł)”.",
      ],
      agentRecoveryHint: "Narzędzie sieciowe lub model chmurowy jest zablokowany przez LOCALITY_BLOCKED / tryb onDeviceOnly. Użyj narzędzi lokalnych (notatki, zadania, kalkulatory, pamięć) albo poinformuj użytkownika o przełączniku „Tylko mój komputer” / „Za darmo (0 zł)”.",
      actions: [
        ...(desktopEnv ? [{ id: "start_local_ollama" as const, label: "Uruchom lokalną Ollamę", icon: "🦙", primary: true }] : []),
        { id: "disable_on_device", label: "Wyłącz blokadę On-Device", icon: "🌐", primary: !desktopEnv },
        { id: "open_ai_settings", label: "Ustawienia AI", icon: "⚙" },
      ],
    };
  }

  // 2) Lokalna Ollama nieosiągalna / wyłączona (port 11434)
  if (isOllamaCtx && /nie mog[eę] po[łl][aą]czy[ćc]|nieosi[aą]galn|failed to connect|connection refused|econnrefused|failed to fetch|fetch failed|timeout|network|could not connect|unable to connect/i.test(raw)) {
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
        ...(store.settings.onDeviceOnly
          ? [{ id: "disable_on_device" as const, label: "Wyłącz On-Device (zezwól na chmurę)", icon: "🌐" }]
          : [{ id: "switch_cloud_auto" as const, label: "Przełącz na Chmurę (Auto)", icon: "☁", primary: !desktopEnv }]),
        { id: "auto_heal", label: "Auto-Naprawa", icon: "🩹" },
      ],
    };
  }

  // 3) Brak modelu w Ollamie (model not found on Ollama, w tym natywne `model 'xyz' not found (404)`)
  if (
    (isOllamaCtx && /model.*not found|pull|nie znaleziono modelu|\b404\b/i.test(raw)) ||
    /model ['"][^'"]+['"] not found|try pulling it first/i.test(raw)
  ) {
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
        { id: "enable_free_mode", label: "Włącz darmowe modele", icon: "🆓", primary: true },
        { id: "open_ai_settings", label: "Zmień model w ⚙ AI", icon: "⚙" },
      ],
    };
  }

  // 5) Usługi lokalne i dziedzinowe (Forge / Site OS / Sales OS / Google / SMTP / TTS / Storage / Vault)
  // — sprawdzane PRZED ogólnymi kodami HTTP 401/403/404, aby błąd `X-Forge-Token (401)` czy `ElevenLabs TTS (401)`
  //   nie był mylony z kluczem głównego mózgu AI!
  if (/\b3220\b|forge|^autopilot_/i.test(combinedCtx) && /nie odpowiada|failed to fetch|fetch failed|econnrefused|connection|token|401|403|offline|uruchom/i.test(raw)) {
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

  if (/\b3210\b|site.?os/i.test(combinedCtx) && /nie odpowiada|failed to fetch|fetch failed|econnrefused|connection|token|401|403|offline|nie uda[łl]o|brak autoryzacji/i.test(raw)) {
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

  if ((/\b3230\b|live.?voice|dual.?cortex/i.test(combinedCtx) && !isOllamaCtx) && /nie odpowiada|failed to fetch|fetch failed|econnrefused|connection|offline|nie uda[łl]o|timed?\s*out/i.test(raw)) {
    return {
      code: "live_voice_unreachable",
      severity: "warning",
      title: "Lokalny serwer JARVIS Live Voice / Dual-Cortex (:3230) nie odpowiada",
      cause: clean,
      solution: desktopEnv
        ? "Uruchom serwer JARVIS Live Voice (`./scripts/jarvis-dual-cortex.sh start`) albo sprawdź port :3230."
        : "Uruchom `./scripts/jarvis-dual-cortex.sh start` na komputerze i sprawdź adres/token w ⚙ → Głos.",
      steps: [
        "W katalogu projektu uruchom `./scripts/jarvis-dual-cortex.sh start` (lub usługę `systemd --user jarvis-dual-cortex.service`).",
        "Jeśli łączysz się z telefonu po Wi-Fi / Tailscale — odśwież kod QR lub adres/token w panelu Live.",
      ],
      commands: ["./scripts/jarvis-dual-cortex.sh start", "./scripts/jarvis-dual-cortex.sh --check"],
      agentRecoveryHint: "Serwer JARVIS Live Voice (:3230) nie odpowiada. Zaproponuj `./scripts/jarvis-dual-cortex.sh start` lub wbudowany tryb rozmowy.",
      actions: [
        { id: "auto_heal", label: "Auto-Naprawa", icon: "🩹", primary: true },
        { id: "retry", label: "Ponów", icon: "🔄" },
      ],
    };
  }

  if (/sales.?os/i.test(combinedCtx)) {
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

  if (/google|gmail|gcal|kalendarz google/i.test(combinedCtx) && !/aistudio|gemini/i.test(raw) && /niepo[łl][aą]czon|autoryzacj|zaloguj|token|oauth|client.?id|backend|invalid_grant/i.test(raw)) {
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

  if (/smtp|has[łl]o aplikacji|wysy[łl]ka.*nie wysz[łl]a|skonfiguruj poczt[eę]|eauth|\b535\b/i.test(raw)) {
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

  if (/tts|elevenlabs|fish tts|openai tts|modal voice|g[łl]os.*nie odpowiedzia[łl]|synteza mowy/i.test(combinedCtx)) {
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

  // 6) Przekroczony limit długości kontekstu / 413 / prompt too long / exceeds context size
  if (/\b413\b|context.?(?:length|size|window)|maximum context|prompt (?:is )?too long|too many tokens|request too large|string too long|exceeds the (?:maximum number of tokens|available context)|przekroczono kontekst modelu/i.test(raw)) {
    return {
      code: "ai_context_overflow",
      severity: "warning",
      title: "Rozmowa lub wklejony tekst przekroczyły pojemność okna modelu",
      cause: clean,
      solution: "Skróć historię bieżącej rozmowy do ostatnich wiadomości i ponów zapytanie jednym kliknięciem.",
      steps: [
        "Kliknij „Skróć kontekst i ponów” — JARVIS wyśle pytanie tylko z najświeższym kontekstem (bez kasowania historii czatu).",
        "Przy gigantycznych plikach podziel materiał na mniejsze części lub wybierz model z dużym oknem (np. Gemini).",
      ],
      agentRecoveryHint: "Przekroczono limit tokenów wejściowych. Przekaż krótszy wycinek danych zamiast całego pliku naraz.",
      actions: [
        { id: "trim_and_retry", label: "Skróć kontekst i ponów", icon: "✂", primary: true },
        { id: "open_ai_settings", label: "Wybierz model z dużym oknem", icon: "⚙" },
      ],
    };
  }

  // 6b) Wygasły lub nieosiągalny tunel Google Colab GPU (trycloudflare / ngrok / colab)
  if (
    /trycloudflare|jarvis-colab|google colab|tunel.*colab|colab.*(?:wygas|nie odpowiada|offline|502|503|530|timeout)/i.test(combinedCtx) &&
    /502|503|530|404|timeout|wygas|nie odpowiada|offline|failed to fetch|fetch failed|connection|przekroczono czas|milczy/i.test(raw)
  ) {
    return {
      code: "colab_unreachable",
      severity: "warning",
      title: "Sesja Google Colab GPU wygasła lub tunel śpi",
      cause: clean,
      solution: "Kliknij „Przełącz na zapasowy mózg” albo otwórz Google Colab, kliknij ▶ i połącz ponownie 1 kliknięciem.",
      steps: [
        "Google Colab zamyka bezczynne karty lub zmienia adres tunelu `trycloudflare.com` przy nowym starcie.",
        "Jeśli skopiowałeś nowy link z Colaba — kliknij „Połącz Colab ze schowka (1 klik)”.",
        "W każdej chwili możesz jednym kliknięciem przełączyć się na tryb Auto (chmura / lokalna Ollama).",
      ],
      agentRecoveryHint: "Tunel Google Colab wygasł. Przełącz na zapasowy mózg (`provider: auto`) lub poinformuj użytkownika o ponownym uruchomieniu komórki ▶ w Colabie.",
      actions: [
        { id: "reconnect_colab_clipboard", label: "Połącz Colab ze schowka (1 klik)", icon: "🚀", primary: true },
        { id: "switch_cloud_auto", label: "Przełącz na zapasowy mózg", icon: "☁" },
        { id: "run_auto_setup", label: "Autokonfiguracja", icon: "✨" },
      ],
    };
  }

  // 7) Brak jakiegokolwiek skonfigurowanego mózgu AI
  if (/brak skonfigurowanego (?:dostawcy|m[oó]zgu) ai|[żz]aden dostawca ai nie ma wpisanego klucza|najpierw skonfiguruj dostawc[eę] ai|nie mam jeszcze m[oó]zgu|tryb darmowy.*nie skonfigurowano/i.test(raw)) {
    return {
      code: "ai_no_brain",
      severity: "critical",
      title: "Brak aktywnego mózgu AI (klucza chmury, Colaba lub lokalnej Ollamy)",
      cause: "Żaden dostawca AI nie ma jeszcze klucza API ani aktywnego adresu serwera Ollama / Colab.",
      solution: "Kliknij „Autokonfiguracja” (wykryje Ollamę, Colab i naprawi ustawienia) albo wklej darmowy klucz Gemini / Groq.",
      steps: [
        "Najprościej za darmo (30 sekund): wejdź w ⚙ → Mózg i wklej darmowy klucz z Google AI Studio (Gemini) lub Groq.",
        "Na komputerze z Ollamą kliknij „Autokonfiguracja” — JARVIS sam wykryje `localhost:11434`.",
      ],
      agentRecoveryHint: "Brak skonfigurowanego modelu AI. Skieruj użytkownika do ⚙ → AI lub uruchomienia lokalnej Ollamy.",
      actions: [
        { id: "run_auto_setup", label: "Autokonfiguracja (1 klik)", icon: "✨", primary: true },
        { id: "open_ai_settings", label: "Dodaj klucz / Colab", icon: "🔑" },
        { id: "auto_heal", label: "Wykryj lokalną Ollamę", icon: "🩹" },
      ],
    };
  }

  // 8) Błąd klucza Gemini / Google AI Studio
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

  // 9) Model nie obsługuje narzędzi (function calling)
  if (/does not support (?:tools|tool[ _-]?calling|function[ _-]?calling)|tool.?use.*not supported|tool.?calling.*not supported|function calling is not (?:enabled|supported)|tools are not supported|tool_choice.*not supported/i.test(raw)) {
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

  // 10) Model nie obsługuje obrazów / wizji (w tym natywne błędy Ollamy „this model is missing data required for image input")
  if (
    (/vision|image input|images are not supported|multimodal|nie obs[łl]uguje obraz|missing data required for image/i.test(raw)) &&
    (/not supported|does not support|nie obs[łl]uguje|unsupported|missing|error|b[łl][aą]d|400|404|422/i.test(raw))
  ) {
    return {
      code: "ai_vision_unsupported",
      severity: "warning",
      title: "Aktywny model nie obsługuje analizy obrazów (Wizji)",
      cause: clean,
      solution: store.settings.onDeviceOnly
        ? "Wybierz lokalny model wizyjny VL w Ollamie (np. `moondream` / `gemma3:4b`) albo wyłącz blokadę On-Device."
        : "Przełącz dostawcę na `Auto` (automatycznie użyje darmowego modelu wizyjnego do zdjęć).",
      steps: [
        "Lokalnie w Ollamie do obrazów użyj np. `moondream`, `llava` lub `gemma3:4b`.",
        "W chmurze włącz Tryb Darmowy + Auto (np. Gemini Flash ma natywną wizję za 0 zł).",
      ],
      agentRecoveryHint: "Brak wsparcia wizji w modelu. Zmień model na wariant VL lub `provider: auto` (z zachowaniem polityki prywatności).",
      actions: [
        ...(store.settings.onDeviceOnly
          ? [{ id: "open_ai_settings" as const, label: "Wybierz lokalny model VL (⚙)", icon: "👁", primary: true }]
          : [{ id: "enable_free_mode" as const, label: "Włącz Darmowy Auto-Router Wizji", icon: "👁", primary: true }]),
        { id: "open_ai_settings", label: "Modele wizji w ⚙ AI", icon: "⚙" },
      ],
    };
  }

  // 11) Błąd autoryzacji klucza API (401 / 403)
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

  // 12) Rate limit / 429 / chwilowe przeciążenie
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

  // 13) Wyczerpany budżet / brak środków (402 / quota / billing)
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

  // 14) Model wycofany / 404 (wyłącznie gdy błąd dotyczy modelu AI, a nie np. strony WWW w web_research!)
  if (
    /model.{0,6}not.{0,6}found|not a valid model|invalid model|no endpoints|does not exist|unsupported model|wybrany model ai jest chwilowo niedost[eę]pny/i.test(raw) ||
    (/\b404\b/i.test(raw) && isAiToolOrPlainCtx && !/http:\/\/|https:\/\/|nie znaleziono strony|url/i.test(raw))
  ) {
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

  // 15) Błędy serwerowe dostawcy AI (HTTP 500 / 502 / 503 / 504 — awaria upstreamu)
  if (/\b(500|502|503|504)\b|bad gateway|service unavailable|gateway timeout|internal server error|b[łl][aą]d sieci upstream/i.test(raw)) {
    return {
      code: "ai_server_error",
      severity: "warning",
      title: "Chwilowa awaria po stronie serwera dostawcy AI (HTTP 5xx)",
      cause: clean,
      solution: "Kliknij „Ponów” albo „Auto-Naprawa”, aby przełączyć na zdrowego dostawcę zapasowego.",
      steps: [
        "Kod 500/502/503/504 oznacza przeciążenie lub restart infrastruktury zewnętrznego dostawcy (nie błąd Twoich danych).",
        "W trybie `Auto` JARVIS automatycznie przełącza kolejne zapytania na zdrowy model.",
      ],
      agentRecoveryHint: "Serwer zewnętrzny zwrócił błąd 5xx. Ponów za chwilę lub użyj lokalnego narzędzia zastępczego.",
      actions: [
        { id: "retry", label: "Ponów zapytanie", icon: "🔄", primary: true },
        { id: "auto_heal", label: "Przełącz na zdrowy mózg", icon: "🩹" },
      ],
    };
  }

  // 16) Brak dostępu do mikrofonu vs kamery (precyzyjne rozróżnienie NotAllowedError po kontekście audio vs video)
  const isMediaPermErr = /not-allowed|notallowederror|permission denied|getusermedia/i.test(raw);
  const isCameraCtx = /kamer|aparat|\bvideo\b|live_vision|vision/i.test(combinedCtx) && !/mikrofon|\baudio\b|stt|whisper/i.test(combinedCtx);
  const isMicCtx = /mikrofon|\baudio\b|audio-capture|mowa wymaga rozpoznawania|rozpoznawani.*mowy|speechrecognition|whisper|stt|voice/i.test(combinedCtx);

  if (isMicCtx || (isMediaPermErr && !isCameraCtx)) {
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
        { id: "enable_local_stt", label: "Włącz darmowy Whisper w urządzeniu (0 zł)", icon: "🎙", primary: true },
        { id: "open_voice_settings", label: "Ustawienia Głosu i STT", icon: "⚙" },
      ],
    };
  }

  if (isCameraCtx || /notfounderror.*video/i.test(raw)) {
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

  // 17) Pełna pamięć przeglądarki (QuotaExceededError)
  if (/quotaexceeded|pami[eę][ćc].*pe[łl]na|storage.*full|ns_error_dom_quota_reached/i.test(raw)) {
    return {
      code: "storage_quota_full",
      severity: "warning",
      title: "Pamięć podręczna przeglądarki (`localStorage`) jest pełna",
      cause: clean,
      solution: "Kliknij „Oczyść stare bufory (bez utraty rozmów)” lub pobierz kopię zapasową w ⚙ → Dane.",
      steps: [
        "Duże kolekcje JARVIS trzyma w pojemnym IndexedDB, ale stare załączniki zdjęć (base64) w `localStorage` mogą zapełnić limit ~5 MB.",
        "Kliknięcie przycisku poniżej usunie wyłącznie tymczasowe bufory cache i odchudzi stare załączniki obrazów, zachowując 100% historii tekstowej rozmów.",
      ],
      agentRecoveryHint: "Przekroczono limit localStorage. Zaproponuj wykonanie kopii zapasowej (`backup_data`) i oczyszczenie buforów cache.",
      actions: [
        { id: "free_storage_space", label: "Oczyść bufory (zachowaj czaty)", icon: "🧹", primary: true },
      ],
    };
  }

  // 18) Sejf kluczy zablokowany hasłem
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

  // 19) Narzędzie desktopowe wywołane na telefonie / w zwykłej przeglądarce
  if (/tylko w aplikacji desktopowej|jarvisdesktop|wymaga aplikacji (?:komputerowej|desktop)|brak mostu desktop/i.test(raw)) {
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

  // 19b) Błąd kanału Android ADB — wyraźna separacja od lokalnego pulpitu Ubuntu
  if (/ensure adb is enabled|brak pod[łl][aą]czonego urz[aą]dzenia adb|adb(?:\s+bridge|\s+device)|failed to connect to the device.*adb/i.test(raw)) {
    return {
      code: "android_adb_channel_error",
      severity: "warning",
      title: "Błąd dotyczy wyłącznie mostka Android ADB (nie lokalnego pulpitu Ubuntu)",
      cause: clean,
      solution: "Do sterowania lokalnym pulpitem Ubuntu użyj narzędzi desktop_* / OMNI-PILOT (XDG Desktop Portal). ADB dotyczy wyłącznie podłączonego telefonu Android.",
      steps: [
        "Jeśli chciałeś wykonać akcję na komputerze Ubuntu: użyj `desktop_screen_inspect`, `desktop_launch_app` lub `desktop_omni_task`.",
        "Jeśli faktycznie łączysz telefon Android: włącz debugowanie USB w opcjach programistycznych telefonu lub sparuj aplikację APK po Wi-Fi.",
      ],
      agentRecoveryHint: "To jest błąd kanału android-adb telefonu. NIGDY nie diagnozuj lokalnego pulpitu Ubuntu kablami USB ani ADB — użyj bezpośrednio desktop_*.",
      actions: [
        { id: "open_guardian", label: "Sprawdź kanały w Strażniku", icon: "🛡", primary: true },
      ],
    };
  }

  // 19c) Wayland XDG Desktop Portal / PipeWire / GNOME Bridge (bez zmuszania do X11)
  if (/err:wayland-portal-permission|err:wayland-window-move-unavailable|err:wayland-workspace-unavailable|err:wayland-window-list|err:wayland-ydotool-missing|err:linux-session|xdg-desktop-portal|remotedesktop|screencast/i.test(raw)) {
    const isPortalPerm = /portal|screencast|remotedesktop|err:wayland-portal-permission/i.test(raw);
    return {
      code: "wayland_portal_or_wm",
      severity: "warning",
      title: isPortalPerm
        ? "Wayland: wymagana zgoda XDG Desktop Portal (ScreenCast / PipeWire)"
        : "Wayland: funkcja wymaga rozszerzenia GNOME Bridge lub usługi wejścia",
      cause: clean,
      solution: isPortalPerm
        ? "Zatwierdź systemowe okno udostępniania ekranu/pulpitu i sprawdź usługi `xdg-desktop-portal` oraz `pipewire`."
        : "Dla przenoszenia okien/obszarów roboczych na Waylandzie zainstaluj `bash scripts/jarvis-gnome-bridge/install.sh` (bezpieczny D-Bus bez Eval), a dla wejścia `ydotool`/`wtype`.",
      steps: [
        "Wayland ma oficjalne interfejsy: XDG Desktop Portal (ScreenCast / RemoteDesktop) + PipeWire + AT-SPI2.",
        "Opcjonalne rozszerzenie JARVIS GNOME Bridge: `bash scripts/jarvis-gnome-bridge/install.sh`.",
      ],
      commands: [
        "systemctl --user status xdg-desktop-portal pipewire wireplumber",
        "bash scripts/jarvis-gnome-bridge/install.sh",
      ],
      agentRecoveryHint: "Nie twierdź, że X11 jest jedynym wyjściem na Waylandzie. Zgłoś status PERMISSION_REQUIRED/UNAVAILABLE i podaj komendę XDG Portal lub GNOME Bridge.",
      actions: [
        { id: "open_guardian", label: "Diagnoza Wayland w Strażniku", icon: "🩺", primary: true },
      ],
    };
  }

  // 20) Android Usługa Dostępności (Accessibility Service) wyłączona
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

  // 21) CORS / Mixed Content (HTTPS -> HTTP LAN)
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

  // 22) Błędy składni kodu / TypeScript / Python / JSON (PRZED ogólnym sprawdzeniem navigator.onLine===false!)
  const isFetchNetworkTypeError = /failed to fetch|fetch failed|load failed|networkerror|err_internet_disconnected|econnrefused|enotfound|eai_again/i.test(raw);
  if (!isFetchNetworkTypeError && /syntaxerror|typeerror|referenceerror|unexpected token|cannot read propert|is not a function|ts\d{4}:|traceback \(most recent call last\)|modulenotfounderror|importerror/i.test(raw)) {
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

  // 23) Błędy Git (konflikt merge, brudne drzewo, blokada index.lock)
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

  // 24) Przekroczenie czasu (Timeout / HTTP 408 / Stall Watchdog / Google Colab GPU)
  if (/timeout|timed?.?out|\b408\b|aborted|nie odpowiada|odpowiada[łl] zbyt d[łl]ugo|milczy — prze[łl][aą]czam|przekroczono czas oczekiwania/i.test(raw)) {
    const isColabActive =
      ctx.provider === "modal" ||
      (store.settings.provider === "modal" && /trycloudflare\.com|ngrok|127\.0\.0\.1:8765/i.test(store.settings.modalUrl || ""));
    if (isColabActive) {
      return {
        code: "network_timeout",
        severity: "warning",
        title: "Google Colab GPU nie odpowiedział na czas",
        cause: "Sesja w Google Colab jeszcze generuje odpowiedź, jest zajęta albo karta Colab w przeglądarce została zamknięta.",
        solution: "Kliknij „Napraw i ponów” — JARVIS sprawdzi Colab GPU i w razie wygaśnięcia sesji sam przełączy się na szybki model.",
        steps: [
          "Sprawdź na karcie Google Colab w przeglądarce, czy komórka nadal pracuje (kręci się ⏹).",
          "Kliknij „Napraw i ponów” — JARVIS zweryfikuje Colab albo automatycznie przełączy się na inny działający model i powtórzy pytanie.",
        ],
        agentRecoveryHint: "Timeout Google Colab GPU. Skróć prompt lub przełącz się na zapasowy szybki model.",
        actions: [
          { id: "auto_heal", label: "Napraw i ponów", icon: "⚡", primary: true },
          { id: "retry", label: "Ponów z Colab", icon: "🔄" },
          { id: "open_voice_settings", label: "Ustawienia Colab", icon: "🚀" },
        ],
      };
    }
    return {
      code: "network_timeout",
      severity: "warning",
      title: "Model AI odpowiadał zbyt długo",
      cause: "Wybrany model przekroczył limit czasu oczekiwania na odpowiedź.",
      solution: "Kliknij „Napraw i ponów” — JARVIS sam wybierze najszybszy działający model i od razu powtórzy pytanie.",
      steps: [
        "Przeciążony lub zbyt duży model mógł nie zdążyć wygenerować pierwszego tokenu.",
        "Kliknij „Napraw i ponów”, aby automatycznie przełączyć na najszybszego dostępnego dostawcę (np. Groq / Gemini Flash) i ponowić pytanie.",
      ],
      agentRecoveryHint: "Timeout operacji. Podziel zadanie na mniejsze zapytanie lub użyj szybszego narzędzia lokalnego.",
      actions: [
        { id: "auto_heal", label: "Napraw i ponów", icon: "⚡", primary: true },
        { id: "retry", label: "Ponów", icon: "🔄" },
      ],
    };
  }

  // 25) Ogólny brak połączenia sieciowego / offline
  if (/brak po[łl][aą]czenia|failed to fetch|fetch failed|load failed|networkerror|err_internet_disconnected|offline|enotfound|eai_again/i.test(raw) || (typeof navigator !== "undefined" && navigator.onLine === false)) {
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

  // 26) Gwarantowany inteligentny fallback — KAŻDY nieznany błąd również ma natychmiastowe rozwiązanie!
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
      { id: "auto_heal", label: "Napraw i ponów", icon: "⚡", primary: true },
      { id: "retry", label: "Ponów", icon: "🔄" },
      { id: "open_guardian", label: "Pełna diagnoza (Strażnik)", icon: "🛡" },
    ],
  };
}

/** Zwróć komunikat błędu od razu wzbogacony o krótkie, konkretne rozwiązanie (zawsze odkażony z sekretów!). */
export function formatErrorWithSolution(rawError: unknown, ctx: DiagnoseContext = {}): string {
  const rawStr = extractRawMessage(rawError).trim();
  const splitMatch = rawStr.split(/\r?\n💡 Rozwi[aą]zanie:\s*/i);
  if (splitMatch.length >= 2) {
    const safeHead = sanitizeFailReason(splitMatch[0]);
    const safeTail = sanitizeFailReason(splitMatch.slice(1).join(" "));
    return `${safeHead}\n💡 Rozwiązanie: ${safeTail}`;
  }
  const d = diagnoseError(rawError, ctx);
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
      if (res.ok && hooks.onRetry) {
        hooks.onRetry();
        return `${res.summary} Ponawiam pytanie automatycznie…`;
      }
      return res.summary;
    }
    case "run_auto_setup": {
      const { runAutonomousZeroFrictionSetup } = await import("./autoSetup");
      const res = await runAutonomousZeroFrictionSetup();
      toast(res.summary);
      if (res.ok && hooks.onRetry) {
        hooks.onRetry();
        return `${res.summary} Ponawiam zapytanie…`;
      }
      return res.summary;
    }
    case "reconnect_colab_clipboard": {
      const { connectColabFromClipboard } = await import("./colabConnect");
      const res = await connectColabFromClipboard();
      toast(res.ok ? `🚀 ${res.message}` : `⚠ ${res.message}`);
      if (res.ok && hooks.onRetry) {
        hooks.onRetry();
        return `🚀 ${res.message} Ponawiam zapytanie…`;
      }
      return res.message;
    }
    case "enable_local_stt": {
      store.setSettings({ localStt: true });
      const msg = "🎙 Włączono darmowe rozpoznawanie mowy w urządzeniu (Whisper offline).";
      toast(msg);
      if (hooks.onRetry) hooks.onRetry();
      return msg;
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
        toast("✂ Skrócono okno kontekstu i ponawiam zapytanie…");
        return "Skrócono kontekst rozmowy i ponowiono zapytanie.";
      }
      if (hooks.onRetry) {
        hooks.onRetry();
        return "Ponawiam zapytanie…";
      }
      return "Rozpocznij nową rozmowę przyciskiem + na górnym pasku.";
    }
    case "enable_free_mode": {
      // Szanuj prywatność: NIGDY nie wyłączaj po cichu blokady `onDeviceOnly` bez jawnej akcji `disable_on_device`!
      store.setSettings({ freeMode: true, provider: "auto", model: "auto" });
      const msg = store.settings.onDeviceOnly
        ? "🆓 Włączono Tryb Darmowy (blokada prywatności On-Device pozostaje aktywna)."
        : "🆓 Włączono Tryb Darmowy (0 zł) i automatyczny dobór modelu.";
      toast(msg);
      return msg;
    }
    case "switch_cloud_auto": {
      if (store.settings.onDeviceOnly) {
        const warn = "🔒 Tryb prywatny On-Device jest włączony — kliknij najpierw jawnie „Wyłącz blokadę On-Device”, jeśli chcesz użyć chmury.";
        toast(warn);
        return warn;
      }
      store.setSettings({ provider: "auto", model: "auto" });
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
        // Bezstratnie usuń wyłącznie ciężkie obrazy base64 ze starszych sesji (NIGDY nie kasuj rozmów użytkownika!)
        const rawChats = localStorage.getItem("jarvis.chats.v1");
        if (rawChats && rawChats.length > 100_000) {
          const parsed = JSON.parse(rawChats) as ChatSession[];
          if (Array.isArray(parsed) && parsed.length > 0) {
            const slimmed = JSON.stringify(stripImages(parsed, 1));
            if (slimmed.length < rawChats.length) {
              localStorage.setItem("jarvis.chats.v1", slimmed);
              freed++;
            }
          }
        }
      } catch {
        /* ignore */
      }
      const msg = freed > 0
        ? `🧹 Oczyszczono ${freed} bufor(ów) pamięci podręcznej (zachowano wszystkie rozmowy).`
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
