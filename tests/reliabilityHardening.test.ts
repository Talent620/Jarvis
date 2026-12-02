// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { askGemini } from "../src/lib/providers/gemini";
import { askAnthropic } from "../src/lib/providers/anthropic";
import { askOllamaNative } from "../src/lib/providers/ollama";
import { askJarvis, makeStallWatchdog } from "../src/lib/brain";
import { PROVIDERS } from "../src/lib/providers/registry";
import { store } from "../src/lib/store";
import {
  isEmptyModelText,
  isStallOrTimeoutError,
  shouldFallback,
  classifyFailoverReason,
  humanize,
} from "../src/lib/aiHelpers";
import { playAudioBlobWithMeter } from "../src/lib/liveVoicePro";

const noKeys = {
  anthropic: "",
  gemini: "",
  groq: "",
  cerebras: "",
  mistral: "",
  openrouter: "",
  nvidia: "",
  github: "",
  modal: "",
};

const origImpls: Record<string, any> = {};

beforeEach(() => {
  for (const id of Object.keys(PROVIDERS)) origImpls[id] = (PROVIDERS as any)[id].impl;
});

afterEach(() => {
  for (const id of Object.keys(PROVIDERS)) (PROVIDERS as any)[id].impl = origImpls[id];
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("reliabilityHardening — Gemini 400 collision & transient self-heal", () => {
  it("nie łączy googleSearch z functionDeclarations (chroni przed HTTP 400 z Gemini API)", async () => {
    const bodies: any[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)));
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: "Gotowe bez błędu 400." }] }, finishReason: "STOP" }],
          }),
          { status: 200 },
        );
      }),
    );

    const res = await askGemini({
      system: "Jesteś JARVIS.",
      webSearch: true,
      tools: [
        {
          name: "web_research",
          description: "Szukaj w sieci",
          input_schema: { type: "object", properties: { q: { type: "string" } }, required: ["q"] },
        },
      ],
      history: [{ role: "user", content: "Sprawdź pogodę" }],
      apiKey: "demo-gemini-key",
      model: "gemini-2.5-flash",
    });

    expect(res.text).toBe("Gotowe bez błędu 400.");
    expect(bodies).toHaveLength(1);
    expect(bodies[0].tools).toHaveLength(1);
    expect(bodies[0].tools[0].functionDeclarations).toBeDefined();
    expect(bodies[0].tools.some((t: any) => t.googleSearch)).toBe(false);
  });

  it("bez narzędzi funkcyjnych włącza googleSearch, a przy HTTP 400 o grounding/thinking samonaprawia się automatycznie", async () => {
    const bodies: any[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)));
        if (bodies.length === 1) {
          return new Response(
            JSON.stringify({ error: { message: "googleSearch grounding tool is not supported on this tier" } }),
            { status: 400 },
          );
        }
        if (bodies.length === 2) {
          return new Response(
            JSON.stringify({ error: { message: "thinkingConfig thinkingBudget is unsupported" } }),
            { status: 400 },
          );
        }
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: "Odzyskano po 400!" }] }, finishReason: "STOP" }],
          }),
          { status: 200 },
        );
      }),
    );

    const res = await askGemini({
      system: "Jesteś JARVIS.",
      webSearch: true,
      reasoningProfile: "high",
      tools: [],
      history: [{ role: "user", content: "Hej" }],
      apiKey: "demo-gemini-key",
      model: "gemini-2.5-flash",
    });

    expect(res.text).toBe("Odzyskano po 400!");
    expect(bodies).toHaveLength(3);
    expect(bodies[0].tools?.[0]?.googleSearch).toBeDefined();
    expect(bodies[1].tools).toBeUndefined();
    expect(bodies[1].generationConfig?.thinkingConfig).toBeDefined();
    expect(bodies[2].generationConfig?.thinkingConfig).toBeUndefined();
  });

  it("chwilowy HTTP 503 z Gemini → 1 automatyczna ponowna próba i sukces", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls += 1;
        if (calls === 1) {
          return new Response(JSON.stringify({ error: { message: "Service unavailable" } }), { status: 503 });
        }
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: "Powiodło się po 503." }] }, finishReason: "STOP" }],
          }),
          { status: 200 },
        );
      }),
    );

    const res = await askGemini({
      system: "Jesteś JARVIS.",
      webSearch: false,
      tools: [],
      history: [{ role: "user", content: "Test 503" }],
      apiKey: "demo-gemini-key",
      model: "gemini-2.5-flash",
    });

    expect(calls).toBe(2);
    expect(res.text).toBe("Powiodło się po 503.");
  });
});

