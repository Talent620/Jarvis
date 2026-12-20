import { Capacitor, registerPlugin } from "@capacitor/core";
import { assessPhoneRisk, parseUiTree } from "./phoneAgent";

// === Pełne sterowanie telefonem (Android "Phone Use" Agent + RiskGuard) ===
// Most JS → natywna usługa Dostępności (Accessibility): odczyt skompresowanego drzewa ekranu
// `[id] Role "Label" (x,y)`, akcje Check-then-Act (tapById, type, scroll, back, openApp)
// oraz twardy RiskGuard (natywne potwierdzenia money/security/delete/send + blokada haseł).

export interface UiTreeResponse {
  ok: boolean;
  packageName?: string;
  signature?: string;
  count?: number;
  tree?: string;
  detail?: string;
}

export interface ActionResponse {
  ok: boolean;
  aborted?: boolean;
  blocked?: boolean;
  riskCategory?: string;
  detail?: string;
}

export interface DirectCapabilitiesResponse {
  hasTelephony: boolean;
  canDirectSms: boolean;
  canReadSms?: boolean;
  canDirectCall: boolean;
  sdkInt: number;
  accessibilityEnabled: boolean;
  ignoringBatteryOptimizations?: boolean;
  wakeWordRunning?: boolean;
  needsRestrictedUnlock?: boolean;
  supported?: boolean;
}

export interface DirectSmsResponse {
  ok: boolean;
  sentDirect: boolean;
  fallbackOpened?: boolean;
  needsRestrictedUnlock?: boolean;
  parts?: number;
  detail?: string;
  unsupported?: boolean;
}

export interface DirectCallResponse {
  ok: boolean;
  calledDirect: boolean;
  fallbackOpened?: boolean;
  detail?: string;
  unsupported?: boolean;
}

export interface SmsMessageEntry {
  id: string;
  address: string;
  body: string;
  date: number;
  dateFormatted: string;
  type: "inbox" | "sent" | "other";
}

export interface ReadSmsResponse {
  ok: boolean;
  count?: number;
  messages?: SmsMessageEntry[];
  needsRestrictedUnlock?: boolean;
  detail?: string;
  unsupported?: boolean;
}

export interface VolumeResponse {
  ok: boolean;
  stream?: string;
  volume?: number;
  maxVolume?: number;
  percent?: number;
  ringerMode?: string;
  detail?: string;
}

export interface SystemActionsPlugin {
  isEnabled(): Promise<{ enabled: boolean }>;
  openAccessibilitySettings(): Promise<void>;
  getUiTree(): Promise<UiTreeResponse>;
  tapById(opts: { id: number; expectedSignature?: string; expectedLabel?: string }): Promise<ActionResponse>;
  type(opts: { text: string; id?: number; expectedSignature?: string; submit?: boolean }): Promise<ActionResponse>;
  scroll(opts: { direction: string; id?: number; expectedSignature?: string }): Promise<ActionResponse>;
  back(): Promise<{ ok: boolean }>;
  tap(opts: { x: number; y: number }): Promise<{ ok: boolean }>;
  global(opts: { action: string }): Promise<{ ok: boolean }>; // back | home | recents | notifications
  openApp(opts: { name: string }): Promise<ActionResponse>;
  openSettings(opts: { section?: string }): Promise<{ ok: boolean }>;
  launch(opts: { uri: string }): Promise<{ ok: boolean }>;
  getDirectCapabilities(): Promise<DirectCapabilitiesResponse>;
  requestDirectPermissions(): Promise<DirectCapabilitiesResponse>;
  openAppPermissions(): Promise<{ ok: boolean }>;
  sendSmsDirect(opts: { number: string; body?: string; allowPrompt?: boolean }): Promise<DirectSmsResponse>;
  makeCallDirect(opts: { number: string; allowPrompt?: boolean }): Promise<DirectCallResponse>;
  readSms(opts: { limit?: number; query?: string; box?: string; allowPrompt?: boolean }): Promise<ReadSmsResponse>;
  controlVolume(opts: { action: string; stream?: string; percent?: number }): Promise<VolumeResponse>;
  toggleFlashlight(opts: { on: boolean }): Promise<{ ok: boolean; detail?: string }>;
  searchOnPhone(opts: { query: string }): Promise<{ ok: boolean; detail?: string }>;
  requestIgnoreBatteryOptimizations(): Promise<{ ok: boolean; ignoring?: boolean; detail?: string }>;
  readPersonalSeed(): Promise<{ ok: boolean; present?: boolean; json?: string; error?: string }>;
  getDeviceTelemetry(): Promise<{
    ok: boolean;
    manufacturer?: string;
    model?: string;
    androidVersion?: string;
    batteryPct?: number;
    charging?: boolean;
    batteryTempC?: number;
    ramFreeMb?: number;
    ramTotalMb?: number;
    storageFreeGb?: number;
    storageTotalGb?: number;
    network?: string;
    detail?: string;
  }>;
  listInstalledApps(opts?: { query?: string }): Promise<{ ok: boolean; count?: number; apps?: Array<{ name: string; packageName: string }>; detail?: string }>;
  readClipboard(): Promise<{ ok: boolean; blocked?: boolean; text?: string; detail?: string }>;
  writeClipboard(opts: { text: string }): Promise<{ ok: boolean; detail?: string }>;
  openQuickSettings(opts: { panel: string }): Promise<{ ok: boolean; panel?: string; detail?: string }>;
}

