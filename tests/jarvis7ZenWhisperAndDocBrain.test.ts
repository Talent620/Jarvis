import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { LIVE_VOICE_CORE_TOOLS, LIVE_VOICE_DESKTOP_TOOLS } from "../src/lib/liveVoice";
import { riskOf } from "../src/lib/permissions";
import { LAYOUT_PRESETS } from "../src/lib/adaptiveLayout";

const require = createRequire(import.meta.url);
const { createDocBrainFts5, isSensitivePath } = require("../electron/doc-brain-fts5.cjs");
const { createWhisperHudServer, sanitizeClipboardPreview, isAllowedDocPath } = require("../electron/whisper-hud.cjs");

const ROOT = path.resolve(__dirname, "..");

function readRel(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-fts-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length) {
    const d = tempDirs.pop();
    if (d) {
      try {
        fs.rmSync(d, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    }
  }
});

describe("JARVIS 7.0 — Tryb Zen, podział bundla, Pływający Szept i Mózg Plików FTS5", () => {
  it("1. isSensitivePath twardo blokuje pliki .env, klucze SSH, hasła i node_modules", () => {
    expect(isSensitivePath("/home/u/Dokumenty/.env")).toBe(true);
    expect(isSensitivePath("/home/u/Dokumenty/.env.local")).toBe(true);
    expect(isSensitivePath("/home/u/Pobrane/server.pem")).toBe(true);
    expect(isSensitivePath("/home/u/Pobrane/id_ed25519")).toBe(true);
    expect(isSensitivePath("/home/u/Pobrane/my_secret_notes.txt")).toBe(true);
    expect(isSensitivePath("/home/u/Dokumenty/proj/node_modules/pkg/index.js")).toBe(true);
    expect(isSensitivePath("/home/u/Dokumenty/Faktura_MOSFET_2026.txt")).toBe(false);
  });

  it("2. DocBrain FTS5 indeksuje przyrostowo polskie dokumenty, pomija sekrety i zwraca snippet", async () => {
    const root = makeTempDir();
    const docsDir = path.join(root, "docs");
    const dbPath = path.join(root, "brain.db");
    fs.mkdirSync(docsDir, { recursive: true });
    fs.writeFileSync(
      path.join(docsDir, "faktura_elektronika.txt"),
      "Faktura nr 14/2026: zakup транзиstorów i tranzystor MOSFET IRLZ44N 12V 55V za łączną kwotę 249 złotych w Gdańsku.",
      "utf8",
    );
    fs.writeFileSync(
      path.join(docsDir, "kampania_impuls.md"),
      "# Kampania ImPULS\nPlan sprzedaży kursu AI dla małych firm z optymalną ceną 299 zł.",
      "utf8",
    );
    fs.writeFileSync(path.join(docsDir, ".env"), "SECRET_KEY=super_secret_should_never_be_indexed", "utf8");
    fs.writeFileSync(path.join(docsDir, "private.key"), ["-----BEGIN ", "PRIVATE KEY-----"].join(""), "utf8");

    const brain = createDocBrainFts5({ dbPath, roots: [docsDir] });
    const run1 = await brain.indexAll();
    expect(run1.ok).toBe(true);
    expect(run1.totalIndexed).toBe(2);
    expect(run1.newlyIndexed).toBe(2);

    // 2. przebieg przyrostowy — nic się nie zmieniło!
    const run2 = await brain.indexAll();
    expect(run2.ok).toBe(true);
    expect(run2.newlyIndexed).toBe(0);
    expect(run2.skippedUnchanged).toBe(2);

    // Wyszukiwanie po polsku z ogonkami i bez nich!
    const s1 = await brain.search("IRLZ44N Gdansk");
    expect(s1.ok).toBe(true);
    expect(s1.results.length).toBe(1);
    expect(s1.results[0].title).toBe("faktura_elektronika.txt");
    expect(s1.results[0].snippet).toContain("[IRLZ44N]");

    const s2 = await brain.search("kampania impuls");
    expect(s2.ok).toBe(true);
    expect(s2.results.length).toBe(1);
    expect(s2.results[0].title).toBe("kampania_impuls.md");

    // Plik .env NIE mógł trafić do indeksu
    const sSecret = await brain.search("super_secret_should_never_be_indexed");
    expect(sSecret.ok).toBe(true);
    expect(sSecret.results.length).toBe(0);

    const st = await brain.status();
    expect(st.ok).toBe(true);
    expect(st.totalDocs).toBe(2);
  });

  it("3. DocBrain FTS5 usuwa z indeksu pliki skasowane z dysku", async () => {
    const root = makeTempDir();
    const docsDir = path.join(root, "docs");
    const dbPath = path.join(root, "brain2.db");
    fs.mkdirSync(docsDir, { recursive: true });
    const fp = path.join(docsDir, "tymczasowy.txt");
    fs.writeFileSync(fp, "Dokument do późniejszego usunięcia z dysku.", "utf8");
    const brain = createDocBrainFts5({ dbPath, roots: [docsDir] });
    expect((await brain.indexAll()).totalIndexed).toBe(1);
    fs.unlinkSync(fp);
    const run2 = await brain.indexAll();
    expect(run2.removed).toBe(1);
    expect(run2.totalIndexed).toBe(0);
  });

  it("4. sanitizeClipboardPreview ukrywa klucze API i klasyfikuje błędy/kod/URL", () => {
    const sec1 = sanitizeClipboardPreview("nvapi-1234567890abcdefghij");
    expect(sec1.kind).toBe("secret");
    expect(sec1.text).toBe("");
    expect(sec1.maskedReason).toContain("RiskGuard");

    const sec2 = sanitizeClipboardPreview(["-----BEGIN RSA ", "PRIVATE KEY-----\nMIIE..."].join(""));
    expect(sec2.kind).toBe("secret");
    expect(sec2.text).toBe("");

    const err = sanitizeClipboardPreview("TypeError: Cannot read properties of undefined");
    expect(err.kind).toBe("error");
    expect(err.text).toContain("TypeError");

    const url = sanitizeClipboardPreview("https://example.com/dokumentacja");
    expect(url.kind).toBe("url");

    const code = sanitizeClipboardPreview("const sum = (a, b) => a + b;\nfunction ok() {\n  return 1;\n}");
    expect(code.kind).toBe("code");
  });

  it("5. Serwer loopback Whisper HUD odrzuca brak lub błędny token kodem 403", async () => {
    const dispatched: unknown[] = [];
    const srv = createWhisperHudServer({
      clipboard: { readText: () => "TypeError: boom" },
      shell: { openPath: async () => "" },
      getDocBrain: () => ({
        status: async () => ({ ok: true, totalDocs: 42 }),
        search: async () => ({ ok: true, durationMs: 4, results: [] }),
      }),
      onDispatchCommand: (p: unknown) => dispatched.push(p),
      hideFn: () => {},
    });
    const { port, token } = await srv.ensureStarted();
    try {
      const bad = await fetch(`http://127.0.0.1:${port}/whisper/context?token=wrong`);
      expect(bad.status).toBe(403);

      const okCtx = await fetch(`http://127.0.0.1:${port}/whisper/context?token=${encodeURIComponent(token)}`);
      expect(okCtx.status).toBe(200);
      const data = (await okCtx.json()) as { ok: boolean; totalDocs: number; clip: { kind: string } };
      expect(data.ok).toBe(true);
      expect(data.totalDocs).toBe(42);
      expect(data.clip.kind).toBe("error");

      const okCmd = await fetch(`http://127.0.0.1:${port}/whisper/cmd?token=${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "fix_error", prompt: "Napraw", clipboardText: "TypeError: boom" }),
      });
      expect(okCmd.status).toBe(200);
      expect(dispatched).toHaveLength(1);
    } finally {
      srv.destroy();
    }
  });

  it("6. isAllowedDocPath blokuje path traversal poza katalogi dokumentów użytkownika", () => {
    expect(isAllowedDocPath("/etc/passwd")).toBe(false);
    expect(isAllowedDocPath(path.join(os.homedir(), ".config/jarvis/.env"))).toBe(false);
    expect(isAllowedDocPath(path.join(os.homedir(), "Dokumenty/../.ssh/id_rsa"))).toBe(false);
    expect(isAllowedDocPath(path.join(os.homedir(), "Dokumenty/notatka.txt"))).toBe(true);
  });

  it("7. vite.config.ts zachowuje cloudDesktopBuild i dzieli ciężkie zależności na osobne chunki", () => {
    const cfg = readRel("vite.config.ts");
    expect(cfg).toContain('const cloudDesktopBuild = env.JARVIS_CLOUD_DESKTOP_BUILD === "true"');
    expect(cfg).toContain('fileName: "cloud-desktop-build.json"');
    for (const chunk of ["react-vendor", "dexie-vendor", "motion-vendor", "icons-vendor", "zod-vendor", "capacitor-vendor", "qr-vendor"]) {
      expect(cfg).toContain(`"${chunk}"`);
    }
  });

  it("8. LAYOUT_PRESETS.length pozostaje dokładnie 7 (Tryb Zen jest osobnym przełącznikiem)", () => {
    expect(LAYOUT_PRESETS.length).toBe(7);
  });

  it("9. src/App.tsx ma leniwe Hologram/AetherLivingAvatar, Tryb Zen (Ctrl+Shift+Z) i onWhisperCommand", () => {
    const app = readRel("src/App.tsx");
    expect(app).toContain('lazyWithRetry(() => import("./components/Hologram"))');
    expect(app).toContain('lazyWithRetry(() => import("./components/AetherLivingAvatar"))');
    expect(app).toContain("zen-exit-btn");
    expect(app).toContain("strip-zen-btn");
    expect(app).toContain("strip-whisper-btn");
    expect(app).toContain("onWhisperCommand");
    expect(app).toContain("is-zen-mode");
  });

  it("10. electron/main.cjs rejestruje skróty Whisper HUD, kanały IPC DocBrain i tło indeksowania", () => {
    const main = readRel("electron/main.cjs");
    expect(main).toContain("jarvis:doc-brain-index");
    expect(main).toContain("jarvis:doc-brain-search");
    expect(main).toContain("jarvis:doc-brain-status");
    expect(main).toContain("jarvis:whisper-hud-toggle");
    expect(main).toContain("CommandOrControl+Shift+Space");
    expect(main).toContain("Alt+Space");
  });

  it("11. Narzędzia local_files_brain_* są w LIVE_VOICE_DESKTOP_TOOLS z poprawnym RISK, a CORE <= 62", () => {
    expect(LIVE_VOICE_CORE_TOOLS.size).toBeLessThanOrEqual(62);
    expect(LIVE_VOICE_DESKTOP_TOOLS.has("local_files_brain_search")).toBe(true);
    expect(LIVE_VOICE_DESKTOP_TOOLS.has("local_files_brain_index")).toBe(true);
    expect(riskOf("local_files_brain_search")).toBe("read");
    expect(riskOf("local_files_brain_index")).toBe("write");
  });

  it("12. Zero backdrop-filter: blur w CSS Trybu Zen oraz w electron/whisper-hud.cjs", () => {
    expect(readRel("src/styles/adaptiveCommandCenter.css")).not.toMatch(/backdrop-filter\s*:\s*blur/i);
    expect(readRel("electron/whisper-hud.cjs")).not.toMatch(/backdrop-filter\s*:\s*blur/i);
  });

  it("13. Kontrakt ES2019 safe dla zmodyfikowanych plików w src/", () => {
    const files = [
      "src/lib/desktop.ts",
      "src/lib/liveVoice.ts",
      "src/lib/permissions.ts",
    ];
    for (const rel of files) {
      const text = readRel(rel);
      expect(text, rel).not.toMatch(/\(\?<=|\(\?<!/);
      expect(text, rel).not.toMatch(/\\p\{/);
      expect(text, rel).not.toContain(".replaceAll(");
    }
  });
});