describe("reliabilityHardening — Anthropic 529/web_search & Ollama 503 self-heal", () => {
  it("Anthropic HTTP 529 overloaded → 1 automatyczny retry zwraca odpowiedź", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls += 1;
        if (calls === 1) {
          return new Response(JSON.stringify({ error: { message: "Overloaded" } }), { status: 529 });
        }
        return new Response(
          JSON.stringify({ content: [{ type: "text", text: "Claude odpowiedział po 529." }], stop_reason: "end_turn" }),
          { status: 200 },
        );
      }),
    );

    const res = await askAnthropic({
      system: "Jesteś JARVIS.",
      webSearch: false,
      tools: [],
      fast: true,
      history: [{ role: "user", content: "Hej" }],
      apiKey: "demo-anth-key",
      model: "claude-sonnet-4-6",
    });

    expect(calls).toBe(2);
    expect(res.text).toBe("Claude odpowiedział po 529.");
  });

  it("Anthropic HTTP 400 o nieobsługiwanym web_search → ponawia bez web_search", async () => {
    const bodies: any[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)));
        if (bodies.length === 1) {
          return new Response(
            JSON.stringify({ error: { message: "web_search server_tool is unsupported on this gateway" } }),
            { status: 400 },
          );
        }
        return new Response(
          JSON.stringify({ content: [{ type: "text", text: "OK bez web_search." }], stop_reason: "end_turn" }),
          { status: 200 },
        );
      }),
    );

    const res = await askAnthropic({
      system: "Jesteś JARVIS.",
      webSearch: true,
      tools: [],
      fast: true,
      history: [{ role: "user", content: "Hej" }],
      apiKey: "demo-anth-key",
      model: "claude-sonnet-4-6",
    });

    expect(res.text).toBe("OK bez web_search.");
    expect(bodies).toHaveLength(2);
    expect(bodies[0].tools.some((t: any) => t.name === "web_search")).toBe(true);
    expect(bodies[1].tools.some((t: any) => t.name === "web_search")).toBe(false);
  });

  it("Ollama chwilowy HTTP 503 podczas wybudzania modelu → 1 automatyczny retry zwraca odpowiedź", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls += 1;
        if (calls === 1) {
          return new Response(JSON.stringify({ error: "model loading" }), { status: 503 });
        }
        return new Response(
          JSON.stringify({ message: { role: "assistant", content: "Ollama gotowa!" }, prompt_eval_count: 5, eval_count: 3 }),
          { status: 200 },
        );
      }),
    );

    const res = await askOllamaNative(
      {
        system: "Jesteś JARVIS.",
        webSearch: false,
        tools: [],
        history: [{ role: "user", content: "Hej" }],
        apiKey: "local",
        model: "qwen3:4b",
      },
      { base: "http://127.0.0.1:11434", think: false, options: { num_ctx: 4096 } },
    );

    expect(calls).toBe(2);
    expect(res.text).toBe("Ollama gotowa!");
  });
});

