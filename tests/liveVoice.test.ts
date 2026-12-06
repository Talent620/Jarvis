import { describe, it, expect, vi, afterEach } from "vitest";
import { closeReason, liveToolDeclarations, LIVE_MODEL_NATIVE, LIVE_MODEL_STABLE, LiveSession } from "../src/lib/liveVoice";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("liveToolDeclarations (bezpieczny podzbiór narzędzi w głosie)", () => {
  const defs = [
    { name: "list_tasks", description: "Lista zadań", input_schema: { type: "object", properties: {} } },
    { name: "add_task", description: "Dodaj zadanie", input_schema: { type: "object", properties: { text: {} } } },
    { name: "gmail_send", description: "Wyślij maila", input_schema: { type: "object", properties: {} } },
    { name: "mcp_gcal_addevent", description: "MCP dodaj event", input_schema: { type: "object", properties: {} } },
  ];
  const risk = (n: string): "read" | "write" | "outbound" =>
    n === "list_tasks" ? "read" : n === "add_task" ? "write" : n === "gmail_send" ? "outbound" : "write";

  it("wystawia read + write i mapuje input_schema → parameters", () => {
    const out = liveToolDeclarations(defs, risk);
    const names = out.map((d) => d.name);
    expect(names).toContain("list_tasks");
    expect(names).toContain("add_task");
    expect(out.find((d) => d.name === "add_task")?.parameters).toEqual({ type: "object", properties: { text: {} } });
  });

  it("POMIJA outbound (np. gmail_send) — brak bramki zgody w trybie live", () => {
    expect(liveToolDeclarations(defs, risk).map((d) => d.name)).not.toContain("gmail_send");
  });

  it("przepuszcza narzędzia MCP nawet bez znanego ryzyka", () => {
    expect(liveToolDeclarations(defs, risk).map((d) => d.name)).toContain("mcp_gcal_addevent");
  });

  it("allowOutbound=true wystawia także outbound (pełny dostęp + potwierdzenie głosem)", () => {
    const names = liveToolDeclarations(defs, risk, true).map((d) => d.name);
    expect(names).toContain("gmail_send");
    expect(names).toContain("list_tasks");
    expect(names).toContain("add_task");
  });
});

describe("closeReason (diagnostyka rozmowy na żywo)", () => {
  it("rozpoznaje przekroczony limit", () => {
    expect(closeReason(1011, "Resource has been exhausted")).toMatch(/limit/i);
    expect(closeReason(1008, "quota exceeded")).toMatch(/limit/i);
  });
  it("rozpoznaje problem z kluczem", () => {
    expect(closeReason(1008, "API key invalid")).toMatch(/klucz/i);
    expect(closeReason(1008, "permission denied")).toMatch(/klucz/i);
  });
  it("rozpoznaje błąd serwera (kod 1011)", () => {
    expect(closeReason(1011, "")).toMatch(/serwer/i);
  });
  it("rozpoznaje zerwanie sieci (kod 1006)", () => {
    expect(closeReason(1006, "")).toMatch(/sieć|internet/i);
  });
  it("zwraca surową treść, gdy nic nie pasuje", () => {
    expect(closeReason(1000, "do widzenia")).toBe("do widzenia");
  });
  it("zwraca undefined przy braku treści i normalnym kodzie", () => {
    expect(closeReason(1000, "")).toBeUndefined();
  });
});

describe("LiveSession v1beta setup i zweryfikowane modele Native Audio", () => {
  it("używa zweryfikowanych identyfikatorów Gemini 2.5 Native Audio i pomija niepoprawne pola v1beta", async () => {
    expect(LIVE_MODEL_NATIVE).toBe("models/gemini-2.5-flash-native-audio-latest");
    expect(LIVE_MODEL_STABLE).toBe("models/gemini-2.5-flash-native-audio-preview-12-2025");

    const sent: string[] = [];
    class MockWs {
      static OPEN = 1;
      readyState = 1;
      onopen: (() => void) | null = null;
      onmessage: ((ev: MessageEvent) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: ((ev: CloseEvent) => void) | null = null;
      constructor(public url: string) {
        setTimeout(() => this.onopen?.(), 0);
      }
      send(data: string) {
        sent.push(data);
      }
      close() {}
    }
    vi.stubGlobal("WebSocket", MockWs as unknown as typeof WebSocket);

    const session = new LiveSession("AIzaTestFakeKey123", "Test system prompt", () => {}, undefined, [], undefined, "Charon", LIVE_MODEL_NATIVE, true);
    await session.start();
    await new Promise((r) => setTimeout(r, 15));

    expect(sent.length).toBeGreaterThanOrEqual(1);
    const payload = JSON.parse(sent[0]);
    expect(payload.setup.model).toBe(LIVE_MODEL_NATIVE);
    expect(payload.setup.enableAffectiveDialog).toBeUndefined();
    expect(payload.setup.proactivity).toBeUndefined();
    expect(payload.setup.generationConfig?.speechConfig?.languageCode).toBeUndefined();
    expect(payload.setup.generationConfig?.speechConfig?.voiceConfig?.prebuiltVoiceConfig?.voiceName).toBe("Charon");
  });
});
