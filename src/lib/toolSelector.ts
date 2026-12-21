// === Dobór narzędzi wg intencji (mniej definicji na turę = szybciej, taniej, trafniej) ===
// Zamiast wysyłać do modelu wszystkie ~88 narzędzia w KAŻDEJ turze, wybieramy mały zestaw:
// rdzeń (zawsze) + grupy domenowe pasujące do zapytania + WSZYSTKIE narzędzia dynamiczne
// (MCP/pluginy). BEZPIECZNIE: gdy intencja niejasna (brak trafienia) — zwracamy PEŁNY zestaw,
// więc nigdy nie jest gorzej niż dziś. S9-safe (bez regex /u, proste includes).

import type { ToolDef } from "./tools";
import { isDesktop } from "./desktop";

// Narzędzia ZAWSZE dostępne (nawigacja + uniwersalne + Doktor Błędów) — niezależnie od intencji.
const CORE_TOOLS = new Set<string>([
  "open_screen", "project_knowledge", "calculate", "daily_briefing", "chief_of_staff", "web_research",
  "get_jarvis_status", "update_jarvis_settings", "rollback_jarvis_settings", "sync_google_keys", "diagnose_and_fix_error",
]);

// Grupy domenowe: nazwy narzędzi (pełna klasyfikacja wszystkich wbudowanych narzędzi statycznych).
const GROUP_TOOLS: Record<string, string[]> = {
  sales: [
    "find_leads", "list_leads", "save_lead", "lead_dossier", "lead_followup", "sales_autopilot", "sales_plan",
    "preview_lead_candidates", "import_lead_candidates", "prepare_lead_demo", "client_next_action",
    "create_content_draft", "create_campaign_draft", "simulate_send_offers", "rank_clients_by_efficiency",
    "salesos_open", "salesos_push", "salesos_email", "salesos_flush_emails", "salesos_set_status", "salesos_stats", "salesos_sync",
    "business_status", "business_next_step", "negotiation_playbook", "text_intelligence",
  ],
  finance: [
    "finance_add_project", "finance_set_status", "finance_summary",
    "simulate_price_change", "rank_clients_by_efficiency", "prediction_ledger_status",
    "financial_calculator", "data_swiss_knife",
  ],
  mail: ["gmail_search", "gmail_read", "gmail_reply", "gmail_send", "send_offers_all", "send_test_email"],
  calendar: ["gcal_list", "gcal_day", "gcal_add", "add_calendar_event", "list_calendar", "unit_and_time_converter"],
  memory: ["remember_fact", "forget_fact", "world_recall", "reflect"],
  productivity: [
    "add_task", "complete_task", "list_tasks", "add_note", "list_notes", "add_reminder",
    "add_shopping_item", "list_shopping", "add_journal_entry", "add_tally_item", "tally_report", "clear_tally",
    "create_flashcards", "set_timer", "feynman_tutor", "task_status", "task_control",
  ],
  device: [
    "make_call", "send_sms", "call_contact", "text_contact", "smart_home", "run_scene", "create_scene",
    "list_scenes", "navigate_to", "open_service", "open_url", "run_automation", "live_vision",
    "mission_status", "mission_why", "mission_demo", "mission_undo",
  ],
  browser: ["browser_status", "browser_tabs_list", "browser_gemini_status", "browser_tab_switch", "browser_tab_open"],
  desktop: [
    "desktop_launch_app", "desktop_open", "desktop_power", "desktop_volume", "desktop_media",
    "desktop_active_window", "desktop_click", "desktop_type", "desktop_hotkey",
    "desktop_cursor_move", "desktop_mouse_action", "desktop_scroll", "desktop_drag",
    "desktop_windows_list", "desktop_window_focus", "desktop_window_manage", "desktop_window_layout", "desktop_monitors_list", "desktop_screen_inspect", "desktop_screenshot",
    "desktop_files_list", "desktop_files_search", "desktop_files_read", "desktop_files_write", "desktop_files_manage",
    "desktop_apps_list", "desktop_display", "desktop_processes", "desktop_network", "desktop_ocr", "desktop_command",
    "desktop_context_snapshot", "desktop_clipboard_read", "desktop_clipboard_write",
    "desktop_tmux_read", "desktop_tmux_exec", "desktop_events_status",
    "mission_create", "mission_list", "mission_control", "workflow_recorder", "desktop_mcp_catalog",
    "desktop_visual_locate", "desktop_visual_act", "desktop_omni_task",
    "desktop_ui_tree", "desktop_diagnose", "hardware_health", "audio_switch", "desktop_sentinel_start", "desktop_sentinel_stop",
    "desktop_foveated_inspect", "antigravity_k53_status", "antigravity_k53_setup", "antigravity_k53_run",
    "dual_cortex_status", "dual_cortex_handoff", "dual_cortex_execute", "voice_confirm_popup",
    "operator_capabilities", "operator_workbench", "operator_smart_guardian", "operator_one_command_mission",
    "operator_research_report", "operator_self_repair", "operator_clipboard_copilot",
    "operator_full_unlock", "operator_showcase_demo", "operator_omni_invoke", "ubuntu_apk_bridge",
    "desktop_doc_read", "desktop_doc_convert", "desktop_media_convert", "workstation_profile", "security_status",
  ],
  android: [
    "android_ui_tree", "android_tap_id", "android_scroll", "android_back",
    "android_type", "android_tap", "android_global", "android_open_app", "android_open_settings",
    "android_read_sms", "android_volume", "android_flashlight", "android_search", "android_background_mode",
    "dual_cortex_status", "dual_cortex_handoff", "dual_cortex_execute", "voice_confirm_popup",
  ],
  drive: [
    "gdrive_list", "gdrive_read", "gdrive_sync_knowledge",
  ],
  info: ["get_weather", "get_news", "get_markets", "local_research_agent", "operator_research_report"],
  coding: [
    "forge_capture_fix", "forge_mission_control", "autopilot_run", "autopilot_status", "autopilot_decide", "autopilot_rollback",
    "system_workspace_status", "system_files_list", "system_files_read", "system_database_read",
    "system_files_write", "system_git", "system_terminal", "system_docker",
    "system_http_request", "system_browser_open", "system_browser_read_public", "system_generate_tool",
    "dev_codec_inspector", "data_swiss_knife", "diagnose_and_fix_error",
    "antigravity_k53_status", "antigravity_k53_setup", "antigravity_k53_run",
    "dual_cortex_status", "dual_cortex_execute", "colab_stats_and_limits",
  ],
  life: ["save_life_victory", "save_life_promise", "life_compass_checkin", "mental_model_advisor", "decision_matrix"],
  polymath: [
    "decision_matrix", "mental_model_advisor", "financial_calculator", "unit_and_time_converter",
    "data_swiss_knife", "dev_codec_inspector", "text_intelligence", "negotiation_playbook",
    "feynman_tutor", "diagnose_and_fix_error", "system_health_repair", "jarvis_self_repair",
  ],
  system: [
    "set_mode", "set_preference", "set_theme", "set_voice", "switch_ai", "lock_assistant", "suggest_ai", "system_health", "self_check",
    "backup_data", "predictions", "prediction_ledger_status", "deep_solve", "expert_council", "system_health_repair",
    "operator_capabilities", "operator_smart_guardian", "operator_self_repair",
    "operator_full_unlock", "operator_showcase_demo", "operator_omni_invoke",
    "jarvis_self_repair", "jarvis_quick_setup", "colab_stats_and_limits", "ubuntu_apk_bridge",
    "task_status", "task_control", "security_status", "agent_team_run", "agent_team_status", "skills_manager", "browser_operator", "electronic_lab", "iot_hub", "printer_3d",
  ],
  impuls: [
    "impuls_status", "impuls_catalog_manage", "impuls_crm_manage", "impuls_payments_manage",
    "impuls_adbot_control", "impuls_share_link", "impuls_guardian_run", "impuls_bi_report",
  ],
};