const SA = registerPlugin<SystemActionsPlugin>("SystemActions");

export const systemActionsAvailable = (): boolean => Capacitor.getPlatform?.() === "android";

/** Czy usługa Dostępności jest włączona (warunek „pisania/dotykania" w innych apkach). */
export async function saIsEnabled(): Promise<boolean> {
  if (!systemActionsAvailable()) return false;
  try { return !!(await SA.isEnabled()).enabled; } catch { return false; }
}

/** Otwórz systemowy ekran Dostępności, by użytkownik włączył usługę JARVIS-a. */
export async function saOpenAccessibility(): Promise<void> {
  if (!systemActionsAvailable()) return;
  try { await SA.openAccessibilitySettings(); } catch { /* ignore */ }
}

const NEED_ACCESS =
  "Aby Szef mógł pisać i klikać w aplikacjach, włącz raz „JARVIS — sterowanie” w Ustawieniach → Dostępność. Otworzyłem te ustawienia.";

async function ensureAccess(): Promise<string | null> {
  if (!systemActionsAvailable()) return "Sterowanie telefonem działa tylko w aplikacji na Androidzie.";
  if (await saIsEnabled()) return null;
  try { await SA.openAccessibilitySettings(); } catch { /* ignore */ }
  return NEED_ACCESS;
}

/** Pobierz skompresowane, ponumerowane drzewo aktywnego ekranu UI (`[id] Role "Label" (x,y)`). */
export async function saGetUiTree(): Promise<string> {
  const gate = await ensureAccess();
  if (gate) return gate;
  try {
    const r = await SA.getUiTree();
    if (!r.ok) return r.detail || "Nie udało się odczytać drzewa ekranu.";
    const parsed = parseUiTree(r.tree || "");
    const header = `Ekran: ${r.packageName || "?"} | sygnatura: ${r.signature || "?"} | elementów: ${parsed.length}`;
    return `${header}\n${r.tree || "(brak widocznych elementów)"}`;
  } catch (e) {
    return `Błąd odczytu ekranu: ${e instanceof Error ? e.message : String(e)}`;
  }
}

/** Check-then-Act: kliknij element UI po [id] z weryfikacją sygnatury ekranu i RiskGuard. */
export async function saTapById(id: number, expectedSignature?: string, expectedLabel?: string): Promise<string> {
  const gate = await ensureAccess();
  if (gate) return gate;
  const pre = assessPhoneRisk({ action: "tapById", label: expectedLabel });
  if (pre.blocked) return `🛡 ${pre.reason}`;
  try {
    const r = await SA.tapById({ id, expectedSignature, expectedLabel });
    if (r.ok) return `✅ ${r.detail || `Kliknięto element [${id}].`}`;
    if (r.blocked) return `🛡 ${r.detail || "Zablokowano przez RiskGuard."}`;
    if (r.aborted) return `⚠️ ${r.detail || "Ekran zmienił się przed kliknięciem (Check-then-Act)."}`;
    return r.detail || `Nie udało się kliknąć elementu [${id}].`;
  } catch (e) {
    return `Błąd kliknięcia [${id}]: ${e instanceof Error ? e.message : String(e)}`;
  }
}

