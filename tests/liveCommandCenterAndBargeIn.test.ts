// @vitest-environment jsdom
import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import JarvisCommandCenter from "../src/components/JarvisCommandCenter";
import LiveOverlay from "../src/components/LiveOverlay";
import { BargeInController } from "../src/lib/modalVoice";
import { __resetEngineManagerForTests } from "../src/lib/engineManager";
import { __resetSupervisorForTests } from "../src/lib/autonomousSupervisor";
import { clearColabTelemetry } from "../src/lib/colabTelemetry";
import { store } from "../src/lib/store";

describe("JarvisCommandCenter, LiveOverlay (Live Command Center) oraz Barge-In bez regresji", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    clearColabTelemetry();
    __resetEngineManagerForTests();
    __resetSupervisorForTests();
    store.setSettings({
      provider: "gemini",
      model: "gemini-2.5-flash",
      modalUrl: "",
      liveVoiceUrl: "http://127.0.0.1:3230",
      autoUpdateMode: "auto",
      keys: { ...store.settings.keys, gemini: "AIzaMockLiveKey1234567" },
    });

    // Bezpieczne stuby dla jsdom podczas renderu LiveOverlay
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ ok: false }), { status: 404 })),
    );
    if (!navigator.mediaDevices) {
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: {
          getUserMedia: vi.fn(async () => ({
            getTracks: () => [{ stop: () => {} }],
          })),
        },
      });
    }
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renderuje zunifikowany ekran JarvisCommandCenter z wszystkimi 4 sekcjami, 9 silnikami i trybami aktualizacji", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    flushSync(() => {
      root.render(
        React.createElement(JarvisCommandCenter, {
          onOpenLive: () => {},
          onOpenCloudControl: () => {},
        }),
      );
    });

    const text = container.textContent || "";
    expect(text).toContain("JARVIS COMMAND CENTER 3.0");
    expect(text).toContain("SAFE");
    expect(text).toContain("OPERATOR");
    expect(text).toContain("AUTONOMOUS");
    expect(text).toContain("RiskGuard: AKTYWNY");
    expect(text).toContain("PAUZA");
    expect(text).toContain("STOP");
    expect(text).toContain("Audio ≠ Mózg AI ≠ STT ≠ TTS");
    expect(container.querySelectorAll("[data-engine-id]").length).toBe(9);
    expect(text).toContain("Google Colab — Prawdziwe Saldo Compute Units");
    expect(text).toContain("25%");
    expect(text).toContain("15%");
    expect(text).toContain("10%");
    expect(text).toContain("Auto Update 3.0");
    expect(text).toContain("stage (Przygotuj w tle)");
    expect(text).toContain("Rollback");

    flushSync(() => root.unmount());
  });

  it("renderuje LiveOverlay Live Command Center z oddzielonym Audio/Mózg/STT/TTS i wszystkimi 9 przyciskami akcji", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    flushSync(() => {
      root.render(
        React.createElement(LiveOverlay, {
          onClose: () => {},
        }),
      );
    });

    const hud = container.querySelector('[aria-label="Live Command Center"]');
    expect(hud).not.toBeNull();
    const hudText = hud?.textContent || "";

    expect(hudText).toContain("Audio:");
    expect(hudText).toContain("Mózg AI:");
    expect(hudText).toContain("STT:");
    expect(hudText).toContain("TTS:");
    expect(hudText).toContain("GPU/VRAM:");
    expect(hudText).toContain("TTFT / TTFA:");
    expect(hudText).toContain("Mikrofon:");
    expect(hudText).toContain("Rozmowa:");
    expect(hudText).toContain("Połączenie:");
    expect(hudText).toContain("Saldo Colab:");
    // Gdy aktywne Gemini Live, Colab nie może udawać mózgu konwersacji
    const spans = Array.from(hud!.querySelectorAll("span")).map((s) => s.textContent || "");
    const brainSpan = spans.find((s) => s.indexOf("Mózg AI:") === 0) || "";
    expect(brainSpan).toContain("Gemini Live");
    expect(brainSpan).not.toMatch(/Colab/i);

    for (const btnLabel of [
      "URUCHOM JARVIS LIVE",
      "ZATRZYMAJ",
      "PAUZA",
      "WZNÓW",
      "ZMIEŃ MODEL",
      "ZMIEŃ GPU",
      "NAPRAW POŁĄCZENIE",
      "OSZCZĘDZAJ CU",
      "STOP WSZYSTKICH SILNIKÓW",
    ]) {
      expect(hudText).toContain(btnLabel);
    }

    flushSync(() => root.unmount());
  });

  it("chroni natychmiastowe przerywanie głosem (BargeInController) przed regresją", () => {
    let interrupts = 0;
    const ctrl = new BargeInController({
      threshold: 0.1,
      minFrames: 3,
      onInterrupt: () => {
        interrupts++;
      },
    });

    const signal = ctrl.beginSpeaking();
    expect(signal.aborted).toBe(false);
    expect(ctrl.isSpeaking()).toBe(true);

    // Poniżej progu lub pojedynczy trzask -> nie przerywa
    expect(ctrl.feedMicLevel(0.05)).toBe(false);
    expect(ctrl.feedMicLevel(0.25)).toBe(false);
    expect(ctrl.feedMicLevel(0.02)).toBe(false); // resetuje licznik gorących ramek
    expect(interrupts).toBe(0);
    expect(signal.aborted).toBe(false);

    // 3 kolejne ramki powyżej progu -> natychmiastowy barge-in + abort strumienia
    expect(ctrl.feedMicLevel(0.18)).toBe(false);
    expect(ctrl.feedMicLevel(0.22)).toBe(false);
    expect(ctrl.feedMicLevel(0.15)).toBe(true);
    expect(interrupts).toBe(1);
    expect(signal.aborted).toBe(true);
    expect(ctrl.isSpeaking()).toBe(false);

    ctrl.endSpeaking();
    expect(ctrl.isSpeaking()).toBe(false);
  });
});
