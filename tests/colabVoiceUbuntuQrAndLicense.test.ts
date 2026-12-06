import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { store } from "../src/lib/store";
import { checkActivation, licenseRequired } from "../src/lib/license";
import { connectColabFromInput, disconnectColab, getColabStatus } from "../src/lib/colabConnect";
import {
  isColabVoiceAsrReady,
  isColabVoiceTtsReady,
  synthesizeColabTtsChunk,
  transcribeWithColabWhisper,
} from "../src/lib/colabVoice";
import { activeVoiceLabel } from "../src/lib/voice";
import { transcribeAudio } from "../src/lib/transcribe";
import { resolveProvider } from "../src/lib/brain";
import { connectAnything, inspectJarvisReadiness } from "../src/lib/autoSetup";
import {
  applyUbuntuPairUri,
  buildUbuntuPairUri,
  extractUbuntuPairUri,
  isValidPairHost,
  parseUbuntuPairUri,
} from "../src/lib/ubuntuQrPair";
// @ts-expect-error ESM server module
import { createLiveVoiceServer } from "../live-voice/server.mjs";

const execFileAsync = promisify(execFile);
const REPO_ROOT = path.resolve(process.cwd());

const originalFetch = globalThis.fetch;
const originalWindow = (globalThis as Record<string, unknown>).window;

function resetStoreForTest() {
  store.setSettings({
    provider: "auto",
    model: "auto",
    keys: {
      gemini: "",
      groq: "",
      mistral: "",
      openrouter: "",
      openai: "",
      anthropic: "",
      modal: "",
    },
    modalEndpoint: "",
    ollamaUrl: "",
    liveVoiceUrl: "",
    liveVoiceToken: "",
    forgeUrl: "",
    localStt: false,
    voiceMode: "system",
    elevenLabsApiKey: "",
    fishAudioApiKey: "",
    openaiTtsApiKey: "",
  });
}

