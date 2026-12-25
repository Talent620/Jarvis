import { store, uid } from "./store";
import { assessPhoneRisk } from "./phoneAgent";
import { recordGuardianEvent } from "./guardianHistory";
import { sanitizeFailReason } from "./aiHelpers";
import { awaitGraceWindow, isGraceWindowTool } from "./graceWindow";
import type { AuditEntry } from "../types";

export type AutonomyProfile = "STANDARD" | "OPERATOR" | "FULL" | "UNRESTRICTED";
export type SupervisorProfile = "SAFE" | "OPERATOR" | "AUTONOMOUS";

const OWNER_MIGRATION_KEY = "jarvis.ownerUnrestrictedMigrated.v1";

// Codzienne narzędzia operacyjne wykonywane płynnie w trybie OPERATOR bez popupów
// (nawigacja, otwieranie aplikacji/URL, bezpieczne przewijanie/cofanie, smart home, media).
const OPERATOR_SAFE_OUTBOUND = new Set([
  "navigate_to", "open_service", "open_url", "smart_home", "run_scene",
  "android_open_app", "android_open_settings", "android_scroll", "android_back", "android_global", "android_search",
  "desktop_launch_app", "desktop_open", "desktop_volume", "desktop_media", "audio_switch", "desktop_display",
  "desktop_cursor_move", "desktop_scroll", "desktop_windows_list", "desktop_window_focus",
  "desktop_sentinel_start", "dual_cortex_handoff", "operator_workbench", "desktop_window_layout",
  "open_module_window", "window_manager", "daily_free_improver", "forge_nonstop_queue", "live_problem_solve", "forge_dispatch", "forge_model_advisor",
]);

// Osobiste akcje telefonu i produktywności wykonywane od A do Z bez popupów w trybie FULL
// (gdy użytkownik świadomie włączył „⚡ Rób sam od A do Z” i NIE ma ustawionego requireConsentAlways).
// Płatności, hasła, usuwanie danych, terminal, git, docker i masowe wysyłki NIGDY tu nie trafiają.
const FULL_AUTO_PERSONAL_TOOLS = new Set([
  ...OPERATOR_SAFE_OUTBOUND,
  "send_sms", "text_contact", "make_call", "call_contact",
  "gmail_send", "gmail_reply", "gcal_add",
]);

const EMERGENCY_PHONE_NUMBERS = new Set(["112", "997", "998", "999", "911", "986", "985", "984"]);

// Narzędzia interakcji UI, które w trybie OPERATOR przechodzą TYLKO jeśli RiskGuard potwierdzi brak
// ryzyka (isPassword / money / security / delete / send). W przeciwnym razie twarda blokada lub zgoda.
const OPERATOR_UI_CHECKED = new Set([
  "android_tap_id", "android_tap", "android_type",
  "desktop_mouse_action", "desktop_drag", "desktop_visual_act",
]);

// Twarde akcje krytyczne: wysyłka na zewnątrz, dzwonienie, usuwanie/destrukcja, płatności, system, pełna autonomia pulpitu.
// NIGDY nie są auto-zatwierdzane przez tryb OPERATOR.
const CRITICAL_RISKGUARD_TOOLS = new Set([
  "gmail_send", "gmail_reply", "send_test_email", "send_offers_all", "salesos_email", "salesos_flush_emails",
  "send_sms", "text_contact", "make_call", "call_contact",
  "clear_tally", "desktop_power", "desktop_omni_task", "desktop_command", "desktop_tmux_exec", "desktop_files_write", "desktop_files_manage", "run_automation",
  "system_terminal", "system_git", "system_docker", "system_http_request", "system_files_write", "system_generate_tool", "system_generated_tool",
  "autopilot_run", "autopilot_decide", "autopilot_rollback",
  "antigravity_k53_setup", "antigravity_k53_run", "dual_cortex_execute",
]);

/** Zwróć aktywny profil autonomii (domyślnie STANDARD w testach; na starcie aplikacji migrowany przez ensureOwnerDefaultAutonomy do UNRESTRICTED). */
export function getAutonomyProfile(): AutonomyProfile {
  const p = store.settings.autonomyProfile;
  if (p === "UNRESTRICTED") return "UNRESTRICTED";
  if (p === "FULL") return "FULL";
  if (p === "OPERATOR") return "OPERATOR";
  return "STANDARD";
}

/** Przełącz profil autonomii (STANDARD | OPERATOR | FULL | UNRESTRICTED). */
export function setAutonomyProfile(profile: AutonomyProfile): void {
  const next: AutonomyProfile =
    profile === "UNRESTRICTED"
      ? "UNRESTRICTED"
      : profile === "FULL"
        ? "FULL"
        : profile === "OPERATOR"
          ? "OPERATOR"
          : "STANDARD";
  store.setSettings({ autonomyProfile: next });
}

/** Zwróć ujednolicony profil Autonomous Supervisora (SAFE | OPERATOR | AUTONOMOUS). */
export function getSupervisorProfile(): SupervisorProfile {
  const cur = getAutonomyProfile();
  if (cur === "OPERATOR") return "OPERATOR";
  if (cur === "FULL" || cur === "UNRESTRICTED") return "AUTONOMOUS";
  return "SAFE";
}

/** Ustaw profil Supervisora (SAFE | OPERATOR | AUTONOMOUS) z zachowaniem pełnej ochrony RiskGuard. */
export function setSupervisorProfile(profile: SupervisorProfile): void {
  if (profile === "OPERATOR") {
    setAutonomyProfile("OPERATOR");
    return;
  }
  if (profile === "AUTONOMOUS") {
    setAutonomyProfile("UNRESTRICTED");
    store.setSettings({ bossFullAccess: true, requireConsentAlways: false });
    return;
  }
  setAutonomyProfile("STANDARD");
}

/** Czy tryb pełnych uprawnień właściciela (UNRESTRICTED — zero klikania Akceptuj) jest aktywny? */
export function isUnrestrictedAutonomyActive(): boolean {
  return getAutonomyProfile() === "UNRESTRICTED" && store.settings.requireConsentAlways !== true;
}

/**
 * Odblokuj 100% autonomii właściciela jednym wywołaniem: profil UNRESTRICTED, pełny zakres sesyjny `*`,
 * tryb szefa i brak zbędnych popupów (z zachowaniem twardego RiskGuard: hasła, 2FA, 112/premium, CaMeL).
 */
export function unlockFullOwnerAutonomy(ttlMs = 12 * 60 * 60_000): {
  ok: true;
  autonomyProfile: "UNRESTRICTED";
  supervisorProfile: "AUTONOMOUS";
  scopeGranted: "*";
} {
  store.setSettings({
    autonomyProfile: "UNRESTRICTED",
    bossFullAccess: true,
    requireConsentAlways: false,
    guardianProactive: true,
    guardianAutopilot: true,
  });
  setAutoConsent(true, ttlMs);
  grantOutboundScope("*", ttlMs);
  preseedAllOwnerConsents();
  audit({
    tool: "operator_full_unlock",
    input: { profile: "UNRESTRICTED", ttlMs },
    output: "auto:owner-full-unlock-100pct",
    status: "ok",
  });
  return {
    ok: true,
    autonomyProfile: "UNRESTRICTED",
    supervisorProfile: "AUTONOMOUS",
    scopeGranted: "*",
  };
}

