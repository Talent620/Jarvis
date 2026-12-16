import { describe, expect, it } from "vitest";
import { rankRealtimeVoiceCandidates } from "../src/lib/modelHub";

describe("JARVIS 7.0 — Routing REALTIME_VOICE i polityka budzenia GPU", () => {
  it("1. w trybie manual NIE uwzględnia uśpionego Colab ani uśpionego Modal", () => {
    const ranked = rankRealtimeVoiceCandidates({
      geminiKey: true,
      geminiLiveAccess: "confirmed",
      groqKey: true,
      cerebrasKey: true,
      ollamaReady: true,
      modalOnline: false,
      colabOnline: false,
      gpuPolicy: "manual",
    });

    const providers = ranked.map((r) => r.provider);
    expect(providers).not.toContain("colab");
    expect(providers).not.toContain("modal");
    expect(providers).toContain("gemini");
    expect(providers).toContain("groq");
  });

  it("2. w trybie heavy_only również NIE wybudza uśpionego Colab ani Modal do rozmowy Live", () => {
    const ranked = rankRealtimeVoiceCandidates({
      geminiKey: true,
      geminiLiveAccess: "confirmed",
      groqKey: false,
      cerebrasKey: false,
      ollamaReady: true,
      modalOnline: false,
      colabOnline: false,
      gpuPolicy: "heavy_only",
    });

    const providers = ranked.map((r) => r.provider);
    expect(providers).not.toContain("colab");
    expect(providers).not.toContain("modal");
    expect(providers).toEqual(["gemini", "gemini", "ollama"]);
  });

  it("3. jeśli Colab lub Modal są już ONLINE, włącza je do rankingu nawet przy manual", () => {
    const ranked = rankRealtimeVoiceCandidates({
      geminiKey: false,
      groqKey: false,
      cerebrasKey: false,
      ollamaReady: true,
      modalOnline: true,
      colabOnline: true,
      gpuPolicy: "manual",
    });

    expect(ranked.map((r) => r.provider)).toEqual(["colab", "modal", "ollama"]);
    expect(ranked[0].reason).toContain("już uruchomiony");
    expect(ranked[1].reason).toContain("już wybudzony");
  });

  it("4. w trybie auto dopuszcza także uśpione Colab i Modal GPU", () => {
    const ranked = rankRealtimeVoiceCandidates({
      geminiKey: false,
      groqKey: false,
      cerebrasKey: false,
      ollamaReady: false,
      modalOnline: false,
      colabOnline: false,
      gpuPolicy: "auto",
    });

    expect(ranked.map((r) => r.provider)).toEqual(["colab", "modal"]);
    expect(ranked[0].reason).toContain("Auto");
    expect(ranked[1].reason).toContain("Auto");
  });

  it("5. preferuje natywnego Gemini Live przed pętlą Groq -> Cerebras -> Gemini Loop -> Ollama", () => {
    const ranked = rankRealtimeVoiceCandidates({
      geminiKey: true,
      geminiLiveAccess: "confirmed",
      groqKey: true,
      cerebrasKey: true,
      ollamaReady: true,
      modalOnline: false,
      colabOnline: false,
      gpuPolicy: "manual",
    });

    expect(ranked[0]).toMatchObject({ engine: "gemini", provider: "gemini" });
    expect(ranked[1]).toMatchObject({ engine: "loop", provider: "groq" });
    expect(ranked[2]).toMatchObject({ engine: "loop", provider: "cerebras" });
    expect(ranked[3]).toMatchObject({ engine: "loop", provider: "gemini" });
    expect(ranked[4]).toMatchObject({ engine: "loop", provider: "ollama" });
  });

  it("6. gdy geminiLiveAccess='none', pomija natywne Live, ale zachowuje Gemini w pętli", () => {
    const ranked = rankRealtimeVoiceCandidates({
      geminiKey: true,
      geminiLiveAccess: "none",
      groqKey: false,
      cerebrasKey: false,
      ollamaReady: false,
      modalOnline: false,
      colabOnline: false,
      gpuPolicy: "manual",
    });

    expect(ranked).toHaveLength(1);
    expect(ranked[0]).toMatchObject({ engine: "loop", provider: "gemini" });
  });

  it("7. przy braku kluczy, braku Ollamy i polityce manual zwraca pustą listę", () => {
    const ranked = rankRealtimeVoiceCandidates({
      geminiKey: false,
      groqKey: false,
      cerebrasKey: false,
      ollamaReady: false,
      modalOnline: false,
      colabOnline: false,
      gpuPolicy: "manual",
    });

    expect(ranked).toEqual([]);
  });
});