// Słowa-wyzwalacze (PL) → grupa. Dopasowanie po początku słowa (S9/ES2019-safe — bez lookbehind i innych klas Unicode).
const GROUP_KEYWORDS: Record<string, string[]> = {
  sales: ["lead", "leady", "klient", "klienci", "sprzedaż", "sprzedaz", "crm", "oferta", "oferty", "pulpit", "follow", "teczk", "sales os", "salesos", "kampani", "reklam"],
  finance: ["finans", "przychód", "przychod", "zysk", "marż", "marz", "faktur", "projekt finans", "zarobi", "kasa", "wpłat", "wplat", "opłac", "oplac", "pieniądz", "pieniadz", "kpi", "lejek", "płatnoś", "platnos", "kredyt", "raty", "rata", "vat", "netto", "brutto", "inflacj", "procent składany", "procent skladany"],
  mail: ["mail", "e-mail", "email", "poczt", "wyślij maila", "wyslij maila", "gmail", "wiadomość mailo", "wiadomosc mailo"],
  calendar: ["kalendarz", "spotkani", "termin", "wydarzeni", "umów spotkani", "umow spotkani", "umów wizyt", "umow wizyt", "umów rozmow", "umow rozmow", "umówi", "rezerwacj"],
  memory: ["zapamiętaj", "zapamietaj", "pamięć", "pamiec", "zapomnij", "wiem o", "co wiesz", "fakt o"],
  productivity: ["zadani", "todo", "notat", "przypomnij", "przypomnien", "lista zakup", "zakup", "dziennik", "fiszk", "minutnik", "stoper", "timer", "licznik", "checklist", "pomodoro", "etap", "postęp", "postep", "wstrzymaj", "kontynuuj", "w tle"],
  device: ["zadzwoń", "zadzwon", "dzwoń", "dzwon", "sms", "nawiguj", "trasa", "dojazd", "scen", "dom", "światł", "swiatl", "automatyzacj", "otwórz aplikacj", "otworz aplikacj", "sztafet", "misj", "pokaż jarvisowi", "popatrz na"],
  browser: ["gemini", "kart", "zakładk", "zaklad", "przeglądark", "przegladark", "chrome", "firefox", "brave", "chromium", "generuje", "karta"],
  desktop: [
    "komputer", "pulpit", "pulpic", "linux", "desktop", "głośność", "glosnosc", "uruchom", "otwórz aplikacj", "otworz aplikacj",
    "przeglądark", "przegladark", "stan systemu", "wciśnij", "wcisnij",
    "kliknij", "myszk", "na ekranie", "kursor", "pod kursorem", "wskazuj", "celownik", "ghost ar", "przesuń", "przesun", "przeciągnij", "przeciagnij", "ikon", "okno", "okna",
    "przewiń", "przewin", "scroll", "autopilot", "omni", "przełącz na", "przelacz na",
    "strażnik", "straznik", "pilnuj ekranu", "obserwuj ekran", "zdiagnozuj", "drzewo ui",
    "antigravity", "agy", "k53", "qemu", "laptop",
    "ubuntu", "wayland", "pipewire", "słuchawk", "sluchawk", "przerzuć", "przerzuc", "dual-cortex", "dual cortex", "whatsapp",
    "potwierdz", "potwierdź", "akcept", "zaakceptuj", "zatwierdz", "zatwierdź", "zezwol", "zezwól", "okienk", "komunikat",
    "pobrane", "dokumenty", "podfolder", "folder", "katalog", "terminal", "konsola", "kgx", "monitor", "obszar roboczy", "wyświetl pulpit", "wyswietl pulpit", "pokaż pulpit", "pokaz pulpit",
    "obok siebie", "siatk", "ułóż okn", "uloz okn", "ustaw okn", "rozmieść", "rozmiesc", "pełny ekran", "pelny ekran", "pełnym ekranie", "pelnym ekranie",
    "zamknij okn", "zminimalizuj", "zmaksymalizuj", "przyciągnij", "przyciagnij", "połow", "polow", "ćwiartk", "cwiartk", "na wierzchu", "wyśrodkuj", "wysrodkuj", "kaskad", "ekran", "rozdzielczoś", "rozdzielczos",
    "schowek", "schowka", "clipboard", "skopiuj", "wklej", "tmux", "sesja terminal", "zdarzeni", "pobrane plik", "misj", "wstrzymaj misj", "kontynuuj", "nagraj", "procedur", "workflow", "kontekst", "co mam otwarte", "playwright", "mcp",
    "temperatur", "procesor", "cpu", "ram", "zram", "swappiness", "parametr", "sprzęt", "sprzet", "dysk", "mikrofon", "głośnik", "glosnik", "audio", "jabra", "lxqt", "qterminal",
    "jasność", "jasnosc", "tryb nocny", "gamma", "proces", "zakończ", "zakoncz", "wi-fi", "wifi", "sieć", "siec", "ping", "ocr", "przeczytaj z ekranu", "zapisz plik", "utwórz plik", "utworz plik", "kosz", "mojedane", "zainstalowane",
    "pdf", "docx", "xlsx", "excel", "word", "arkusz", "dokument", "konwert", "skompres", "połącz pdf", "polacz pdf", "ffmpeg", "wyciągnij audio", "wyciagnij audio", "zmniejsz zdjęcie", "zmniejsz zdjecie", "ollama", "możliwości pc", "mozliwosci pc", "skille",
  ],
  android: [
    "telefon", "android", "kliknij w", "wpisz na ekran", "ustawienia androida", "dostępnoś", "dostepnos",
    "ciszej", "ścisz", "scisz", "podgłośnij", "podglosnij", "głośność", "glosnosc", "wycisz",
    "tryb cichy", "wibracj", "latark", "przeczytaj sms", "ostatnie sms", "smsy", "sms-y",
    "w tle", "nasłuch w tle", "nasluch w tle", "wyszukaj w telefonie", "bateria w tle", "okienk",
  ],
  drive: [
    "dysk", "google drive", "gdrive", "jarvis_wiedza", "pliki na dysku", "dokumenty na dysku", "notatki z dysku", "baza wiedzy na dysku",
  ],
  info: ["pogod", "wiadomości", "wiadomosci", "newsy", "kurs", "giełd", "gield", "krypto", "bitcoin", "akcj"],
  coding: [
    "forge", "autopilot", "repozytori", "repo", "kod", "kodowani", "programowani", "programuj",
    "napraw błąd", "napraw blad", "bug", "test", "refaktor", "moduł", "modul", "zaimplementuj",
    "rollback", "git", "typescript", "javascript", "python", "commit", "terminal", "docker", "plik",
    "worktree", "opencode", "qwen", "claude", "codex", "model do kodu", "router modeli", "kuźni", "kuzni",
  ],
  life: [
    "anioł", "aniol", "stróż", "stroz", "kompas", "wartości", "wartosci", "obiecuj", "obietnic",
    "przymierz", "zwycięstw", "zwyciestw", "dumn", "wdzięczn", "wdzieczn", "intencj", "wieczorn",
    "porann", "sens", "motyw", "lepszym", "charakter", "oddech", "ciężki", "ciezki", "kapsuł", "kapsul",
  ],
  polymath: [
    "przelicz", "konwert", "jednostk", "strefa czasow", "dni robocz", "macierz decyzji", "dylemat", "czy warto",
    "model mentaln", "modele mentaln", "negocj", "batna", "podwyżk", "podwyzk", "umowa", "umowy", "umowę", "umowe", "umowach",
    "kontrakt", "klauzul", "regulamin", "kara umown", "nip", "regon", "pesel", "iban", "json", "csv", "statystyk", "median", "odchyleni",
    "jwt", "base64", "sha256", "sha-256", "url encode", "url decode", "uuid", "regex", "cron",
    "celsjusz", "fahrenheit", "kelvin", "stopni", "feynman", "wyjaśnij", "wyjasnij", "wytłumacz", "wytlumacz",
    "błąd", "blad", "stack trace", "exception", "nie działa", "nie dziala", "napraw", "biorytm",
  ],
  system: ["motyw", "ustaw tryb", "przełącz ai", "przelacz ai", "głos jarvisa", "glos jarvisa", "kopia", "backup", "diagnoz", "stan systemu", "preferencj", "stały umysł", "staly umysl", "stały głos", "staly glos", "nie zmieniaj głosu", "nie zmieniaj glosu", "stały model", "staly model", "zablokuj mózg", "zablokuj mozg", "stały mózg", "staly mozg", "który ai", "ktory ai", "który model", "ktory model", "najlepszy ai", "co polecasz", "jaki mózg", "jaki mozg", "mądrzejszy", "madrzejszy", "narad", "rada ekspert", "bezpieczeństw", "bezpieczenstw", "mitigations", "safestorage"],
  impuls: ["impuls", "akademia", "ip/0", "ip/1", "horeca", "cyfryzacja", "skarbiec", "adbot", "local_only", "ksef", "zamówieni", "zamowieni", "udostępnij", "udostepnij", "utm", "qr", "oracle", "sslip", "dotacj"],
};