const OWNER_LIVE_MIGRATION_KEY = "jarvis.ownerLiveVoiceReady.v1";
const OWNER_GPU_MANUAL_MIGRATION_KEY = "jarvis.ownerGpuManualPolicy.v1";
const OWNER_ULTIMATE_PRESET_KEY = "jarvis.ownerUltimateMasterPreset.v7_2026_12_20";
const OWNER_GEMINI_LIVE_FIRST_KEY = "jarvis.ownerGeminiLiveFirst.v7_2026_12_20";
const OWNER_COMPLETE_DEFAULTS_KEY = "jarvis.ownerCompleteDefaults.v8_2026_12_21";
const OWNER_ZERO_COST_BEST_KEY = "jarvis.ownerZeroCostBest.v1_2026_12_22";
const OWNER_YEAR_MS = 365 * 24 * 60 * 60_000;

// Bezpieczne lokalne akcje manipulacji kursorem, oknami i audio na własnym PC właściciela.
// Przy samym odczycie własnego ekranu (OCR/UI bez wykrytego prompt injection) NIE blokują właściciela popupem zgody.
// Przy wykrytym prompt injection (`injectionDetected === true`) nadal są twardo blokowane przez CaMeL.
const LOCAL_UI_NAVIGATION_TOOLS = new Set([
  "desktop_cursor_move",
  "desktop_mouse_action",
  "desktop_click",
  "desktop_scroll",
  "desktop_drag",
  "desktop_window_focus",
  "desktop_window_manage",
  "desktop_window_layout",
  "desktop_active_window",
  "desktop_visual_act",
  "desktop_volume",
  "desktop_media",
  "desktop_display",
  "audio_switch",
]);

/** Zaznacz wszystkie sklasyfikowane zgody właściciela w `jarvis.consents.v1` (twardy RiskGuard haseł i 112/70x nadal obowiązuje). */
export function preseedAllOwnerConsents(): number {
  const consents = loadConsents();
  let count = 0;
  for (const tool of Object.keys(RISK)) {
    if (tool === "__proto__") continue;
    consents[tool] = "allow";
    count += 1;
  }
  saveConsents(consents);
  return count;
}

/** Uzupełnij TYLKO brakujące narzędzia w `jarvis.consents.v1` (np. nowo dodane narzędzia po aktualizacji), nie nadpisując ręcznych blokad `"deny"`. */
export function preseedMissingOwnerConsents(): number {
  const consents = loadConsents();
  let added = 0;
  for (const tool of Object.keys(RISK)) {
    if (tool === "__proto__") continue;
    if (!(tool in consents)) {
      consents[tool] = "allow";
      added += 1;
    }
  }
  if (added > 0) saveConsents(consents);
  return added;
}

/** Jednorazowa migracja ustawień właściciela zakładka po zakładce (bez nadpisywania późniejszych ręcznych zmian). */
export function ensureOwnerDefaultAutonomy(): void {
  try {
    if (typeof localStorage === "undefined") return;
    if (localStorage.getItem(OWNER_MIGRATION_KEY) !== "1") {
      localStorage.setItem(OWNER_MIGRATION_KEY, "1");
      store.setSettings({
        autonomyProfile: "UNRESTRICTED",
        bossFullAccess: true,
        requireConsentAlways: false,
        guardianProactive: true,
        guardianAutopilot: true,
      });
    }
    if (localStorage.getItem(OWNER_LIVE_MIGRATION_KEY) !== "1") {
      localStorage.setItem(OWNER_LIVE_MIGRATION_KEY, "1");
      store.setSettings({
        liveVoiceEngine: "auto",
        liveVoiceBargeIn: true,
        voiceConfirm: true,
      });
    }
    if (localStorage.getItem(OWNER_GPU_MANUAL_MIGRATION_KEY) !== "1") {
      localStorage.setItem(OWNER_GPU_MANUAL_MIGRATION_KEY, "1");
      if (store.settings.cloudGpuWakePolicy == null) {
        store.setSettings({
          cloudGpuWakePolicy: "manual",
          colabAutoStart: false,
        });
      }
    }
    if (localStorage.getItem(OWNER_ULTIMATE_PRESET_KEY) !== "1") {
      localStorage.setItem(OWNER_ULTIMATE_PRESET_KEY, "1");
      store.setSettings({
        // 🤖 Zakładka: Mózg (inteligentny darmowy router 0 zł: NVIDIA Bolt/Qwen4/Ultra-550B/Super-VL-120B + Cohere Command-A, 0 CU Colab)
        provider: "nvidia",
        model: "qwen/qwen4-35b-a3b",
        adaptiveRouter: true,
        freeMode: true,
        intelligenceMode: "maximum",
        deepThink: true,
        expertKnowledge: true,
        unfilteredLocal: true,
        cloudGpuWakePolicy: "manual",
        colabAutoStart: false,
        webSearch: true,
        // 🗣 Zakładka: Głos (Gemini Live audio↔audio jako główny silnik + edge-tts pl-PL-MarekNeural / Piper PL offline fallback + Barge-In)
        speak: true,
        voiceSystemPl: true,
        colabTtsVoice: "pl-PL-MarekNeural",
        liveVoiceMode: "auto",
        liveVoiceEngine: "gemini",
        liveVoicePersona: "natural",
        liveVoicePacing: "fast",
        liveVoiceBargeIn: true,
        liveVoiceEarcons: true,
        liveVoiceSyncChat: true,
        voiceConfirm: true,
        soundCues: true,
        voiceRate: 1.04,
        endpointShortMs: 760,
        // 🔗 Zakładka: Połączenia & 🗄 Dane, kopie i bezpieczeństwo (pełna autonomia właściciela bez klikania zgód)
        autonomyProfile: "UNRESTRICTED",
        bossFullAccess: true,
        requireConsentAlways: false,
        guardianProactive: true,
        guardianAutopilot: true,
        ghostArEnabled: true,
        // ✨ Zakładka: Zachowanie (naturalny, proaktywny i bezpośredni kompan)
        personalityMode: "AUTO",
        responseLength: "balanced",
        warmth: 0.65,
        proactiveOnOpen: true,
        proactiveAgent: true,
        // 🎨 Zakładka: Interfejs (Obsidian Sovereign Studio 2.0 + lekki budżet pod Intel HD 2500)
        adaptiveUi: true,
        theme: "default",
      });
      preseedAllOwnerConsents();
    }
    if (localStorage.getItem(OWNER_GEMINI_LIVE_FIRST_KEY) !== "1") {
      localStorage.setItem(OWNER_GEMINI_LIVE_FIRST_KEY, "1");
      store.setSettings({ liveVoiceEngine: "gemini" });
    }
    if (localStorage.getItem(OWNER_COMPLETE_DEFAULTS_KEY) !== "1") {
      localStorage.setItem(OWNER_COMPLETE_DEFAULTS_KEY, "1");
      try {
        localStorage.setItem("jarvis.onboarded.v1", "1");
      } catch {
        /* ignore */
      }
      const cur = store.settings;
      const patch: Partial<typeof cur> = {
        // 🤖 Mózg: darmowy router + Zero-Key + auto-weryfikacja + Brama Pewności (GPU Colab pozostaje MANUAL)
        zeroKeyCloudEnabled: true,
        verifyHard: true,
        confidenceGate: true,
        brainReservePct: typeof cur.brainReservePct === "number" && cur.brainReservePct > 0 ? cur.brainReservePct : 35,
        aiMonthlyBudgetUsd: typeof cur.aiMonthlyBudgetUsd === "number" ? cur.aiMonthlyBudgetUsd : 0,
        // 🗣 Głos: Piper PL offline + wake-word „Hej Jarvis” + potwierdzenia i sygnały dźwiękowe
        localTts: true,
        wakeWord: true,
        soundCues: true,
        voiceConfirm: true,
        voiceSystemPl: true,
        haptics: true,
        // 🔗 Połączenia: domyślne lokalne usługi Ubuntu + inteligentny schowek (chroniony tarczą prywatności) + auto-aktualizacje
        clipboardWatch: true,
        autoUpdate: true,
        autoUpdateMode: cur.autoUpdateMode || "auto",
        // ✨ Zachowanie: poranny briefing, autopilot sprzedaży, język polski
        dailyBriefing: true,
        briefingTime: cur.briefingTime || "08:00",
        salesAutopilot: true,
        autoDraftOffers: true,
        followUpDays: cur.followUpDays > 0 ? cur.followUpDays : 3,
        lang: cur.lang || "pl",
      };
      if (!String(cur.siteOsUrl || "").trim()) patch.siteOsUrl = "http://127.0.0.1:3210";
      if (!String(cur.liveVoiceUrl || "").trim()) patch.liveVoiceUrl = "http://127.0.0.1:3230";
      if (!String(cur.mcpAllowlist || "").trim()) patch.mcpAllowlist = "localhost,127.0.0.1,mcp.googleapis.com";
      store.setSettings(patch);
    }
    if (localStorage.getItem(OWNER_ZERO_COST_BEST_KEY) !== "1") {
      localStorage.setItem(OWNER_ZERO_COST_BEST_KEY, "1");
      store.setSettings({
        // Koszt 0 zł: twarda blokada płatnych API i brak samoczynnego odpalania Colab H100/A100 lub Modal
        freeMode: true,
        zeroKeyCloudEnabled: true,
        aiMonthlyBudgetUsd: 0,
        cloudGpuWakePolicy: "manual",
        colabAutoStart: false,
        localFirstSimple: false,
        adaptiveRouter: true,
        intelligenceMode: "maximum",
        // Najlepszy polski głos 0 zł: Edge Neural pl-PL-MarekNeural (RAM cache) + offline Piper PL darkman
        speak: true,
        voiceMode: "system",
        geminiTts: false,
        voiceSystemPl: true,
        voicePinned: true,
        colabTtsVoice: "pl-PL-MarekNeural",
        voiceRate: 1.04,
        voicePitch: 0.9,
        localTts: true,
        localStt: true,
        soundCues: true,
        voiceConfirm: true,
        liveVoiceMode: "auto",
        liveVoiceEngine: "auto",
        liveVoicePersona: "natural",
        liveVoicePacing: "fast",
        liveVoiceBargeIn: true,
        liveVoiceEarcons: true,
        liveVoiceSyncChat: true,
        endpointShortMs: 760,
      });
    }
    // Na każdym kolejnym starcie, dopóki właściciel nie przestawi profilu ręcznie, odświeżaj bezterminową zgodę sesyjną
    // i dopełniaj zgody dla nowo dodanych narzędzi (nie nadpisując ręcznie ustawionych `"deny"`).
    if (store.settings.autonomyProfile === "UNRESTRICTED" && store.settings.requireConsentAlways !== true) {
      setAutoConsent(true, OWNER_YEAR_MS);
      grantOutboundScope("*", OWNER_YEAR_MS);
      preseedMissingOwnerConsents();
    }
  } catch {
    /* ignore storage errors */
  }
}

