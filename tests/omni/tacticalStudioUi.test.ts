// @vitest-environment jsdom
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createOmniService } from "../../portable/omni-service.mjs";
import { closeAllDbs } from "../../portable/core/sqliteQueue.mjs";
import ZeroCostTelemetryRibbon from "../../src/components/workspace/ZeroCostTelemetryRibbon";
import ForgeWorkspace from "../../src/components/ForgeWorkspace";
import CommandPalette from "../../src/components/CommandPalette";
import { resetContextSnapshotForTests, setContextSnapshotMeta, pushContextErrorLine } from "../../src/lib/contextSnapshotBuffer";
import { setTacticalDensity, setZenStage } from "../../src/lib/omni/omniClient";
import { resetWorkspaceStateForTests } from "../../src/lib/workspaceState";

const mounts: Array<{ host: HTMLElement; root: Root }> = [];
const tempDirs: string[] = [];

function makeTempDir(prefix = "jarvis-ui-f4-") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function mount(node: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  flushSync(() => root.render(node));
  const entry = { host, root };
  mounts.push(entry);
  return {
    host,
    unmount: () => {
      flushSync(() => root.unmount());
      host.remove();
    },
  };
}

async function flushAsyncUi(cycles = 6) {
  for (let i = 0; i < cycles; i++) {
    await new Promise((r) => setTimeout(r, 15));
  }
}