const PL_WORD_CHAR = /[a-z0-9ąćęłńóśźż]/;

/** Pure: dopasowanie prefiksu słowa na granicy wyrazu (wyklucza fałszywe trafienia wewnątrz słów jak wiadomość->dom, szkoda->kod, konkurs->kurs oraz idiom „bez sensu"). */
function hasKeywordPrefix(q: string, kw: string): boolean {
  let pos = q.indexOf(kw);
  while (pos !== -1) {
    const before = pos > 0 ? q.charAt(pos - 1) : " ";
    if (!PL_WORD_CHAR.test(before)) {
      if (kw === "sens" && pos >= 4 && q.slice(pos - 4, pos) === "bez ") {
        pos = q.indexOf(kw, pos + 1);
        continue;
      }
      if (kw === "termin" && q.slice(pos, pos + 8) === "terminal") {
        pos = q.indexOf(kw, pos + 1);
        continue;
      }
      return true;
    }
    pos = q.indexOf(kw, pos + 1);
  }
  return false;
}

/** Pure: zbiór grup pasujących do zapytania (po słowach-wyzwalaczach). */
export function matchedGroups(query: string): string[] {
  const q = (query || "").toLowerCase();
  if (!q.trim()) return [];
  const out: string[] = [];
  for (const [group, words] of Object.entries(GROUP_KEYWORDS)) {
    if (words.some((w) => hasKeywordPrefix(q, w))) out.push(group);
  }
  return out;
}