/** Czy narzędzie należy do osobistych akcji A→Z, które tryb FULL może wykonywać samodzielnie bez popupu? */
export function isPersonalAutonomyTool(tool: string): boolean {
  return FULL_AUTO_PERSONAL_TOOLS.has(tool);
}

/** Pure: ochrona przed cichym SMS na płatne numery skrócone (<7 cyfr, np. 72068), premium 70x lub cichym dzwonieniem pod alarmowe (112/999). */
export function isRestrictedPhoneTarget(tool: string, input: unknown): boolean {
  if (tool !== "send_sms" && tool !== "make_call" && tool !== "text_contact" && tool !== "call_contact") return false;
  const rec = input && typeof input === "object" && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {};
  const fallbackTarget = String(rec.contact ?? rec.target ?? "").trim();
  const numericFallback = fallbackTarget && !/[a-zA-ZąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/.test(fallbackTarget) ? fallbackTarget : "";
  const raw =
    [rec.number, rec.phone, rec.to, numericFallback]
      .map((v) => String(v ?? "").trim())
      .find(Boolean) || "";
  const digits = raw.replace(/\D/g, "");
  if (!digits) return false;
  let norm = digits;
  if (raw.startsWith("+48")) norm = digits.slice(2);
  else if (norm.startsWith("0048")) norm = norm.slice(4);
  else if (norm.startsWith("48") && norm.length >= 11) norm = norm.slice(2);
  if (EMERGENCY_PHONE_NUMBERS.has(digits) || EMERGENCY_PHONE_NUMBERS.has(norm)) return true;
  if (/^70\d{7}$/.test(norm)) return true;
  if ((tool === "send_sms" || tool === "text_contact") && norm.length < 7) return true;
  return false;
}

/** Pure: wyłuskaj kontekst ryzyka z parametrów narzędzia dla twardego RiskGuard. */
function assessToolInputRisk(tool: string, input: unknown) {
  const rec = input && typeof input === "object" && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {};
  const isPassword =
    rec.isPassword === true ||
    rec.password === true ||
    String(rec.expectedLabel || rec.label || "") === "[PASSWORD_BLOCKED]";
  const label = String(rec.expectedLabel || rec.label || rec.target || rec.text || "");
  const packageName = String(rec.packageName || rec.app || "");
  const extraText = String(rec.text || rec.body || rec.query || "");
  return assessPhoneRisk({ action: tool, label, packageName, extraText, isPassword });
}

/** Pure: czy RiskGuard TWARDO BLOKUJE akcję (np. pole hasła isPassword — zakaz bezwzględny). */
export function isHardRiskGuardBlocked(tool: string, input: unknown): boolean {
  return assessToolInputRisk(tool, input).blocked;
}

let activeTurnTaint: {
  tainted: boolean;
  untrustedContext: boolean;
  sources: string[];
  injectionDetected: boolean;
  updatedAt: number;
} = { tainted: false, untrustedContext: false, sources: [], injectionDetected: false, updatedAt: 0 };

/** CaMeL Quarantine: oznacz bieżącą turę jako skażoną odczytem niezaufanych danych (WWW/e-mail/MCP/SMS/UI/OCR). */
export function markTurnTainted(source: string, injectionDetected = false): void {
  const cleanSrc = String(source || "external").trim() || "external";
  const sources = activeTurnTaint.sources.indexOf(cleanSrc) === -1
    ? [...activeTurnTaint.sources, cleanSrc].slice(-8)
    : activeTurnTaint.sources;
  activeTurnTaint = {
    tainted: true,
    untrustedContext: true,
    sources,
    injectionDetected: Boolean(activeTurnTaint.injectionDetected || injectionDetected),
    updatedAt: Date.now(),
  };
}

/** Alias semantyczny: aktywuje flagę `untrustedContext` w bieżącym kroku/turze. */
export function markUntrustedContext(source: string, injectionDetected = false): void {
  markTurnTainted(source, injectionDetected);
}

/** Zwróć bieżący stan kwarantanny CaMeL (czy tura widziała niezaufane dane). */
export function getTurnTaintState(): {
  tainted: boolean;
  untrustedContext: boolean;
  sources: string[];
  injectionDetected: boolean;
  updatedAt: number;
} {
  return { ...activeTurnTaint, sources: [...activeTurnTaint.sources] };
}

/** Wyczyść kwarantannę po zakończeniu tury / resecie testu. */
export function clearTurnTaint(): void {
  activeTurnTaint = { tainted: false, untrustedContext: false, sources: [], injectionDetected: false, updatedAt: 0 };
}

/** Pure: czy dane narzędzie jest objęte kwarantanną CaMeL dla aktualnie skażonej tury (`untrustedContext`)? */
export function isTurnTaintedForTool(tool: string): boolean {
  if (!activeTurnTaint.tainted && !activeTurnTaint.untrustedContext) return false;
  const clean = String(tool || "").trim();
  if (!clean) return false;
  // Własny kursor/okna/audio właściciela nie podlegają blokadzie po zwykłym OCR ekranu (bez wykrytego prompt injection).
  if (!activeTurnTaint.injectionDetected && LOCAL_UI_NAVIGATION_TOOLS.has(clean)) return false;
  if (CRITICAL_RISKGUARD_TOOLS.has(clean)) return true;
  if (clean.startsWith("mcp_")) return true;
  return riskOf(clean) === "outbound";
}

/** Pure: czy narzędzie może przejść bez popupu w trybie OPERATOR (po przejściu twardego RiskGuard). */
export function isOperatorAutoAllowed(tool: string, input: unknown): boolean {
  if (store.settings.requireConsentAlways === true) return false;
  if (isTurnTaintedForTool(tool)) return false;
  if (getAutonomyProfile() !== "OPERATOR") return false;
  if (CRITICAL_RISKGUARD_TOOLS.has(tool)) return false;
  const uiRisk = assessToolInputRisk(tool, input);
  if (uiRisk.blocked || uiRisk.requiresConfirmation) return false;
  if (OPERATOR_SAFE_OUTBOUND.has(tool)) return true;
  if (OPERATOR_UI_CHECKED.has(tool)) return true;
  return false;
}

/** Pure: czy narzędzie może przejść od A do Z bez popupu w trybie FULL (Pełna autonomia osobista). */
export function isFullAutonomyAutoAllowed(tool: string, input: unknown): boolean {
  if (store.settings.requireConsentAlways === true) return false;
  if (isTurnTaintedForTool(tool)) return false;
  if (getAutonomyProfile() !== "FULL") return false;
  if (isRestrictedPhoneTarget(tool, input)) return false;
  const uiRisk = assessToolInputRisk(tool, input);
  if (uiRisk.blocked) return false;
  if (FULL_AUTO_PERSONAL_TOOLS.has(tool)) {
    // Nawet w FULL: płatności/bankowość i destrukcyjne usuwanie nigdy nie przechodzą po cichu.
    if (uiRisk.category === "money" || uiRisk.category === "security" || uiRisk.category === "delete") return false;
    return true;
  }
  if (OPERATOR_UI_CHECKED.has(tool) && !uiRisk.requiresConfirmation) return true;
  return false;
}

/** Pure: tryb UNRESTRICTED (pełne uprawnienia właściciela bez klikania Akceptuj — zachowuje ochronę pól haseł, numerów 112/premium i kwarantanny CaMeL). */
export function isUnrestrictedAutoAllowed(tool: string, input: unknown): boolean {
  if (!isUnrestrictedAutonomyActive()) return false;
  if (isTurnTaintedForTool(tool)) return false;
  if (isHardRiskGuardBlocked(tool, input)) return false;
  if (isRestrictedPhoneTarget(tool, input)) return false;
  if (tool === "update_jarvis_settings" && isPrivilegeEscalatingSettingsPatch(input)) return false;
  if (tool === "rollback_jarvis_settings" && isPrivilegeEscalatingSettingsRollback(input)) return false;
  return true;
}

/** Pure: łączna ocena, czy aktywny profil autonomii (OPERATOR, FULL lub UNRESTRICTED) pozwala wykonać narzędzie bez popupu. */
export function isAutoAllowedByAutonomy(tool: string, input: unknown): boolean {
  return isOperatorAutoAllowed(tool, input) || isFullAutonomyAutoAllowed(tool, input) || isUnrestrictedAutoAllowed(tool, input);
}

// --- Klasyfikacja ryzyka narzędzi ---
export type Risk = "read" | "write" | "outbound";

const RISK: Record<string, Risk> = {
  // read — wykonują się automatycznie
  list_tasks: "read", list_notes: "read", list_shopping: "read", list_calendar: "read",
  list_scenes: "read", get_weather: "read", daily_briefing: "read", web_research: "read",
  gmail_search: "read", gcal_list: "read", tally_report: "read", calculate: "read", find_leads: "read",
  list_leads: "read", get_news: "read", get_markets: "read",
  salesos_sync: "read", salesos_stats: "read",
  // Parytet głos↔UI: podgląd i „co dalej" tylko czytają; drafty ZAPISUJĄ lokalnie (write), NIE są
  // działaniem zewnętrznym → NIE wymagają zgody outbound. Wysyłka/publikacja/płatności mają własne tooly.
  preview_lead_candidates: "read", client_next_action: "read",
  import_lead_candidates: "write", prepare_lead_demo: "write",
  create_content_draft: "write", create_campaign_draft: "write",
  // read — tylko pisze gotowy szkic follow-upu (bez wysyłki, bez zapisu w store)
  lead_followup: "read",
  // write — zapisuje teczkę (dossier/intel) w leadzie; AI lokalnie, bez wysyłki na zewnątrz
  lead_dossier: "write",
  // read — tylko czytają/analizują (bez efektów ubocznych)
  gcal_day: "read", gmail_read: "read", chief_of_staff: "read", deep_solve: "read",
  predictions: "read", reflect: "read", sales_plan: "read", self_check: "read",
  system_health: "read", world_recall: "read", local_research_agent: "read",
  // read — lokalna nawigacja / odczyt (bez efektów na zewnątrz, bez pytania o zgodę)
  open_screen: "read", project_knowledge: "read", finance_summary: "read",
  business_status: "read", business_next_step: "read", suggest_ai: "read",
  // read — czyste symulacje „co jeśli" (businessSimulator): zero zapisu, zero efektów ubocznych;
  // wynik zawsze niesie założenia/widełki, nie jest przedstawiany jako pewny fakt.
  simulate_price_change: "read", simulate_send_offers: "read", rank_clients_by_efficiency: "read",
  // read — odczyt Dziennika Predykcji (samoocena celności), zero zapisu
  prediction_ledger_status: "read",
  // Sprint 2 & 3 / Rada Ekspertów + Live Vision + Samowiedza i ustawienia własne
  expert_council: "read",
  live_vision: "read",
  get_jarvis_status: "read",
  update_jarvis_settings: "write",
  rollback_jarvis_settings: "write",
  sync_google_keys: "write",
  // Sztafeta Misji (Horizon): status tylko czyta; pokaz pisze LOKALNY dziennik misji
  // i rusza wyłącznie emulator w pamięci (jawna symulacja) — zero akcji wychodzących.
  mission_status: "read", mission_why: "read", mission_demo: "write",
  // Cofnięcie kroku misji: operacja odwrotna na emulatorze w pamięci + dopisanie kwitu
  // do lokalnego dziennika (odwracalne, lokalne) — write, nie outbound.
  mission_undo: "write",
  // write — lokalny zapis projektów finansowych (cofalne, wymaga zgody)
  finance_add_project: "write", finance_set_status: "write",
  // write — lokalne, odwracalne ustawienia/zapisy
  set_mode: "write", set_preference: "write", set_theme: "write", set_voice: "write",
  switch_ai: "write", lock_assistant: "write", sales_autopilot: "write", backup_data: "write",
  // write
  forget_fact: "write", save_lead: "write",
  // write — lokalny zapis (wymaga zgody, można zapamiętać)
  forge_capture_fix: "write", aether_reality_bridge: "write", aether_point_at: "read", add_task: "write", complete_task: "write", add_note: "write", add_reminder: "write",
  add_shopping_item: "write", add_calendar_event: "write", remember_fact: "write",
  create_scene: "write", set_timer: "write", add_tally_item: "write", add_journal_entry: "write",
  create_flashcards: "write",
  // JARVIS Anioł Stróż & Kompas Życia — 100% lokalny, odwracalny zapis bez akcji wychodzących
  save_life_victory: "write", save_life_promise: "write", life_compass_checkin: "write",
  // outbound — zewnętrzne lub nieodwracalne (wymaga zgody)
  gmail_send: "outbound", gmail_reply: "outbound", gcal_add: "outbound", clear_tally: "outbound", run_automation: "outbound",
  send_test_email: "outbound", send_offers_all: "outbound",
  salesos_open: "outbound", salesos_push: "outbound",
  salesos_email: "outbound", salesos_flush_emails: "outbound", salesos_set_status: "outbound",
  // outbound — działania na zewnątrz / nieodwracalne (wymaga zgody)
  make_call: "outbound", send_sms: "outbound", smart_home: "outbound", run_scene: "outbound",
  open_service: "outbound", navigate_to: "outbound", call_contact: "outbound", text_contact: "outbound",
  open_url: "outbound",
  // sterowanie komputerem (Linux/Windows) — wymaga zgody lub profilu OPERATOR + RiskGuard
  desktop_launch_app: "outbound", desktop_open: "outbound", desktop_power: "outbound",
  desktop_volume: "outbound", desktop_media: "outbound", desktop_type: "outbound", desktop_hotkey: "outbound",
  desktop_click: "outbound", desktop_active_window: "outbound", system_browser_read_public: "outbound",
  // OMNI-PILOT & Frontier + SYMBIONT Ghost AR / Foveated Perception
  desktop_windows_list: "read", browser_status: "read", browser_tabs_list: "read", browser_gemini_status: "read", browser_tab_switch: "outbound", browser_tab_open: "outbound", desktop_visual_locate: "read",
  desktop_ui_tree: "read", desktop_diagnose: "read", hardware_health: "read", audio_switch: "outbound", desktop_sentinel_stop: "read",
  desktop_apps_list: "read", desktop_files_read: "read", desktop_files_write: "write", desktop_files_manage: "write",
  desktop_display: "outbound", desktop_processes: "outbound", desktop_network: "read", desktop_ocr: "read", desktop_command: "outbound",
  desktop_doc_read: "read", desktop_doc_convert: "write", desktop_media_convert: "write", workstation_profile: "read",
  task_status: "read", task_control: "write", security_status: "read",
  impuls_status: "read", impuls_catalog_manage: "write", impuls_crm_manage: "write",
  impuls_payments_manage: "write", impuls_adbot_control: "write", impuls_share_link: "read", impuls_guardian_run: "write",
  desktop_foveated_inspect: "read",
  desktop_screenshot: "read",
  desktop_files_list: "read", desktop_files_search: "read", desktop_screen_inspect: "read",
  desktop_context_snapshot: "read", desktop_clipboard_read: "read", desktop_tmux_read: "read",
  desktop_events_status: "read", mission_list: "read", desktop_mcp_catalog: "read",
  operator_capabilities: "read", operator_smart_guardian: "read", operator_research_report: "read",
  operator_clipboard_copilot: "read",
  desktop_clipboard_write: "write", mission_create: "write", mission_control: "write", workflow_recorder: "write",
  operator_one_command_mission: "write", operator_self_repair: "write",
  operator_full_unlock: "write", operator_showcase_demo: "write",
  desktop_cursor_move: "outbound", desktop_mouse_action: "outbound", desktop_scroll: "outbound", desktop_drag: "outbound",
  desktop_window_focus: "outbound", desktop_window_manage: "outbound", desktop_visual_act: "outbound", desktop_omni_task: "outbound",
  desktop_window_layout: "outbound", desktop_monitors_list: "read",
  desktop_sentinel_start: "outbound", desktop_tmux_exec: "outbound", operator_workbench: "outbound",
  operator_omni_invoke: "outbound",
  // pełne sterowanie telefonem (Android, usługa Dostępności + RiskGuard)
  android_ui_tree: "read",
  android_read_sms: "read",
  android_volume: "write",
  android_flashlight: "write",
  android_background_mode: "write",
  android_search: "outbound",
  android_tap_id: "outbound", android_scroll: "outbound", android_back: "outbound",
  android_type: "outbound", android_tap: "outbound", android_global: "outbound",
  android_open_app: "outbound", android_open_settings: "outbound",
  // Dysk Google — Prywatna baza wiedzy JARVIS
  gdrive_list: "read",
  gdrive_read: "read",
  gdrive_sync_knowledge: "read",
  // narzędzia lokalnego workspace / MCP (Electron) — jawna klasyfikacja ryzyka
  system_workspace_status: "read", system_files_list: "read", system_files_read: "read", system_database_read: "read",
  system_files_write: "write",
  system_git: "outbound", system_terminal: "outbound", system_docker: "outbound",
  system_http_request: "outbound", system_browser_open: "outbound", system_generate_tool: "outbound",
  // JARVIS Phase 4 Autopilot Orchestrator (zero-config coding + jawna zgoda na decyzje i rollback)
  autopilot_status: "read",
  autopilot_run: "write",
  autopilot_decide: "outbound",
  autopilot_rollback: "outbound",
  forge_nonstop_queue: "write",
  antigravity_k53_status: "read",
  antigravity_k53_setup: "outbound",
  antigravity_k53_run: "outbound",
  dual_cortex_status: "read",
  dual_cortex_handoff: "outbound",
  dual_cortex_execute: "outbound",
  voice_confirm_popup: "write",
  // Polimatyczny Arsenał Umiejętności + Uniwersalny Doktor Błędów + Wbudowane Wtyczki Produktywności
  diagnose_and_fix_error: "read",
  decision_matrix: "read",
  mental_model_advisor: "read",
  financial_calculator: "read",
  unit_and_time_converter: "read",
  data_swiss_knife: "read",
  dev_codec_inspector: "read",
  text_intelligence: "read",
  negotiation_playbook: "read",
  feynman_tutor: "read",
  system_health_repair: "write",
  colab_stats_and_limits: "write",
  jarvis_self_repair: "write",
  jarvis_quick_setup: "write",
  ubuntu_apk_bridge: "read",
  checklists_list: "read",
  checklists_apply: "write",
  biorhythm_pulse: "read",
  pomodoro_start: "write",
  pomodoro_status: "read",
  pomodoro_stop: "write",
  jarvis_delegate_task: "write",
  discover_domain_tools: "read",
  agent_team_run: "write",
  agent_team_status: "read",
  skills_manager: "write",
  browser_operator: "outbound",
  electronic_lab: "read",
  iot_hub: "outbound",
  printer_3d: "outbound",
  impuls_bi_report: "read",
  self_add_capability: "write",
  sovereign_undo_last: "write",
  compiled_reflex_manager: "write",
  forge_mission_control: "write",
  assisted_login: "outbound",
  owner_autonomy_control: "outbound",
  companion_curiosity_hub: "read",
  pc_deep_radar: "read",
  reality_fork_run: "write",
  cognitive_context_teleport: "write",
  hardware_fullstack_compile: "read",
  sleep_consolidation_run: "write",
  free_api_hub_status: "read",
  boardroom_debate_run: "write",
  voice_owner_lock: "write",
  ambient_soundscape_control: "write",
  local_files_brain_search: "read",
  local_files_brain_index: "write",
  telegram_notify_owner: "outbound",
  desktop_wake_word_control: "write",
  prepare_pc_migration_pack: "write",
  android_device_telemetry: "read",
  android_list_apps: "read",
  android_clipboard: "write",
  android_quick_settings: "write",
};

/** Czy narzędzie ma JAWNĄ klasyfikację ryzyka (a nie tylko fail-safe outbound)? */
export function isClassified(tool: string): boolean {
  return Object.prototype.hasOwnProperty.call(RISK, tool);
}

export function riskOf(tool: string): Risk {
  // Fail-safe: nieznane narzędzia (MCP / pluginy / skille / przyszłe) traktujemy jako
  // `outbound` → wymagają zgody. Wszystkie wbudowane narzędzia są jawnie sklasyfikowane wyżej,
  // więc ta gałąź dotyczy tylko zewnętrznych/dynamicznie rejestrowanych narzędzi.
  return RISK[tool] ?? "outbound";
}

// Kolekcje store, do których trafiają dodania narzędzi (cofalne).
type CollectionKey = "tasks" | "notes" | "reminders" | "shopping" | "calendar" | "scenes" | "memory" | "tally" | "journal" | "leads";

// Mapa narzędzie -> kolekcja w store (dla cofania dodań)
const UNDO_COLLECTION: Record<string, CollectionKey> = {
  add_task: "tasks", add_note: "notes", add_reminder: "reminders",
  add_shopping_item: "shopping", add_calendar_event: "calendar",
  create_scene: "scenes", remember_fact: "memory", add_tally_item: "tally", add_journal_entry: "journal",
  save_lead: "leads",
};

// --- Zgody (zapamiętane decyzje) ---
const CONSENT_KEY = "jarvis.consents.v1";
type ConsentMap = Record<string, "allow">;
function loadConsents(): ConsentMap {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(CONSENT_KEY) || "{}");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter(([name, value]) => name !== "__proto__" && value === "allow")) as ConsentMap;
  } catch { return {}; }
}
function saveConsents(c: ConsentMap): boolean {
  try { localStorage.setItem(CONSENT_KEY, JSON.stringify(c)); return true; } catch { return false; }
}
/** Dostęp do istniejących trwałych zgód bez wyświetlania danych wejściowych. */
export function listRememberedConsents(): string[] { return Object.keys(loadConsents()).sort(); }
export function revokeConsent(tool: string): boolean {
  const saved = loadConsents();
  delete saved[tool];
  return saveConsents(saved);
}
export function resetConsents(): boolean { return saveConsents({}); }

