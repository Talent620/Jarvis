import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  anyDirty,
  clampPane,
  flushWorkspaceStateNow,
  getDraft,
  getModuleState,
  getPaneSizes,
  isDirty,
  isFavorite,
  listFavorites,
  listRecents,
  patchModuleState,
  readScroll,
  recordVisit,
  resetWorkspaceStateForTests,
  saveScroll,
  setDirty,
  setDraft,
  subscribeWorkspaceState,
  toggleFavorite,
} from "../src/lib/workspaceState";

describe("JARVIS 7.0 — WorkspaceStateStore (P1)", () => {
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
    vi.useFakeTimers();
    resetWorkspaceStateForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("1. getDraft i setDraft zapisują i zwracają szkice per moduł", () => {
    expect(getDraft("web", "prompt", "domyślny")).toBe("domyślny");
    setDraft("web", "prompt", "Sklep z kawą");
    expect(getDraft("web", "prompt", "")).toBe("Sklep z kawą");
    expect(getDraft("sales", "prompt", "inny")).toBe("inny");
  });

  it("2. zapis do localStorage jest debouncowany (400 ms) dla ochrony USB 3.0", () => {
    mem.clear();
    setDraft("web", "kind", "sklep");
    expect(mem.has("jarvis.workspace.v1")).toBe(false);

    vi.advanceTimersByTime(399);
    expect(mem.has("jarvis.workspace.v1")).toBe(false);

    vi.advanceTimersByTime(2);
    const saved = JSON.parse(mem.get("jarvis.workspace.v1") || "{}");
    expect(saved.modules?.web?.drafts?.kind).toBe("sklep");
  });

  it("3. flushWorkspaceStateNow zapisuje natychmiast bez czekania na timer", () => {
    mem.clear();
    setDraft("forge", "goal", "Napraw błędy");
    expect(mem.has("jarvis.workspace.v1")).toBe(false);
    flushWorkspaceStateNow();
    const saved = JSON.parse(mem.get("jarvis.workspace.v1") || "{}");
    expect(saved.modules?.forge?.drafts?.goal).toBe("Napraw błędy");
  });

  it("4. clampPane ogranicza wymiary do [min, max] i obsługuje NaN", () => {
    expect(clampPane(100, 180, 460)).toBe(180);
    expect(clampPane(900, 180, 460)).toBe(460);
    expect(clampPane(299.6, 180, 460)).toBe(300);
    expect(clampPane(Number.NaN, 180, 460)).toBe(180);
  });

  it("5. getPaneSizes zwraca domyślne lub bezpiecznie zaklampowane wymiary", () => {
    expect(getPaneSizes("web").left).toBe(260);
    patchModuleState("web", {
      panes: {
        left: 999,
        right: 50,
        bottom: 240,
        leftCollapsed: true,
        rightCollapsed: false,
        bottomCollapsed: false,
      },
    });
    const p = getPaneSizes("web");
    expect(p.left).toBe(480);
    expect(p.right).toBe(200);
    expect(p.bottom).toBe(240);
    expect(p.leftCollapsed).toBe(true);
  });

  it("6. setDirty, isDirty i anyDirty śledzą niezapisane zmiany", () => {
    expect(anyDirty()).toBe(false);
    setDirty("web", true);
    expect(isDirty("web")).toBe(true);
    expect(anyDirty()).toBe(true);
    setDirty("web", false);
    expect(isDirty("web")).toBe(false);
    expect(anyDirty()).toBe(false);
  });

  it("7. saveScroll i readScroll przechowują pozycję przewijania >= 0", () => {
    saveScroll("sales", -40);
    expect(readScroll("sales")).toBe(0);
    saveScroll("sales", 342.4);
    expect(readScroll("sales")).toBe(342);
  });

  it("8. recordVisit i listRecents utrzymują kolejkę LRU i pomijają 'chat'", () => {
    recordVisit("chat");
    expect(listRecents()).toEqual([]);
    recordVisit("web");
    recordVisit("sales");
    recordVisit("forge");
    recordVisit("web");
    expect(listRecents(3)).toEqual(["web", "forge", "sales"]);
  });

  it("9. toggleFavorite, isFavorite i listFavorites zarządzają ulubionymi", () => {
    expect(isFavorite("impuls")).toBe(false);
    expect(toggleFavorite("impuls")).toBe(true);
    expect(isFavorite("impuls")).toBe(true);
    expect(listFavorites()).toEqual(["impuls"]);
    expect(toggleFavorite("impuls")).toBe(false);
    expect(listFavorites()).toEqual([]);
  });

  it("10. patchModuleState scala drafts bez utraty istniejących kluczy", () => {
    setDraft("web", "prompt", "Landing AI");
    setDraft("web", "style", "neon");
    patchModuleState("web", { drafts: { kind: "landing" } });
    expect(getModuleState("web").drafts).toEqual({
      prompt: "Landing AI",
      style: "neon",
      kind: "landing",
    });
  });

  it("11. subscribeWorkspaceState powiadamia słuchaczy i pozwala się wypisać", () => {
    let calls = 0;
    const unsub = subscribeWorkspaceState(() => {
      calls++;
    });
    setDraft("goalStatus", "draftGoal", "Audyt");
    expect(calls).toBe(1);
    unsub();
    setDraft("goalStatus", "draftGoal", "Audyt 2");
    expect(calls).toBe(1);
  });

  it("12. resetWorkspaceStateForTests czyści pamięć, ulubione, ostatnie i flagi dirty", () => {
    setDraft("web", "prompt", "Coś");
    setDirty("web", true);
    recordVisit("web");
    toggleFavorite("web");

    resetWorkspaceStateForTests();
    expect(getDraft("web", "prompt", "")).toBe("");
    expect(anyDirty()).toBe(false);
    expect(listRecents()).toEqual([]);
    expect(listFavorites()).toEqual([]);
  });
});
