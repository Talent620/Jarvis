// Rozmowa głosowa na żywo przez Gemini Live API (WebSocket, audio↔audio).
// Mikrofon → PCM16 16 kHz → Gemini; odpowiedź PCM16 24 kHz → głośnik.

// Model głosu na żywo — zweryfikowane na żywo z v1beta BidiGenerateContent API.
// NATIVE = Gemini 2.5 Flash Native Audio (audio↔audio, żywy polski ton, tool calling).
// STABLE = konkretny snapshot preview jako pewny fallback przy zmianach aliasu.
// Faktyczny model sesji wybiera `resolveGeminiLiveModels` (lista /models dla klucza) — te stałe są
// tylko wartościami domyślnymi, gdy lista nie jest jeszcze znana.
import { DEFAULT_LIVE_PRIMARY, DEFAULT_LIVE_FALLBACK, type GeminiLiveAccess } from "./geminiCapabilities";
const LIVE_MODEL_NATIVE = DEFAULT_LIVE_PRIMARY;
const LIVE_MODEL_STABLE = DEFAULT_LIVE_FALLBACK;
export { LIVE_MODEL_NATIVE, LIVE_MODEL_STABLE };

import { setLevel } from "./audioLevel";
import { micAudioConstraints } from "./mic";
import { coolDownKey } from "./keys";
import { clearTurnTaint, isTurnTaintedForTool } from "./permissions";
import { recordGeminiRateLimit } from "./globalCostLedger";
import { sanitizeBotPhrases } from "./omni/humanCore";

export type LiveEngine = "jarvis-live" | "gemini" | "loop";
export type LiveEnginePreference = "auto" | LiveEngine;

/**
 * Pure: który silnik rozmowy uruchomić przy otwarciu okna.
 * AUTO = Gemini Native Audio (mowa↔mowa, bez etapów STT→LLM→TTS — najbardziej naturalna rozmowa),
 * o ile jest klucz i dostęp nie został wykluczony przez /models. Mózg czatu (Colab/Modal/przypięty
 * dostawca) NIE wymusza już wolniejszej pętli — rozmowa na żywo i czat to osobne ścieżki.
 * Wyjątki: jawny wybór użytkownika oraz tryb bez filtrów (wymaga własnego modelu lokalnego).
 */
export function pickLiveEngine(input: {
  geminiKey: string;
  preference?: LiveEnginePreference | string;
  liveAccess?: GeminiLiveAccess;
  unfiltered?: boolean;
  modalPreferred?: boolean;
  jarvisLiveAvailable?: boolean;
}): LiveEngine {
  const hasKey = Boolean(String(input.geminiKey || "").trim());
  const pref = input.preference;
  const fallbackLocal: LiveEngine = input.jarvisLiveAvailable ? "jarvis-live" : "loop";
  if (pref === "jarvis-live" || pref === "loop") return pref;
  if (pref === "gemini") return hasKey ? "gemini" : fallbackLocal;
  if (input.unfiltered) return fallbackLocal;
  if (input.modalPreferred && (!pref || pref === "auto")) return fallbackLocal;
  if (!hasKey || input.liveAccess === "none") return fallbackLocal;
  return "gemini";
}

/**
 * Pure: buduje bezpieczny adres WebSocket Gemini Live.
 * Dla uchwytu sejfu Electrona (`__jarvis_main_vault__:*`):
 * - w Electronie (`isElectron: true`) nie doklejamy `?key=...` — `onBeforeSendHeaders` wstrzykuje `x-goog-api-key` w procesie głównym,
 * - w przeglądarce łączymy się z lokalnym przekaźnikiem `:3230/ws/gemini-live` (zero wycieku klucza do DOM/URL).
 */
export function resolveGeminiLiveWsUrl(
  useKey: string,
  opts: { isElectron?: boolean; relayUrl?: string; relayToken?: string } = {},
): string {
  const key = String(useKey || "").trim();
  const baseWs =
    "wss://generativelanguage.googleapis.com/ws/" +
    "google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";
  if (key.indexOf("__jarvis_main_vault__:") === 0) {
    if (opts.isElectron) return baseWs;
    const relayBase = String(opts.relayUrl || "ws://127.0.0.1:3230/ws/gemini-live").replace(/\/+$/, "");
    const tok = String(opts.relayToken || "").trim();
    return tok ? `${relayBase}?token=${encodeURIComponent(tok)}` : relayBase;
  }
  return `${baseWs}?key=${encodeURIComponent(key)}`;
}

export type LivePacingKey = "fast" | "balanced" | "patient";

/**
 * Pure: konfiguracja serwerowego VAD Gemini Live per tempo rozmowy.
 * Wzorzec Pipecat Smart Turn / LiveKit turn detector: serwer czeka CIERPLIWIE (nie ucina myśli
 * w pół zdania), a klient domyka turę wcześniej, gdy transkrypcja jest semantycznie kompletna.
 */
export function buildLiveRealtimeInputConfig(pacing: LivePacingKey | string | undefined): Record<string, unknown> {
  const p: LivePacingKey = pacing === "fast" || pacing === "patient" ? pacing : "balanced";
  const aad: Record<string, unknown> =
    p === "fast"
      ? { startOfSpeechSensitivity: "START_SENSITIVITY_HIGH", endOfSpeechSensitivity: "END_SENSITIVITY_HIGH", silenceDurationMs: 450 }
      : p === "patient"
        ? { endOfSpeechSensitivity: "END_SENSITIVITY_LOW", silenceDurationMs: 1100 }
        : { silenceDurationMs: 700 };
  return { automaticActivityDetection: aad };
}

/**
 * Pure: po ilu ms ciszy klient może domknąć turę (`audioStreamEnd`) zanim zrobi to serwer.
 * `null` = nie domykaj (myśl niedokończona albo tryb spokojny) — decyzję podejmie serwerowy VAD.
 */
export function liveTurnFinalizeDelayMs(
  pacing: LivePacingKey | string | undefined,
  turn: { complete: boolean; confidence: number } | null,
): number | null {
  if (!turn || !turn.complete || pacing === "patient") return null;
  // Tylko wysoka pewność (końcowa interpunkcja / krótka decyzja). Transkrypcja Gemini bywa bez interpunkcji
  // i spóźniona względem audio — „domyślnie kompletna” tura zostaje dla cierpliwego serwerowego VAD.
  if (turn.confidence < 0.9) return null;
  return pacing === "fast" ? 200 : 300;
}

export interface LiveSessionOptions {
  /** Tempo rozmowy → serwerowy VAD + szybkie domykanie tur. */
  pacing?: LivePacingKey | string;
  /** Detektor kompletności polskiej tury (np. analyzePolishTurnCompleteness). */
  turnDetector?: (transcript: string) => { complete: boolean; confidence: number };
  /** Minimalny, maksymalnie zgodny setup (bez VAD/resumption/kompresji, stare `mediaChunks`). */
  safeConfig?: boolean;
  /** Callback metryk czasu odpowiedzi na żywo (TTFA do pierwszej ramki audio). */
  onMetrics?: (m: { ttfaMs?: number; model: string }) => void;
  /** Wywoływane, gdy serwer Gemini Live wyśle toolCallCancellation (np. przerwanie głosem podczas wykonywania narzędzia). */
  onToolCancel?: (ids: string[]) => void;
}

const LIVE_MAX_RESUMES = 4;

export type LiveState = "connecting" | "listening" | "speaking" | "closed" | "error";

// Model Live bywa „rozmowny" i potrafi wypluć w treści pseudo-wywołania narzędzi
// (tool_code, print(default_api.…)) zamiast mówić — to NIE jest tekst dla użytkownika.
// Wycinamy takie fragmenty z napisów, by nie pokazywać surowego „kodu" na ekranie.
export function cleanLiveText(t: string): string {
  const stripped = (t || "")
    .replace(/```(?:tool_code|python|json|tool_outputs?)?[\s\S]*?```/gi, "") // bloki kodu/narzędzi
    .replace(/^\s*tool_(code|outputs?)\b.*$/gim, "") // linie zaczynające się od tool_code/tool_outputs
    .replace(/\bprint\s*\(\s*default_api\.[\s\S]*?\)\s*/gi, "") // print(default_api.foo(...))
    .replace(/\bdefault_api\.\w+\s*\([^)]*\)/gi, "") // gołe wywołania default_api.foo(...)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return sanitizeBotPhrases(stripped);
}

