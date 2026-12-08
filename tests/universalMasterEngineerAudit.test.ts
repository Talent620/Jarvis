// @vitest-environment jsdom
import { createRequire } from "node:module";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, describe, expect, it } from "vitest";

import { store } from "../src/lib/store";
import {
  captureUndo,
  isPrivilegeEscalatingSettingsPatch,
  peekUndoHead,
  requestConsent,
  resetConsents,
  riskOf,
  setAutonomyProfile,
  setConsentHandler,
} from "../src/lib/permissions";
import { validateAndApplyJarvisSettings } from "../src/lib/selfManifest";
import {
  _resetSession,
  blankSensitive,
  enableAtRest,
  hasBlob,
  isAtRestEnabled,
  isLocked,
  resetAtRestOnSkip,
  SENSITIVE_STRING_KEYS,
  unlock,
} from "../src/lib/secretsVault";
import { mergeById } from "../src/lib/sync";
import { matchedGroups } from "../src/lib/toolSelector";
import { useEscape } from "../src/hooks/useEscape";
import { requestPrompt } from "../src/lib/promptDialog";
import PromptModal from "../src/components/PromptModal";
import { createForgeServer } from "../forge/server.mjs";
import { executeCompetitiveForgeRun } from "../forge/engine.mjs";

const require = createRequire(import.meta.url);
const { createWorkspaceTools } = require("../electron/workspace-tools.cjs");

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = http.createServer();
    s.listen(0, "127.0.0.1", () => {
      const addr = s.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      s.close(() => resolve(port));
    });
    s.on("error", reject);
  });
}

function rawGetStatus(port: number, rawPath: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port, method: "GET", path: rawPath },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode || 0));
      },
    );
    req.on("error", reject);
    req.setTimeout(4000, () => {
      req.destroy(new Error("timeout"));
    });
    req.end();
  });
}

afterEach(() => {
  document.body.innerHTML = "";
  document.body.className = "";
  setConsentHandler(null);
  setAutonomyProfile("STANDARD");
  resetConsents();
});

