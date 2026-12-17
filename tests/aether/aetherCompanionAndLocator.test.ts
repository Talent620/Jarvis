// @vitest-environment jsdom
import fs from "node:fs";
import { createRequire } from "node:module";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import {
  encodeNativeMessage,
  decodeNativeMessages,
  createNativeHostSession,
  buildFirefoxNativeHostManifest,
} from "../../portable/aether/firefox-native-host.mjs";
import { mapTargetCoordinates } from "../../src/lib/aether/coordinateMapper";
import AetherOmniverseWorkspace from "../../src/components/AetherOmniverseWorkspace";

const requireCjs = createRequire(import.meta.url);
const {
  COMPANION_MODES,
  createAetherCompanionController,
  parseLocateQueryPl,
  parseTesseractTsv,
} = requireCjs("../../electron/aether-companion.cjs");

const mounts: Array<{ host: HTMLElement; root: Root }> = [];
const tempDirs: string[] = [];

function mount(node: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  flushSync(() => root.render(node));
  mounts.push({ host, root });
  return host;
}

afterEach(() => {
  while (mounts.length > 0) {
    const m = mounts.pop()!;
    try {
      flushSync(() => m.root.unmount());
    } catch {
      /* ignore */
    }
    m.host.remove();
  }
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d && fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
  }
});