afterEach(async () => {
  while (mounts.length > 0) {
    const m = mounts.pop()!;
    try {
      flushSync(() => m.root.unmount());
    } catch {
      /* ignore */
    }
    m.host.remove();
  }
  delete (window as unknown as { jarvisDesktop?: unknown }).jarvisDesktop;
  resetContextSnapshotForTests();
  resetWorkspaceStateForTests();
  setTacticalDensity("compact");
  setZenStage(false);
  await closeAllDbs();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("Faza 4 — Obsidian Tactical Studio UI spięte z prawdziwym OmniService", () => {
  it("renderuje ZeroCostTelemetryRibbon (0.00 PLN LOCK, linia R35%, RTT ms, przełączniki i Probe Free API)", async () => {
    const root = makeTempDir();
    const service = await createOmniService({ root, enableUnplugGuard: false, heartbeatMs: 60_000 });
    try {
      (window as unknown as { jarvisDesktop: unknown }).jarvisDesktop = {
        omniCall: async (method: string, params: Record<string, unknown> = {}) => {
          try {
            const result = await service.handle(method, params);
            return { ok: true, result };
          } catch (err) {
            return { ok: false, error: err instanceof Error ? err.message : String(err) };
          }
        },
      };

      const m = mount(createElement(ZeroCostTelemetryRibbon));
      await flushAsyncUi();

      expect(m.host.querySelector('[data-testid="ots-zero-lock-badge"]')?.textContent).toContain("0.00 PLN LOCK");
      expect(m.host.querySelector('[data-testid="ots-reserve-35-line"]')).toBeTruthy();
      expect(m.host.querySelector('[data-testid="ots-ipc-rtt"]')?.textContent).toMatch(/IPC \d+ ms/);

      // Przełącznik gęstości Compact Tactical -> Expanded Studio + Zen Stage
      const densityBtn = m.host.querySelector('[data-testid="ots-density-toggle-btn"]') as HTMLButtonElement;
      expect(densityBtn.textContent).toContain("Compact Tactical");
      flushSync(() => densityBtn.click());
      expect(document.body.getAttribute("data-ots-density")).toBe("expanded");

      const zenBtn = m.host.querySelector('[data-testid="ots-zen-toggle-btn"]') as HTMLButtonElement;
      flushSync(() => zenBtn.click());
      expect(document.body.getAttribute("data-ots-zen")).toBe("true");

      // Żywy przycisk Probe Free API
      const probeBtn = m.host.querySelector('[data-testid="ots-probe-free-btn"]') as HTMLButtonElement;
      flushSync(() => probeBtn.click());
      await flushAsyncUi(12);
      expect(m.host.querySelector('[data-testid="ots-probe-summary"]')?.textContent).toContain("ACTIVE_VERIFIED");
    } finally {
      await service.shutdown();
    }
  });

  it("renderuje 3-strefowy Cockpit ForgeWorkspace (Drabina Dowodowa JSONL, Diff Viewer, /fix Backlog, Shadow Mode 5/5 i Opportunity Deck)", async () => {
    const repoDir = makeTempDir("jarvis-ui-repo-");
    fs.mkdirSync(path.join(repoDir, "src"), { recursive: true });
    const dupBlock = [
      "const validatedRateHeader = String(headers['retry-after'] || '').trim();",
      "const numericSecondsDelay = Number.parseInt(validatedRateHeader, 10);",
      "if (Number.isFinite(numericSecondsDelay) && numericSecondsDelay > 0) {",
      "  activeCooldownDeadline = Date.now() + numericSecondsDelay * 1000;",
      "  quotaHealthBadge = 'COOLDOWN_ACTIVE';",
      "}",
    ].join("\n");
    fs.writeFileSync(path.join(repoDir, "src", "one.ts"), dupBlock, "utf8");
    fs.writeFileSync(path.join(repoDir, "src", "two.ts"), dupBlock, "utf8");

    const root = makeTempDir("jarvis-ui-root-");
    const prevRepo = process.env.JARVIS_REPO_DIR;
    process.env.JARVIS_REPO_DIR = repoDir;
    const service = await createOmniService({ root, enableUnplugGuard: false, heartbeatMs: 60_000 });

    try {
      // Seed prawdziwych danych: ślad JSONL, kwarantanna Shadow Mode, luka
      const traceId = "tr-ui-evidence-01";
      await service.handle("forge.recordRouting", {
        traceId,
        provider: "groq",
        model: "llama-3.3-70b-versatile",
        costClass: "free",
        privacyTier: "ZERO_RETENTION_API",
        limitState: "EXACT",
        ttftMs: 142,
      });
      await service.handle("forge.recordExecution", {
        traceId,
        step: "typecheck",
        gitDiff: "@@ -1,2 +1,3 @@\n-const oldVal = 1;\n+const newVal = 2;\n<<<<<<< SEARCH\nfoo\n=======\nbar\n>>>>>>> REPLACE",
        exitCode: 0,
        stderr: "",
        verificationArtifact: "tsc:OK",
        durationMs: 320,
      });
      await service.handle("forge.recordExecution", {
        traceId,
        step: "test",
        gitDiff: "",
        exitCode: 1,
        stderr: "AssertionError: test regression marker",
        verificationArtifact: "vitest:FAIL",
        durationMs: 210,
      });

      const shadow = (await service.handle("gaps.crystallize", {
        gapKey: "gap_ui_test",
        title: "Auto-Restart PipeWire UI Skill",
        description: "Przywraca słuchawki Jabra w 1 kliknięciu",
      })) as { id: string };

      (window as unknown as { jarvisDesktop: unknown }).jarvisDesktop = {
        omniCall: async (method: string, params: Record<string, unknown> = {}) => {
          try {
            const result = await service.handle(method, params);
            return { ok: true, result };
          } catch (err) {
            return { ok: false, error: err instanceof Error ? err.message : String(err) };
          }
        },
      };

      pushContextErrorLine("IPC timeout w audio_bridge");
      setContextSnapshotMeta({ activeView: "forge", gitBranch: "feat/jarvis-omni-owner-v3" });

      const m = mount(createElement(ForgeWorkspace, { onClose: () => {} }));
      await flushAsyncUi(12);

      // STREF A — Drabina Dowodowa pokazuje powiązane po traceId wpisy routing.jsonl i execution.jsonl
      const ladderInspector = m.host.querySelector('[data-testid="ots-trace-inspector"]');
      expect(ladderInspector?.textContent).toContain("[ROUTING] groq/llama-3.3-70b-versatile");
      expect(ladderInspector?.textContent).toContain("TTFT 142 ms");

      // Kliknięcie ogniwa "Testy" filtruje do kroku testowego i pokazuje stderr
      const testyNode = m.host.querySelector('[data-testid="ots-ladder-node-testy"]') as HTMLButtonElement;
      flushSync(() => testyNode.click());
      expect(m.host.querySelector('[data-testid="ots-trace-inspector"]')?.textContent).toContain("AssertionError: test regression marker");

      // STREFA B — Diff Syntax View i licznik linii (+dodane / -usunięte)
      expect(m.host.querySelector('[data-testid="ots-diff-syntax-view"]')?.textContent).toContain("+const newVal = 2;");
      expect(m.host.querySelector('[data-testid="ots-diff-line-counter"]')?.textContent).toContain("+1 / -1 linii");

      // STREFA C (1) — Dodanie wpisu /fix trafia do SQLite forge_backlog
      const fixInput = m.host.querySelector('[data-testid="ots-fix-input"]') as HTMLInputElement;
      const fixSubmit = m.host.querySelector('[data-testid="ots-fix-submit-btn"]') as HTMLButtonElement;
      flushSync(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(fixInput, "/fix Naprawić scroll w Edytorze Diff");
        fixInput.dispatchEvent(new Event("input", { bubbles: true }));
      });
      flushSync(() => fixSubmit.click());
      await flushAsyncUi(10);
      expect(m.host.querySelector('[data-testid="ots-backlog-panel"]')?.textContent).toContain("Naprawić scroll w Edytorze Diff");
      expect(m.host.querySelector('[data-testid="ots-backlog-panel"]')?.textContent).toContain("błędów: 1");

      // STREFA C (2) — Shadow Mode 5/5: 1 klik "Zatwierdź" -> 1/5
      const shadowTab = m.host.querySelector('[data-testid="ots-tab-shadow"]') as HTMLButtonElement;
      flushSync(() => shadowTab.click());
      expect(m.host.querySelector(`[data-testid="ots-shadow-progress-${shadow.id}"]`)?.textContent).toContain("0/5");
      const approveBtn = m.host.querySelector(`[data-testid="ots-shadow-approve-${shadow.id}"]`) as HTMLButtonElement;
      flushSync(() => approveBtn.click());
      await flushAsyncUi(8);
      expect(m.host.querySelector(`[data-testid="ots-shadow-progress-${shadow.id}"]`)?.textContent).toContain("1/5");

      // STREFA C (3) — Opportunity Deck renderuje kartę z duplikacją i ładuje podgląd łatki do Strefy B
      const oppTab = m.host.querySelector('[data-testid="ots-tab-opportunity"]') as HTMLButtonElement;
      flushSync(() => oppTab.click());
      const previewBtn = m.host.querySelector('[data-testid^="ots-opp-preview-"]') as HTMLButtonElement;
      expect(previewBtn).toBeTruthy();
      flushSync(() => previewBtn.click());
      expect(m.host.querySelector('[data-testid="ots-diff-syntax-view"]')?.textContent).toContain("<<<<<<< SEARCH");
    } finally {
      await service.shutdown();
      if (prevRepo === undefined) delete process.env.JARVIS_REPO_DIR;
      else process.env.JARVIS_REPO_DIR = prevRepo;
    }
  });

  it("CommandPalette (Ctrl+K) obsługuje dynamiczne `/fix <opis>` klawiaturą i zapisuje w forge_backlog", async () => {
    const root = makeTempDir("jarvis-ui-cmdk-");
    const service = await createOmniService({ root, enableUnplugGuard: false, heartbeatMs: 60_000 });
    const onClose = vi.fn();
    const onQuickFixCaptured = vi.fn();

    try {
      (window as unknown as { jarvisDesktop: unknown }).jarvisDesktop = {
        omniCall: async (method: string, params: Record<string, unknown> = {}) => {
          const result = await service.handle(method, params);
          return { ok: true, result };
        },
      };

      const m = mount(
        createElement(CommandPalette, {
          commands: [
            { id: "forge", title: "Jarvis Forge", group: "Otwórz", run: () => {} },
          ],
          onClose,
          onQuickFixCaptured,
        }),
      );

      const input = m.host.querySelector('[data-testid="cmdk-input"]') as HTMLInputElement;
      flushSync(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(input, "/fix Dodać skrót klawiszowy Ctrl+Shift+F");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });

      expect(m.host.querySelector('[data-testid="cmdk-item-__instant_fix__"]')).toBeTruthy();
      flushSync(() => {
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      });

      await flushAsyncUi(10);
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(onQuickFixCaptured).toHaveBeenCalledWith("Dodać skrót klawiszowy Ctrl+Shift+F");

      const items = (await service.handle("forge.listBacklog", { limit: 10 })) as Array<{ title: string }>;
      expect(items.some((i) => i.title.includes("Dodać skrót klawiszowy Ctrl+Shift+F"))).toBe(true);
    } finally {
      await service.shutdown();
    }
  }, 15_000);
});
