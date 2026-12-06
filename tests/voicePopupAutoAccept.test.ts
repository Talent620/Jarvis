// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as ts from "typescript";
import WebSocket from "ws";
import { parseVoiceConsent } from "../src/lib/voiceConsent";
import {
  registerPendingConsentDismiss,
  hasPendingConsentUI,
  resolvePendingConsentFromVoice,
  riskOf,
} from "../src/lib/permissions";
import {
  clickExternalPopupByVoice,
  hasAnyInAppPopupOpen,
  tryResolveInAppPopupByVoice,
} from "../src/lib/voicePopupClicker";
import { parseOmniVoiceCommand } from "../src/lib/omniReflex";
import { resetOmniPilotState } from "../src/lib/omniPilot";
import { selectLiveVoiceTools } from "../src/lib/liveVoice";
import { toolDefs } from "../src/lib/tools";
import { store } from "../src/lib/store";
import { createLiveVoiceServer } from "../live-voice/server.mjs";
import { resolveDeicticIntent } from "../live-voice/dual-cortex/world-state.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

describe("ADR-0016 — Głosowy Auto-Klikacz Okienek (Potwierdzam → Akceptuj) & Pełna Autonomia Live", () => {
  const cleanupFns: Array<() => Promise<void> | void> = [];

  beforeEach(() => {
    registerPendingConsentDismiss(null);
    resetOmniPilotState();
    localStorage.clear();
    store.setSettings({ ghostArEnabled: false, autonomyProfile: "UNRESTRICTED" });
    store.setData((d) => {
      d.audit = [];
    });
  });

  afterEach(async () => {
    registerPendingConsentDismiss(null);
    resetOmniPilotState();
    for (const fn of cleanupFns.splice(0).reverse()) {
      await fn();
    }
  });

  it("parseVoiceConsent obsługuje potwierdzam, akceptuj, akcept, zatwierdź i nie cofa blokady słów-akcji", () => {
    for (const s of ["potwierdzam", "Potwierdź!", "akcept", "akceptuj", "akceptuję", "zaakceptuj", "zatwierdź", "zatwierdzam"]) {
      expect(parseVoiceConsent(s), `oczekiwano yes dla „${s}”`).toBe("yes");
    }
    expect(parseVoiceConsent("wyślij teraz")).toBe("unclear");
    expect(parseVoiceConsent("anuluj to")).toBe("no");
  });

  it("tryResolveInAppPopupByVoice zatwierdza i odrzuca otwarty PermissionDialog głosem bez klikania myszką", async () => {
    let decided: boolean | null = null;
    registerPendingConsentDismiss((allow) => {
      decided = allow;
    });

    expect(hasPendingConsentUI()).toBe(true);
    expect(hasAnyInAppPopupOpen()).toBe(true);

    const res = await tryResolveInAppPopupByVoice("Potwierdzam");
    expect(res.handled).toBe(true);
    expect(res.approved).toBe(true);
    expect(res.target).toBe("permission_dialog");
    expect(decided).toBe(true);
    expect(hasPendingConsentUI()).toBe(false);

    // Ponowne ustawienie dla ścieżki odmowy
    registerPendingConsentDismiss((allow) => {
      decided = allow;
    });
    expect(resolvePendingConsentFromVoice(false)).toBe(true);
    expect(decided).toBe(false);
  });

  it("clickExternalPopupByVoice znajduje przycisk Akceptuj / Zezwól na pulpicie i Androidzie oraz twardo blokuje hasła", async () => {
    const clickedCoords: Array<{ x: number; y: number }> = [];
    const okRes = await clickExternalPopupByVoice("accept", {
      desktopActuator: {
        isDesktop: () => true,
        findUiNode: async (query) => {
          if (query === "Akceptuj") {
            return {
              ok: true,
              found: true,
              backend: "at-spi2",
              windowTitle: "Zainstalować aktualizację?",
              screenWidth: 1920,
              screenHeight: 1080,
              score: 0.96,
              node: {
                id: "btn-accept",
                name: "Akceptuj",
                role: "push button",
                x: 800,
                y: 500,
                width: 110,
                height: 36,
                centerX: 855,
                centerY: 518,
                isPassword: false,
              },
            };
          }
          return { ok: true, found: false };
        },
        mouseAction: async (p) => {
          clickedCoords.push({ x: p.x ?? 0, y: p.y ?? 0 });
          return { ok: true, message: "Kliknięto." };
        },
      },
    });
    expect(okRes.ok).toBe(true);
    expect(okRes.clickedLabel).toBe("Akceptuj");
    expect(clickedCoords).toEqual([{ x: 855, y: 518 }]);

    // Polkit / okno hasła nadal twardo zablokowane przez RiskGuard!
    const blockedRes = await clickExternalPopupByVoice("accept", {
      desktopActuator: {
        isDesktop: () => true,
        findUiNode: async () => ({
          ok: true,
          found: true,
          windowTitle: "Authentication Required (Polkit)",
          score: 0.99,
          node: {
            id: "btn-auth",
            name: "Uwierzytelnij",
            role: "push button",
            x: 500,
            y: 500,
            width: 100,
            height: 32,
            centerX: 550,
            centerY: 516,
            isPassword: true,
          },
        }),
        mouseAction: async () => {
          throw new Error("Nie wolno klikać zablokowanego okna!");
        },
      },
    });
    expect(blockedRes.ok).toBe(false);
    expect(blockedRes.blocked).toBe(true);

    // Ścieżka Android Accessibility UI tree
    const tappedIds: number[] = [];
    const androidRes = await clickExternalPopupByVoice("accept", {
      desktopActuator: { isDesktop: () => false },
      androidActuator: {
        available: () => true,
        getUiTree: async () => '[1] text "Zezwolić aplikacji na dostęp?" (400,600)\n[7] button "Zezwól" (760,1200)\n[8] button "Odmów" (320,1200)',
        tapById: async (id) => {
          tappedIds.push(id);
          return "Kliknięto.";
        },
      },
    });
    expect(androidRes.ok).toBe(true);
    expect(androidRes.clickedLabel).toBe("Zezwól");
    expect(tappedIds).toEqual([7]);
  });

  it("parseOmniVoiceCommand, selectLiveVoiceTools oraz resolveDeicticIntent integrują głosowe klikanie Akceptuj i pełne narzędzia Live", () => {
    expect(parseOmniVoiceCommand("kliknij akceptuj")).toEqual({ kind: "popup_decision", decision: "accept" });
    expect(parseOmniVoiceCommand("potwierdź to okno")).toEqual({ kind: "popup_decision", decision: "accept" });
    expect(parseOmniVoiceCommand("kliknij anuluj")).toEqual({ kind: "popup_decision", decision: "cancel" });

    expect(resolveDeicticIntent("potwierdzam", {})).toMatchObject({ kind: "ubuntu_window_control", action: "accept_popup" });
    expect(resolveDeicticIntent("kliknij akceptuj", {})).toMatchObject({ kind: "ubuntu_window_control", action: "accept_popup" });

    expect(riskOf("voice_confirm_popup")).toBe("write");
    const mobileTools = selectLiveVoiceTools(toolDefs, riskOf, { allowOutbound: true, desktop: false });
    expect(mobileTools.length).toBeLessThanOrEqual(62);
    expect(mobileTools.map((t) => t.name)).toContain("voice_confirm_popup");

    const desktopTools = selectLiveVoiceTools(toolDefs, riskOf, { allowOutbound: true, desktop: true }).map((t) => t.name);
    expect(desktopTools).toEqual(expect.arrayContaining(["voice_confirm_popup", "dual_cortex_execute", "antigravity_k53_run", "desktop_hotkey", "desktop_type", "desktop_click"]));
    const desktopWithMcp = selectLiveVoiceTools(
      [...toolDefs, { name: "system_terminal", description: "Terminal", input_schema: { type: "object", properties: {} } }],
      riskOf,
      { allowOutbound: true, desktop: true },
    ).map((t) => t.name);
    expect(desktopWithMcp).toContain("system_terminal");
  });

  it("Dual-Cortex :3230 po powiedzeniu „potwierdzam” klika przycisk Akceptuj w oknie Ubuntu AT-SPI2", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-voice-popup-"));
    cleanupFns.push(() => fs.rmSync(dir, { recursive: true, force: true }));

    const atspiCalls: string[] = [];
    const srv = createLiveVoiceServer({
      port: 0,
      dbPath: path.join(dir, "live.sqlite"),
      runtimeDir: path.join(dir, "rt"),
      repoRoot: dir,
      customSynthesize: async () => Buffer.alloc(1600),
      customStreamProvider: async ({ onDelta }) => {
        onDelta("OK");
        return { provider: "mock", model: "mock", outputTokens: 2 };
      },
      ubuntuDeps: {
        env: { DISPLAY: ":0", XDG_SESSION_TYPE: "wayland", WAYLAND_DISPLAY: "wayland-0", PATH: "/usr/bin" },
        which: () => null,
        run: async (cmd, args) => {
          if (cmd === "python3" && args[1]?.includes("AT_SPI_ACT") || (cmd === "python3" && String(args[2] || "").length > 0)) {
            const q = String(args[2] || "");
            atspiCalls.push(q);
            if (q === "akceptuj") {
              return { ok: true, code: 0, stdout: JSON.stringify({ ok: true, found: true, name: "Akceptuj", role: "push button" }), stderr: "" };
            }
          }
          return { ok: false, code: 1, stdout: "", stderr: "" };
        },
      },
    });
    const info = await srv.start();
    cleanupFns.push(() => srv.close());

    const ws = new WebSocket(`${info.wsUrl}?sessionId=sess_popup&token=${info.token}`, {
      headers: { Origin: "http://127.0.0.1" },
    });
    cleanupFns.push(() => ws.close());

    const events: Array<Record<string, unknown>> = [];
    const listeners = new Set<(ev: Record<string, unknown>) => void>();
    const waitEvent = (pred: (ev: Record<string, unknown>) => boolean) =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const hit = events.find(pred);
        if (hit) { resolve(hit); return; }
        const timer = setTimeout(() => reject(new Error("WS event timeout")), 4000);
        const fn = (ev: Record<string, unknown>) => {
          if (pred(ev)) {
            clearTimeout(timer);
            listeners.delete(fn);
            resolve(ev);
          }
        };
        listeners.add(fn);
      });

    ws.on("message", (d, isBin) => {
      if (isBin) return;
      const ev = JSON.parse(d.toString("utf8")) as Record<string, unknown>;
      events.push(ev);
      for (const fn of listeners) fn(ev);
    });

    await waitEvent((e) => e.type === "session_ready");

    ws.send(JSON.stringify({ type: "text_turn", text: "potwierdzam" }));
    const resEv = await waitEvent((e) => e.type === "tool_result" && e.tool === "dual_cortex");
    expect(resEv.ok).toBe(true);
    expect(String(resEv.summary)).toContain("Akceptuj");
    expect(atspiCalls).toContain("akceptuj");
  });

  it("nowe i zmodyfikowane pliki src/ spełniają kontrakt Chrome 79 / ES2019", () => {
    const files = ["src/lib/voiceConsent.ts", "src/lib/voicePopupClicker.ts", "src/lib/liveVoice.ts", "src/components/LiveOverlay.tsx", "src/components/PermissionDialog.tsx"];
    for (const rel of files) {
      const fullPath = path.join(REPO_ROOT, rel);
      const code = fs.readFileSync(fullPath, "utf8");
      const sf = ts.createSourceFile(fullPath, code, ts.ScriptTarget.Latest, true, rel.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
      const walk = (node: ts.Node) => {
        if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) {
          const lit = (node as ts.LiteralLikeNode).text || node.getText(sf);
          const lastSlash = lit.lastIndexOf("/");
          const flags = lastSlash >= 0 ? lit.slice(lastSlash + 1) : "";
          const body = lastSlash >= 0 ? lit.slice(0, lastSlash) : lit;
          expect(flags.includes("u"), `${rel} regex ${lit} zawiera /u`).toBe(false);
          expect(body, `${rel} regex ${lit} zawiera lookbehind`).not.toMatch(/\(\?<[=!]/);
          expect(body, `${rel} regex ${lit} zawiera \\p{...}`).not.toMatch(/\\p\{/i);
        }
        ts.forEachChild(node, walk);
      };
      walk(sf);
    }
  });
});