describe("AETHER Etap A4 & A5 — CoordinateMapper, Desktop Companion, Locator 5L, Native Messaging & UI", () => {
  it("CoordinateMapper poprawnie przelicza DOM, HiDPI, zoom, wiele monitorów i wykrywa niewiarygodne współrzędne", () => {
    const mapped = mapTargetCoordinates(
      {
        x: 120,
        y: 340,
        width: 140,
        height: 36,
        scrollY: 200,
        winScreenX: 1920,
        winScreenY: 40,
        chromeOffsetY: 80,
        browserZoom: 1.0,
        coordSpace: "dom",
      },
      [
        { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 },
        { id: 2, bounds: { x: 1920, y: 0, width: 1920, height: 1080 }, scaleFactor: 2 },
      ],
    );
    expect(mapped.reliable).toBe(true);
    expect(mapped.viewportRect.y).toBe(140);
    expect(mapped.desktopDipRect.x).toBe(2040);
    expect(mapped.overlayDisplayId).toBe(2);
    expect(mapped.desktopPhysicalRect.width).toBe(280);

    const unreliable = mapTargetCoordinates({ x: 50, y: 60, width: 100, height: 20, coordSpace: "viewport" });
    expect(unreliable.reliable).toBe(false);
  });

  it("Firefox Native Messaging poprawnie koduje/dekoduje ramki 4B UInt32LE, anuluje żądania i buduje manifest", async () => {
    const reqMsg = {
      v: 1,
      requestId: "req-1",
      extensionId: "jarvis-bridge@jarvis.local",
      type: "request",
      method: "aether.locate",
      params: { query: "Dokumentacja" },
    };
    const encoded = encodeNativeMessage(reqMsg);
    const decoded = decodeNativeMessages(encoded);
    expect(decoded.messages).toEqual([reqMsg]);
    expect(decoded.rest.length).toBe(0);

    const session = createNativeHostSession({
      onDispatch: async (_m, params) => ({ echoed: params.query }),
    });
    const okResp = await session.processMessage(reqMsg);
    expect(okResp.ok).toBe(true);
    expect(okResp.data.echoed).toBe("Dokumentacja");

    const badExtResp = await session.processMessage({ ...reqMsg, extensionId: "evil@attacker.example" });
    expect(badExtResp.ok).toBe(false);

    const manifest = buildFirefoxNativeHostManifest({ hostScriptPath: "/opt/jarvis/firefox-native-host.mjs" });
    expect(manifest.allowed_extensions).toContain("jarvis-bridge@jarvis.local");
  });

  it("AetherDesktopCompanion obsługuje 7 trybów, kaskadę 5 poziomów, Polkit-shield i NIGDY nie klika", async () => {
    expect(COMPANION_MODES).toEqual([
      "DOCKED",
      "FOLLOW_ACTIVE_WINDOW",
      "FOLLOW_TARGET",
      "FLOATING",
      "MINIMAL",
      "HIDDEN",
      "FOCUS",
    ]);

    expect(parseLocateQueryPl("Pokaż palcem link Dokumentacja")).toEqual({ query: "Dokumentacja", ordinalIndex: null });
    expect(parseLocateQueryPl("Znajdź trzecią pozycję")).toEqual({ query: "", ordinalIndex: 2 });

    const ocrHits = parseTesseractTsv(
      "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n5\t1\t1\t1\t1\t1\t400\t220\t90\t22\t91\tDokumentacja",
      "Dokumentacja",
    );
    expect(ocrHits.length).toBe(1);

    const ghostCalls: Array<Record<string, unknown>> = [];
    const companion = createAetherCompanionController({
      ghostOverlay: {
        showTarget: async (payload: Record<string, unknown>) => {
          ghostCalls.push(payload);
          return { ok: true };
        },
        hideImmediate: () => ({ ok: true }),
        setEnabled: () => ({ ok: true }),
      },
      browserBridge: {
        command: async () => ({
          ok: true,
          data: {
            found: true,
            ambiguous: false,
            picked: { label: "Dokumentacja", role: "link", rect: { x: 240, y: 180, width: 110, height: 28 } },
            metrics: { winScreenX: 100, winScreenY: 50, chromeOffsetX: 0, chromeOffsetY: 85 },
          },
        }),
      },
      uiTree: {
        queryTree: async () => ({
          ok: true,
          nodes: [
            { name: "Zapisz", role: "push button", x: 500, y: 400, width: 80, height: 32, centerX: 540, centerY: 416, isPassword: false },
          ],
        }),
      },
      getActiveWindow: async () => ({ title: "Mozilla Firefox — Dokumentacja" }),
      platform: "linux",
      env: { XDG_SESSION_TYPE: "x11", DISPLAY: ":0" },
    });

    const ffRes = await companion.locateAndPoint("Pokaż palcem link Dokumentacja");
    expect(ffRes.found).toBe(true);
    expect(ffRes.clicked).toBe(false);
    expect(ffRes.level).toBe(2);
    expect(ffRes.source).toBe("firefox-ext");
    expect(ghostCalls.length).toBe(1);

    // Twarda blokada poufnego okna (Polkit / Hasło)
    const blocked = await companion.locateAndPoint("Kliknij OK", { windowTitle: "Uwierzytelnianie Polkit" });
    expect(blocked.blocked).toBe(true);
    expect(blocked.clicked).toBe(false);

    // AT-SPI2 gdy przeglądarka nic nie zwróci
    const atspiCompanion = createAetherCompanionController({
      uiTree: {
        queryTree: async () => ({
          ok: true,
          nodes: [
            { name: "Zapisz", role: "push button", x: 500, y: 400, width: 80, height: 32, centerX: 540, centerY: 416, isPassword: false },
          ],
        }),
      },
      getActiveWindow: async () => ({ title: "Edytor Kodu" }),
      platform: "linux",
      env: { XDG_SESSION_TYPE: "x11", DISPLAY: ":0" },
    });
    const atspiHit = await atspiCompanion.locateAndPoint("Pokaż przycisk Zapisz");
    expect(atspiHit.found).toBe(true);
    expect(atspiHit.level).toBe(4);
    expect(atspiHit.source).toBe("at-spi2");
    expect(atspiHit.clicked).toBe(false);

    // Prosty wyłącznik Desktop Companion
    const off = companion.disableAll();
    expect(off.enabled).toBe(false);
    const afterOff = await companion.locateAndPoint("Dokumentacja");
    expect(afterOff.blocked).toBe(true);
  });

  it("AetherOmniverseWorkspace renderuje pełny układ WorkspaceLayout i wykonuje ścieżki DEMO A, B, E, F, G oraz Reality Bridge", () => {
    Object.defineProperty(window, "innerWidth", { value: 1920, configurable: true });
    const host = mount(createElement(AetherOmniverseWorkspace, { onClose: () => {} }));
    expect(host.querySelector('[data-module-id="aether"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="aether-spatial-canvas"]')).toBeTruthy();

    flushSync(() => (host.querySelector('[data-testid="aether-demo-A"]') as HTMLButtonElement).click());
    expect(host.textContent).toContain("Komora Obecności");

    flushSync(() => (host.querySelector('[data-testid="aether-demo-B"]') as HTMLButtonElement).click());
    expect(host.textContent).toContain("Silnik prądu stałego (DC)");

    flushSync(() => (host.querySelector('[data-testid="aether-demo-E"]') as HTMLButtonElement).click());
    expect(host.querySelector('[data-testid="aether-reality-issues"]')?.textContent).toContain("INVALID");

    flushSync(() => (host.querySelector('[data-testid="aether-demo-F"]') as HTMLButtonElement).click());
    expect(host.textContent).toContain("Orbita Projektów");

    flushSync(() => (host.querySelector('[data-testid="aether-demo-G"]') as HTMLButtonElement).click());
    expect(host.textContent).toContain("Przestrzeń Kodu");

    flushSync(() => (host.querySelector('[data-testid="aether-disable-companion-btn"]') as HTMLButtonElement).click());
    expect(host.textContent).toContain("Włącz Companion");
  });
});
