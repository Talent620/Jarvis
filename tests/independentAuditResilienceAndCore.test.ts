// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { askJarvis, compactHistoryForOverflow, resolveProvider } from "../src/lib/brain";
import { sanitizeFailReason, classifyFailoverReason, shouldFallback } from "../src/lib/aiHelpers";
import { clearEvents, getEvents, logError } from "../src/lib/errorLog";
import {
  diagnoseError,
  executeRemedyAction,
  formatErrorWithSolution,
  type ErrorCode,
} from "../src/lib/errorDoctor";
import {
  audit,
  recordSystemActionEvent,
  requestConsent,
  riskOf,
  setConsentHandler,
} from "../src/lib/permissions";
import {
  _resetSession,
  enableAtRest,
  hasBlob,
  installSecretsVault,
  isAtRestEnabled,
} from "../src/lib/secretsVault";
import { askGemini } from "../src/lib/providers/gemini";
import { PROVIDERS, emptyKeys } from "../src/lib/providers/registry";
import { isSpeaking, resetSpeakingState } from "../src/lib/speakingState";
import { speak, stopSpeaking } from "../src/lib/voice";
import { store } from "../src/lib/store";
import { selectToolsForLocalWindow } from "../src/lib/toolSelector";
import { toolDefs } from "../src/lib/tools";
import { registerAndroidAudioUnlock } from "../src/lib/streamingTts";
import type { Msg } from "../src/lib/providers/types";

installSecretsVault();

const SETTINGS_KEY = "jarvis.settings.v2";
const BLOB_KEY = "jarvis.secrets.v1";