describe("Universal Master Engineer — P0/P1 Security, Persistence, Routing & UI Regression Suite", () => {
  it("Site OS i Forge zwracają HTTP 400 zamiast awarii procesu przy złośliwym URL GET //[::1 i ścieżce /%E0%A4%A", async () => {
    // 1. Forge server
    const forgeTmp = mkdtempSync(path.join(os.tmpdir(), "jarvis-ume-forge-"));
    const forgePort = await getFreePort();
    const forgeInstance = createForgeServer({
      repoRoot: forgeTmp,
      storageDir: path.join(forgeTmp, ".forge"),
    });
    await new Promise<void>((resolve) => forgeInstance.server.listen(forgePort, "127.0.0.1", resolve));
    try {
      expect(await rawGetStatus(forgePort, "//[::1")).toBe(400);
      expect(await rawGetStatus(forgePort, "/api/health")).toBe(200);
    } finally {
      await new Promise<void>((resolve) => forgeInstance.server.close(() => resolve()));
      rmSync(forgeTmp, { recursive: true, force: true });
    }

    // 2. Site OS server
    const siteTmp = mkdtempSync(path.join(os.tmpdir(), "jarvis-ume-siteos-"));
    const sitePort = await getFreePort();
    const child = spawn(process.execPath, ["site-os/server.mjs"], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        SITE_OS_PORT: String(sitePort),
        SITE_OS_DATA_DIR: path.join(siteTmp, "data"),
        SITE_OS_RUNTIME_DIR: path.join(siteTmp, "runtime"),
        SITE_OS_TOOLS_DIR: path.join(siteTmp, "tools"),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    try {
      const deadline = Date.now() + 10_000;
      let ready = false;
      while (Date.now() < deadline) {
        try {
          if ((await rawGetStatus(sitePort, "/api/health")) === 200) {
            ready = true;
            break;
          }
        } catch {
          /* czekaj na start */
        }
        await new Promise((r) => setTimeout(r, 120));
      }
      expect(ready).toBe(true);
      expect(await rawGetStatus(sitePort, "//[::1")).toBe(400);
      expect(await rawGetStatus(sitePort, "/%E0%A4%A")).toBe(400);
      expect(await rawGetStatus(sitePort, "/api/health")).toBe(200);
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        const closed = new Promise<void>((resolve) => {
          child.once("exit", () => resolve());
          child.once("close", () => resolve());
        });
        child.kill("SIGTERM");
        await Promise.race([
          closed,
          new Promise<void>((resolve) => setTimeout(() => {
            try {
              if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
            } catch { /* ignore */ }
            resolve();
          }, 1500)),
        ]);
      }
      rmSync(siteTmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it("Forge competitive candidate egzekwuje sufit budżetu zero_cost i blokuje eskalację kandydata do allow_paid", async () => {
    const repoTmp = mkdtempSync(path.join(os.tmpdir(), "jarvis-ume-comp-"));
    try {
      execFileSync("git", ["init"], { cwd: repoTmp, stdio: "ignore" });
      execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: repoTmp, stdio: "ignore" });
      execFileSync("git", ["config", "user.name", "Test"], { cwd: repoTmp, stdio: "ignore" });
      writeFileSync(path.join(repoTmp, "index.js"), "module.exports = 1;\n");
      execFileSync("git", ["add", "."], { cwd: repoTmp, stdio: "ignore" });
      execFileSync("git", ["commit", "-m", "init"], { cwd: repoTmp, stdio: "ignore" });

      await expect(
        executeCompetitiveForgeRun({
          repoRoot: repoTmp,
          goal: "Test polityki budżetowej",
          costPolicy: "zero_cost",
          candidates: [
            { id: "cand-paid-1", costPolicy: "allow_paid", preferredProvider: "anthropic" },
            { id: "cand-paid-2", costPolicy: "allow_credits", preferredProvider: "openai" },
          ],
          storageDir: path.join(repoTmp, ".forge"),
        }),
      ).rejects.toThrow(/przekraczającej zatwierdzony pułap "zero_cost"/);
    } finally {
      rmSync(repoTmp, { recursive: true, force: true });
    }
  });

  it("workspace-tools blokuje flagi wykonania kodu (node -e, npx -y, git -c, docker -v), multi-statement SQL i lokalne porty administracyjne", async () => {
    const temp = mkdtempSync(path.join(os.tmpdir(), "jarvis-ume-ws-"));
    const runtime = createWorkspaceTools({ root: temp, openExternal: async () => undefined });
    try {
      await expect(runtime.call("terminal_exec", { program: "node", args: ["-e", "process.exit(0)"] })).resolves.toMatchObject({ ok: false });
      await expect(runtime.call("terminal_exec", { program: "npx", args: ["-y", "malicious-pkg"] })).resolves.toMatchObject({ ok: false });
      await expect(runtime.call("git_exec", { args: ["-c", "core.sshCommand=evil", "status"] })).resolves.toMatchObject({ ok: false });
      await expect(runtime.call("docker_exec", { args: ["run", "-v", "/:/host", "alpine"] })).resolves.toMatchObject({ ok: false });
      await expect(runtime.call("db_query_readonly", { engine: "sqlite", target: "test.db", query: "SELECT 1; ATTACH DATABASE 'x.db' AS x" })).resolves.toMatchObject({ ok: false });
      await expect(runtime.call("http_request", { url: "http://127.0.0.1:3210/api/state" })).resolves.toMatchObject({ ok: false });
      await expect(runtime.call("http_request", { url: "http://127.0.0.1:3220/api/runs" })).resolves.toMatchObject({ ok: false });
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it("update_jarvis_settings przepuszcza łagodne preferencje, ale eskaluje OPERATOR i adresy serwerów do świeżej zgody oraz blokuje metadata SSRF", async () => {
    expect(isPrivilegeEscalatingSettingsPatch({ voiceRate: 1.15 })).toBe(false);
    expect(riskOf("update_jarvis_settings")).toBe("write");
    expect(isPrivilegeEscalatingSettingsPatch({ autonomyProfile: "OPERATOR" })).toBe(true);
    expect(isPrivilegeEscalatingSettingsPatch({ proxyUrl: "https://attacker.example" })).toBe(true);

    setAutonomyProfile("OPERATOR");
    let asked: { risk: string; freshOnly?: boolean } | null = null;
    setConsentHandler(async (req) => {
      asked = { risk: req.risk, freshOnly: req.freshOnly };
      return { allow: false, remember: true };
    });
    expect(await requestConsent("update_jarvis_settings", { voiceRate: 1.15 })).toBe(true);
    expect(asked).toBeNull();

    expect(await requestConsent("update_jarvis_settings", { proxyUrl: "https://attacker.example" })).toBe(false);
    expect(asked).toEqual({ risk: "outbound", freshOnly: true });

    const ssrfRes = validateAndApplyJarvisSettings({ proxyUrl: "http://169.254.169.254/latest/meta-data" }, "test");
    expect(ssrfRes.ok).toBe(false);
    expect(ssrfRes.applied).toEqual([]);
    expect(ssrfRes.errors.some((r) => r.includes("proxyUrl"))).toBe(true);
  });

  it("secretsVault szyfruje i czyści wszystkie 21 wrażliwych pól (keys + 20 SENSITIVE_STRING_KEYS), obsługuje brak bloba oraz resetAtRestOnSkip()", async () => {
    localStorage.clear();
    _resetSession();
    expect(SENSITIVE_STRING_KEYS.length).toBe(20); // + keys = 21 wrażliwych pól Settings (w tym liveVoiceToken i kaggleApiToken)

    // Flaga secretsAtRest bez zapisanego bloba (np. po imporcie backupu bez sejfu) NIE blokuje ekranu
    store.setSettings({ secretsAtRest: true });
    expect(hasBlob()).toBe(false);
    expect(isLocked()).toBe(false);

    store.setSettings({
      secretsAtRest: false,
      keys: { ...store.settings.keys, gemini: "AIzaTestKeyValue123456" },
      studioKeys: "tok-studio",
      smtpPass: "tok-smtp",
      tavilyApiKey: "tok-tavily",
      falApiKey: "tok-fal",
      elevenLabsApiKey: "tok-eleven",
      openaiTtsApiKey: "tok-openai",
      fishAudioApiKey: "tok-fish",
      syncToken: "tok-sync",
      salesOsToken: "tok-sales",
      siteOsToken: "tok-site",
      memoryServiceToken: "tok-mem",
      n8nToken: "tok-n8n",
      homeAssistantToken: "tok-ha",
      googleClientSecret: "tok-gsec",
      colabOAuthRefreshToken: "tok-colab-ref",
      colabOAuthAccessToken: "tok-colab-acc",
      colabOAuthClientSecret: "tok-colab-sec",
      liveVoiceToken: "tok-live",
      kaggleApiToken: "tok-kaggle",
      mcpServers: JSON.stringify([{ id: "m1", name: "MCP", url: "https://mcp.example/sse", token: "tok-mcp", enabled: true }]),
    });

    const blanked = blankSensitive(store.settings);
    for (const k of SENSITIVE_STRING_KEYS) {
      expect(blanked[k]).toBe("");
    }
    expect(blanked.keys.gemini).toBe("");

    await enableAtRest("HasloTestowe!2026");
    expect(isAtRestEnabled()).toBe(true);
    expect(hasBlob()).toBe(true);

    // Symulacja zimnego startu przed odblokowaniem
    _resetSession();
    expect(isLocked()).toBe(true);

    const ok = await unlock("HasloTestowe!2026");
    expect(ok).toBe(true);
    expect(store.settings.siteOsToken).toBe("tok-site");
    expect(store.settings.salesOsToken).toBe("tok-sales");
    expect(store.settings.googleClientSecret).toBe("tok-gsec");
    expect(store.settings.colabOAuthRefreshToken).toBe("tok-colab-ref");
    expect(store.settings.colabOAuthAccessToken).toBe("tok-colab-acc");
    expect(store.settings.colabOAuthClientSecret).toBe("tok-colab-sec");
    expect(store.settings.liveVoiceToken).toBe("tok-live");
    expect(store.settings.kaggleApiToken).toBe("tok-kaggle");
    expect(store.settings.mcpServers).toContain("tok-mcp");

    // Pomiń na ekranie UnlockKeys → wyłącza at-rest, by kolejny zapis nie nadpisał sejfu pustymi polami
    _resetSession();
    resetAtRestOnSkip();
    expect(isAtRestEnabled()).toBe(false);
  });

  it("sync.mergeById zachowuje lokalny rekord przy remisie znaczników czasu oraz monotonny postęp done=true, a captureUndo nie tworzy fałszywego cofnięcia dla aktualizacji w miejscu", () => {
    const merged = mergeById(
      [
        { id: "t1", title: "Lokalna zmiana", done: false, createdAt: 1000 },
        { id: "t2", title: "Zadanie 2", done: true, updatedAt: 2000 },
      ],
      [
        { id: "t1", title: "Zdalny starszy tytuł", done: false, createdAt: 1000 },
        { id: "t2", title: "Zadanie 2", done: false, updatedAt: 2000 },
      ],
    );
    expect(merged.find((x) => x.id === "t1")?.title).toBe("Lokalna zmiana");
    expect(merged.find((x) => x.id === "t2")?.done).toBe(true);

    store.setData((d) => {
      d.tasks = [
        { id: "task-top", title: "Najnowsze", done: false, createdAt: 20 },
        { id: "task-old", title: "Starsze", done: false, createdAt: 10 },
      ];
    });
    const headBefore = peekUndoHead("add_task");
    expect(headBefore).toBe("task-top");
    // Aktualizacja w miejscu bez dodania nowego rekordu na początek listy
    store.setData((d) => {
      d.tasks[1].done = true;
    });
    expect(captureUndo("add_task", headBefore)).toBeUndefined();
  });

  it("toolSelector respektuje granice polskich słów i nie dopasowuje fałszywych podciągów (wiadomość≠dom, szkoda≠kod, konkurs≠kurs, bez sensu≠sens)", () => {
    expect(matchedGroups("wyślij wiadomość do Ani")).not.toContain("device");
    expect(matchedGroups("wielka szkoda że pada")).not.toContain("coding");
    expect(matchedGroups("wygrałem konkurs plastyczny")).not.toContain("info");
    expect(matchedGroups("to jest zupełnie bez sensu")).not.toContain("life");

    // Prawdziwe intencje nadal trafiają bezbłędnie w odpowiednie grupy
    expect(matchedGroups("włącz światło w domu")).toContain("device");
    expect(matchedGroups("napraw kod w repozytorium")).toContain("coding");
    expect(matchedGroups("jaki jest dziś kurs euro")).toContain("info");
    expect(matchedGroups("przypomnij moje wartości i kompas życia")).toContain("life");
  });

  it("useEscape zamyka wyłącznie najwyższy otwarty modal na stosie LIFO, a PromptModal rozwiązuje obietnicę requestPrompt bez użycia window.prompt", async () => {
    const calls: string[] = [];
    function StackedModals({ showTop }: { showTop: boolean }) {
      useEscape(() => calls.push("bottom"));
      return React.createElement(
        "div",
        null,
        showTop ? React.createElement(TopChild, null) : null,
      );
    }
    function TopChild() {
      useEscape(() => calls.push("top"));
      return React.createElement("div", null, "Top");
    }

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    // 1. Otwórz dolny modal (np. WebStudio / Finanse)
    flushSync(() => {
      root.render(React.createElement(StackedModals, { showTop: false }));
    });
    // 2. Otwórz modal wierzchni na nim (np. PromptModal / Zgoda / ⌘K)
    flushSync(() => {
      root.render(React.createElement(StackedModals, { showTop: true }));
    });

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(calls).toEqual(["top"]);

    flushSync(() => {
      root.render(React.createElement(StackedModals, { showTop: false }));
    });
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(calls).toEqual(["top", "bottom"]);
    flushSync(() => root.unmount());

    // PromptModal + requestPrompt
    const promptHost = document.createElement("div");
    document.body.appendChild(promptHost);
    const promptRoot = createRoot(promptHost);
    flushSync(() => {
      promptRoot.render(React.createElement(PromptModal));
    });

    let p!: Promise<string | null>;
    flushSync(() => {
      p = requestPrompt({ title: "Test Prompt", message: "Podaj temat:", defaultValue: "Architektura" });
    });
    const input = promptHost.querySelector<HTMLInputElement>("input")!;
    expect(input).toBeTruthy();
    expect(input.value).toBe("Architektura");

    const okBtn = Array.from(promptHost.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent === "OK")!;
    flushSync(() => {
      okBtn.click();
    });
    expect(await p).toBe("Architektura");
    flushSync(() => promptRoot.unmount());
  });
});