const KNOWN_TOOLS = new Set<string>([...CORE_TOOLS, ...Object.values(GROUP_TOOLS).flat()]);

/**
 * Pure: wybierz narzędzia do wysłania modelowi dla danego zapytania.
 * - brak trafionej grupy → ZWRÓĆ WSZYSTKO (bezpieczny fallback, nigdy nie gorzej niż dziś);
 * - trafione grupy → rdzeń + narzędzia tych grup + WSZYSTKIE nieznane (MCP/pluginy).
 */
export function selectToolsForIntent(query: string, defs: ToolDef[]): ToolDef[] {
  const onElectronDesktop = isDesktop();
  const baseDefs = onElectronDesktop ? defs.filter((d) => d.name !== "dual_cortex_execute") : defs;
  const groups = matchedGroups(query);
  if (groups.length === 0) return baseDefs; // niejasna intencja — pełny zestaw
  const allowed = new Set<string>(CORE_TOOLS);
  for (const g of groups) for (const name of GROUP_TOOLS[g] || []) allowed.add(name);
  // Narzędzia dynamiczne (pluginy/MCP) nie są w żadnej grupie — zawsze je zostawiamy.
  return baseDefs.filter((d) => allowed.has(d.name) || !KNOWN_TOOLS.has(d.name));
}