describe("Independent Audit — Resilience, Consent, Vault, Voice & Error Doctor (Batch 2)", () => {
  const origImpls: Record<string, unknown> = {};

  beforeEach(() => {
    for (const id of Object.keys(PROVIDERS)) {
      origImpls[id] = (PROVIDERS as Record<string, { impl: unknown }>)[id].impl;
    }
    _resetSession();
    resetSpeakingState();
    localStorage.removeItem(BLOB_KEY);
    localStorage.removeItem("jarvis.chats.v1");
    clearEvents();
    setConsentHandler(null);
    store.setSettings({
      provider: "auto",
      model: "auto",
      keys: { ...emptyKeys },
      secretsAtRest: false,
      onDeviceOnly: false,
      freeMode: false,
      autoConsent: false,
      requireConsentAlways: false,
      autonomyLevel: 1,
      voiceMode: "system",
      speak: false,
      ollamaUrl: "",
    });
  });

  afterEach(() => {
    for (const id of Object.keys(PROVIDERS)) {
      (PROVIDERS as Record<string, { impl: unknown }>)[id].impl = origImpls[id];
    }
    setConsentHandler(null);
    stopSpeaking();
    vi.restoreAllMocks();
  });

  it("compactHistoryForOverflow strictly preserves [user, assistant, user, ...] alternation across odd and even lengths", () => {
    for (const len of [5, 6, 7, 8, 9, 12]) {
      const msgs: Msg[] = Array.from({ length: len }, (_, idx) => ({
        role: idx % 2 === 0 ? "user" : "assistant",
        content: `Turn #${idx + 1} content ${"x".repeat(40)}`,
        ...(idx === len - 1 ? { image: "data:image/png;base64,AAAA" } : {}),
      }));
      const compacted = compactHistoryForOverflow(msgs);
      expect(compacted).not.toBeNull();
      expect(compacted![0].role).toBe("user");
      for (let i = 1; i < compacted!.length; i++) {
        expect(compacted![i].role).not.toBe(compacted![i - 1].role);
      }
      // Ostatnia wiadomość użytkownika i jej załącznik nie mogą zginąć
      const last = compacted![compacted!.length - 1];
      expect(last.content).toContain(`Turn #${len}`);
      expect(last.image).toBe("data:image/png;base64,AAAA");
    }

    // Sąsiednie wiadomości user z obrazem również są bezpiecznie scalane bez duplikacji ról
    const adjacentImg: Msg[] = [
      { role: "user", content: "Starsza 1" },
      { role: "assistant", content: "Odp 1" },
      { role: "user", content: "Starsza 2" },
      { role: "assistant", content: "Odp 2" },
      { role: "user", content: "Zrzut ekranu", image: "data:image/png;base64,BBBB" },
      { role: "user", content: "Dopisek do zrzutu" },
    ];
    const merged = compactHistoryForOverflow(adjacentImg)!;
    for (let i = 1; i < merged.length; i++) {
      expect(merged[i].role).not.toBe(merged[i - 1].role);
    }
    expect(merged[merged.length - 1].image).toBe("data:image/png;base64,BBBB");
  });

  it("requestConsent enforces fail-closed fresh consent on autopilot_run, system_files_write, and settings escalation", async () => {
    // Kontrakt klasyfikacji zachowany dla istniejących testów
    expect(riskOf("autopilot_run")).toBe("write");
    expect(riskOf("system_files_write")).toBe("write");

    // Nawet w trybie OPERATOR (autonomyLevel: 2) i autoConsent: true brak consentHandlera = FAIL-CLOSED (false)
    store.setSettings({ autonomyLevel: 2, autoConsent: true });
    expect(await requestConsent("autopilot_run", { goal: "fix repo" })).toBe(false);
    expect(await requestConsent("system_files_write", { path: "a.txt", content: "x" })).toBe(false);
    expect(
      await requestConsent("rollback_jarvis_settings", {
        snapshot: { onDeviceOnly: false, autoConsent: true },
      }),
    ).toBe(false);

    // Z podpiętym consentHandlerem wymusza freshOnly: true (nie akceptuje zapamiętanej zgody)
    const calls: Array<{ tool: string; freshOnly?: boolean }> = [];
    setConsentHandler(async (req) => {
      calls.push({ tool: req.tool, freshOnly: req.freshOnly });
      return { allow: true, remember: true };
    });

    expect(await requestConsent("autopilot_run", { goal: "fix repo" })).toBe(true);
    expect(await requestConsent("system_files_write", { path: "a.txt", content: "x" })).toBe(true);
    expect(calls).toEqual([
      { tool: "autopilot_run", freshOnly: true },
      { tool: "system_files_write", freshOnly: true },
    ]);
  });

  it("sanitizeFailReason, errorLog, errorDoctor, and permissions audit mask URL/query/JSON/SMTP/API secrets", () => {
    const fakeGemini = "AIza" + "SyAuditTestSecretKey000000000012345";
    const fakeAnth = "sk-ant-" + "api03-AuditSecretKey000000000012345";
    const smtpAppPass = "abcd efgh ijkl mnop";
    const rawErr = [
      `Connection failed to postgres://admin:SuperSecretDbPass99@db.internal:5432/prod`,
      `GET https://generativelanguage.googleapis.com/v1beta/models?key=${fakeGemini}`,
      `payload={"api_key":"raw-json-secret-999","token":"raw-token-888"}`,
      `Authorization: Basic dXNlcjpwYXNzMTIzNDU2Nzg5MA==`,
      `Anthropic error for ${fakeAnth} and SMTP pass ${smtpAppPass}`,
    ].join(" | ");

    const clean = sanitizeFailReason(rawErr, 800);
    expect(clean).not.toContain("SuperSecretDbPass99");
    expect(clean).not.toContain(fakeGemini);
    expect(clean).not.toContain("raw-json-secret-999");
    expect(clean).not.toContain("raw-token-888");
    expect(clean).not.toContain("dXNlcjpwYXNzMTIzNDU2Nzg5MA==");
    expect(clean).not.toContain(fakeAnth);
    expect(clean).not.toContain(smtpAppPass);

    const formatted = formatErrorWithSolution(rawErr);
    expect(formatted).not.toContain("SuperSecretDbPass99");
    expect(formatted).not.toContain(fakeGemini);

    logError("test.scope", rawErr, fakeAnth);
    const logged = JSON.stringify(getEvents());
    expect(logged).not.toContain("SuperSecretDbPass99");
    expect(logged).not.toContain(fakeGemini);
    expect(logged).not.toContain(fakeAnth);

    audit({
      tool: "send_email",
      input: { smtpPass: smtpAppPass, apiKey: fakeGemini, url: "https://u:TajneHaslo1@host.pl/x" },
      output: "ok",
      status: "ok",
    });
    recordSystemActionEvent({
      tool: "system_http_check",
      risk: "read",
      input: { endpoint: `https://api.example.com?key=${fakeGemini}` },
      output: `Checked ?token=${fakeGemini}`,
      ok: true,
    });
    const auditDump = JSON.stringify(store.data.audit);
    expect(auditDump).not.toContain(smtpAppPass);
    expect(auditDump).not.toContain(fakeGemini);
    expect(auditDump).not.toContain("TajneHaslo1");
  });

  it("secretsVault never wipes credentials when blob encryption/storage fails or blob is missing", async () => {
    const testKey = "AIza" + "VaultSafeKey123";
    store.setSettings({ secretsAtRest: false, keys: { ...emptyKeys, gemini: testKey } });

    // Symuluj błąd QuotaExceededError przy próbie zapisu zaszyfrowanego bloba
    const origSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
      if (k === BLOB_KEY) throw new DOMException("QuotaExceededError", "QuotaExceededError");
      return origSetItem.call(this, k, v);
    });

    const res = await enableAtRest("bezpieczneHaslo123");
    expect(res).toMatch(/Nie udało się zaszyfrować/i);
    expect(isAtRestEnabled()).toBe(false);
    expect(hasBlob()).toBe(false);
    expect(store.settings.keys.gemini).toBe(testKey);
    const persisted = JSON.parse(localStorage.getItem(SETTINGS_KEY)!);
    expect(persisted.keys.gemini).toBe(testKey);

    vi.restoreAllMocks();

    // Nawet jeśli ktoś ustawi secretsAtRest: true bez istniejącego bloba, persist transform NIE wymaże kluczy
    localStorage.removeItem(BLOB_KEY);
    store.setSettings({ secretsAtRest: true, keys: { ...emptyKeys, gemini: testKey } });
    const persistedWithoutBlob = JSON.parse(localStorage.getItem(SETTINGS_KEY)!);
    expect(persistedWithoutBlob.keys.gemini).toBe(testKey);
  });

  it("voice.ts + speakingState.ts have zero static cycle with whisperListener.ts, send Gemini key in header, and reset isSpeaking()", async () => {
    const voiceSrc = readFileSync(resolve(__dirname, "../src/lib/voice.ts"), "utf8");
    const whisperSrc = readFileSync(resolve(__dirname, "../src/lib/whisperListener.ts"), "utf8");
    const speakingSrc = readFileSync(resolve(__dirname, "../src/lib/speakingState.ts"), "utf8");
    expect(whisperSrc).not.toMatch(/^import\s+(?!type\b).*from\s+["']\.\/voice["']/m);
    expect(speakingSrc).not.toMatch(/from\s+["']/);
    expect(voiceSrc).toMatch(/from\s+["']\.\/speakingState["']/);

    // Sprawdź callGemini — klucz wyłącznie w x-goog-api-key, nigdy w URL
    const seenUrls: string[] = [];
    const seenHeaders: Array<Record<string, string>> = [];
    const fakeKey = "AIza" + "HeaderOnlyKey999";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      seenUrls.push(String(input));
      seenHeaders.push((init?.headers as Record<string, string>) || {});
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: "OK" }] } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const out = await askGemini({
      apiKey: fakeKey,
      model: "gemini-2.5-flash",
      system: "sys",
      history: [{ role: "user", content: "hej" }],
      tools: [],
      webSearch: false,
    });
    expect(out.text).toBe("OK");
    expect(seenUrls[0]).not.toContain(fakeKey);
    expect(seenUrls[0]).not.toContain("key=");
    expect(seenHeaders[0]["x-goog-api-key"]).toBe(fakeKey);

    // Sprawdź speak() z silnikiem Gemini TTS — po zakończeniu audio isSpeaking() MUSI wrócić do false!
    const origAudio = globalThis.Audio;
    class MockAudio {
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      volume = 1;
      pause() {}
      play() {
        setTimeout(() => this.onended?.(), 5);
        return Promise.resolve();
      }
    }
    (globalThis as unknown as { Audio: unknown }).Audio = MockAudio;
    if (!URL.createObjectURL) {
      URL.createObjectURL = () => "blob:mock-audio";
    } else {
      vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mock-audio");
    }
    if (!URL.revokeObjectURL) {
      URL.revokeObjectURL = () => {};
    } else {
      vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    }

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      seenUrls.push(String(input));
      seenHeaders.push((init?.headers as Record<string, string>) || {});
      const pcm = btoa(String.fromCharCode(0, 0, 0, 0));
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ inlineData: { data: pcm } }] } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    try {
      store.setSettings({
        speak: true,
        voiceMode: "gemini",
        keys: { ...emptyKeys, gemini: fakeKey },
      });
      await speak("Test odpowiedzi głosowej.", store.settings);
      expect(isSpeaking()).toBe(false);
      const ttsUrl = seenUrls[seenUrls.length - 1];
      const ttsHeaders = seenHeaders[seenHeaders.length - 1];
      expect(ttsUrl).not.toContain(fakeKey);
      expect(ttsHeaders["x-goog-api-key"]).toBe(fakeKey);
    } finally {
      (globalThis as unknown as { Audio: unknown }).Audio = origAudio;
    }
  });

  it("freeMode: true is strictly fail-closed when only paid providers (Anthropic/Modal) are configured, and AbortSignal aborts without retry", async () => {
    store.setSettings({
      freeMode: true,
      provider: "auto",
      ollamaUrl: "",
      keys: {
        ...emptyKeys,
        anthropic: "sk-ant-" + "paidOnlyKey",
        modal: "modal-paid-token",
      },
    });
    expect(resolveProvider()).toBeNull();

    // Nawet ręczne ustawienie provider: "anthropic" przy freeMode: true jest blokowane
    store.setSettings({ provider: "anthropic" });
    expect(resolveProvider()).toBeNull();

    // classifyFailoverReason & shouldFallback obsługują 408 / 504 / 529
    expect(shouldFallback(new Error("HTTP 408 Request Timeout"))).toBe(true);
    expect(shouldFallback(new Error("HTTP 529 Overloaded"))).toBe(true);
    expect(classifyFailoverReason(new Error("HTTP 408 Request Timeout"))).toBe("timeout");
    expect(classifyFailoverReason(new Error("HTTP 529 Overloaded"))).toBe("unavailable");

    // Pre-aborted AbortSignal przerywa askJarvis natychmiast bez retry
    let providerCalls = 0;
    store.setSettings({
      freeMode: false,
      provider: "groq",
      keys: { ...emptyKeys, groq: "gsk_test" },
    });
    PROVIDERS.groq.impl = async () => {
      providerCalls += 1;
      return { text: "unexpected" };
    };
    const ac = new AbortController();
    ac.abort();
    await expect(
      askJarvis([{ role: "user", content: "test" }], undefined, undefined, undefined, undefined, { signal: ac.signal }),
    ).rejects.toThrow(/aborted/i);
    expect(providerCalls).toBe(0);
  });

  it("diagnoseError covers all 33 deterministic ErrorCodes, respects scope precedence, and protects onDeviceOnly & chat history", async () => {
    const cases: Array<[string, Parameters<typeof diagnoseError>[1], ErrorCode]> = [
      ["Brak skonfigurowanego mózgu AI", undefined, "ai_no_brain"],
      ["API_KEY_INVALID from generativelanguage", { provider: "gemini" }, "ai_gemini_auth"],
      ["HTTP 401 invalid_api_key", { provider: "groq" }, "ai_invalid_key"],
      ["HTTP 402 insufficient_quota billing", { provider: "openrouter" }, "ai_quota_or_billing"],
      ["HTTP 429 Too Many Requests", { provider: "groq" }, "ai_rate_limit"],
      ["HTTP 503 Service Unavailable upstream", { provider: "groq" }, "ai_server_error"],
      ["HTTP 413 context_length_exceeded", { provider: "groq" }, "ai_context_overflow"],
      ["HTTP 404 model_not_found", { provider: "groq" }, "ai_model_not_found"],
      ["Model does not support tool calling", { provider: "openrouter" }, "ai_tools_unsupported"],
      ["Model does not support image input", { provider: "groq" }, "ai_vision_unsupported"],
      ["Tryb on-device jest włączony — zablokowano", undefined, "ai_on_device_blocked"],
      ["connect ECONNREFUSED 127.0.0.1:11434", undefined, "ollama_unreachable"],
      ["model 'qwen99' not found, try pulling it first", { provider: "ollama" }, "ollama_model_missing"],
      ["CUDA out of memory allocating llama runner", { provider: "ollama" }, "ollama_oom"],
      ["Blocked by CORS policy: No Access-Control-Allow-Origin", undefined, "cors_or_mixed_content"],
      ["Failed to fetch (ERR_INTERNET_DISCONNECTED)", undefined, "network_offline"],
      ["Request timed out after 30000ms (ETIMEDOUT)", undefined, "network_timeout"],
      ["HTTP 401 Unauthorized from Forge", { scope: "forge" }, "forge_unreachable"],
      ["Site OS 127.0.0.1:3210 ECONNREFUSED", { scope: "siteos" }, "siteos_unreachable"],
      ["Sales OS endpoint not configured", { tool: "salesos_leads" }, "salesos_unconfigured"],
      ["Brak połączenia Google OAuth Gmail", { tool: "gmail_list" }, "google_oauth_missing"],
      ["SMTP 535 Authentication credentials invalid", { tool: "send_email" }, "smtp_auth_failed"],
      ["NotAllowedError: Permission denied", { scope: "voice:mic" }, "mic_permission_denied"],
      ["NotAllowedError: Permission denied", { scope: "vision:camera" }, "camera_permission_denied"],
      ["ElevenLabs HTTP 401 unauthorized voice", { scope: "tts" }, "tts_voice_failed"],
      ["QuotaExceededError: localStorage full", undefined, "storage_quota_full"],
      ["Sejf kluczy jest zablokowany (vault locked)", undefined, "vault_locked"],
      ["Funkcja wymaga aplikacji desktop Electron", undefined, "desktop_bridge_missing"],
      ["AccessibilityService nieaktywny w Androidzie", undefined, "android_accessibility_off"],
      ["error TS2322: Type 'string' is not assignable to type 'number'", undefined, "code_syntax_or_type"],
      ["CONFLICT (content): Merge conflict in src/App.tsx", undefined, "git_conflict_or_dirty"],
      ["TypeError: Cannot read properties of undefined", { scope: "ui:Finanse" }, "react_render_crash"],
      ["HTTP 404 Not Found on external page", { tool: "web_research" }, "general_recoverable"],
    ];

    const seenCodes = new Set<ErrorCode>();
    for (const [msg, ctx, expected] of cases) {
      const diag = diagnoseError(msg, ctx);
      expect(diag.code).toBe(expected);
      seenCodes.add(diag.code);
    }
    expect(seenCodes.size).toBe(33);

    // Nawet gdy navigator.onLine === false, crash komponentu Reacta (ui:*) nadal jest klasyfikowany jako react_render_crash!
    const origOnLine = Object.getOwnPropertyDescriptor(window.navigator, "onLine");
    Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => false });
    try {
      const uiOffline = diagnoseError("TypeError: Cannot read properties of null", { scope: "ui:Calendar" });
      expect(uiOffline.code).toBe("react_render_crash");
    } finally {
      if (origOnLine) Object.defineProperty(window.navigator, "onLine", origOnLine);
    }

    // enable_free_mode oraz switch_cloud_auto NIGDY nie wyłączają po cichu ochrony onDeviceOnly!
    store.setSettings({ onDeviceOnly: true, freeMode: false });
    await executeRemedyAction("enable_free_mode");
    expect(store.settings.onDeviceOnly).toBe(true);
    expect(store.settings.freeMode).toBe(true);

    await executeRemedyAction("switch_cloud_auto");
    expect(store.settings.onDeviceOnly).toBe(true);

    // free_storage_space NIGDY nie kasuje rozmów użytkownika (nawet przy 25 sesjach!), jedynie odchudza obrazy base64
    const bigImg = "data:image/png;base64," + "A".repeat(120_000);
    const sessions = Array.from({ length: 25 }, (_, i) => ({
      id: `chat-${i + 1}`,
      title: `Rozmowa #${i + 1}`,
      createdAt: Date.now() - i * 1000,
      updatedAt: Date.now() - i * 1000,
      messages: [{ role: "user", content: `Wiadomość ${i + 1}`, image: i > 0 ? bigImg : undefined }],
    }));
    localStorage.setItem("jarvis.chats.v1", JSON.stringify(sessions));
    await executeRemedyAction("free_storage_space");
    const afterSessions = JSON.parse(localStorage.getItem("jarvis.chats.v1")!);
    expect(afterSessions).toHaveLength(25);
    expect(afterSessions[24].id).toBe("chat-25");
    expect(afterSessions[24].messages[0].image).toBeUndefined();
  });

  it("selectToolsForLocalWindow oraz invokeProviderSelfHealing chronią lokalne okno num_ctx=4096 przed przepełnieniem 150 schematami narzędzi", async () => {
    // Ogólne zapytanie bez słów kluczowych narzędzi w oknie 4096 NIE wysyła ~150 schematów (~26k tokenów)
    expect(selectToolsForLocalWindow("Ile to jest 7 razy 8?", toolDefs, 4096, 8000)).toEqual([]);

    // Zapytanie domenowe wybiera dopasowane narzędzia i mieści się w budżecie num_ctx=4096
    const finLocal = selectToolsForLocalWindow("Oblicz ratę kredytu hipotecznego", toolDefs, 4096, 7000);
    expect(finLocal.length).toBeGreaterThan(0);
    expect(finLocal.length).toBeLessThan(15);
    expect(finLocal.some((t) => t.name === "financial_calculator")).toBe(true);

    // Duże okno (>= 32768) zachowuje pełny zestaw jak w chmurze
    expect(selectToolsForLocalWindow("Ile to jest 7 razy 8?", toolDefs, 32768, 8000).length).toBe(toolDefs.length);

    // Error Doctor rozpoznaje natywny błąd Ollama 0.20 "exceeds the available context size" oraz polskie opakowanie
    expect(
      diagnoseError("request (27933 tokens) exceeds the available context size (4096 tokens)", { provider: "ollama" }).code,
    ).toBe("ai_context_overflow");
    expect(
      diagnoseError("Ollama odrzuciła zapytanie: przekroczono kontekst modelu.", { provider: "ollama" }).code,
    ).toBe("ai_context_overflow");
    expect(diagnoseError("TypeError: fetch failed", { provider: "ollama" }).code).toBe("ollama_unreachable");
    expect(diagnoseError("TypeError: fetch failed").code).toBe("network_offline");

    // In-flight self-healing: jeśli 1-turowe zapytanie z narzędziami mimo wszystko przekroczy kontekst, askJarvis zrzuca tools=[] i odpowiada!
    const calls: number[] = [];
    store.setSettings({
      provider: "groq",
      model: "llama-3.3-70b-versatile",
      freeMode: false,
      onDeviceOnly: false,
      keys: { ...emptyKeys, groq: "gsk_test" },
    });
    PROVIDERS.groq.impl = async (ctx) => {
      calls.push(ctx.tools.length);
      if (ctx.tools.length > 0) {
        throw new Error("request (27933 tokens) exceeds the available context size (4096 tokens)");
      }
      return { text: "Odpowiedź po zrzuceniu ciężkich schematów narzędzi.", tools: [] };
    };
    const healed = await askJarvis([{ role: "user", content: "Oblicz ratę kredytu 100000 zł" }]);
    expect(healed.text).toContain("zrzuceniu ciężkich schematów");
    expect(calls.length).toBe(2);
    expect(calls[0]).toBeGreaterThan(0);
    expect(calls[1]).toBe(0);

    // registerAndroidAudioUnlock nie rzuca błędu w minimalnym środowisku bez window.addEventListener
    expect(() => registerAndroidAudioUnlock()).not.toThrow();
  });
});