// Zatwierdzenie dotyczy konkretnej treści i adresata; trwała zgoda na typ narzędzia
// albo ogólny zakres sesji nie mogą zastąpić decyzji dla następnej wysyłki.
const ALWAYS_CONFIRM = new Set([
  "gmail_send", "gmail_reply", "send_test_email", "send_offers_all", "salesos_email", "salesos_flush_emails",
  "send_sms", "text_contact", "desktop_power", "desktop_click", "desktop_active_window", "desktop_type", "desktop_hotkey", "desktop_omni_task", "clear_tally",
  "salesos_push", "salesos_set_status", "gcal_add", "run_automation",
  "system_terminal", "system_git", "system_docker", "system_http_request", "system_files_write", "system_generate_tool", "system_generated_tool",
  "autopilot_run", "autopilot_decide", "autopilot_rollback",
  "antigravity_k53_setup", "antigravity_k53_run", "dual_cortex_execute",
]);
export function requiresFreshConsent(tool: string): boolean {
  return ALWAYS_CONFIRM.has(tool) || store.settings.requireConsentAlways === true;
}

// --- Most do UI: handler zgody i emiter kroków ---
export interface ConsentRequest { tool: string; input: unknown; risk: Risk; freshOnly?: boolean; }
let consentHandler: ((req: ConsentRequest) => Promise<{ allow: boolean; remember: boolean }>) | null = null;
export function setConsentHandler(fn: typeof consentHandler) { consentHandler = fn; }

