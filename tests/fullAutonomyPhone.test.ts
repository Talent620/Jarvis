// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  getAutonomyProfile,
  setAutonomyProfile,
  isFullAutonomyAutoAllowed,
  isAutoAllowedByAutonomy,
  isPersonalAutonomyTool,
  isRestrictedPhoneTarget,
  isPrivilegeEscalatingSettingsPatch,
  requestConsent,
  setConsentHandler,
  setAutoConsent,
  clearOutboundScope,
} from "../src/lib/permissions";
import { parseLocalToolCommand } from "../src/lib/localToolCommands";
import { store } from "../src/lib/store";

describe("FULL Autonomy A->Z + Direct Phone Actions + Guardrails", () => {
  beforeEach(() => {
    setConsentHandler(null);
    setAutoConsent(false);
    clearOutboundScope();
    store.setSettings({ requireConsentAlways: false, autonomyProfile: "STANDARD" });
    localStorage.clear();
  });

  afterEach(() => {
    setConsentHandler(null);
    setAutoConsent(false);
    clearOutboundScope();
    store.setSettings({ requireConsentAlways: false, autonomyProfile: "STANDARD" });
    vi.restoreAllMocks();
  });

  it("STANDARD i OPERATOR zachowują dotychczasową ochronę, a FULL przepuszcza osobiste akcje A→Z bez popupu", async () => {
    expect(getAutonomyProfile()).toBe("STANDARD");
    expect(await requestConsent("send_sms", { number: "600100200", body: "Hej" })).toBe(false);
    expect(await requestConsent("make_call", { number: "600100200" })).toBe(false);

    setAutonomyProfile("OPERATOR");
    expect(await requestConsent("send_sms", { number: "600100200", body: "Hej" })).toBe(false);

    setAutonomyProfile("FULL");
    expect(getAutonomyProfile()).toBe("FULL");
    expect(isPersonalAutonomyTool("send_sms")).toBe(true);
    expect(isFullAutonomyAutoAllowed("send_sms", { number: "600100200", body: "Hej" })).toBe(true);
    expect(isAutoAllowedByAutonomy("make_call", { number: "+48600100200" })).toBe(true);

    // Bez żadnego popupu (consentHandler === null) osobiste akcje A→Z przechodzą od razu
    expect(await requestConsent("send_sms", { number: "600100200", body: "Jadę już" })).toBe(true);
    expect(await requestConsent("text_contact", { name: "Mama", body: "Będę o 18" })).toBe(true);
    expect(await requestConsent("make_call", { number: "+48600100200" })).toBe(true);
    expect(await requestConsent("call_contact", { name: "Mama" })).toBe(true);
    expect(await requestConsent("navigate_to", { destination: "Warszawa" })).toBe(true);
    expect(await requestConsent("open_service", { service: "spotify" })).toBe(true);
    expect(await requestConsent("smart_home", { entity_id: "light.salon", action: "on" })).toBe(true);
    expect(await requestConsent("gmail_send", { to: "kolega@example.test", subject: "Cześć", body: "Daj znać" })).toBe(true);
    expect(await requestConsent("gcal_add", { title: "Spotkanie" })).toBe(true);
  });

  it("w trybie FULL twarde granice bezpieczeństwa nadal działają: hasła, płatności, usuwanie, system, shortcody premium, 112 i requireConsentAlways", async () => {
    setAutonomyProfile("FULL");

    // 1) Pola haseł — bezwzględny zakaz zawsze
    setConsentHandler(async () => ({ allow: true, remember: true }));
    expect(await requestConsent("android_type", { isPassword: true, text: "sekret" })).toBe(false);

    // 2) Bez UI (headless): krytyczne/destrukcyjne/płatnicze nadal fail-closed!
    setConsentHandler(null);
    expect(await requestConsent("system_terminal", { cmd: "rm -rf /" })).toBe(false);
    expect(await requestConsent("desktop_power", { action: "shutdown" })).toBe(false);
    expect(await requestConsent("clear_tally", {})).toBe(false);
    expect(await requestConsent("autopilot_decide", { decision: "approve" })).toBe(false);
    expect(await requestConsent("send_offers_all", {})).toBe(false);
    expect(await requestConsent("android_tap_id", { id: 1, expectedLabel: "Zapłać BLIK 500 zł" })).toBe(false);
    expect(await requestConsent("android_tap_id", { id: 2, expectedLabel: "Usuń konto" })).toBe(false);

    // 3) Krótkie płatne numery SMS (<7 cyfr) i numery alarmowe (112/999) NIE przechodzą po cichu
    expect(isRestrictedPhoneTarget("send_sms", { number: "72068", body: "START" })).toBe(true);
    expect(await requestConsent("send_sms", { number: "72068", body: "START" })).toBe(false);
    expect(isRestrictedPhoneTarget("make_call", { number: "112" })).toBe(true);
    expect(await requestConsent("make_call", { number: "112" })).toBe(false);
    expect(await requestConsent("make_call", { number: "999" })).toBe(false);

    // 4) Eskalacja do FULL z poziomu narzędzia LLM nadal wymaga świeżej zgody UI
    expect(isPrivilegeEscalatingSettingsPatch({ autonomyProfile: "FULL" })).toBe(true);
    expect(await requestConsent("update_jarvis_settings", { autonomyProfile: "FULL" })).toBe(false);

    // 5) requireConsentAlways === true wyłącza auto-wykonanie także w FULL
    store.setSettings({ requireConsentAlways: true });
    expect(await requestConsent("send_sms", { number: "600100200", body: "Hej" })).toBe(false);
  });

  it("parseLocalToolCommand rozpoznaje bezpośrednie komendy SMS i telefon w 0 ms, bez fałszywych trafień", () => {
    expect(parseLocalToolCommand("wyślij sms na 600100200 testuje")).toEqual({
      name: "send_sms",
      input: { number: "600100200", body: "testuje" },
    });
    expect(parseLocalToolCommand("Jarvis, wyślij sms do +48 600 100 200 o treści: Jadę już")).toEqual({
      name: "send_sms",
      input: { number: "+48600100200", body: "Jadę już" },
    });
    expect(parseLocalToolCommand("napisz smsa na numer 600-100-200 z treścią „Zaraz będę”")).toEqual({
      name: "send_sms",
      input: { number: "600100200", body: "Zaraz będę" },
    });
    expect(parseLocalToolCommand("zadzwoń na 600100200")).toEqual({
      name: "make_call",
      input: { number: "600100200" },
    });
    expect(parseLocalToolCommand("Jarvis, zadzwoń pod numer +48 600 100 200")).toEqual({
      name: "make_call",
      input: { number: "+48600100200" },
    });
    // Rozmowy i kontakty tekstowe idą normalnie do LLM
    expect(parseLocalToolCommand("wyślij sms do mamy że będę później")).toBeNull();
    expect(parseLocalToolCommand("jak wysłać sms z telefonu?")).toBeNull();
  });
});