/** Pure: zmierz koszt zestawu narzędzi (liczba + przybliżona długość schematów). */
export function toolsetSize(defs: ToolDef[]): { count: number; chars: number } {
  let chars = 0;
  for (const d of defs) chars += JSON.stringify(d).length;
  return { count: defs.length, chars };
}

/** Wyłącznie jednoznaczne powitanie: brak akcji i potrzeby narzędzi w tej turze. */
export function isToolFreeGreeting(query: string): boolean {
  const q = query.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ł/g, "l")
    .replace(/[,.!?]+/g, " ").replace(/\s+/g, " ").trim();
  return /^(?:czesc|hej|witaj|dzien dobry)(?: jarvis)?(?: przedstaw (?:swoje|twoje) mozliwosci)?$/.test(q);
}

/**
 * Pure: budżetowy dobór narzędzi dla modeli lokalnych o małym oknie kontekstu (Ollama dom. 4096 tok, WebLLM).
 * - Gdy `numCtx >= 32768`, działa identycznie jak `selectToolsForIntent`.
 * - Gdy `matchedGroups(query)` jest puste (zwykła rozmowa / liczenie w pamięci / wiedza ogólna), nie wysyła
 *   ~150 schematów narzędzi (~26 tys. tokenów), które przepełniały `num_ctx: 4096`.
 * - Gdy dopasowano grupy domenowe, priorytetyzuje narzędzia z dopasowanych grup i mieści je w budżecie tokenów.
 */