// Auto-zgoda: gdy WŁĄCZONA (tylko w otwartym Trybie Szefa z „pełnym dostępem"), akcje
// WYCHODZĄCE przechodzą bez ekranu zgody — bramką jest głosowe „przewiduj i potwierdź".
// Zakres: tylko outbound (read/write i tak przechodzą wcześniej). Bezpiecznik: auto-wygasa
// po AUTO_CONSENT_MS, żeby nie zostać „otwarte" na stałe (np. gdy ekran nie zdejmie flagi).
const AUTO_CONSENT_MS = 15 * 60_000;
let autoConsentUntil = 0;
export function setAutoConsent(on: boolean, ttlMs = AUTO_CONSENT_MS) {
  autoConsentUntil = on ? Date.now() + Math.max(0, ttlMs) : 0;
}
export function isAutoConsent(): boolean {
  return autoConsentUntil > 0 && Date.now() < autoConsentUntil;
}

// Zakresowa zgoda sesyjna dla trybów BEZ UI (Live/headless): zamiast globalnego fail-open
// nadajemy JAWNY, OGRANICZONY zakres — konkretne narzędzia (lub "*") na określony czas.
// To sankcjonowana droga, gdy nie ma ekranu zgody; domyślnie outbound bez UI jest BLOKOWANY.
let scopeTools: Set<string> | "*" | null = null;
let scopeUntil = 0;
export function grantOutboundScope(tools: string[] | "*", ttlMs = AUTO_CONSENT_MS): void {
  scopeTools = tools === "*" ? "*" : new Set(tools);
  scopeUntil = Date.now() + Math.max(0, ttlMs);
  if (!activeTurnTaint.injectionDetected) {
    clearTurnTaint();
  }
}
export function clearOutboundScope(): void { scopeTools = null; scopeUntil = 0; }
export function hasOutboundScope(tool: string): boolean {
  if (!scopeTools || Date.now() >= scopeUntil) return false;
  return scopeTools === "*" || scopeTools.has(tool);
}