/** Wpisz tekst w aktywne (lub wskazane po [id]) pole — z blokadą pól haseł, Check-then-Act i opcjonalnym Enter/Szukaj. */
export async function saType(text: string, id?: number, expectedSignature?: string, submit = false): Promise<string> {
  const gate = await ensureAccess();
  if (gate) return gate;
  try {
    const r = await SA.type({
      text,
      ...(id ? { id } : {}),
      ...(expectedSignature ? { expectedSignature } : {}),
      ...(submit ? { submit: true } : {}),
    });
    if (r.ok) return `✅ Wpisałem: „${text}”${submit ? " i zatwierdziłem" : ""}.`;
    if (r.blocked) return `🛡 ${r.detail || "Zablokowano przez RiskGuard (pole hasła)."}`;
    if (r.aborted) return `⚠️ ${r.detail || "Ekran zmienił się przed wpisaniem (Check-then-Act)."}`;
    return r.detail || "Nie udało się wpisać — czy kursor jest w polu tekstowym?";
  } catch (e) {
    return `Błąd wpisywania: ${e instanceof Error ? e.message : String(e)}`;
  }
}

/** Przewiń ekran: down | up | left | right (Check-then-Act). */
export async function saScroll(direction: string, id?: number, expectedSignature?: string): Promise<string> {
  const gate = await ensureAccess();
  if (gate) return gate;
  const dir = (direction || "down").toLowerCase();
  try {
    const r = await SA.scroll({ direction: dir, ...(id ? { id } : {}), ...(expectedSignature ? { expectedSignature } : {}) });
    if (r.ok) return `✅ ${r.detail || `Przewinięto (${dir}).`}`;
    if (r.aborted) return `⚠️ ${r.detail || "Ekran zmienił się przed przewinięciem."}`;
    return r.detail || `Nie udało się przewinąć (${dir}).`;
  } catch (e) {
    return `Błąd przewijania: ${e instanceof Error ? e.message : String(e)}`;
  }
}

/** Cofnij ekran (przycisk Wstecz). */
export async function saBack(): Promise<string> {
  const gate = await ensureAccess();
  if (gate) return gate;
  try {
    const r = await SA.back();
    return r.ok ? "✅ Cofnięto (Wstecz)." : "Nie udało się cofnąć.";
  } catch (e) {
    return `Błąd cofania: ${e instanceof Error ? e.message : String(e)}`;
  }
}

/** Dotknij ekranu w punkcie (px). */
export async function saTap(x: number, y: number): Promise<string> {
  const gate = await ensureAccess();
  if (gate) return gate;
  try { const r = await SA.tap({ x, y }); return r.ok ? `✅ Dotknąłem (${x}, ${y}).` : "Nie udało się dotknąć w tym punkcie."; }
  catch (e) { return `Błąd dotknięcia: ${e instanceof Error ? e.message : String(e)}`; }
}

/** Akcja globalna: back | home | recents | notifications. */
export async function saGlobal(action: string): Promise<string> {
  const gate = await ensureAccess();
  if (gate) return gate;
  const a = action.toLowerCase();
  try { const r = await SA.global({ action: a }); return r.ok ? `✅ Wykonałem: ${a}.` : `Nie udało się: ${a}.`; }
  catch (e) { return `Błąd akcji ${a}: ${e instanceof Error ? e.message : String(e)}`; }
}

/** Otwórz aplikację po nazwie (np. „WhatsApp”, „Ustawienia”). Z RiskGuard dla banków/bezpieczeństwa. */
export async function saOpenApp(name: string): Promise<string> {
  if (!systemActionsAvailable()) return "Otwieranie aplikacji działa w aplikacji na Androidzie.";
  try {
    const r = await SA.openApp({ name });
    if (r.ok) return `✅ Otwieram: ${name}.`;
    if (r.blocked) return `🛡 ${r.detail || "Odrzucono przez RiskGuard."}`;
    return r.detail || `Nie znalazłem aplikacji: ${name}.`;
  } catch (e) {
    return `Błąd otwierania: ${e instanceof Error ? e.message : String(e)}`;
  }
}

/** Otwórz ekran Ustawień systemu (opcjonalnie sekcja: wifi, bluetooth, sound, display…). */
export async function saOpenSettings(section?: string): Promise<string> {
  if (!systemActionsAvailable()) return "Ustawienia systemu otworzę tylko w aplikacji na Androidzie.";
  try { const r = await SA.openSettings({ section }); return r.ok ? "✅ Otworzyłem Ustawienia." : "Nie udało się otworzyć tej sekcji ustawień."; }
  catch (e) { return `Błąd: ${e instanceof Error ? e.message : String(e)}`; }
}