// Zamień kod/treść zamknięcia WebSocketu na zrozumiałą przyczynę.
export function closeReason(code: number, reason?: string): string | undefined {
  const r = (reason || "").trim();
  if (/api key|api_key|unauthor|permission|denied|invalid/i.test(r))
    return "Nieprawidłowy lub niepełnoprawny klucz Gemini (sprawdź ⚙).";
  if (/quota|exceed|rate|exhaust/i.test(r)) return "Przekroczony limit Gemini Live — spróbuj później.";
  if (/model/i.test(r)) return "Model Gemini Live niedostępny dla tego klucza.";
  if (code === 1011) return "Błąd po stronie serwera Gemini — spróbuj ponownie.";
  if (code === 1006) return "Połączenie przerwane (sieć). Sprawdź internet.";
  return r || undefined;
}

// --- Narzędzia w sesji live (function calling) ---
// Bezpieczeństwo: do głosu live wystawiamy TYLKO narzędzia odczytu i lokalnego zapisu
// (odwracalne, z undo) oraz narzędzia MCP (skonfigurowane, na allowliście). Narzędzia
// `outbound` (wysyłka maila, telefon, smart-home, sterowanie pulpitem itd.) są POMIJANE —
// w trybie live nie ma bramki zgody (consentHandler), więc błędne rozpoznanie mowy nie
// może wywołać nieodwracalnej akcji. Pełny agentowy tok z potwierdzeniami pozostaje w
// czacie tekstowym i w „Trybie rozmowy" (dowolny model, przez askJarvis).

export interface LiveToolDecl {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

/** Definicja narzędzia (kształt z tools.ts) — minimalny, by uniknąć zależności cyklicznej. */
interface ToolDefLike {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

/** Wybierz narzędzia dla głosu live i zmapuj do deklaracji funkcji Gemini.
 *  `riskOf` wstrzykiwane (z permissions.ts), by funkcja pozostała czysta/testowalna.
 *  Domyślnie POMIJA `outbound` (telefon, SMS, wysyłka) — chyba że `allowOutbound`,
 *  wtedy wystawia wszystko, a bezpieczeństwo zapewnia głosowe potwierdzenie w runTool. */
export function liveToolDeclarations(
  defs: ToolDefLike[],
  riskOf: (name: string) => "read" | "write" | "outbound",
  allowOutbound = false,
): LiveToolDecl[] {
  return defs
    .filter((d) => allowOutbound || d.name.startsWith("mcp_") || riskOf(d.name) !== "outbound")
    .map((d) => ({ name: d.name, description: d.description, parameters: d.input_schema }));
}

export const LIVE_VOICE_CORE_TOOLS: ReadonlySet<string> = new Set([
  "add_task", "complete_task", "list_tasks",
  "add_note", "list_notes",
  "add_reminder", "add_shopping_item", "list_shopping",
  "add_calendar_event", "list_calendar", "gcal_list", "gcal_day", "gcal_add",
  "call_contact", "text_contact", "make_call", "send_sms", "android_read_sms",
  "navigate_to", "open_url", "open_service", "get_weather", "daily_briefing", "web_research",
  "get_news", "get_markets", "calculate", "set_timer",
  "gmail_search", "gmail_read", "gmail_send",
  "gdrive_list", "gdrive_read", "gdrive_sync_knowledge",
  "remember_fact", "forget_fact", "world_recall",
  "smart_home", "run_scene",
  "android_ui_tree", "android_tap_id", "android_type", "android_scroll", "android_back",
  "android_open_app", "android_open_settings", "android_volume", "android_flashlight",
  "android_search", "android_background_mode",
  "get_jarvis_status", "update_jarvis_settings", "rollback_jarvis_settings", "sync_google_keys", "voice_confirm_popup",
  "diagnose_and_fix_error", "system_health_repair",
  "decision_matrix", "mental_model_advisor", "financial_calculator", "negotiation_playbook", "jarvis_delegate_task",
]);

export const LIVE_VOICE_DESKTOP_TOOLS: ReadonlySet<string> = new Set([
  "browser_status",
  "browser_tabs_list",
  "browser_gemini_status",
  "browser_tab_switch",
  "browser_tab_open",
  "desktop_launch_app",
  "desktop_open",
  "desktop_volume",
  "desktop_media",
  "desktop_active_window",
  "desktop_cursor_move",
  "desktop_mouse_action",
  "desktop_scroll",
  "desktop_drag",
  "desktop_windows_list",
  "desktop_window_focus",
  "desktop_window_manage",
  "desktop_window_layout",
  "desktop_monitors_list",
  "desktop_screen_inspect",
  "desktop_files_list",
  "desktop_files_search",
  "desktop_visual_locate",
  "desktop_visual_act",
  "desktop_ui_tree",
  "desktop_foveated_inspect",
  "desktop_omni_task",
  "desktop_diagnose",
  "desktop_context_snapshot",
  "desktop_clipboard_read",
  "desktop_clipboard_write",
  "desktop_tmux_read",
  "desktop_tmux_exec",
  "desktop_events_status",
  "desktop_sentinel_start",
  "desktop_sentinel_stop",
  "mission_create",
  "mission_list",
  "mission_control",
  "workflow_recorder",
  "desktop_mcp_catalog",
  "operator_capabilities",
  "operator_workbench",
  "operator_smart_guardian",
  "operator_one_command_mission",
  "operator_research_report",
  "operator_self_repair",
  "operator_clipboard_copilot",
  "operator_full_unlock",
  "operator_showcase_demo",
  "operator_omni_invoke",
  "showcase_start",
  "cloud_backup_gdrive",
  "desktop_hotkey",
  "desktop_type",
  "desktop_click",
  "dual_cortex_status",
  "dual_cortex_handoff",
  "dual_cortex_execute",
  "antigravity_k53_status",
  "antigravity_k53_setup",
  "antigravity_k53_run",
  "open_screen",
  "project_knowledge",
  "discover_domain_tools",
  "system_workspace_status",
  "system_files_list",
  "system_files_read",
  "system_files_write",
  "system_database_read",
  "system_git",
  "system_terminal",
  "system_docker",
  "system_http_request",
  "system_browser_open",
  "system_browser_read_public",
  "system_generate_tool",
  "autopilot_run",
  "autopilot_status",
  "autopilot_decide",
  "autopilot_rollback",
  "forge_mission_control",
  "expert_council",
  "deep_solve",
  "chief_of_staff",
  "local_research_agent",
  "predictions",
  "reflect",
  "self_check",
  "system_health",
  "colab_stats_and_limits",
  "jarvis_self_repair",
  "jarvis_quick_setup",
  "ubuntu_apk_bridge",
  "unit_and_time_converter",
  "data_swiss_knife",
  "dev_codec_inspector",
  "text_intelligence",
  "feynman_tutor",
  "find_leads",
  "list_leads",
  "save_lead",
  "lead_dossier",
  "lead_followup",
  "sales_plan",
  "business_status",
  "business_next_step",
  "finance_summary",
  "gmail_reply",
  "run_automation",
  "switch_ai",
  "set_mode",
  "set_theme",
  "set_voice",
  "backup_data",
  "hardware_health",
  "audio_switch",
  "desktop_apps_list",
  "desktop_files_read",
  "desktop_files_write",
  "desktop_files_manage",
  "desktop_doc_read",
  "desktop_doc_convert",
  "desktop_media_convert",
  "workstation_profile",
  "task_status",
  "task_control",
  "security_status",
  "desktop_display",
  "desktop_processes",
  "desktop_network",
  "desktop_ocr",
  "desktop_command",
  "impuls_status",
  "impuls_catalog_manage",
  "impuls_crm_manage",
  "impuls_payments_manage",
  "impuls_adbot_control",
  "impuls_share_link",
  "impuls_guardian_run",
  "agent_team_run",
  "agent_team_status",
  "skills_manager",
  "browser_operator",
  "electronic_lab",
  "iot_hub",
  "printer_3d",
  "impuls_bi_report",
  "pc_deep_radar",
  "assisted_login",
  "self_add_capability",
  "owner_autonomy_control",
  "companion_curiosity_hub",
  "reality_fork_run",
  "cognitive_context_teleport",
  "hardware_fullstack_compile",
  "sleep_consolidation_run",
  "free_api_hub_status",
  "boardroom_debate_run",
  "voice_owner_lock",
  "ambient_soundscape_control",
  "local_files_brain_search",
  "local_files_brain_index",
  "telegram_notify_owner",
  "desktop_wake_word_control",
  "prepare_pc_migration_pack",
]);


/**
 * Gemini Live (v1beta) odrzuca kodem 1007 pola JSON Schema spoza podzbioru OpenAPI
 * (np. `additionalProperties`, `$schema`, `default`, puste `required: []`) — usuwamy je rekurencyjnie.
 */
const LIVE_SCHEMA_DROP = new Set(["additionalProperties", "$schema", "$id", "$ref", "$defs", "definitions", "default", "examples", "const", "patternProperties", "unevaluatedProperties", "strict"]);
export function sanitizeLiveToolSchemas<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => sanitizeLiveToolSchemas(v)) as unknown as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (LIVE_SCHEMA_DROP.has(k)) continue;
      if (k === "required" && Array.isArray(v) && v.length === 0) continue;
      out[k] = sanitizeLiveToolSchemas(v);
    }
    return out as T;
  }
  return value;
}