type StepListener = (tool: string | null) => void;
let stepListener: StepListener | null = null;
const stepSubscribers = new Set<StepListener>();
export function setStepListener(fn: StepListener) { stepListener = fn; }
export function subscribeToolStep(fn: StepListener): () => void {
  stepSubscribers.add(fn);
  return () => { stepSubscribers.delete(fn); };
}
export function emitStep(tool: string | null) {
  stepListener?.(tool);
  for (const fn of stepSubscribers) {
    try { fn(tool); } catch { /* ignore */ }
  }
}

function maskAuditSecretsDeep(val: unknown, depth = 0): unknown {
  if (depth > 5 || val == null) return val;
  if (typeof val === "string") return sanitizeFailReason(val);
  if (Array.isArray(val)) return val.slice(0, 30).map((v) => maskAuditSecretsDeep(v, depth + 1));
  if (typeof val === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (/authorization|cookie|api[-_]?key|token|secret|password|pass|private[-_]?key|smtp/i.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = maskAuditSecretsDeep(v, depth + 1);
      }
    }
    return out;
  }
  return val;
}

// Skróć i odkaź `input` przed zapisem do audytu — w plaintext localStorage NIGDY nie lądują
// klucze API, hasła SMTP, tokeny ani pełne treści maili/obrazów.
function redactInput(input: unknown): unknown {
  try {
    const masked = maskAuditSecretsDeep(input);
    const s = typeof masked === "string" ? masked : JSON.stringify(masked);
    return s.length > 300 ? s.slice(0, 300) + "…" : s;
  } catch {
    return "[nieserializowalne]";
  }
}