/** Sprawdź gotowość bezpośredniego wysyłania SMS i dzwonienia na tym Androidzie. */
export async function saGetDirectCapabilities(): Promise<DirectCapabilitiesResponse | null> {
  if (!systemActionsAvailable()) return null;
  try {
    const r = await SA.getDirectCapabilities();
    return { ...r, supported: true };
  } catch {
    return { hasTelephony: true, canDirectSms: false, canDirectCall: false, sdkInt: 0, accessibilityEnabled: false, supported: false };
  }
}

/** Poproś jednorazowo Androida o uprawnienia SEND_SMS i CALL_PHONE do wykonywania akcji od A do Z. */
export async function saRequestDirectPermissions(): Promise<DirectCapabilitiesResponse | null> {
  if (!systemActionsAvailable()) return null;
  try {
    const r = await SA.requestDirectPermissions();
    return { ...r, supported: true };
  } catch {
    return { hasTelephony: true, canDirectSms: false, canDirectCall: false, sdkInt: 0, accessibilityEnabled: false, supported: false };
  }
}

/** Otwórz bezpośrednio stronę Informacje o aplikacji JARVIS (do odblokowania ustawień z ograniczeniami na Androidzie 15/16). */
export async function saOpenAppPermissions(): Promise<boolean> {
  if (!systemActionsAvailable()) return false;
  try {
    const r = await SA.openAppPermissions();
    return Boolean(r?.ok);
  } catch {
    return false;
  }
}

/** Wyślij SMS bezpośrednio przez natywny Android SmsManager (z łagodnym fallbackiem przy braku uprawnień lub starszym APK). */
export async function saSendSmsDirect(number: string, body?: string, allowPrompt = true): Promise<DirectSmsResponse> {
  if (!systemActionsAvailable()) {
    return { ok: false, sentDirect: false, unsupported: true, detail: "Tylko na Androidzie." };
  }
  try {
    return await SA.sendSmsDirect({ number, body: body || "", allowPrompt });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const unsupported = /unimplemented|not implemented|does not exist/i.test(msg);
    return { ok: false, sentDirect: false, unsupported, detail: msg };
  }
}

/** Zadzwoń bezpośrednio przez natywny Android ACTION_CALL (z łagodnym fallbackiem do dialera). */
export async function saMakeCallDirect(number: string, allowPrompt = true): Promise<DirectCallResponse> {
  if (!systemActionsAvailable()) {
    return { ok: false, calledDirect: false, unsupported: true, detail: "Tylko na Androidzie." };
  }
  try {
    return await SA.makeCallDirect({ number, allowPrompt });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const unsupported = /unimplemented|not implemented|does not exist/i.test(msg);
    return { ok: false, calledDirect: false, unsupported, detail: msg };
  }
}

/** Odczytaj ostatnie wiadomości SMS z telefonu (wymaga uprawnienia READ_SMS). */
export async function saReadSms(opts: {
  limit?: number;
  query?: string;
  box?: "all" | "inbox" | "sent";
  allowPrompt?: boolean;
} = {}): Promise<string> {
  if (!systemActionsAvailable()) {
    return "Odczyt SMS działa wyłącznie w aplikacji JARVIS na Androidzie.";
  }
  try {
    const r = await SA.readSms({
      limit: Math.max(1, Math.min(30, Number(opts.limit) || 10)),
      query: opts.query || "",
      box: opts.box || "all",
      allowPrompt: opts.allowPrompt !== false,
    });
    if (!r.ok) {
      return r.detail || "Nie udało się odczytać SMS-ów (sprawdź uprawnienie SMS w Ustawieniach aplikacji).";
    }
    const msgs = Array.isArray(r.messages) ? r.messages : [];
    if (!msgs.length) {
      return opts.query?.trim()
        ? `Brak wiadomości SMS pasujących do „${opts.query.trim()}”.`
        : "Skrzynka SMS jest pusta.";
    }
    const lines = msgs.map((m) => {
      const dir = m.type === "sent" ? "Wysłany" : "Odebrany";
      const when = m.dateFormatted || "";
      const body = String(m.body || "").replace(/\s+/g, " ").trim().slice(0, 220);
      return `[${dir}${when ? ` · ${when}` : ""}] ${m.address || "?"}: ${body}`;
    });
    return `Ostatnie SMS (${msgs.length}):\n${lines.join("\n")}`;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/unimplemented|not implemented|does not exist/i.test(msg)) {
      return "Zainstaluj nową pełną paczkę APK (📦 Dane → Aktualizacja JARVISA), aby odczytywać SMS-y.";
    }
    return `Błąd odczytu SMS: ${msg}`;
  }
}

