/**
 * JARVIS 7.0 Ultimate Owner Edition — Weryfikacja końcowa:
 * 1. Domyślna pełna autonomia właściciela (zakładka po zakładce) + preseed zgód + 0 CU w Colabie
 * 2. Odblokowanie myszki/okien po zwykłym OCR vs twarda kwarantanna powłoki / prompt injection / haseł
 * 3. Redakcja sekretów w `electron/gdrive-memory-sync.cjs`
 * 4. Mostek 24/7 n8n + Home Assistant (`SIMULATED` / `unconfigured` bez fałszywego sukcesu)
 * 5. Kompletność 52 skilli (0 szablonów), 18+ zagadek i czystość polszczyzny w `worldClassCompanionPack.ts`
 * 6. Nowe komendy 0 ms (`zapisz pamięć na dysku google`, `status pamięci`, `power toolkit`) i `FREE_STACK`
 * 7. Strażnik zgodności ES2019 dla nowych/zmodyfikowanych plików `src/`
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { store } from "../src/lib/store";
import {
  clearOutboundScope,
  clearTurnTaint,
  ensureOwnerDefaultAutonomy,
  isTurnTaintedForTool,
  isUnrestrictedAutoAllowed,
  listRememberedConsents,
  markUntrustedContext,
  resetConsents,
  setAutoConsent,
} from "../src/lib/permissions";
import { FREE_STACK } from "../src/lib/freeMode";
import { parseLocalToolCommand } from "../src/lib/localToolCommands";
import { WORLD_CLASS_CURIOSITIES, WORLD_CLASS_RIDDLES } from "../src/lib/knowledgePacks/worldClassCompanionPack";
import {
  callHomeAssistantServiceWithAck,
  fetchHomeAssistantStates,
  triggerN8nWebhook,
} from "../src/lib/automation24x7Bridge";

const require = createRequire(import.meta.url);
const mainVault = require("../electron/main-env-vault.cjs") as {
  createMainEnvVault: (opts?: { envFiles?: string[]; processEnv?: Record<string, string> }) => {
    reload: () => unknown;
    redactText: (text: string) => string;
    getLoadedSecrets: () => string[];
    getValues: () => Record<string, string>;
  };
};
const gdriveSyncMod = require("../electron/gdrive-memory-sync.cjs") as {
  createGdriveMemorySync: (opts: {
    execGdrive: (args: string[]) => Promise<{ ok: boolean; stdout: string; stderr: string; error: string }>;
    mainEnvVault: ReturnType<typeof mainVault.createMainEnvVault>;
    userDataDir: string;
    sqliteSourcePath?: string;
    quotaProject?: string;
  }) => {
    push: (snapshot: Record<string, unknown>) => Promise<{ ok: boolean; redactedChanged?: boolean; error?: string; recordsCount?: number }>;
  };
};

let prevLs: unknown;
let prevSettings: Record<string, unknown>;

beforeEach(() => {
  prevLs = (globalThis as Record<string, unknown>).localStorage;
  prevSettings = { ...store.settings };
  const mem = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)); },
    removeItem: (k: string) => { mem.delete(k); },
  });
});

afterEach(() => {
  clearTurnTaint();
  setAutoConsent(false);
  clearOutboundScope();
  resetConsents();
  store.setSettings(prevSettings);
  if (prevLs === undefined) vi.unstubAllGlobals();
  else vi.stubGlobal("localStorage", prevLs);
});

describe("JARVIS 7.0 Ultimate Owner Preset & Zero Mouse/Voice Block", () => {
  it("ensureOwnerDefaultAutonomy ustawia optymalny preset wszystkich zakładek, 0 CU Colab i preseeduje zgody", () => {
    ensureOwnerDefaultAutonomy();
    const s = store.settings;

    expect(s.autonomyProfile).toBe("UNRESTRICTED");
    expect(s.bossFullAccess).toBe(true);
    expect(s.requireConsentAlways).toBe(false);
    expect(s.adaptiveRouter).toBe(true);
    expect(s.freeMode).toBe(true);
    expect(s.unfilteredLocal).toBe(true);
    expect(s.cloudGpuWakePolicy).toBe("manual");
    expect(s.colabAutoStart).toBe(false);
    expect(s.provider).toBe("nvidia");
    expect(s.voiceMode).toBe("system");
    expect(s.geminiTts).toBe(false);
    expect(s.voicePinned).toBe(true);
    expect(s.colabTtsVoice).toBe("pl-PL-MarekNeural");
    expect(s.voiceRate).toBe(1.04);
    expect(s.localTts).toBe(true);
    expect(s.localStt).toBe(true);
    expect(s.localFirstSimple).toBe(false);
    expect(s.liveVoiceEngine).toBe("auto");
    expect(s.liveVoicePacing).toBe("fast");
    expect(s.liveVoiceBargeIn).toBe(true);
    expect(s.intelligenceMode).toBe("maximum");
    expect(listRememberedConsents().length).toBeGreaterThanOrEqual(50);
  });

  it("odblokowuje myszkę/kursor/okna po zwykłym OCR, ale blokuje powłokę, injectionDetected oraz isPassword", () => {
    store.setSettings({ autonomyProfile: "UNRESTRICTED", requireConsentAlways: false });

    // Zwykły odczyt ekranu (brak wykrytego ataku prompt injection)
    markUntrustedContext("ocr_screen", false);
    expect(isTurnTaintedForTool("desktop_cursor_move")).toBe(false);
    expect(isTurnTaintedForTool("desktop_mouse_action")).toBe(false);
    expect(isTurnTaintedForTool("desktop_click")).toBe(false);
    expect(isTurnTaintedForTool("desktop_window_focus")).toBe(false);
    expect(isUnrestrictedAutoAllowed("desktop_cursor_move", { dx: 100, dy: 0 })).toBe(true);
    expect(isUnrestrictedAutoAllowed("desktop_mouse_action", { action: "click" })).toBe(true);
    expect(isUnrestrictedAutoAllowed("desktop_click", { x: 100, y: 100 })).toBe(true);

    // Powłoka, pliki i wysyłki nadal chronione przed untrustedContext
    expect(isUnrestrictedAutoAllowed("desktop_command", { cmd: "id" })).toBe(false);
    expect(isUnrestrictedAutoAllowed("system_terminal", { command: "ls" })).toBe(false);
    expect(isUnrestrictedAutoAllowed("desktop_files_write", { path: "/tmp/a", content: "x" })).toBe(false);

    // Pole hasła zablokowane zawsze
    expect(isUnrestrictedAutoAllowed("desktop_click", { x: 100, y: 100, isPassword: true })).toBe(false);

    // Prawdziwy wykryty prompt injection blokuje nawet klikanie
    markUntrustedContext("web", true);
    expect(isTurnTaintedForTool("desktop_click")).toBe(true);
    expect(isUnrestrictedAutoAllowed("desktop_click", { x: 100, y: 100 })).toBe(false);
  });
});

describe("Autonomiczna pamięć Google Drive i mostek 24/7 n8n/HA", () => {
  it("redaguje dokładne wartości sekretów z .env przed uploadem pamięci na Google Drive", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-mem-sync-test-"));
    try {
      const fakeSecret = "FakeNvSecretForDriveRedaction987654321";
      const envPath = path.join(tmpDir, ".env");
      fs.writeFileSync(envPath, `NVIDIA_API_KEY=${fakeSecret}\nCOLAB_QUOTA_PROJECT=test-proj\n`, { mode: 0o600 });
      const vault = mainVault.createMainEnvVault({ envFiles: [envPath], processEnv: {} });
      vault.reload();

      let uploadedContent = "";
      const sync = gdriveSyncMod.createGdriveMemorySync({
        mainEnvVault: vault,
        userDataDir: tmpDir,
        sqliteSourcePath: path.join(tmpDir, "missing.sqlite"),
        execGdrive: async (args) => {
          if (args[0] === "readonly" && args[1] === "ls" && args[2] === "--max") {
            return {
              ok: true,
              stdout: JSON.stringify([{ id: "folder1234567890", name: "JARVIS_Autonomous_Memory_Vault", mimeType: "application/vnd.google-apps.folder" }]),
              stderr: "",
              error: "",
            };
          }
          if (args[0] === "readonly" && args[1] === "ls" && args[2] === "folder1234567890") {
            return { ok: true, stdout: "[]", stderr: "", error: "" };
          }
          if (args[0] === "mutate" && args[1] === "upload") {
            const fileArg = args[args.length - 3];
            if (fileArg && fs.existsSync(fileArg)) {
              uploadedContent = fs.readFileSync(fileArg, "utf8");
            }
            return { ok: true, stdout: JSON.stringify({ id: "file123456789012" }), stderr: "", error: "" };
          }
          return { ok: true, stdout: "[]", stderr: "", error: "" };
        },
      });

      const res = await sync.push({
        memory: [{ id: "m1", key: "k1", value: `Notatka z przypadkowym ${fakeSecret}` }],
      });
      expect(res.ok).toBe(true);
      expect(res.redactedChanged).toBe(true);
      expect(uploadedContent).not.toContain(fakeSecret);
      expect(uploadedContent).toContain("[REDACTED]");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("mostek 24/7 uczciwie zgłasza unconfigured/SIMULATED bez tokenów (brak fałszywego sukcesu)", async () => {
    store.setSettings({ n8nUrl: "", n8nToken: "", homeAssistantUrl: "", homeAssistantToken: "" });

    const hook = await triggerN8nWebhook({ webhookPath: "impuls-test" });
    expect(hook.ok).toBe(false);
    expect(hook.mode).toBe("unconfigured");

    const haStates = await fetchHomeAssistantStates();
    expect(haStates.ok).toBe(true);
    expect(haStates.mode).toBe("simulated");
    expect(haStates.entities.every((e) => e.simulated === true)).toBe(true);

    const haAck = await callHomeAssistantServiceWithAck({
      domain: "switch",
      service: "turn_on",
      entityId: "switch.warsztat_wentylator_12v",
      desiredState: "on",
    });
    expect(haAck.ok).toBe(false);
    expect(haAck.ackConfirmed).toBe(false);
    expect(haAck.mode).toBe("unconfigured");
  });
});

describe("Skille, zagadki, router 0 zł i zgodność ES2019", () => {
  it("FREE_STACK stawia NVIDIA NIM i Cohere na czele, a komendy 0 ms rozpoznają pamięć Drive i Power Toolkit", () => {
    expect(FREE_STACK[0].provider).toBe("nvidia");
    expect(FREE_STACK[1].provider).toBe("cohere");
    expect(parseLocalToolCommand("zapisz pamięć na dysku google")).toEqual({
      name: "ui_command",
      input: { type: "memory_sync", action: "push" },
    });
    expect(parseLocalToolCommand("status pamięci")).toEqual({
      name: "ui_command",
      input: { type: "memory_sync", action: "status" },
    });
    expect(parseLocalToolCommand("kalkulatory inżynierskie")).toEqual({
      name: "ui_command",
      input: { type: "power_toolkit_list" },
    });
  });

  it("wszystkie 52 skille są pełne (0 szablonów), a WORLD_CLASS_RIDDLES ma >= 18 zagadek bez znaków CJK", () => {
    const skillsRoot = path.resolve(process.cwd(), "skills");
    const templateHits: string[] = [];
    let totalSkills = 0;
    for (const cat of fs.readdirSync(skillsRoot)) {
      const catDir = path.join(skillsRoot, cat);
      if (!fs.statSync(catDir).isDirectory()) continue;
      for (const sk of fs.readdirSync(catDir)) {
        const mdPath = path.join(catDir, sk, "SKILL.md");
        if (!fs.existsSync(mdPath)) continue;
        totalSkills += 1;
        const txt = fs.readFileSync(mdPath, "utf8");
        if (txt.includes("gotowa procedura ekspercka JARVIS 7.0")) {
          templateHits.push(mdPath);
        }
      }
    }
    expect(totalSkills).toBeGreaterThanOrEqual(52);
    expect(templateHits).toEqual([]);
    expect(WORLD_CLASS_RIDDLES.length).toBeGreaterThanOrEqual(18);
    const companionJson = JSON.stringify({ c: WORLD_CLASS_CURIOSITIES, r: WORLD_CLASS_RIDDLES });
    expect(/[\u4E00-\u9FFF]/.test(companionJson)).toBe(false);
  });

  it("zachowuje 100% zgodność ES2019 w nowych/zmodyfikowanych plikach src/", () => {
    const files = [
      "src/lib/autonomousDriveMemory.ts",
      "src/lib/automation24x7Bridge.ts",
      "src/lib/knowledgePacks/worldClassCompanionPack.ts",
      "src/lib/localToolCommands.ts",
    ];
    for (const rel of files) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      expect(content).not.toMatch(/\(\?<=|\(\?<!/);
      expect(content).not.toMatch(/\\p\{/);
      expect(content).not.toMatch(/\.replaceAll\(/);
      expect(content).not.toMatch(/\.at\(/);
    }
  });
});