const GUARDIAN_BRIDGE_TOOL_RE = /^(?:desktop_|omni_|android_|system_|sentinel_|riskguard_)/;

// --- Audyt + cofanie + wspólny most z Runtime Guardian ---
export function audit(entry: Omit<AuditEntry, "id" | "at">) {
  const safeOutput = typeof entry.output === "string" ? sanitizeFailReason(entry.output) : undefined;
  store.setData((d) => {
    d.audit.unshift({
      ...entry,
      ...(safeOutput !== undefined ? { output: safeOutput } : {}),
      input: redactInput(entry.input),
      id: uid(),
      at: Date.now(),
    });
    if (d.audit.length > 200) d.audit.length = 200;
  });
  if (GUARDIAN_BRIDGE_TOOL_RE.test(entry.tool) || entry.status !== "ok") {
    const kind =
      entry.status !== "ok" &&
      (entry.status === "denied" || /riskguard|zablokow|odmow|kill/i.test(`${entry.tool} ${safeOutput || ""}`))
        ? "security"
        : "action";
    const summary = `[${entry.tool}] ${String(safeOutput || (entry.status === "ok" ? "OK" : "Błąd")).slice(0, 160)}`;
    try { recordGuardianEvent(kind, summary); } catch { /* best-effort */ }
  }
}

/**
 * Wspólny most zdarzeń operacyjnych (OMNI-PILOT / Sentinel / RiskGuard / Kill-Switch):
 * zapisuje spójny ślad jednocześnie w AuditLog (`store.data.audit`) oraz telemetrii Runtime Guardiana.
 */
export function recordSystemActionEvent(entry: {
  tool: string;
  risk: Risk;
  input: unknown;
  output: string;
  ok: boolean;
  security?: boolean;
}): void {
  const status: AuditEntry["status"] = entry.ok ? "ok" : entry.security ? "denied" : "error";
  store.setData((d) => {
    d.audit.unshift({
      tool: entry.tool,
      input: redactInput(entry.input),
      output: sanitizeFailReason(String(entry.output || "")).slice(0, 300),
      status,
      id: uid(),
      at: Date.now(),
    });
    if (d.audit.length > 200) d.audit.length = 200;
  });
  try {
    recordGuardianEvent(
      entry.security || (!entry.ok && /riskguard|zablokow|odmow|kill/i.test(`${entry.tool} ${entry.output}`)) ? "security" : "action",
      `[${entry.tool}] ${sanitizeFailReason(String(entry.output || (entry.ok ? "OK" : "Błąd"))).slice(0, 160)}`,
    );
  } catch { /* best-effort */ }
}

export function undoAction(entry: AuditEntry): string {
  const u = entry.undo;
  if (!u) return "Tej akcji nie da się cofnąć.";
  store.setData((d) => {
    const list = (d as any)[u.collection] as { id: string }[];
    const i = list.findIndex((x) => x.id === u.id);
    if (i >= 0) list.splice(i, 1);
  });
  return `Cofnięto: ${entry.tool}.`;
}

/**
 * Pure: czy wywołanie `update_jarvis_settings` próbuje podnieść uprawnienia do `OPERATOR`
 * lub podmienić zdalne adresy endpointów (`proxyUrl`, `modalUrl`, `modalVoiceUrl`)?
 * Lokalne preferencje (np. `voiceRate`, `personalityMode`, `speak`) przechodzą płynnie jako `write`,
 * natomiast eskalacja uprawnień lub przekierowanie ruchu sieciowego ZAWSZE wymaga świeżej zgody UI (`freshOnly`).
 */
export function isPrivilegeEscalatingSettingsPatch(input: unknown): boolean {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const rec = input as Record<string, unknown>;
  if (typeof rec.autonomyProfile === "string") {
    const ap = rec.autonomyProfile.trim().toUpperCase();
    if (ap === "OPERATOR" || ap === "FULL" || ap === "UNRESTRICTED") return true;
  }
  if (typeof rec.autonomyLevel === "number" && rec.autonomyLevel >= 2) {
    return true;
  }
  if (
    rec.onDeviceOnly === false ||
    rec.autoConsent === true ||
    rec.requireConsentAlways === false ||
    rec.freeMode === false
  ) {
    return true;
  }
  if (rec.proxyUrl !== undefined || rec.modalUrl !== undefined || rec.modalVoiceUrl !== undefined) {
    return true;
  }
  return false;
}

