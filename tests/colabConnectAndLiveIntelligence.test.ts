import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extractColabPairingUrl } from "../src/lib/intents";
import { parseColabPairingInput } from "../src/lib/jarvisLiveClient";
import {
  checkActiveColabHealth,
  connectColabFromInput,
  describeActiveBrain,
  disconnectColab,
  getColabStatus,
  shortGpuLabel,
  shortModelLabel,
  subscribeColabStatus,
} from "../src/lib/colabConnect";
import {
  buildLiveConversationPrompt,
  LIVE_CONVERSATION_SPARKS,
  LIVE_PERSONA_LIST,
  LiveSentenceStreamChunker,
} from "../src/lib/liveConversationIntelligence";
import { store } from "../src/lib/store";
import { VOICE_PERSONA_PROMPTS, getVoicePersonaSystemPrompt } from "../live-voice/llm.mjs";

const REPO_ROOT = path.resolve(process.cwd());

describe("1-klik Google Colab GPU: deep-link, parowanie, status mózgu i odłączanie", () => {
  const originalSettings = { ...store.settings, keys: { ...store.settings.keys } };

  beforeEach(() => {
    vi.restoreAllMocks();
    store.setSettings({
      provider: "auto",
      model: "auto",
      modalUrl: "",
      keys: { ...originalSettings.keys, modal: "", groq: "" },
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await disconnectColab();
    store.setSettings({
      ...originalSettings,
      keys: { ...originalSettings.keys },
    });
  });

  it("extractColabPairingUrl wyłuskuje jarvis-colab://, jarvis://colab oraz kod w udostępnionym tekście", () => {
    expect(
      extractColabPairingUrl("jarvis-colab://demo-gpu.trycloudflare.com?token=abc123&model=dphn%2FDolphin-Mistral-24B-Venice-Edition"),
    ).toBe("jarvis-colab://demo-gpu.trycloudflare.com?token=abc123&model=dphn%2FDolphin-Mistral-24B-Venice-Edition");

    expect(
      extractColabPairingUrl("Oto mój kod z Colab: jarvis-colab://fast-l4.trycloudflare.com?token=tok999 gotowe!"),
    ).toBe("jarvis-colab://fast-l4.trycloudflare.com?token=tok999");

    expect(
      extractColabPairingUrl("jarvis://colab?url=https%3A%2F%2Fl4.trycloudflare.com&token=xyz789"),
    ).toBe("jarvis://colab?url=https%3A%2F%2Fl4.trycloudflare.com&token=xyz789");

    expect(extractColabPairingUrl("jarvis://run?text=hello")).toBeNull();
    expect(extractColabPairingUrl("https://example.com")).toBeNull();
  });

  it("parseColabPairingInput obsługuje jarvis-colab://, jarvis://colab?url=... i tekst z otoczką", () => {
    const p1 = parseColabPairingInput('  "jarvis-colab://xyz.trycloudflare.com?token=tok1&model=mlabonne%2FQwen3-14B-abliterated"  ');
    expect(p1.ok).toBe(true);
    expect(p1.url).toBe("https://xyz.trycloudflare.com");
    expect(p1.token).toBe("tok1");
    expect(p1.model).toBe("mlabonne/Qwen3-14B-abliterated");

    const p2 = parseColabPairingInput("jarvis://colab?url=https%3A%2F%2Fa100.trycloudflare.com&token=tok2&model=Bielik-11B");
    expect(p2.ok).toBe(true);
    expect(p2.url).toBe("https://a100.trycloudflare.com");
    expect(p2.token).toBe("tok2");
    expect(p2.model).toBe("Bielik-11B");
  });

  it("connectColabFromInput łączy w 1 kliku, ponawia cold Cloudflare /health, aktualizuje status i czyści przy disconnectColab", async () => {
    let healthCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/health")) {
        healthCalls += 1;
        if (healthCalls === 1) {
          throw new Error("DNS propagating");
        }
        return new Response(
          JSON.stringify({
            ok: true,
            gpu: "NVIDIA L4",
            vram_gb: 22.5,
            model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
            cu_spent: 1.4,
            cu_limit: 120,
            expires_in_min: 84,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("{}", { status: 503 });
    });

    const observedStates: string[] = [];
    const unsub = subscribeColabStatus((st) => observedStates.push(st.state));

    const res = await connectColabFromInput("jarvis-colab://l4-live.trycloudflare.com?token=secret_session_tok");
    unsub();

    expect(res.ok).toBe(true);
    expect(healthCalls).toBe(2);
    expect(store.settings.provider).toBe("modal");
    expect(store.settings.modalUrl).toBe("https://l4-live.trycloudflare.com/v1");
    expect(store.settings.keys.modal).toBe("secret_session_tok");
    expect(store.settings.model).toBe("dphn/Dolphin-Mistral-24B-Venice-Edition");
    expect(observedStates).toContain("checking");
    expect(observedStates[observedStates.length - 1]).toBe("online");

    const summary = describeActiveBrain(true, getColabStatus(), store.settings);
    expect(summary.isColab).toBe(true);
    expect(summary.dot).toBe("ok");
    expect(summary.shortText).toBe("Colab L4 · Dolphin-24B");
    expect(summary.modelFull).toBe("dphn/Dolphin-Mistral-24B-Venice-Edition");

    // Symuluj rozłączenie tunelu Colab → czytelny czerwony status
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Tunnel closed"));
    const dead = await checkActiveColabHealth(200);
    expect(dead.state).toBe("offline");
    const deadSummary = describeActiveBrain(true, dead, store.settings);
    expect(deadSummary.dot).toBe("off");
    expect(deadSummary.shortText).toContain("Colab rozłączony");

    // Odłączenie sprząta URL i wraca na auto
    await disconnectColab();
    expect(store.settings.provider).toBe("auto");
    expect(store.settings.modalUrl).toBe("");
    expect(store.settings.keys.modal).toBe("");
    expect(getColabStatus().state).toBe("disconnected");
  });

  it("shortModelLabel i shortGpuLabel skracają nazwy modeli i kart GPU czytelnie na telefon", () => {
    expect(shortModelLabel("dphn/Dolphin-Mistral-24B-Venice-Edition")).toBe("Dolphin-24B");
    expect(shortModelLabel("mlabonne/Qwen3-14B-abliterated")).toBe("Qwen3-14B");
    expect(shortModelLabel("speakleash/Bielik-11B-v2.6-Instruct")).toBe("Bielik-11B");
    expect(shortGpuLabel("NVIDIA A100-SXM4-40GB")).toBe("A100");
    expect(shortGpuLabel("NVIDIA L4")).toBe("L4");
    expect(shortGpuLabel("Tesla T4")).toBe("T4");
  });

  it("AndroidManifest.xml rejestruje schematy jarvis-colab:// i jarvis-colab-http://, a oba notebooki mają przycisk 1-KLIK", () => {
    const manifest = fs.readFileSync(
      path.join(REPO_ROOT, "android", "app", "src", "main", "AndroidManifest.xml"),
      "utf8",
    );
    expect(manifest).toContain('android:scheme="jarvis-colab"');
    expect(manifest).toContain('android:scheme="jarvis-colab-http"');

    for (const nbFile of ["JARVIS_COLAB_LIVE_PHONE.ipynb", "JARVIS_LIVE_COLAB.ipynb"]) {
      const raw = fs.readFileSync(path.join(REPO_ROOT, nbFile), "utf8");
      expect(raw).toContain("🚀 POŁĄCZ W JARVIS APK (1 KLIK!)");
      expect(raw).toContain('target=\\"_top\\"');
      expect(raw).toContain("📋 KOPIUJ KOD PAROWANIA DO JARVIS APK");
    }
  });
});

describe("JARVIS Live Conversation Intelligence — wiedza, persony i strumieniowy chunker TTS", () => {
  it("udostępnia 4 bogate persony (w tym Polimata) zarówno w UI/loop, jak i w live-voice/llm.mjs", () => {
    expect(LIVE_PERSONA_LIST.map((p) => p.id)).toEqual(["natural", "polymath", "mentor", "engineer"]);
    for (const p of LIVE_PERSONA_LIST) {
      const prompt = buildLiveConversationPrompt({ persona: p.id, mode: "smart", compact: true });
      expect(prompt).toContain("ZERO markdownu");
      expect(prompt).toContain("ZERO korpo-cenzury i pustych wstępów");
      expect(prompt).toContain("ZERO moralizowania");
      expect(prompt.length).toBeLessThan(1900);
      expect(LIVE_CONVERSATION_SPARKS[p.id].length).toBeGreaterThanOrEqual(3);
      expect(VOICE_PERSONA_PROMPTS[p.id]).toBeTruthy();
      expect(getVoicePersonaSystemPrompt(p.id)).toBe(VOICE_PERSONA_PROMPTS[p.id]);
    }
    const polyPrompt = buildLiveConversationPrompt({ persona: "polymath", mode: "deep" });
    expect(polyPrompt).toMatch(/first principles|pierwsze zasady/i);
    expect(polyPrompt).toMatch(/efekty drugiego rzędu/i);
  });

  it("LiveSentenceStreamChunker dzieli strumień na zdania bez cięcia skrótów (np., m.in.) ani liczb 3.3 V", () => {
    const chunker = new LiveSentenceStreamChunker({ firstChunkMaxChars: 95, maxChunkChars: 220 });
    const out1 = chunker.push("Sprawdź napięcie np. 3.3 V na pinie STM32. ");
    expect(out1).toEqual(["Sprawdź napięcie np. 3.3 V na pinie STM32."]);

    const out2 = chunker.push("Potem sprawdź m.in. rezystory pull-up 2.2 kΩ! A co z zegarem?");
    expect(out2.length).toBeGreaterThanOrEqual(1);
    expect(out2[0]).toContain("m.in. rezystory pull-up 2.2 kΩ!");

    const tail = chunker.flush();
    expect([...out2, ...tail].join(" ")).toContain("A co z zegarem?");
  });
});