export function selectToolsForLocalWindow(
  query: string,
  defs: ToolDef[],
  numCtx = 4096,
  systemChars = 0,
): ToolDef[] {
  if (!defs.length || isToolFreeGreeting(query)) return [];
  const ctxTokens = Number.isFinite(numCtx) && numCtx > 0 ? Math.floor(numCtx) : 4096;
  if (ctxTokens >= 32768) return selectToolsForIntent(query, defs);

  const groups = matchedGroups(query);
  if (groups.length === 0) return [];

  const primarySet = new Set<string>();
  for (const g of groups) {
    for (const name of GROUP_TOOLS[g] || []) primarySet.add(name);
  }
  const qNorm = (query || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l");
  const qStems = qNorm
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3)
    .map((w) => (w.length >= 6 ? w.slice(0, w.length - 2) : w));

  const relevance = (d: ToolDef): number => {
    if (!qStems.length) return 0;
    const hay = `${d.name} ${d.description || ""}`
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/ł/g, "l");
    let hits = 0;
    for (const st of qStems) {
      if (hay.includes(st)) hits += 1;
    }
    return hits;
  };

  const primary = defs
    .filter((d) => primarySet.has(d.name))
    .sort((a, b) => relevance(b) - relevance(a));
  const core = defs.filter((d) => !primarySet.has(d.name) && CORE_TOOLS.has(d.name));
  const dynamic = defs.filter((d) => !primarySet.has(d.name) && !KNOWN_TOOLS.has(d.name));
  const ordered = [...primary, ...dynamic, ...core];

  const estSysTokens = Math.ceil(Math.max(0, systemChars) / 2.8);
  const availableForTools = Math.max(450, ctxTokens - estSysTokens - 650);
  const picked: ToolDef[] = [];
  let usedTokens = 0;

  for (const d of ordered) {
    const schemaTokens = Math.ceil(JSON.stringify(d).length / 3.0) + 16;
    if (picked.length > 0 && usedTokens + schemaTokens > availableForTools) continue;
    if (picked.length === 0 && schemaTokens > Math.max(availableForTools, 800)) continue;
    picked.push(d);
    usedTokens += schemaTokens;
  }
  return picked;
}

/**
 * Pure: dobór narzędzi dla serwera Google Colab GPU (limit <= 64 funkcji OpenAI w JARVIS_COLAB_LIVE_PHONE).
 * - Zwykła rozmowa / powitanie bez słów akcji -> [] (0 narzutu tokenów i 0 opóźnień na Colabie).
 * - Komenda zadaniowa / systemowa / głosowa -> dopasowane grupy domenowe + MCP + rdzeń, maks. 64 funkcje.
 */
const COLAB_PRIORITY_TOOLS: readonly string[] = [
  "voice_confirm_popup",
  "dual_cortex_execute",
  "antigravity_k53_run",
  "system_terminal",
  "add_task",
  "gmail_send",
];