describe("reliabilityHardening — '…' empty-reply failover & mid-stream freeze watchdog", () => {
  it("isEmptyModelText wykrywa pustą odpowiedź oraz zastępczy wielokropek '…' / '...'", () => {
    expect(isEmptyModelText("")).toBe(true);
    expect(isEmptyModelText("   ")).toBe(true);
    expect(isEmptyModelText("…")).toBe(true);
    expect(isEmptyModelText("...")).toBe(true);
    expect(isEmptyModelText("Konkretna odpowiedź.")).toBe(false);
  });

  it("gdy główny mózg zwróci sam wielokropek '…' (np. blokada SAFETY / pusty choice) → askJarvis przełącza na zapasowy mózg", async () => {
    store.setSettings({
      provider: "auto",
      model: "auto",
      keys: { ...noKeys, gemini: "demo-g", groq: "demo-gr" },
      deepThink: false,
      interpreterMode: false,
      expertKnowledge: false,
      webSearch: false,
      councilMode: false,
      ollamaUrl: "",
      unfilteredLocal: false,
    });

    (PROVIDERS as any).gemini.impl = async () => ({ text: "…", tools: [], finishReason: "SAFETY" });
    (PROVIDERS as any).groq.impl = async () => ({ text: "Odpowiedź z zapasowego mózgu Groq.", tools: [] });

    const reply = await askJarvis([{ role: "user", content: "Odpowiedz konkretnie." }]);
    expect(reply.text).toBe("Odpowiedź z zapasowego mózgu Groq.");
    expect(reply.via).toBe("groq");
    expect(reply.fellBack).toBe(true);
  });

  it("makeStallWatchdog wykrywa zamrożony strumień w połowie odpowiedzi (mid-stream gap) i nie przerywa aktywnego strumienia", async () => {
    vi.useFakeTimers();
    let lastAt = Date.now();
    const wd = makeStallWatchdog(
      () => false,
      () => true,
      true,
      5_000,
      60_000,
      400,
      () => lastAt,
    );

    let rejectedErr: Error | null = null;
    wd.promise.catch((e) => {
      rejectedErr = e;
    });

    // Aktywne tokeny co 200 ms → brak odrzucenia
    await vi.advanceTimersByTimeAsync(200);
    lastAt = Date.now();
    await vi.advanceTimersByTimeAsync(200);
    lastAt = Date.now();
    await vi.advanceTimersByTimeAsync(200);
    expect(rejectedErr).toBeNull();

    // Teraz strumień zamarza (brak nowych tokenów przez > 400 ms) → watchdog przerywa!
    await vi.advanceTimersByTimeAsync(550);
    expect(rejectedErr).not.toBeNull();
    const msg = (rejectedErr as unknown as Error).message;
    expect(isStallOrTimeoutError(msg)).toBe(true);
    expect(shouldFallback(msg)).toBe(true);
    expect(classifyFailoverReason(msg)).toBe("timeout");
    expect(humanize(msg)).toMatch(/urwa[łl]o si[eę] w po[łl]owie/i);
  });
});

describe("reliabilityHardening — TTS audio playback never hangs forever", () => {
  it("playAudioBlobWithMeter kończy bezpiecznie po timeoutcie, jeśli <audio> nigdy nie wyemituje onended ani onerror", async () => {
    vi.useFakeTimers();
    const origUrl = globalThis.URL;
    const createObjectURL = vi.fn(() => "blob:mock-hung-audio");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...origUrl, createObjectURL, revokeObjectURL });
    vi.stubGlobal(
      "Audio",
      class FakeHungAudio {
        playbackRate = 1;
        duration = Number.NaN;
        onended: (() => void) | null = null;
        onerror: (() => void) | null = null;
        onloadedmetadata: (() => void) | null = null;
        pause = vi.fn();
        play = vi.fn(() => Promise.resolve());
      },
    );

    const ctrl = new AbortController();
    const p = playAudioBlobWithMeter(new Blob(["fake"]), ctrl.signal, 1.0, 250);
    await vi.advanceTimersByTimeAsync(300);
    const ok = await p;

    expect(ok).toBe(false);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-hung-audio");
  });
});