/** Steruj głośnością Androida i trybem dzwonka (ciszej/głośniej/procent/wycisz/wibracje/normalny). */
export async function saControlVolume(opts: {
  action: "get" | "up" | "down" | "set" | "mute" | "unmute" | "silent" | "vibrate" | "normal";
  stream?: "media" | "ring" | "alarm" | "notification" | "call";
  percent?: number;
}): Promise<string> {
  if (!systemActionsAvailable()) {
    return "Sterowanie głośnością Androida działa w aplikacji na telefonie (na PC użyj desktop_volume).";
  }
  try {
    const r = await SA.controlVolume({
      action: opts.action,
      stream: opts.stream || "media",
      ...(opts.percent !== undefined ? { percent: opts.percent } : {}),
    });
    if (!r.ok) return r.detail || "Nie udało się zmienić głośności na telefonie.";
    return r.detail || `✅ Głośność (${r.stream || "media"}): ${r.percent ?? "?"}%`;
  } catch (e) {
    return `Błąd sterowania głośnością: ${e instanceof Error ? e.message : String(e)}`;
  }
}

/** Włącz lub wyłącz latarkę (flesz aparatu) w telefonie. */
export async function saToggleFlashlight(on: boolean): Promise<string> {
  if (!systemActionsAvailable()) return "Latarka działa tylko na telefonie z Androidem.";
  try {
    const r = await SA.toggleFlashlight({ on });
    return r.ok ? (r.detail || (on ? "✅ Latarka włączona." : "✅ Latarka wyłączona.")) : (r.detail || "Nie udało się przełączyć latarki.");
  } catch (e) {
    return `Błąd latarki: ${e instanceof Error ? e.message : String(e)}`;
  }
}

/** Uruchom wyszukiwanie w telefonie / przeglądarce po frazie. */
export async function saSearchOnPhone(query: string): Promise<string> {
  if (!systemActionsAvailable()) return "Wyszukiwanie na telefonie działa w aplikacji Android.";
  const q = String(query || "").trim();
  if (!q) return "Podaj frazę do wyszukania.";
  try {
    const r = await SA.searchOnPhone({ query: q });
    return r.ok ? (r.detail || `✅ Szukam na telefonie: „${q}”.`) : (r.detail || "Nie udało się uruchomić wyszukiwania.");
  } catch (e) {
    return `Błąd wyszukiwania: ${e instanceof Error ? e.message : String(e)}`;
  }
}

/** Poproś system Android o wyłączenie optymalizacji baterii dla JARVIS-a (stabilne działanie w tle). */
export async function saRequestIgnoreBatteryOptimizations(): Promise<string> {
  if (!systemActionsAvailable()) return "Ustawienia baterii dotyczą aplikacji Android.";
  try {
    const r = await SA.requestIgnoreBatteryOptimizations();
    return r.detail || (r.ok ? "✅ Otwarto zgodę na działanie w tle bez limitu baterii." : "Nie udało się otworzyć ustawień baterii.");
  } catch (e) {
    return `Błąd ustawień baterii: ${e instanceof Error ? e.message : String(e)}`;
  }
}

/** Włącz lub wyłącz działanie JARVIS-a w tle (usługa WakeWordService „Jarvis / Szef"). */
export async function saSetBackgroundMode(enabled: boolean): Promise<string> {
  if (!systemActionsAvailable()) return "Nasłuch i usługa w tle WakeWord działają w aplikacji Android.";
  try {
    const { startBackgroundWake, stopBackgroundWake } = await import("./wakeword");
    const { store } = await import("./store");
    if (enabled) {
      await startBackgroundWake();
      store.setSettings({ wakeWord: true, backgroundWake: true });
      return "✅ Działanie i nasłuch „Jarvis / Szef” w tle zostały włączone.";
    }
    await stopBackgroundWake();
    store.setSettings({ wakeWord: false, backgroundWake: false });
    return "✅ Nasłuch w tle został wyłączony.";
  } catch (e) {
    return `Błąd usługi w tle: ${e instanceof Error ? e.message : String(e)}`;
  }
}