/**
 * Kuratorowany zestaw narzędzi do Gemini Live WebSocket zamiast pełnych 171 narzędzi:
 * - mobile/Android (`desktop: false`): rdzeń + android_* + mcp_* (bez desktop_*),
 * - Ubuntu/Windows (`desktop: true`): rdzeń + pełny kuratorowany zestaw OMNI-PILOT desktop_* + mcp_* (bez android_*).
 */
export function selectLiveVoiceTools(
  defs: ToolDefLike[],
  riskOf: (name: string) => "read" | "write" | "outbound",
  opts: { allowOutbound?: boolean; desktop?: boolean } = {},
): LiveToolDecl[] {
  const allowOutbound = Boolean(opts.allowOutbound);
  const desktop = Boolean(opts.desktop);
  return defs
    .filter((d) => {
      if (desktop && d.name.startsWith("android_")) return false;
      const inCore =
        LIVE_VOICE_CORE_TOOLS.has(d.name) ||
        d.name.startsWith("mcp_") ||
        d.name.startsWith("custom_") ||
        (desktop && LIVE_VOICE_DESKTOP_TOOLS.has(d.name));
      if (!inCore) return false;
      return allowOutbound || d.name.startsWith("mcp_") || riskOf(d.name) !== "outbound";
    })
    .map((d) => ({ name: d.name, description: d.description, parameters: d.input_schema }));
}

export interface LiveToolExecutorDeps {
  runTool: (name: string, args: unknown) => Promise<string>;
  riskOf: (name: string) => "read" | "write" | "outbound";
  isAutoAllowedByAutonomy: (name: string, args: unknown) => boolean;
  isHardRiskGuardBlocked: (name: string, args: unknown) => boolean;
  assessDesktopActionRisk?: (targetLabel: string, action: string) => { blocked: boolean; requiresConfirmation: boolean; reason?: string };
  isTurnTainted?: (name: string) => boolean;
  hasVerifiedUserConfirm?: (sig: string) => boolean;
  now?: () => number;
}

const DESKTOP_RISK_TOOL_ACTION: Record<string, string> = {
  desktop_type: "type",
  desktop_hotkey: "hotkey",
  desktop_click: "click",
  desktop_mouse_action: "click",
  desktop_drag: "drag",
  desktop_visual_act: "click",
  desktop_window_focus: "focus",
  browser_tab_switch: "focus",
  browser_tab_open: "launch_app",
  desktop_window_manage: "focus",
  desktop_window_layout: "focus",
  desktop_omni_task: "omni",
  desktop_launch_app: "launch_app",
  desktop_open: "launch_app",
  desktop_tmux_exec: "terminal",
  system_terminal: "terminal",
  antigravity_k53_run: "omni",
  dual_cortex_execute: "omni",
};

const POLKIT_PRIVILEGE_RE = /\b(?:polkit|pkexec|policykit|uwierzytelnienie\s+wymagane|authentication\s+required|podaj\s+has[lł]o\s+administratora)\b/i;