export function selectToolsForColabGpu(
  query: string,
  defs: ToolDef[],
  systemChars = 0,
  maxTools = 64,
): ToolDef[] {
  const cap = Math.max(1, Math.min(64, Math.floor(maxTools)));
  const matched = selectToolsForLocalWindow(query, defs, 16384, systemChars);
  if (matched.length <= cap) return matched;
  const qLower = (query || "").toLowerCase();
  const qMatched = matched.filter((d) => {
    if (COLAB_PRIORITY_TOOLS.indexOf(d.name) < 0) return false;
    // Priorytet tylko gdy narzędzie jest częścią aktywnej intencji zapytania
    if (d.name === "add_task" || d.name === "gmail_send") return true;
    return qLower.length > 0;
  });
  if (qMatched.length === 0) return matched.slice(0, cap);
  const seen = new Set<string>(qMatched.map((d) => d.name));
  const rest = matched.filter((d) => !seen.has(d.name));
  return [...qMatched, ...rest].slice(0, cap);
}

/**
 * Lista dostępnych domen narzędzi dla 2-poziomowego Dynamic Tool-Gating (bez zrzutu 171+ schematów).
 */
export const AVAILABLE_TOOL_DOMAINS: readonly string[] = Object.keys(GROUP_TOOLS);

/**
 * Zwraca opis i listę narzędzi z wybranej domeny dla narzędzia `discover_domain_tools`.
 */
export function listToolsForDomain(domain: string, defs: ToolDef[]): {
  domain: string;
  matched: boolean;
  tools: Array<{ name: string; description: string }>;
  availableDomains: string[];
} {
  const cleanDomain = String(domain || "").trim().toLowerCase();
  const exactList = GROUP_TOOLS[cleanDomain];
  if (!exactList) {
    const partial = Object.entries(GROUP_TOOLS).find(
      ([k]) => k.includes(cleanDomain) || cleanDomain.includes(k),
    );
    if (!partial) {
      return {
        domain: cleanDomain,
        matched: false,
        tools: [],
        availableDomains: [...AVAILABLE_TOOL_DOMAINS],
      };
    }
    const set = new Set(partial[1]);
    return {
      domain: partial[0],
      matched: true,
      tools: defs
        .filter((d) => set.has(d.name))
        .map((d) => ({ name: d.name, description: String(d.description || "").slice(0, 140) })),
      availableDomains: [...AVAILABLE_TOOL_DOMAINS],
    };
  }
  const set = new Set(exactList);
  return {
    domain: cleanDomain,
    matched: true,
    tools: defs
      .filter((d) => set.has(d.name))
      .map((d) => ({ name: d.name, description: String(d.description || "").slice(0, 140) })),
    availableDomains: [...AVAILABLE_TOOL_DOMAINS],
  };
}

/**
 * Pure: 2-poziomowe Dynamic Tool-Gating (Dual Cortex / Qwen3.8):
 * - Nigdy nie wysyła 171+ schematów naraz (limit twardy maxTools <= 28).
 * - Zawsze udostępnia `discover_domain_tools` i `jarvis_delegate_task` + rdzeń + dopasowane domeny.
 */
export function selectToolsTwoTier(
  query: string,
  defs: ToolDef[],
  opts: { maxTools?: number; extraDomains?: string[] } = {},
): ToolDef[] {
  const cap = Math.max(4, Math.min(28, Math.floor(opts.maxTools ?? 24)));
  const alwaysInclude = new Set<string>([
    "discover_domain_tools",
    "jarvis_delegate_task",
    "open_screen",
    "get_jarvis_status",
    "diagnose_and_fix_error",
    "web_research",
    "calculate",
    "project_knowledge",
  ]);
  const groups = new Set<string>(matchedGroups(query));
  for (const ed of opts.extraDomains || []) {
    const clean = String(ed || "").trim().toLowerCase();
    if (GROUP_TOOLS[clean]) groups.add(clean);
  }
  const pickedNames = new Set<string>(alwaysInclude);
  for (const g of groups) {
    for (const name of GROUP_TOOLS[g] || []) {
      pickedNames.add(name);
    }
  }
  const prioritized: ToolDef[] = [];
  const restCore: ToolDef[] = [];
  for (const d of defs) {
    if (alwaysInclude.has(d.name)) {
      prioritized.push(d);
    } else if (pickedNames.has(d.name)) {
      restCore.push(d);
    }
  }
  const merged = [...prioritized, ...restCore];
  return merged.slice(0, cap);
}