export interface AndroidPersonalSeedPayload {
  v?: number;
  keys?: Record<string, string>;
  nvidiaKeys?: string[];
  defaultProvider?: string;
  autonomyProfile?: "STANDARD" | "OPERATOR" | "FULL" | "UNRESTRICTED";
  speak?: boolean;
  wakeWord?: boolean;
}

/** Odczytaj opcjonalny prywatny seed AES-256-GCM zaszyty wyłącznie w osobistym buildzie APK. */
export async function saReadPersonalSeed(): Promise<AndroidPersonalSeedPayload | null> {
  if (!systemActionsAvailable()) return null;
  try {
    const r = await SA.readPersonalSeed();
    if (!r || !r.ok || !r.json) return null;
    const parsed = JSON.parse(r.json) as AndroidPersonalSeedPayload;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export async function saGetDeviceTelemetry(): Promise<string> {
  if (!systemActionsAvailable()) return "Telemetria telefonu działa tylko w aplikacji Android APK.";
  try {
    const t = await SA.getDeviceTelemetry();
    if (!t.ok) return t.detail || "Nie udało się odczytać stanu telefonu.";
    return [
      `📱 ${t.manufacturer || ""} ${t.model || ""} (Android ${t.androidVersion || "?"})`.trim(),
      `• Bateria: ${t.batteryPct ?? "?"}%${t.charging ? " (ładowanie)" : ""}${typeof t.batteryTempC === "number" && t.batteryTempC > 0 ? ` · ${t.batteryTempC.toFixed(1)} °C` : ""}`,
      `• RAM wolny: ${t.ramFreeMb ?? "?"} / ${t.ramTotalMb ?? "?"} MB`,
      `• Pamięć wolna: ${t.storageFreeGb ?? "?"} / ${t.storageTotalGb ?? "?"} GB`,
      `• Sieć: ${t.network || "nieznana"}`,
    ].join("\n");
  } catch (e) {
    return `Błąd telemetrii: ${e instanceof Error ? e.message : String(e)}`;
  }
}

export async function saListInstalledApps(query?: string): Promise<string> {
  if (!systemActionsAvailable()) return "Lista aplikacji działa tylko w aplikacji Android APK.";
  try {
    const r = await SA.listInstalledApps({ query: query || "" });
    if (!r.ok) return r.detail || "Nie udało się pobrać listy aplikacji.";
    const apps = r.apps || [];
    if (!apps.length) return query ? `Nie znaleziono aplikacji pasujących do „${query}”.` : "Brak aplikacji na liście.";
    return `Zainstalowane aplikacje (${apps.length}):\n${apps.slice(0, 40).map((a) => `• ${a.name} (${a.packageName})`).join("\n")}`;
  } catch (e) {
    return `Błąd listy aplikacji: ${e instanceof Error ? e.message : String(e)}`;
  }
}

export async function saReadClipboard(): Promise<string> {
  if (!systemActionsAvailable()) return "Odczyt schowka Android działa tylko w APK.";
  try {
    const r = await SA.readClipboard();
    if (r.blocked) return r.detail || "RiskGuard zablokował odczyt wrażliwego schowka.";
    if (!r.ok) return r.detail || "Nie udało się odczytać schowka.";
    return r.text ? `Schowek telefonu:\n${r.text}` : "Schowek telefonu jest pusty.";
  } catch (e) {
    return `Błąd schowka: ${e instanceof Error ? e.message : String(e)}`;
  }
}

export async function saWriteClipboard(text: string): Promise<string> {
  if (!systemActionsAvailable()) return "Zapis do schowka Android działa tylko w APK.";
  try {
    const r = await SA.writeClipboard({ text: String(text || "") });
    return r.detail || (r.ok ? "✅ Skopiowano do schowka telefonu." : "Nie udało się zapisać do schowka.");
  } catch (e) {
    return `Błąd schowka: ${e instanceof Error ? e.message : String(e)}`;
  }
}

export async function saOpenQuickSettings(panel: string): Promise<string> {
  if (!systemActionsAvailable()) return "Panele systemowe Android działają tylko w APK.";
  try {
    const r = await SA.openQuickSettings({ panel: String(panel || "system") });
    return r.detail || (r.ok ? `✅ Otwarto panel: ${panel}` : "Nie udało się otworzyć panelu.");
  } catch (e) {
    return `Błąd ustawień: ${e instanceof Error ? e.message : String(e)}`;
  }
}