describe("Ubuntu License-Free, Colab Neural Polish Voice (TTS+Whisper) & Ubuntu↔Android QR Bridge", () => {
  beforeEach(async () => {
    resetStoreForTest();
    await disconnectColab();
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = originalWindow;
    }
    globalThis.fetch = originalFetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = originalWindow;
    }
  });

  describe("1. Ubuntu bez klucza licencyjnego (Linux Desktop = open, Windows/Android nietknięte)", () => {
    it("zwraca licenseRequired() === false i valid open na Linux Desktop (Electron)", async () => {
      (globalThis as Record<string, unknown>).window = {
        jarvisDesktop: { platform: "linux" },
      };
      expect(licenseRequired()).toBe(false);
      const act = await checkActivation();
      expect(act.valid).toBe(true);
      expect(act.type).toBe("open");
    });

    it("nie wyłącza licencji na Windows ani poza Linux Desktop", () => {
      (globalThis as Record<string, unknown>).window = {
        jarvisDesktop: { platform: "win32" },
      };
      expect(licenseRequired()).toBe(true);
    });

    it("konfiguracje budowania Ubuntu wymuszają JARVIS_LICENSE_REQUIRED=false", () => {
      const ubuntuYml = fs.readFileSync(path.join(REPO_ROOT, ".github/workflows/ubuntu.yml"), "utf8");
      const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8"));
      const startSh = fs.readFileSync(path.join(REPO_ROOT, "scripts/start-jarvis-live.sh"), "utf8");
      const cloudDesktopSh = fs.readFileSync(path.join(REPO_ROOT, "scripts/jarvis-cloud-desktop.sh"), "utf8");
      const viteConfig = fs.readFileSync(path.join(REPO_ROOT, "vite.config.ts"), "utf8");

      expect(ubuntuYml).toContain('JARVIS_LICENSE_REQUIRED: "false"');
      expect(pkg.scripts["desktop:ubuntu"]).toContain("JARVIS_LICENSE_REQUIRED=false");
      expect(pkg.scripts["build:cloud-desktop"]).toContain("JARVIS_CLOUD_DESKTOP_BUILD=true");
      expect(startSh).toContain("JARVIS_LICENSE_REQUIRED=false");
      expect(cloudDesktopSh).toContain("cloud-desktop-build.json");
      expect(viteConfig).toContain("const cloudDesktopBuild = env.JARVIS_CLOUD_DESKTOP_BUILD === \"true\"");
      expect(viteConfig).toContain("fileName: \"cloud-desktop-build.json\"");
    });
  });

  describe("2. Google Colab Neural Polish TTS + GPU Whisper ASR (0 zł dodatkowych kluczy)", () => {
    it("automatycznie aktywuje Neural PL TTS + Whisper ASR z /health i transkrybuje bez klucza Groq", async () => {
      const fakeMp3Bytes = new Uint8Array(512).fill(0x55);
      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/health")) {
          return new Response(
            JSON.stringify({
              ok: true,
              model: "dolphin-mistral-24b",
              gpu: "NVIDIA L4",
              vram_gb: 22.5,
              cu_spent: 0.12,
              cu_limit: 40,
              voice_tts: true,
              voice_asr: true,
              tts_voice: "pl-PL-MarekNeural",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.endsWith("/v1/audio/speech")) {
          expect(init?.method).toBe("POST");
          const headers = init?.headers as Record<string, string>;
          expect(headers.Authorization).toBe("Bearer tok_colab_voice_123");
          return new Response(fakeMp3Bytes, {
            status: 200,
            headers: { "Content-Type": "audio/mpeg", "X-TTS-Engine": "colab-edge-neural" },
          });
        }
        if (url.endsWith("/v1/audio/transcriptions")) {
          expect(init?.method).toBe("POST");
          return new Response(
            JSON.stringify({ text: "Sprawdź status projektu JARVIS", latency_ms: 190, engine: "colab-faster-whisper" }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ ok: false }), { status: 404 });
      });
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const conn = await connectColabFromInput(
        "jarvis-colab://demo-voice.trycloudflare.com?token=tok_colab_voice_123&model=dolphin-mistral-24b",
      );
      expect(conn.ok).toBe(true);
      expect(conn.message).toContain("Głos Neural PL");

      const st = getColabStatus();
      expect(st.voiceTts).toBe(true);
      expect(st.voiceAsr).toBe(true);
      expect(st.ttsVoice).toBe("pl-PL-MarekNeural");
      expect(isColabVoiceTtsReady()).toBe(true);
      expect(isColabVoiceAsrReady()).toBe(true);
      expect(activeVoiceLabel(store.settings)).toContain("Colab Neural PL");
      expect(activeVoiceLabel(store.settings)).toContain("Marek");

      // Synteza mowy przez Colab /v1/audio/speech
      const ttsBlob = await synthesizeColabTtsChunk("Cześć, systemy są gotowe.");
      expect(ttsBlob).not.toBeNull();
      expect(ttsBlob!.size).toBe(512);

      // Transkrypcja przez Colab GPU Whisper (bez klucza Groq!)
      const audioBlob = new Blob([new Uint8Array(1024).fill(1)], { type: "audio/webm" });
      const directAsr = await transcribeWithColabWhisper(audioBlob, "pl");
      expect(directAsr?.text).toBe("Sprawdź status projektu JARVIS");
      expect(directAsr?.engine).toBe("colab-faster-whisper");

      const viaTranscribe = await transcribeAudio(audioBlob, "pl");
      expect(viaTranscribe.text).toBe("Sprawdź status projektu JARVIS");

      // Readiness Hub widzi jednocześnie Colab Whisper (słuch) i Colab Neural PL (głos) bez żadnych płatnych kluczy
      const readiness = inspectJarvisReadiness();
      const speechPillar = readiness.pillars.find((p) => p.id === "speech");
      const voicePillar = readiness.pillars.find((p) => p.id === "voice");
      expect(speechPillar?.status).toBe("ok");
      expect(speechPillar?.summary).toContain("Colab GPU Whisper PL");
      expect(voicePillar?.status).toBe("ok");
      expect(voicePillar?.summary).toContain("Colab Neural PL");
    });

    it("notatnik JARVIS_COLAB_LIVE_PHONE.ipynb ma poprawny Python AST, endpointy audio i bez błędu cu_rate", async () => {
      const nbPath = path.join(REPO_ROOT, "JARVIS_COLAB_LIVE_PHONE.ipynb");
      const nb = JSON.parse(fs.readFileSync(nbPath, "utf8")) as {
        cells: Array<{ cell_type: string; source: string[] }>;
      };
      const pySources = nb.cells
        .filter((c) => c.cell_type === "code")
        .map((c) => c.source.join(""));
      const fullCode = pySources.join("\n\n");

      expect(fullCode).toContain("/v1/audio/speech");
      expect(fullCode).toContain("/v1/audio/transcriptions");
      expect(fullCode).toContain("edge-tts");
      expect(fullCode).toContain("faster-whisper");
      expect(fullCode).toContain("pl-PL-MarekNeural");
      expect(fullCode).toContain('"voice_tts"');
      expect(fullCode).toContain('"voice_asr"');
      expect(fullCode).toContain('"tts_voice"');
      expect(fullCode).toContain("_ensure_nvidia_shared_libs");
      expect(fullCode).toContain("force_cpu=True");
      expect(fullCode).toContain("_prewarm_whisper_bg");
      // Regresja: stary nieistniejący identyfikator cu_rate powodowałby NameError w /health
      expect(fullCode).not.toContain("round(cu_rate");

      // Sprawdź składnię Pythona dla wszystkich komórek (pomijając linie magiczne !pip / %)
      const script = [
        "import ast, json, sys",
        "nb = json.load(open(sys.argv[1], encoding='utf-8'))",
        "for idx, cell in enumerate(nb['cells']):",
        "    if cell.get('cell_type') != 'code': continue",
        "    lines = [l for l in cell.get('source', []) if not l.lstrip().startswith(('!', '%'))]",
        "    ast.parse(''.join(lines), filename=f'cell_{idx}')",
        "print('AST_OK')",
      ].join("\n");
      const { stdout } = await execFileAsync("python3", ["-c", script, nbPath]);
      expect(stdout.trim()).toBe("AST_OK");
    });

    it("obsługuje rozmowę z Colabem od 1. sekundy (bez wyścigu /health, z freeMode=true oraz z fallbackiem Gemini Audio STT bez klucza Groq)", async () => {
      disconnectColab({ keepCredentials: false });
      store.setSettings({
        provider: "modal",
        model: "Qwen/Qwen3-14B-abliterated",
        modalUrl: "https://fresh-boot-colab.trycloudflare.com/v1",
        freeMode: true,
        localStt: false,
        keys: {
          ...store.settings.keys,
          modal: "tok_fresh_boot_123",
          gemini: "test-gemini-dummy-key",
          groq: "",
        },
      });

      // Zanim /health zdąży odpowiedzieć (state === "disconnected"), Colab ASR i TTS są już optymistycznie gotowe:
      expect(getColabStatus().state).toBe("disconnected");
      expect(isColabVoiceAsrReady()).toBe(true);
      expect(isColabVoiceTtsReady()).toBe(true);

      // freeMode: true NIE wycina darmowego tunelu Colab (.trycloudflare.com)!
      const resolved = resolveProvider();
      expect(resolved?.provider).toBe("modal");
      expect(resolved?.model).toBe("Qwen/Qwen3-14B-abliterated");

      // Gdy Colab Whisper chwilowo zwróci 502, a użytkownik nie ma klucza Groq, transcribeAudio automatycznie używa Gemini Audio STT!
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/v1/audio/transcriptions")) {
          return new Response("502 Bad Gateway", { status: 502 });
        }
        if (url.includes("generativelanguage.googleapis.com") && url.includes(":generateContent")) {
          return new Response(
            JSON.stringify({
              candidates: [{ content: { parts: [{ text: "Słyszę cię głośno i wyraźnie z Colaba" }] } }],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response("not found", { status: 404 });
      }) as unknown as typeof fetch;

      const audioBlob = new Blob([new Uint8Array(1024).fill(7)], { type: "audio/mp4" });
      const stt = await transcribeAudio(audioBlob, "pl");
      expect(stt.text).toBe("Słyszę cię głośno i wyraźnie z Colaba");
    });
  });

  describe("3. Parowanie 1 skanem QR Ubuntu ↔ Android (jarvis-ubuntu://)", () => {
    it("poprawnie buduje, parsuje i waliduje linki jarvis-ubuntu://pair", () => {
      expect(isValidPairHost("192.168.1.42")).toBe(true);
      expect(isValidPairHost("100.64.12.5")).toBe(true);
      expect(isValidPairHost("ubuntu-workstation.local")).toBe(true);
      expect(isValidPairHost("javascript:alert(1)")).toBe(false);
      expect(isValidPairHost("bad host")).toBe(false);
      expect(isValidPairHost("192..168.1.1")).toBe(false);

      const uri = buildUbuntuPairUri({
        host: "192.168.1.77",
        livePort: 3230,
        liveToken: "tok_ubuntu_999",
        ollamaPort: 11434,
        forgePort: 3220,
        colabPairing: "jarvis-colab://gpu.trycloudflare.com?token=abc&model=dolphin-mistral-24b",
        label: "Ubuntu Biuro",
      });
      expect(uri.startsWith("jarvis-ubuntu://pair?")).toBe(true);
      expect(extractUbuntuPairUri(`Zeskanuj: ${uri} koniec`)).toBe(uri);

      const parsed = parseUbuntuPairUri(uri);
      expect(parsed.ok).toBe(true);
      expect(parsed.payload).toEqual({
        host: "192.168.1.77",
        livePort: 3230,
        liveToken: "tok_ubuntu_999",
        ollamaPort: 11434,
        forgePort: 3220,
        colabPairing: "jarvis-colab://gpu.trycloudflare.com?token=abc&model=dolphin-mistral-24b",
        label: "Ubuntu Biuro",
      });

      expect(parseUbuntuPairUri("jarvis-ubuntu://pair?host=bad..host&lp=3230").ok).toBe(false);
      expect(parseUbuntuPairUri("jarvis-ubuntu://pair?host=192.168.1.77").ok).toBe(false);
    });

    it("applyUbuntuPairUri oraz connectAnything konfigurują Live Voice, Ollamę i Forge w jednym kroku", async () => {
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes(":3230/api/health")) {
          return new Response(JSON.stringify({ ok: true, mode: "local" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url.includes(":11434/api/tags")) {
          return new Response(JSON.stringify({ models: [{ name: "qwen2.5:14b" }] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ ok: false }), { status: 404 });
      }) as unknown as typeof fetch;

      const uri = buildUbuntuPairUri({
        host: "192.168.1.55",
        livePort: 3230,
        liveToken: "live_secret_55",
        ollamaPort: 11434,
        forgePort: 3220,
        label: "Domowe Ubuntu",
      });

      const res = await applyUbuntuPairUri(uri);
      expect(res.ok).toBe(true);
      expect(store.settings.liveVoiceUrl).toBe("http://192.168.1.55:3230");
      expect(store.settings.liveVoiceToken).toBe("live_secret_55");
      expect(store.settings.ollamaUrl).toBe("http://192.168.1.55:11434");
      expect(store.settings.forgeUrl).toBe("http://192.168.1.55:3220");

      // connectAnything również rozpoznaje jarvis-ubuntu://
      resetStoreForTest();
      const auto = await connectAnything(uri);
      expect(auto.ok).toBe(true);
      expect(auto.kind).toBe("ubuntu");
      expect(store.settings.liveVoiceUrl).toBe("http://192.168.1.55:3230");
    });

    it("rejestruje schemat jarvis-ubuntu w AndroidManifest, electron-builder i electron/main.cjs", () => {
      const manifest = fs.readFileSync(path.join(REPO_ROOT, "android/app/src/main/AndroidManifest.xml"), "utf8");
      const builder = fs.readFileSync(path.join(REPO_ROOT, "electron-builder.json"), "utf8");
      const mainCjs = fs.readFileSync(path.join(REPO_ROOT, "electron/main.cjs"), "utf8");

      expect(manifest).toContain('android:scheme="jarvis-ubuntu"');
      expect(builder).toContain('"jarvis-ubuntu"');
      expect(builder).toContain("x-scheme-handler/jarvis-ubuntu");
      expect(mainCjs).toContain("jarvis-ubuntu");
    });

    it("serwer live-voice GET /api/lan-pair zwraca ofertę tylko z nagłówkiem X-Live-Client na loopback", async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-lan-pair-"));
      const srv = createLiveVoiceServer({
        port: 0,
        host: "127.0.0.1",
        token: "test_lan_pair_token_xyz",
        runtimeDir: path.join(tmpDir, "runtime"),
        dbPath: path.join(tmpDir, "memory.sqlite"),
      });

      await srv.start();
      try {
        const addr = srv.server.address();
        const port = typeof addr === "object" && addr ? addr.port : 0;
        expect(port).toBeGreaterThan(0);

        // Bez zaufanego nagłówka → 403
        const denied = await originalFetch(`http://127.0.0.1:${port}/api/lan-pair`);
        expect(denied.status).toBe(403);

        // Z nagłówkiem X-Live-Client: jarvis-ui na loopback → 200 z pełną ofertą QR
        const allowed = await originalFetch(`http://127.0.0.1:${port}/api/lan-pair`, {
          headers: { "X-Live-Client": "jarvis-ui" },
        });
        expect(allowed.status).toBe(200);
        const body = (await allowed.json()) as {
          ok: boolean;
          port: number;
          token: string;
          lanIps: string[];
          services: { livePort: number; ollamaPort: number; forgePort: number };
        };
        expect(body.ok).toBe(true);
        expect(body.port).toBe(port);
        expect(body.token).toBe("test_lan_pair_token_xyz");
        expect(Array.isArray(body.lanIps)).toBe(true);
        expect(body.services.livePort).toBe(port);
        expect(body.services.ollamaPort).toBe(11434);
        expect(body.services.forgePort).toBe(3220);
      } finally {
        await srv.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });
});
