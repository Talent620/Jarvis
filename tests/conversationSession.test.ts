import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cycleDockPosition,
  endLive,
  getConversationSession,
  getPreferredConversationMode,
  interruptLive,
  mapEngineStateToPhase,
  pauseLive,
  publishLiveState,
  registerLiveController,
  requestLiveStart,
  resetConversationSessionForTests,
  resumeLive,
  sendTextToLive,
  setConversationMode,
  setLiveView,
  subscribeConversationSession,
  toggleLiveMute,
  toggleLivePause,
  type LiveController,
} from "../src/lib/conversationSession";

describe("JARVIS 7.0 — ConversationSessionManager (P1–P3)", () => {
  const mem = new Map<string, string>();

  beforeEach(() => {
    mem.clear();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
      setItem: (k: string, v: string) => {
        mem.set(k, String(v));
      },
      removeItem: (k: string) => {
        mem.delete(k);
      },
    });
    resetConversationSessionForTests();
  });

  afterEach(() => {
    resetConversationSessionForTests();
    vi.unstubAllGlobals();
  });

  it("1. startuje w domyślnym trybie chat i bez aktywnego mikrofonu", () => {
    const snap = getConversationSession();
    expect(snap.active).toBe(false);
    expect(snap.mode).toBe("chat");
    expect(snap.phase).toBe("idle");
    expect(snap.muted).toBe(false);
    expect(snap.paused).toBe(false);
  });

  it("2. setConversationMode zapisuje preferencję do localStorage bez uruchamiania Live", () => {
    setConversationMode("hybrid");
    expect(getPreferredConversationMode()).toBe("hybrid");
    expect(mem.get("jarvis.conversationMode")).toBe("hybrid");
    expect(getConversationSession().active).toBe(false);
    expect(getConversationSession().mode).toBe("hybrid");
  });

  it("3. requestLiveStart ustawia active=true, connecting, sessionId i zamienia chat -> live", () => {
    const snap = requestLiveStart({ view: "dock" });
    expect(snap.active).toBe(true);
    expect(snap.view).toBe("dock");
    expect(snap.phase).toBe("connecting");
    expect(snap.mode).toBe("live");
    expect(snap.sessionId).toMatch(/^live_/);
  });

  it("4. requestLiveStart z trybem hybrid zachowuje tryb hybrydowy", () => {
    const snap = requestLiveStart({ view: "full", mode: "hybrid" });
    expect(snap.active).toBe(true);
    expect(snap.mode).toBe("hybrid");
    expect(snap.view).toBe("full");
  });

  it("5. setLiveView przełącza widok między full, dock i mini", () => {
    requestLiveStart({ view: "full" });
    setLiveView("dock");
    expect(getConversationSession().view).toBe("dock");
    setLiveView("mini");
    expect(getConversationSession().view).toBe("mini");
    setLiveView("full");
    expect(getConversationSession().view).toBe("full");
  });

  it("6. toggleLiveMute przekazuje stan wyciszenia do zarejestrowanego kontrolera", () => {
    const ctrl: LiveController = {
      setMuted: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
      interrupt: vi.fn(),
      end: vi.fn(),
      sendText: vi.fn(() => true),
    };
    registerLiveController(ctrl);
    requestLiveStart();

    expect(toggleLiveMute()).toBe(true);
    expect(ctrl.setMuted).toHaveBeenCalledWith(true);
    expect(getConversationSession().muted).toBe(true);

    expect(toggleLiveMute()).toBe(false);
    expect(ctrl.setMuted).toHaveBeenLastCalledWith(false);
    expect(getConversationSession().muted).toBe(false);
  });

  it("7. pauseLive, resumeLive i toggleLivePause poprawnie sterują kontrolerem i fazą", () => {
    const ctrl: LiveController = {
      setMuted: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
      interrupt: vi.fn(),
      end: vi.fn(),
      sendText: vi.fn(() => true),
    };
    registerLiveController(ctrl);
    requestLiveStart();

    pauseLive();
    expect(ctrl.pause).toHaveBeenCalledTimes(1);
    expect(getConversationSession().paused).toBe(true);
    expect(getConversationSession().muted).toBe(true);
    expect(getConversationSession().phase).toBe("paused");

    resumeLive();
    expect(ctrl.resume).toHaveBeenCalledTimes(1);
    expect(getConversationSession().paused).toBe(false);
    expect(getConversationSession().muted).toBe(false);
    expect(getConversationSession().phase).toBe("listening");

    expect(toggleLivePause()).toBe(true);
    expect(toggleLivePause()).toBe(false);
  });

  it("8. interruptLive wywołuje ctrl.interrupt()", () => {
    const ctrl: LiveController = {
      setMuted: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
      interrupt: vi.fn(),
      end: vi.fn(),
      sendText: vi.fn(() => true),
    };
    registerLiveController(ctrl);
    interruptLive();
    expect(ctrl.interrupt).toHaveBeenCalledTimes(1);
  });

  it("9. endLive z zarejestrowanym kontrolerem wywołuje ctrl.end()", () => {
    const ctrl: LiveController = {
      setMuted: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
      interrupt: vi.fn(),
      end: vi.fn(),
      sendText: vi.fn(() => true),
    };
    registerLiveController(ctrl);
    requestLiveStart();
    endLive();
    expect(ctrl.end).toHaveBeenCalledTimes(1);
  });

  it("10. endLive bez kontrolera bezpiecznie resetuje cały stan sesji", () => {
    requestLiveStart({ view: "dock", mode: "hybrid" });
    publishLiveState({ phase: "listening", engine: "gemini", detail: "OK" });
    endLive();
    const snap = getConversationSession();
    expect(snap.active).toBe(false);
    expect(snap.sessionId).toBeNull();
    expect(snap.phase).toBe("idle");
    expect(snap.engine).toBe("");
    expect(snap.startedAt).toBeNull();
  });

  it("11. sendTextToLive zwraca false bez aktywnej sesji/kontrolera i true z kontrolerem", () => {
    const ctrl: LiveController = {
      setMuted: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
      interrupt: vi.fn(),
      end: vi.fn(),
      sendText: vi.fn(() => true),
    };
    expect(sendTextToLive("cześć")).toBe(false);
    registerLiveController(ctrl);
    expect(sendTextToLive("cześć")).toBe(false); // sesja nadal nieaktywna

    requestLiveStart();
    expect(sendTextToLive("   ")).toBe(false);
    expect(sendTextToLive("sprawdź status zadań")).toBe(true);
    expect(ctrl.sendText).toHaveBeenCalledWith("sprawdź status zadań");
  });

  it("12. wyrejestrowanie kontrolera automatycznie zwalnia i resetuje stan sesji", () => {
    const ctrl: LiveController = {
      setMuted: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
      interrupt: vi.fn(),
      end: vi.fn(),
      sendText: vi.fn(() => true),
    };
    const unregister = registerLiveController(ctrl);
    requestLiveStart();
    publishLiveState({ phase: "speaking", engine: "loop" });
    expect(getConversationSession().active).toBe(true);

    unregister();
    const snap = getConversationSession();
    expect(snap.active).toBe(false);
    expect(snap.sessionId).toBeNull();
    expect(snap.phase).toBe("idle");
  });

  it("13. cycleDockPosition przełącza narożniki br -> bl -> tr -> tl -> br i zapisuje wybór", () => {
    expect(getConversationSession().dockPosition).toBe("br");
    expect(cycleDockPosition()).toBe("bl");
    expect(mem.get("jarvis.liveDockPosition")).toBe("bl");
    expect(cycleDockPosition()).toBe("tr");
    expect(cycleDockPosition()).toBe("tl");
    expect(cycleDockPosition()).toBe("br");
  });

  it("14. mapEngineStateToPhase mapuje wszystkie stany silników na fazy UI", () => {
    expect(mapEngineStateToPhase("listening")).toBe("listening");
    expect(mapEngineStateToPhase("barge_in")).toBe("listening");
    expect(mapEngineStateToPhase("thinking")).toBe("thinking");
    expect(mapEngineStateToPhase("speaking")).toBe("speaking");
    expect(mapEngineStateToPhase("connecting")).toBe("connecting");
    expect(mapEngineStateToPhase("reconnecting")).toBe("connecting");
    expect(mapEngineStateToPhase("paused")).toBe("paused");
    expect(mapEngineStateToPhase("tool")).toBe("tool");
    expect(mapEngineStateToPhase("error")).toBe("error");
    expect(mapEngineStateToPhase("closed")).toBe("error");
    expect(mapEngineStateToPhase("disconnected")).toBe("error");
    expect(mapEngineStateToPhase("unknown")).toBe("idle");
  });

  it("15. subscribeConversationSession powiadamia subskrybentów i obsługuje wypisanie", () => {
    const seen: boolean[] = [];
    const unsub = subscribeConversationSession((s) => seen.push(s.active));
    requestLiveStart();
    endLive();
    unsub();
    requestLiveStart();
    expect(seen).toEqual([true, false]);
  });
});