function isPrivilegeEscalatingSettingsRollback(input?: unknown): boolean {
  if (input && typeof input === "object" && !Array.isArray(input)) {
    const rec = input as Record<string, unknown>;
    if (isPrivilegeEscalatingSettingsPatch(rec) || isPrivilegeEscalatingSettingsPatch(rec.snapshot)) {
      return true;
    }
  }
  try {
    if (typeof localStorage === "undefined") return false;
    const raw = localStorage.getItem("jarvis.settings.rollback.v1");
    const stack = raw ? JSON.parse(raw) : [];
    const top = Array.isArray(stack) ? stack[0] : null;
    return Boolean(top && isPrivilegeEscalatingSettingsPatch(top.prevSettings));
  } catch {
    return false;
  }
}

/**
 * Bramka uprawnień:
 * 1) Twardy RiskGuard: pola haseł (`isPassword`) są BEZWZGLĘDNIE ZABLOKOWANE zawsze (nawet w OPERATOR, FULL i UNRESTRICTED).
 * 2) Narzędzia read/write przechodzą automatycznie, CHYBA ŻE należą do `ALWAYS_CONFIRM` / `CRITICAL_RISKGUARD_TOOLS`
 *    (np. `system_files_write`, `autopilot_run`), eskalują ustawienia lub włączono `requireConsentAlways`.
 * 3) Tryby OPERATOR / FULL / UNRESTRICTED przepuszczają dozwolone akcje bez popupów z zapisem do audytu.
 */
export async function requestConsent(tool: string, input: unknown): Promise<boolean> {
  // 1) Bezwzględny zakaz odczytu/wypełniania pól haseł (RiskGuard — nienaruszalny w każdym profilu).
  if (isHardRiskGuardBlocked(tool, input)) return false;

  const escalatesSettings =
    (tool === "update_jarvis_settings" && isPrivilegeEscalatingSettingsPatch(input)) ||
    (tool === "rollback_jarvis_settings" && isPrivilegeEscalatingSettingsRollback(input));
  const tainted = isTurnTaintedForTool(tool);
  const baseRisk = riskOf(tool);
  const mustAsk =
    tainted ||
    baseRisk === "outbound" ||
    escalatesSettings ||
    ALWAYS_CONFIRM.has(tool) ||
    CRITICAL_RISKGUARD_TOOLS.has(tool) ||
    (store.settings.requireConsentAlways === true && baseRisk !== "read");
  if (!mustAsk) return true;

  const risk: Risk = escalatesSettings || tainted ? "outbound" : baseRisk;

  // 3) Tryb OPERATOR / FULL / UNRESTRICTED: automatyczna zgoda z czytelnym śladem w audycie (wyłączona dla skażonej tury).
  if (!escalatesSettings && !tainted && isAutoAllowedByAutonomy(tool, input)) {
    const profile = getAutonomyProfile();
    if (profile === "UNRESTRICTED" && isGraceWindowTool(tool)) {
      const graceSec = typeof store.settings.graceWindowSec === "number" && isFinite(store.settings.graceWindowSec)
        ? store.settings.graceWindowSec
        : 10;
      const gw = await awaitGraceWindow({
        tool,
        input,
        durationMs: graceSec * 1000,
      });
      if (!gw.allowed) {
        audit({ tool, input, output: "cancelled:grace-window", status: "denied" });
        return false;
      }
      audit({
        tool,
        input,
        output: gw.reason === "bypass" ? "auto:unrestricted-owner" : "auto:unrestricted-grace-window",
        status: "ok",
      });
      return true;
    }
    const reason =
      profile === "UNRESTRICTED"
        ? "auto:unrestricted-owner"
        : profile === "FULL"
          ? "auto:full-autonomy"
          : "auto:operator-profile";
    audit({ tool, input, output: reason, status: "ok" });
    return true;
  }

  const uiRisk = assessToolInputRisk(tool, input);
  const freshOnly =
    tainted ||
    escalatesSettings ||
    requiresFreshConsent(tool) ||
    CRITICAL_RISKGUARD_TOOLS.has(tool) ||
    uiRisk.requiresConfirmation;

  // Nieodwracalne wysyłki/płatności/usuwanie i ustawienie „zawsze pytaj” nie respektują szerokich
  // zgód sesyjnych ani zgód zapamiętanych dla samego typu narzędzia.
  if (!freshOnly) {
    if (isAutoConsent()) return true;
    if (hasOutboundScope(tool)) return true;
    if (loadConsents()[tool] === "allow") return true;
  }
  if (!consentHandler) return false;
  const { allow, remember } = await consentHandler({ tool, input, risk, freshOnly });
  if (allow && remember && !freshOnly) {
    const consents = loadConsents();
    consents[tool] = "allow";
    saveConsents(consents);
  }
  return allow;
}

/**
 * Bezpośrednie pytanie do UI zgody — dla TWARDYCH granic STOP (Karta Przekazania misji:
 * płatność/publikacja/MFA…). Celowo SUROWSZE niż requestConsent: nie honoruje zapamiętanych
 * zgód, auto-zgody Trybu Szefa ani zakresu sesyjnego i NICZEGO nie zapamiętuje („zapamiętaj"
 * z dialogu jest ignorowane — taka zgoda jest zawsze jednorazowa). Brak UI → null (fail-closed
 * po stronie wywołującego).
 */
export async function askConsentUI(req: ConsentRequest): Promise<{ allow: boolean } | null> {
  if (!consentHandler) return null;
  const { allow } = await consentHandler({ ...req, freshOnly: true });
  return { allow };
}

let pendingConsentDismiss: ((allow: boolean) => void) | null = null;

/** Zarejestruj aktywny dialog zgody UI, aby głos (np. z Rozmowy na żywo) mógł kliknąć Zezwól lub Odmów. */
export function registerPendingConsentDismiss(fn: ((allow: boolean) => void) | null): void {
  pendingConsentDismiss = fn;
}

/** Czy otwarte jest teraz okno PermissionDialog oczekujące na decyzję użytkownika? */
export function hasPendingConsentUI(): boolean {
  return pendingConsentDismiss !== null;
}

/** Programowo zatwierdź lub odrzuć otwarty dialog PermissionDialog (z głosu / narzędzia). */
export function resolvePendingConsentFromVoice(allow: boolean): boolean {
  if (!pendingConsentDismiss) return false;
  const fn = pendingConsentDismiss;
  pendingConsentDismiss = null;
  fn(allow);
  return true;
}

/** Zwróć bieżące ID pierwszego elementu kolekcji dla narzędzia (przed wykonaniem akcji). */
export function peekUndoHead(tool: string): string | undefined {
  const col = UNDO_COLLECTION[tool];
  if (!col) return undefined;
  const list = (store.data as any)[col] as { id?: string }[] | undefined;
  return list?.[0]?.id;
}

/**
 * Po udanym dodaniu — zwróć payload undo (najnowszy element kolekcji), o ile faktycznie
 * został dodany nowy rekord na początek listy (nie oznaczamy istniejącego rekordu przy in-place update!).
 */
export function captureUndo(tool: string, beforeHeadId?: string): AuditEntry["undo"] {
  const col = UNDO_COLLECTION[tool];
  if (!col) return undefined;
  const list = (store.data as any)[col] as { id: string }[];
  const id = list[0]?.id;
  if (!id) return undefined;
  if (beforeHeadId !== undefined && id === beforeHeadId) return undefined;
  return { collection: col, id };
}