export type PrewarmDomainId =
  | "impulsManager"
  | "impulsIntelligence"
  | "electronicLab"
  | "iotHub"
  | "printer3dManager"
  | "browserOperator"
  | "agentTeams"
  | "skillsManager";

type PrewarmRule = {
  domain: PrewarmDomainId;
  pattern: RegExp;
  loader: () => Promise<unknown>;
};

const PREWARM_RULES: PrewarmRule[] = [
  {
    domain: "impulsManager",
    pattern: /\b(impuls|ksef|crm|sprzedaz|faktur|zamowien|kampani)\w*/,
    loader: () => import("./impulsManager"),
  },
  {
    domain: "impulsIntelligence",
    pattern: /\b(impuls|raport\s+bi|lejek|marz|kpi)\w*/,
    loader: () => import("./impulsIntelligence"),
  },
  {
    domain: "electronicLab",
    pattern: /\b(elektronik|mosfet|pcb|kicad|schemat|rezystor|bom|oscyloskop)\w*/,
    loader: () => import("./electronicLab"),
  },
  {
    domain: "iotHub",
    pattern: /\b(iot|mqtt|esp32|czujnik|home\s+assistant|telemetri)\w*/,
    loader: () => import("./iotHub"),
  },
  {
    domain: "printer3dManager",
    pattern: /\b(drukark|3d|gcode|klipper|octoprint|filament|dysza)\w*/,
    loader: () => import("./printer3dManager"),
  },
  {
    domain: "browserOperator",
    pattern: /\b(playwright|przegladark|otworz\s+stron|wypelnij\s+formularz|browser)\w*/,
    loader: () => import("./browserOperator"),
  },
  {
    domain: "agentTeams",
    pattern: /\b(zespol\s+agent|wieloagent|agent\s+team|dag)\b/,
    loader: () => import("./agentTeams"),
  },
  {
    domain: "skillsManager",
    pattern: /\b(skill|umiejetnosc|wtyczk)\w*/,
    loader: () => import("./skillsManager"),
  },
];

const prewarmedDomains = new Set<PrewarmDomainId>();

function foldForPrewarm(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .replace(/ą/g, "a")
    .replace(/ć/g, "c")
    .replace(/ę/g, "e")
    .replace(/ł/g, "l")
    .replace(/ń/g, "n")
    .replace(/ó/g, "o")
    .replace(/ś/g, "s")
    .replace(/[źż]/g, "z");
}

/**
 * Spekulatywny pre-warming ciężkich chunków domenowych w tle podczas wczesnej transkrypcji głosowej.
 * Każdy moduł ładowany jest maksymalnie raz w sesji (deduplikacja `prewarmedDomains`).
 */
export function prewarmLikelyDomainModules(
  transcriptChunk: string,
  customLoaders?: Partial<Record<PrewarmDomainId, () => Promise<unknown>>>,
): PrewarmDomainId[] {
  const folded = foldForPrewarm(transcriptChunk).trim();
  if (folded.length < 2) return [];

  const triggered: PrewarmDomainId[] = [];
  for (let i = 0; i < PREWARM_RULES.length; i++) {
    const rule = PREWARM_RULES[i];
    if (prewarmedDomains.has(rule.domain)) continue;
    if (rule.pattern.test(folded)) {
      prewarmedDomains.add(rule.domain);
      triggered.push(rule.domain);
      const loader = customLoaders && customLoaders[rule.domain] ? customLoaders[rule.domain]! : rule.loader;
      try {
        void Promise.resolve().then(() => loader()).catch(() => {});
      } catch {
        /* izolacja błędu pre-warmingu */
      }
    }
  }
  return triggered;
}

export function resetPrewarmCacheForTests(): void {
  prewarmedDomains.clear();
}