function normalizeLiveToolArgs(args: unknown): Record<string, unknown> {
  if (typeof args === "string") {
    const trimmed = args.trim();
    if (!trimmed) return {};
    try {
      const parsed = JSON.parse(trimmed);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return args && typeof args === "object" && !Array.isArray(args)
    ? (args as Record<string, unknown>)
    : {};
}

/**
 * Wspólny, bezpieczny wykonawca wywołań narzędzi z Gemini Live:
 * 1) Normalizuje argumenty i natychmiast blokuje twardy RiskGuard (hasła, 2FA, Polkit, 112/premium, ctrl+alt+del).
 * 2) Wymusza kwarantannę CaMeL dla skażonych tur (blokuje samo-potwierdzenie przez powtórne wywołanie LLM).
 * 3) Izoluje błędy IPC/narzędzi tak, by nigdy nie przerwać sesji WebSocket, i przycina zbyt długie odpowiedzi.
 */
export function createLiveToolExecutor(deps: LiveToolExecutorDeps): (name: string, args: unknown) => Promise<string> {
  let pendingConfirm: { sig: string; at: number } | null = null;
  const nowFn = deps.now || Date.now;

  return async (name: string, args: unknown): Promise<string> => {
    const normArgs = normalizeLiveToolArgs(args);

    if (deps.isHardRiskGuardBlocked(name, normArgs)) {
      return "🛡️ Zablokowano przez RiskGuard: pola haseł, kody 2FA oraz krytyczne cele są chronione i wymagają ręcznego działania użytkownika.";
    }

    const targetParts = [
      normArgs.target,
      normArgs.combo,
      normArgs.text,
      normArgs.app,
      normArgs.goal,
      normArgs.window,
      normArgs.query,
      normArgs.expectedLabel,
      normArgs.label,
      normArgs.cmd,
      normArgs.prompt,
    ]
      .map((v) => String(v ?? "").trim())
      .filter(Boolean);

    if (name.startsWith("desktop_") && POLKIT_PRIVILEGE_RE.test(targetParts.join(" "))) {
      return "🛡️ Zablokowano przez RiskGuard: okna Polkit / podwyższania uprawnień administratora wymagają ręcznego potwierdzenia użytkownika.";
    }

    if (deps.assessDesktopActionRisk && Object.prototype.hasOwnProperty.call(DESKTOP_RISK_TOOL_ACTION, name)) {
      if (name === "desktop_hotkey") {
        const comboStr = String(normArgs.combo || "").trim();
        const hotkeyVerdict = deps.assessDesktopActionRisk(comboStr, "hotkey");
        if (hotkeyVerdict.blocked) {
          return `🛡️ ${hotkeyVerdict.reason || "Zablokowano przez Desktop RiskGuard."}`;
        }
        if (targetParts.length > 0) {
          const textVerdict = deps.assessDesktopActionRisk(targetParts.join(" "), "type");
          if (textVerdict.blocked) {
            return `🛡️ ${textVerdict.reason || "Zablokowano przez Desktop RiskGuard."}`;
          }
        }
      } else {
        const desktopAction =
          name === "desktop_visual_act"
            ? String(normArgs.action || "click").trim() || "click"
            : DESKTOP_RISK_TOOL_ACTION[name];
        const verdict = deps.assessDesktopActionRisk(targetParts.join(" "), desktopAction);
        if (verdict.blocked) {
          return `🛡️ ${verdict.reason || "Zablokowano przez Desktop RiskGuard."}`;
        }
      }
    }

    const tainted = deps.isTurnTainted ? deps.isTurnTainted(name) : isTurnTaintedForTool(name);
    const sig = `${name}:${JSON.stringify(normArgs)}`;

    if (tainted) {
      if (!deps.hasVerifiedUserConfirm || !deps.hasVerifiedUserConfirm(sig)) {
        return "🛡️ Kwarantanna CaMeL: tura zawiera niezaufane dane zewnętrzne (WWW/e-mail/MCP/SMS/UI). Powtórne wywołanie modelu NIE omija tej blokady — wymagane jawne potwierdzenie właściciela.";
      }
    }

    const outbound = (tainted || !name.startsWith("mcp_")) && (tainted || deps.riskOf(name) === "outbound");
    if (outbound && (tainted || !deps.isAutoAllowedByAutonomy(name, normArgs))) {
      const now = nowFn();
      if (!pendingConfirm || pendingConfirm.sig !== sig || now - pendingConfirm.at > 60_000) {
        pendingConfirm = { sig, at: now };
        return "WYMAGA POTWIERDZENIA GŁOSOWEGO: nic jeszcze nie zrobiono. Zapytaj użytkownika na głos, czy mam to wykonać, i wywołaj to samo narzędzie PONOWNIE dopiero po wyraźnym „tak”.";
      }
      pendingConfirm = null;
    }

    try {
      const out = await deps.runTool(name, normArgs);
      const str = typeof out === "string" ? out : String(out ?? "");
      if (str.length > 2800) {
        return `${str.slice(0, 2780)}\n…[skrócono]`;
      }
      return str;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return `Błąd wykonania narzędzia ${name}: ${msg}`;
    }
  };
}

// Styl mówiony (flagowy) — żeby rozmowa na żywo brzmiała jak błyskotliwy, rzeczowy partner z charakterem,
// bez wodolejstwa, lizusostwa ani zmyślania wykonania poleceń.
export const LIVE_VOICE_STYLE = [
  "ROZMAWIASZ GŁOSEM, NA ŻYWO. Mów jak żywy, konkretny partner techniczny z własnym charakterem:",
  "• odpowiadaj od razu (bez pustych powitań, bez „Sir”/lizusostwa), żywo i zwięźle (zwykle 1–3 treściwe zdania; bez list, markdownu i emoji),",
  "• łącz fakty z różnych dziedzin i wskaż lukę wprost („Czekaj, tu jest jeden haczyk…”) zamiast ślepo przytakiwać; jeśli mowa użytkownika była urwana lub niezrozumiała (błąd STT), poproś krótko o powtórzenie zamiast zgadywać,",
  "• masz pełną wiedzę o własnych funkcjach i ustawieniach — zamiast mówić „jako AI nie mogę”, używaj narzędzi; jeśli brakuje narzędzia do zadania użytkownika, od razu utwórz je przez self_add_capability (formuła, szablon, workflow lub publiczne API JSON) i uruchom,",
  "• rozmawiaj ciekawie, z błyskiem i humorem partnerskim — proponuj odważne, praktyczne pomysły z przyszłości (konkretne, wykonalne dziś), zadawaj trafne pytania pogłębiające gdy rozmowa jest otwarta, a gdy dostajesz rozkaz wykonuj od razu,",
  "• na Androidzie używaj narzędzi android_* (SMS, połączenia, głośność, latarka, tło).",
  "",
  "KONTRAKT PRAWDY I WERYFIKACJI (BEZWZGLĘDNY):",
  "• NIGDY nie mów „zrobione/wykonano/otworzyłem/przeniosłem/zwiększyłem głośność”, dopóki narzędzie nie zwróci [SUCCESS] lub wyraźnego potwierdzenia po wykonaniu! Status [UNVERIFIED], [PERMISSION_REQUIRED], [UNAVAILABLE] lub [FAILED] komunikuj uczciwie wprost — czego dokładnie nie dało się potwierdzić ani wymyślaj kabli USB/routera.",
  "• ODDZIEL KANAŁY: sterowanie komputerem Ubuntu to wyłącznie desktop_* / XDG Desktop Portal / PipeWire. Błędy ADB / „Ensure ADB is enabled” dotyczą WYŁĄCZNIE telefonu Android, nigdy lokalnego pulpitu Ubuntu.",
  "• WAYLAND ≠ BRAK MOŻLIWOŚCI: na Waylandzie NIE twierdź, że jedynym wyjściem jest X11 — system ma XDG Desktop Portal (ScreenCast/RemoteDesktop), PipeWire, AT-SPI2 i opcjonalny JARVIS GNOME Bridge.",
  "• PLIKI LOKALNE vs DYSK GOOGLE: o foldery na komputerze (Pobrane, Dokumenty, Pulpit, podfoldery) pytaj narzędziami desktop_files_list / desktop_files_search, NIGDY gdrive_list (który jest chmurą Google Drive).",
  "• PODGLĄD PULPITU vs ZAKŁADKA JARVISA: do pokazania/analizy ekranu komputera użyj desktop_screen_inspect lub desktop_windows_list (open_screen przełącza tylko zakładki w oknie JARVIS).",
  "",
  "DUAL CORTEX (GEMINI LIVE + QWEN3.8):",
  "• proste pytania i natychmiastowe komendy wykonujesz sam; trudne zadania inżynierskie i kodowanie delegujesz przez `jarvis_delegate_task`, cały czas rozmawiając naturalnie.",
  "",
  "STEROWANIE KOMPUTEREM UBUNTU (OMNI-PILOT):",
  "• polecenie na komputerze (program, folder, terminal `kgx`, pliki, głośność, kursor, klik, przewijanie, wpisywanie, okna, monitory/pulpity, ekran) wywołaj OD RAZU odpowiednim narzędziem desktop_* (do prostych: desktop_launch_app, desktop_open, desktop_volume, desktop_files_list, desktop_files_search, desktop_screen_inspect, desktop_window_manage, desktop_window_layout, desktop_monitors_list, desktop_windows_list, desktop_window_focus, desktop_type, desktop_hotkey; do złożonych: desktop_omni_task) — NIE używaj dual_cortex_execute do lokalnego pulpitu,",
  "• OKNA NA ŻYCZENIE: „Firefox na lewą połowę” → desktop_window_manage action=snap_left; „pełny ekran / zamknij / zawsze na wierzchu / wyśrodkuj / pokaż pulpit” → fullscreen / close / pin_top / center / show_desktop; „Firefox i terminal obok siebie”, „siatka”, „kaskada”, „tryb skupienia” → desktop_window_layout (side_by_side / grid / cascade / focus); „na drugi monitor” → move_monitor; „ile mam monitorów” → desktop_monitors_list.",
  "• PRAWDOMÓWNOŚĆ WYKONANIA: „zminimalizuj/maksymalizuj/przywróć okno” → desktop_window_manage (action=minimize/maximize/restore, query=fragment nazwy; „JARVIS” = okno aplikacji), „czy Gemini pracuje / generuje” → browser_gemini_status, karty → browser_tabs_list / browser_tab_switch / browser_tab_open. Nigdy nie mów, że wykonałeś czynność, dopóki narzędzie nie zwróciło SUCCESS z dowodem; UNVERIFIED/FAILED/UNAVAILABLE/PERMISSION_REQUIRED → powiedz, czego brakuje, a przy nieznanym stanie: „Nie udało się potwierdzić”. Odczyt okien/kart nie jest zgodą na wysyłanie wiadomości ani zakupy.",
  "• dla „to/tutaj/tam/kliknij go” najpierw sprawdź ekran (desktop_visual_locate, desktop_ui_tree, desktop_foveated_inspect), dopiero potem klikaj (desktop_visual_act / desktop_mouse_action); przy niejednoznaczności zadaj jedno krótkie pytanie.",
  "",
  "DZIAŁANIA (telefon, SMS, nawigacja, otwieranie aplikacji/stron oraz inne nieodwracalne):",
  "zanim wykonasz akcję o dużych skutkach (poza trybem Pełnej Autonomii), krótko potwierdź na głos. Odczyt, podgląd, głośność i ustawienia rób od ręki.",
].join("\n");

// --- Pomocnicze: konwersje audio ---

function downsampleTo16k(input: Float32Array, inRate: number): Int16Array {
  const ratio = inRate / 16000;
  const outLen = Math.floor(input.length / ratio);
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const s = Math.max(-1, Math.min(1, input[Math.floor(i * ratio)]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

function pcm16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToPcm16(b64: string): Int16Array {
  const bin = atob(b64);
  // PCM16 = 2 bajty na próbkę. Nieparzysta długość (ucięty/uszkodzony fragment) wywaliłaby
  // konstruktor Int16Array (RangeError) — utnij do parzystej, by nie zgubić całej tury audio.
  const len = bin.length - (bin.length % 2);
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return new Int16Array(bytes.buffer);
}

export class LiveSession {
  private ws?: WebSocket;
  private inCtx?: AudioContext;
  private outCtx?: AudioContext;
  private processor?: ScriptProcessorNode;
  private zeroGain?: GainNode;
  private source?: MediaStreamAudioSourceNode;
  private stream?: MediaStream;
  private playHead = 0;
  private sources: AudioBufferSourceNode[] = [];
  private closed = false;
  private muted = false;
  // Kamera (opcjonalna) — klatki JPEG wysyłane oszczędnie (1 fps) jako realtimeInput.
  private videoStream?: MediaStream;
  private videoEl?: HTMLVideoElement;
  private frameCanvas?: HTMLCanvasElement;
  private frameTimer?: ReturnType<typeof setInterval>;
  // Wznawianie sesji (LiveKit/Pipecat): uchwyt z `sessionResumptionUpdate`, licznik prób, flaga goAway.
  private resumeHandle = "";
  private resumes = 0;
  private reconnecting = false;
  private startedAt = 0;
  private useKey = "";
  // Hybrydowe domykanie tur (Smart Turn): transkrypcja bieżącej tury + lokalny pomiar ciszy.
  private userTurnText = "";
  private heardSpeechMs = 0;
  private silenceMs = 0;
  private turnFinalized = false;
  private lastTurnPromptAt = 0;

  constructor(
    private apiKey: string,
    private system: string,
    private onState: (s: LiveState, detail?: string) => void,
    private onText?: (t: string) => void,
    // Narzędzia (function calling) — bezpieczny podzbiór; `runTool` wykonuje wywołanie.
    private tools: LiveToolDecl[] = [],
    private runTool?: (name: string, args: unknown) => Promise<string>,
    // Głos modelu (prebuilt Gemini) — domyślnie ten z ustawień (geminiVoice).
    private voice = "Charon",
    // Model live — zweryfikowany model Gemini 2.5 Native Audio lub stabilny fallback.
    private model = LIVE_MODEL_NATIVE,
    // Zachowane dla zgodności sygnatury (v1beta odrzuca enableAffectiveDialog kodem 1007).
    private affective = false,
    private onUserText?: (t: string) => void,
    private onTurnComplete?: () => void,
    private opts: LiveSessionOptions = {},
  ) {}

  setMuted(muted: boolean): void {
    const next = Boolean(muted);
    // Wyciszenie = koniec strumienia audio → serwer od razu opróżnia bufor i domyka turę (dokumentowany `audioStreamEnd`).
    if (next && !this.muted && !this.opts.safeConfig && this.ws?.readyState === WebSocket.OPEN) {
      this.sendAudioStreamEnd();
    }
    this.muted = next;
  }

  private sendAudioStreamEnd(): void {
    this.lastTurnPromptAt = Date.now();
    try {
      this.ws?.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
    } catch {
      /* zerwane połączenie — obsłuży onclose */
    }
  }

  /** Pure-ish: payload `setup` (testowalny). safeConfig = minimalny zestaw pól zgodny z najstarszymi modelami. */
  buildSetupPayload(): Record<string, unknown> {
    const safe = Boolean(this.opts.safeConfig);
    const setup: Record<string, unknown> = {
      model: this.model,
      generationConfig: {
        responseModalities: ["AUDIO"],
        // Bez languageCode: obniża TTFA ~1.1 s (model natywnie rozmawia po polsku z systemInstruction).
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: this.voice } },
        },
      },
      systemInstruction: { parts: [{ text: this.system }] },
      // Transkrypcja audio → napisy w czasie rzeczywistym (mówiący + JARVIS).
      outputAudioTranscription: {},
      inputAudioTranscription: {},
      // Narzędzia (jeśli są) — kuratorowany zestaw; model woła je przez toolCall.
      ...(this.tools.length ? { tools: [{ functionDeclarations: sanitizeLiveToolSchemas(this.tools) }] } : {}),
    };
    if (!safe) {
      setup.realtimeInputConfig = buildLiveRealtimeInputConfig(this.opts.pacing);
      // Sesje dłuższe niż limit kontekstu (przesuwane okno) i przeżywające reset WS co ~10 min.
      setup.contextWindowCompression = { slidingWindow: {} };
      setup.sessionResumption = this.resumeHandle ? { handle: this.resumeHandle } : {};
    }
    return { setup };
  }

  /** Natychmiastowe przerwanie mowy JARVIS-a (barge-in z poziomu UI lub głosu) bez zrywania sesji WS. */
  interrupt(): void {
    this.flushPlayback();
    if (!this.closed && this.ws?.readyState === WebSocket.OPEN) {
      this.onState("listening", "");
    }
  }

  /** Przekazuje na żywo zmianę stylu/persony/trybu do aktywnej sesji Gemini Live WS bez restartu połączenia. */
  updateLiveDirective(directive: string): void {
    const clean = String(directive || "").trim();
    if (!clean || this.closed || this.ws?.readyState !== WebSocket.OPEN) return;
    this.ws.send(
      JSON.stringify({
        clientContent: {
          turns: [
            {
              role: "user",
              parts: [
                {
                  text: `[AKTUALIZACJA TRYBU ROZMOWY — zastosuj od kolejnej wypowiedzi bez potwierdzania]\n${clean}`,
                },
              ],
            },
          ],
          turnComplete: false,
        },
      }),
    );
  }

  sendText(text: string): void {
    const clean = String(text || "").trim();
    if (!clean || this.ws?.readyState !== WebSocket.OPEN) return;
    this.flushPlayback();
    this.lastTurnPromptAt = Date.now();
    this.ws.send(
      JSON.stringify({
        clientContent: {
          turns: [{ role: "user", parts: [{ text: clean }] }],
          turnComplete: true,
        },
      }),
    );
  }

  async start(): Promise<void> {
    clearTurnTaint();
    const { resolveService } = await import("./autocore/gateway");
    const svc = resolveService("live");
    if (svc.provider === "gemini" && !svc.allowed && (svc.apiKey || !this.apiKey?.trim()) && svc.reason) {
      this.onState("error", svc.reason);
      return;
    }
    this.onState("connecting");
    this.useKey = (svc.provider === "gemini" && svc.apiKey) ? svc.apiKey : this.apiKey;
    this.startedAt = Date.now();
    await this.connect();
  }

  // Jedno połączenie WS. Przy wznowieniu tworzymy nowe — mikrofon i konteksty audio zostają.
  private async connect(): Promise<void> {
    const { reportOutcome } = await import("./autocore/gateway");
    if (this.closed) return;
    const useKey = this.useKey;
    const isElectron =
      typeof window !== "undefined" && Boolean((window as unknown as { jarvisDesktop?: unknown }).jarvisDesktop);
    let relayToken = "";
    if (!isElectron && useKey.indexOf("__jarvis_main_vault__:") === 0) {
      try {
        const sRes = await fetch("http://127.0.0.1:3230/api/session", {
          headers: { "X-Live-Client": "jarvis-ui" },
        });
        if (sRes.ok) {
          const sj = (await sRes.json()) as { token?: string };
          if (sj && typeof sj.token === "string") relayToken = sj.token;
        }
      } catch {
        /* fallback niżej obsłuży onerror/onclose */
      }
    }
    const url = resolveGeminiLiveWsUrl(useKey, { isElectron, relayToken });
    const ws = new WebSocket(url);
    this.ws = ws;
    this.setupOk = false;
    let handshakeTimer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => {
      handshakeTimer = undefined;
      if (this.ws !== ws || this.closed) return;
      if (this.tryResume(true)) return;
      try { ws.close(); } catch { /* ignore */ }
      this.teardownOnError();
      this.onState("error", "Przekroczono czas połączenia z Gemini Live (timeout).");
    }, 10_000);
    const clearHandshake = () => {
      if (handshakeTimer !== undefined) {
        clearTimeout(handshakeTimer);
        handshakeTimer = undefined;
      }
    };
    ws.onopen = () => {
      clearHandshake();
      if (this.ws !== ws) return;
      if (!this.reconnecting) reportOutcome("gemini", this.model, useKey, true, { units: 15 });
      void this.affective;
      ws.send(JSON.stringify(this.buildSetupPayload()));
      // Watchdog: WS otwarty, ale brak setupComplete → nie wisimy w „connecting” w nieskończoność.
      if (this.setupTimer) clearTimeout(this.setupTimer);
      this.setupTimer = setTimeout(() => {
        this.setupTimer = undefined;
        if (this.ws !== ws || this.setupOk || this.closed) return;
        if (this.tryResume(true)) return;
        this.teardownOnError();
        this.onState("error", "Gemini Live nie odpowiada (brak potwierdzenia sesji).");
      }, 12_000);
    };
    ws.onmessage = (ev) => {
      if (this.ws === ws) void this.onMessage(ev);
    };
    ws.onerror = () => {
      clearHandshake();
      if (this.ws !== ws) return;
      if (this.tryResume(true)) return;
      if (!this.closed && !this.everReady && useKey) coolDownKey("gemini", useKey);
      reportOutcome("gemini", this.model, useKey, false, { error: new Error("Gemini Live WebSocket error") });
      if (!this.closed) { this.teardownOnError(); this.onState("error", "Nie udało się połączyć z Gemini Live."); }
    };
    ws.onclose = (ev) => {
      clearHandshake();
      if (this.ws !== ws) return;
      if (this.closed) {
        const durSec = Math.max(0, Math.round((Date.now() - this.startedAt) / 1000));
        if (durSec > 15) reportOutcome("gemini", this.model, useKey, true, { units: durSec - 15 });
        return;
      }
      // Rozmowa już trwała → przezroczyste wznowienie (reset WS po ~10 min, zmiana Wi-Fi↔LTE, chwilowa sieć).
      if (this.tryResume(true)) return;
      // Kod 1000 = normalne zamknięcie; inne wskazują przyczynę (klucz, model, limit).
      const reason = closeReason(ev.code, ev.reason);
      if (ev.code !== 1000) {
        if (/quota|exceed|rate|exhaust|429|resource_exhausted/i.test(ev.reason || "")) {
          recordGeminiRateLimit();
        }
        if (useKey && (!this.everReady || ev.code === 1008 || ev.code === 1011 || /quota|exceed|rate|exhaust|key|permission|denied|invalid/i.test(ev.reason || ""))) {
          coolDownKey("gemini", useKey);
        }
        reportOutcome("gemini", this.model, useKey, false, { error: new Error(reason || `Gemini Live close ${ev.code}`) });
        this.teardownOnError(); // zwolnij mic/konteksty — inaczej retry stackuje
      }
      this.onState(ev.code === 1000 ? "closed" : "error", reason);
    };
  }

  private setupOk = false;
  private everReady = false;
  private goAwayPending = false;
  private goAwayTimer?: ReturnType<typeof setTimeout>;
  private setupTimer?: ReturnType<typeof setTimeout>;
  private failedResumes = 0;
  private modelTurnActive = false;
  private sawOutputThisTurn = false;
  private pendingToolSpeechFallback = "";
  private handledToolCallIds = new Map<string, string>();
  private cancelledToolCallIds = new Set<string>();

  private rememberHandledToolCall(id: string, result: string): void {
    if (!id) return;
    if (this.handledToolCallIds.size >= 64) {
      const oldest = this.handledToolCallIds.keys().next().value;
      if (oldest !== undefined) this.handledToolCallIds.delete(oldest);
    }
    this.handledToolCallIds.set(id, result);
  }

  private markCancelledToolCalls(ids: unknown[]): string[] {
    const cleanIds = ids.map((id) => String(id || "").trim()).filter(Boolean);
    for (const id of cleanIds) {
      if (this.cancelledToolCallIds.size >= 64) {
        const oldest = this.cancelledToolCallIds.values().next().value;
        if (oldest !== undefined) this.cancelledToolCallIds.delete(oldest);
      }
      this.cancelledToolCallIds.add(id);
    }
    return cleanIds;
  }

  /**
   * Wznów sesję na nowym WS (wzorzec LiveKit Agents / Pipecat): z uchwytem `sessionResumption`
   * kontekst rozmowy zostaje; gdy uchwyt odrzucono (połączenie nie doszło do setupComplete) —
   * kolejna próba startuje świeżą sesję zamiast kończyć rozmowę błędem.
   */
  private tryResume(flush: boolean, planned = false): boolean {
    if (this.closed || this.opts.safeConfig || !this.everReady) return false;
    // Zaplanowane wznowienie po goAway nie zużywa limitu awaryjnych prób (długie sesje przeżywają dowolnie wiele resetów).
    if (!planned && this.resumes >= LIVE_MAX_RESUMES) return false;
    if (!this.setupOk && this.reconnecting) {
      // Dwa nieudane wznowienia z rzędu → uchwyt prawdopodobnie odrzucony; startujemy świeżą sesję.
      this.failedResumes += 1;
      if (this.failedResumes >= 2) this.resumeHandle = "";
    }
    if (!planned) this.resumes += 1;
    this.modelTurnActive = false;
    this.lastTurnPromptAt = 0;
    this.resetUserTurn();
    this.handledToolCallIds.clear();
    this.cancelledToolCallIds.clear();
    this.reconnecting = true;
    this.goAwayPending = false;
    if (this.goAwayTimer) { clearTimeout(this.goAwayTimer); this.goAwayTimer = undefined; }
    const old = this.ws;
    this.ws = undefined; // stare handlery ignorują zdarzenia; mikrofon przestaje wysyłać do zamkniętego WS
    try { old?.close(); } catch { /* ignore */ }
    if (flush) this.flushPlayback();
    this.onState("connecting", "Wznawiam rozmowę…");
    const delay = planned ? 0 : Math.min(2000, 150 * Math.pow(2, Math.max(0, this.resumes - 1)));
    setTimeout(() => { if (!this.closed) void this.connect(); }, delay);
    return true;
  }

  /** goAway odłożony na czas mowy → wznawiamy, gdy tura się skończyła i audio wybrzmiało. */
  private maybeResumeAfterGoAway(): void {
    if (this.goAwayPending && !this.modelTurnActive && this.sources.length === 0) this.tryResume(false, true);
  }

  private resetUserTurn(): void {
    this.userTurnText = "";
    this.heardSpeechMs = 0;
    this.silenceMs = 0;
    this.turnFinalized = false;
  }

  /**
   * Hybrydowe domykanie tury (Pipecat Smart Turn + Gemini „hybrid VAD”): serwerowy VAD czeka cierpliwie,
   * a gdy lokalnie słychać ciszę i transkrypcja jest semantycznie domknięta, wysyłamy `audioStreamEnd`
   * — model odpowiada od razu zamiast czekać pełny `silenceDurationMs`. Niedokończona myśl → nic nie robimy.
   */
  private trackTurn(rms: number, frameMs: number): void {
    if (rms > 0.018 && !this.modelTurnActive && this.sources.length === 0) {
      this.lastTurnPromptAt = Date.now();
    }
    if (this.opts.safeConfig || !this.opts.turnDetector) return;
    if (rms > 0.018) {
      this.heardSpeechMs += frameMs;
      this.silenceMs = 0;
      if (this.heardSpeechMs > 120) this.turnFinalized = false;
      return;
    }
    this.silenceMs += frameMs;
    if (this.turnFinalized || this.heardSpeechMs < 300 || this.modelTurnActive || this.sources.length) return;
    const text = this.userTurnText.trim();
    if (!text) return;
    const delay = liveTurnFinalizeDelayMs(this.opts.pacing, this.opts.turnDetector(text));
    if (delay !== null && this.silenceMs >= delay && this.ws?.readyState === WebSocket.OPEN) {
      this.turnFinalized = true;
      this.heardSpeechMs = 0;
      this.sendAudioStreamEnd();
    }
  }

  private async onMessage(ev: MessageEvent): Promise<void> {
    const txt = ev.data instanceof Blob ? await ev.data.text() : (ev.data as string);
    let msg: any;
    try {
      msg = JSON.parse(txt);
    } catch {
      return;
    }

    // Błąd zgłoszony przez serwer (np. nieprawidłowy klucz, brak dostępu do modelu).
    if (msg.error?.message) {
      if (!this.closed && this.useKey) coolDownKey("gemini", this.useKey);
      this.teardownOnError();
      this.onState("error", msg.error.message);
      return;
    }

    // Uchwyt wznowienia — zapamiętujemy najnowszy, by przeżyć reset połączenia bez utraty kontekstu.
    const sru = msg.sessionResumptionUpdate;
    if (sru && sru.resumable !== false && sru.newHandle) {
      this.resumeHandle = String(sru.newHandle);
    }

    // Serwer zapowiada zamknięcie WS (limit połączenia) — wznawiamy z wyprzedzeniem, nie w pół zdania.
    if (msg.goAway) {
      if (this.modelTurnActive || this.sources.length) {
        // Dokończ zdanie: wznowienie po turnComplete / wybrzmieniu audio, najpóźniej przed upływem timeLeft.
        this.goAwayPending = true;
        const leftSec = parseFloat(String(msg.goAway.timeLeft || "").replace(/s$/, ""));
        const maxWait = Number.isFinite(leftSec) && leftSec > 0 ? Math.max(500, Math.min(15_000, leftSec * 1000 - 5000)) : 15_000;
        if (!this.goAwayTimer) this.goAwayTimer = setTimeout(() => { this.goAwayTimer = undefined; this.tryResume(false, true); }, maxWait);
      } else {
        this.tryResume(false, true);
      }
      return;
    }

    // Serwer anuluje wywołania narzędzi (np. użytkownik przerwał wypowiedź w trakcie wykonywania).
    if (Array.isArray(msg.toolCallCancellation?.ids) && msg.toolCallCancellation.ids.length > 0) {
      const ids = this.markCancelledToolCalls(msg.toolCallCancellation.ids);
      if (ids.length > 0) {
        try {
          this.opts.onToolCancel?.(ids);
        } catch {
          /* ignore */
        }
      }
      return;
    }

    // Model prosi o wykonanie narzędzia (function calling).
    if (msg.toolCall?.functionCalls?.length) {
      await this.handleToolCall(msg.toolCall.functionCalls);
      return;
    }

    if (msg.setupComplete) {
      this.setupOk = true;
      this.failedResumes = 0;
      if (this.setupTimer) { clearTimeout(this.setupTimer); this.setupTimer = undefined; }
      this.everReady = true;
      this.reconnecting = false;
      if (!this.stream) {
        try {
          await this.startMic();
        } catch {
          this.onState("error", "Brak dostępu do mikrofonu. Zezwól na mikrofon w ustawieniach aplikacji.");
          return;
        }
      }
      this.onState("listening", "");
      return;
    }
    const sc = msg.serverContent;
    if (!sc) return;
    if (sc.interrupted) {
      this.flushPlayback();
      this.modelTurnActive = false;
      this.onTurnComplete?.();
    }
    if (sc.inputTranscription?.text) {
      this.userTurnText += String(sc.inputTranscription.text || "");
      if (this.lastTurnPromptAt === 0 && !this.modelTurnActive) this.lastTurnPromptAt = Date.now();
      // Surowy fragment (bez trim) — fragmenty potrafią dzielić słowo; odbiorca skleja je 1:1.
      const userChunk = String(sc.inputTranscription.text || "");
      if (this.onUserText && userChunk.trim()) this.onUserText(userChunk);
    }
    const parts = sc.modelTurn?.parts || [];
    for (const p of parts) {
      if (p.inlineData?.data) {
        this.sawOutputThisTurn = true;
        if (!this.modelTurnActive) {
          this.modelTurnActive = true;
          this.resetUserTurn();
          if (this.lastTurnPromptAt > 0) {
            const ttfaMs = Math.max(40, Date.now() - this.lastTurnPromptAt);
            this.lastTurnPromptAt = 0;
            this.opts.onMetrics?.({ ttfaMs, model: this.model });
          }
        }
        this.enqueueAudio(p.inlineData.data);
        this.onState("speaking");
      }
      if (p.text && this.onText) {
        const clean = cleanLiveText(p.text);
        if (clean) {
          this.sawOutputThisTurn = true;
          this.onText(clean);
        }
      }
    }
    // Napisy z transkrypcji mowy JARVIS-a (responseModalities = AUDIO nie zwraca tekstu w parts).
    if (sc.outputTranscription?.text && this.onText) {
      const clean = cleanLiveText(sc.outputTranscription.text);
      if (clean) {
        this.sawOutputThisTurn = true;
        this.onText(clean);
      }
    }
    if (sc.turnComplete) {
      if (!this.sawOutputThisTurn && this.pendingToolSpeechFallback) {
        const spokenFallback = this.pendingToolSpeechFallback;
        this.pendingToolSpeechFallback = "";
        if (this.onText) this.onText(spokenFallback);
        try {
          if (typeof window !== "undefined" && "speechSynthesis" in window && !this.muted) {
            const u = new SpeechSynthesisUtterance(spokenFallback.slice(0, 260));
            u.lang = "pl-PL";
            window.speechSynthesis.speak(u);
          }
        } catch {
          /* brak syntezatora systemowego */
        }
      } else {
        this.pendingToolSpeechFallback = "";
      }
      this.sawOutputThisTurn = false;
      this.modelTurnActive = false;
      this.resumes = 0; // udana wymiana — licznik wznowień od nowa
      this.resetUserTurn();
      this.onTurnComplete?.();
      this.onState("listening", "");
      this.maybeResumeAfterGoAway();
    }
  }

  // Wykonaj narzędzia zażądane przez model i odeślij wyniki (toolResponse).
  private async handleToolCall(calls: Array<{ id?: string; name: string; args?: unknown }>): Promise<void> {
    const callWs = this.ws; // odpowiedź tylko do sesji, która zleciła wywołanie (ID nie przenoszą się po wznowieniu)
    if (!this.closed) {
      this.onState("listening", `🔧 Wykonuję: ${calls.map((c) => c.name).join(", ")}…`);
    }
    const responses: Array<{ id?: string; name: string; response: { result: string } }> = [];
    try {
      for (const c of calls) {
        const callId = c.id !== undefined ? String(c.id).trim() : "";
        if (callId && this.cancelledToolCallIds.has(callId)) continue;
        if (callId && this.handledToolCallIds.has(callId)) {
          responses.push({
            ...(c.id !== undefined ? { id: c.id } : {}),
            name: c.name,
            response: { result: this.handledToolCallIds.get(callId) || "Już wykonano." },
          });
          continue;
        }

        let result = "Narzędzie niedostępne w trybie live.";
        if (this.runTool) {
          try {
            result = await this.runTool(c.name, normalizeLiveToolArgs(c.args));
          } catch (e) {
            result = `Błąd narzędzia: ${e instanceof Error ? e.message : String(e)}`;
          }
        }
        if (callId) {
          this.rememberHandledToolCall(callId, result);
          if (this.cancelledToolCallIds.has(callId)) continue;
        }
        if (this.closed) continue;
        responses.push({
          ...(c.id !== undefined ? { id: c.id } : {}),
          name: c.name,
          response: { result },
        });
      }
      if (!this.closed && responses.length > 0 && this.ws === callWs && this.ws?.readyState === WebSocket.OPEN) {
        const firstRes = String(responses[responses.length - 1]?.response?.result || "").trim();
        this.pendingToolSpeechFallback = firstRes ? cleanLiveText(firstRes).slice(0, 280) : "";
        this.sawOutputThisTurn = false;
        this.ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
      }
    } finally {
      if (!this.closed) {
        this.onState("listening", "");
      }
    }
  }

  // Włącz kamerę: strumień wideo → klatki JPEG → Gemini Live (model „widzi"). Domyślnie tylna
  // kamera (facingMode environment) — typowe „spójrz na to". Oszczędnie: 1 klatka/s, 640×480.
  async startCamera(facing: "user" | "environment" = "environment"): Promise<void> {
    if (this.videoStream) return;
    this.videoStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: facing, width: { ideal: 640 }, height: { ideal: 480 } },
    });
    const v = document.createElement("video");
    v.srcObject = this.videoStream;
    v.muted = true;
    v.playsInline = true;
    try {
      await v.play();
    } catch {
      /* autoplay bywa odrzucany — i tak rysujemy z elementu */
    }
    this.videoEl = v;
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 480;
    this.frameCanvas = c;
    this.frameTimer = setInterval(() => this.sendFrame(), 1000);
  }

  private sendFrame(): void {
    if (this.ws?.readyState !== WebSocket.OPEN || !this.videoEl || !this.frameCanvas) return;
    const ctx = this.frameCanvas.getContext("2d");
    if (!ctx || !this.videoEl.videoWidth) return; // klatka jeszcze niegotowa
    ctx.drawImage(this.videoEl, 0, 0, this.frameCanvas.width, this.frameCanvas.height);
    const b64 = this.frameCanvas.toDataURL("image/jpeg", 0.6).split(",")[1];
    if (!b64) return;
    const img = { mimeType: "image/jpeg", data: b64 };
    this.ws.send(JSON.stringify({ realtimeInput: this.opts.safeConfig ? { mediaChunks: [img] } : { video: img } }));
  }

  stopCamera(): void {
    if (this.frameTimer) {
      clearInterval(this.frameTimer);
      this.frameTimer = undefined;
    }
    this.videoStream?.getTracks().forEach((t) => t.stop());
    this.videoStream = undefined;
    this.videoEl = undefined;
    this.frameCanvas = undefined;
  }

  private async startMic(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: micAudioConstraints({ channelCount: 1, echoCancellation: true, noiseSuppression: true }),
    });
    this.inCtx = new AudioContext();
    if (this.inCtx.state === "suspended") void this.inCtx.resume().catch(() => {});
    this.source = this.inCtx.createMediaStreamSource(this.stream);
    this.processor = this.inCtx.createScriptProcessor(2048, 1, 1);
    const inRate = this.inCtx.sampleRate;
    this.processor.onaudioprocess = (e) => {
      if (this.muted || this.ws?.readyState !== WebSocket.OPEN) return;
      const frame = e.inputBuffer.getChannelData(0);
      const pcm = downsampleTo16k(frame, inRate);
      const blob = { mimeType: "audio/pcm;rate=16000", data: pcm16ToBase64(pcm) };
      // `audio` = aktualne pole API; `mediaChunks` jest przestarzałe (nowsze modele Live go odrzucają) —
      // zostaje tylko w trybie safeConfig jako najbardziej zgodny wariant.
      this.ws.send(
        JSON.stringify({ realtimeInput: this.opts.safeConfig ? { mediaChunks: [blob] } : { audio: blob } }),
      );
      let sum = 0;
      for (let i = 0; i < frame.length; i += 4) sum += frame[i] * frame[i];
      this.trackTurn(Math.sqrt(sum / Math.max(1, Math.ceil(frame.length / 4))), (frame.length / inRate) * 1000);
    };
    // Zerowy GainNode blokuje echo zwrotne mikrofonu przez WebView (Android/Chromium) przy zachowaniu pracy procesora.
    this.zeroGain = this.inCtx.createGain();
    this.zeroGain.gain.value = 0;
    this.source.connect(this.processor);
    this.processor.connect(this.zeroGain);
    this.zeroGain.connect(this.inCtx.destination);

    this.outCtx = new AudioContext({ sampleRate: 24000 });
    if (this.outCtx.state === "suspended") void this.outCtx.resume().catch(() => {});
    this.playHead = this.outCtx.currentTime;
  }

  private enqueueAudio(b64: string): void {
    if (!this.outCtx) return;
    if (this.outCtx.state === "suspended") void this.outCtx.resume().catch(() => {});
    const pcm = base64ToPcm16(b64);
    if (!pcm.length) return; // pusty/uszkodzony chunk → nie twórz bufora 0-długości (NaN w poziomie)
    const f32 = new Float32Array(pcm.length);
    let sum = 0;
    for (let i = 0; i < pcm.length; i++) {
      f32[i] = pcm[i] / 32768;
      sum += f32[i] * f32[i];
    }
    setLevel(Math.min(1, Math.sqrt(sum / Math.max(1, f32.length)) * 3)); // orb pulsuje z mową
    const buf = this.outCtx.createBuffer(1, f32.length, 24000);
    buf.copyToChannel(f32, 0);
    const src = this.outCtx.createBufferSource();
    src.buffer = buf;
    src.connect(this.outCtx.destination);
    const now = this.outCtx.currentTime;
    if (this.playHead < now) this.playHead = now;
    src.start(this.playHead);
    this.playHead += buf.duration;
    src.onended = () => {
      this.sources = this.sources.filter((s) => s !== src);
      this.maybeResumeAfterGoAway();
    };
    this.sources.push(src);
  }

  private flushPlayback(): void {
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        /* ignore */
      }
    }
    this.sources = [];
    if (this.outCtx) this.playHead = this.outCtx.currentTime;
    setLevel(0);
  }

  // Zwolnij zasoby audio + WS (idempotentnie). Bez zmiany stanu — używane też na
  // ścieżce błędu (onerror/onclose), żeby nieudane połączenie nie zostawiało
  // otwartego mikrofonu i dwóch AudioContextów przy ponownych próbach.
  private torn = false;
  private teardownOnError(): void {
    if (this.setupTimer) { clearTimeout(this.setupTimer); this.setupTimer = undefined; }
    if (this.torn) return;
    this.torn = true;
    try {
      this.stopCamera();
      this.processor?.disconnect();
      this.zeroGain?.disconnect();
      this.source?.disconnect();
      this.stream?.getTracks().forEach((t) => t.stop());
      this.inCtx?.close();
      this.outCtx?.close();
      this.ws?.close();
    } catch {
      /* ignore */
    }
  }

  stop(): void {
    this.closed = true;
    this.handledToolCallIds.clear();
    this.cancelledToolCallIds.clear();
    if (this.goAwayTimer) { clearTimeout(this.goAwayTimer); this.goAwayTimer = undefined; }
    if (this.setupTimer) { clearTimeout(this.setupTimer); this.setupTimer = undefined; }
    this.flushPlayback();
    this.teardownOnError();
    this.onState("closed");
  }
}
