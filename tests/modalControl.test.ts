// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  MODAL_BRAIN_PRESET_CATALOG,
  connectModalFromInput,
  dispatchModalDeployFromApp,
  isModalServerlessUrl,
  parseModalPairingInput,
  pollLatestModalDeployRun,
  wakeModalGpu,
} from "../src/lib/modalControl";
import {
  analyzePolishTurnCompleteness,
  detectUserConversationalVibe,
} from "../src/lib/liveVoicePro";
import { connectAnything, looksLikeConnectInput } from "../src/lib/autoSetup";
import { store } from "../src/lib/store";

const REPO_ROOT = path.resolve(__dirname, "..");

const origSettings = { ...store.settings };

beforeEach(() => {
  store.setSettings({ ...origSettings });
});

afterEach(() => {
  store.setSettings({ ...origSettings });
  vi.unstubAllGlobals();
});

describe("modalControl — uruchamianie, wybudzanie i parowanie Modal Serverless bez wychodzenia z JARVIS-a", () => {
  it("rozpoznaje adresy *.modal.run i odróżnia je od tuneli Colab trycloudflare", () => {
    expect(isModalServerlessUrl("https://demo--jarvis-brain-serve.modal.run/v1")).toBe(true);
    expect(isModalServerlessUrl("https://demo--jarvis-voice-web.modal.run")).toBe(true);
    expect(isModalServerlessUrl("https://abc.trycloudflare.com/v1")).toBe(false);
    expect(isModalServerlessUrl("")).toBe(false);
  });

  it("parseModalPairingInput obsługuje deep-link jarvis-modal://, JSON oraz surowe URL-e Brain + Voice", () => {
    const deep = parseModalPairingInput(
      "jarvis-modal://pair?url=https%3A%2F%2Fdemo--jarvis-brain-serve.modal.run%2Fv1&voice=https%3A%2F%2Fdemo--jarvis-voice-web.modal.run&token=demo_modal_tok_1234&preset=dolphin-24b-uncensored",
    );
    expect(deep).toMatchObject({
      brainUrl: "https://demo--jarvis-brain-serve.modal.run/v1",
      voiceUrl: "https://demo--jarvis-voice-web.modal.run",
      token: "demo_modal_tok_1234",
      model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
      preset: "dolphin-24b-uncensored",
    });

    const raw = parseModalPairingInput(
      "Brain: https://demo--jarvis-brain-serve.modal.run/v1 Voice: https://demo--jarvis-voice-web.modal.run token=demo_tok_987654",
    );
    expect(raw?.brainUrl).toBe("https://demo--jarvis-brain-serve.modal.run/v1");
    expect(raw?.voiceUrl).toBe("https://demo--jarvis-voice-web.modal.run");
    expect(raw?.token).toBe("demo_tok_987654");
  });

  it("connectModalFromInput + wakeModalGpu zapisują stały URL, wybudzają Brain+Voice i włączają tryb 18+ dla modeli bez cenzury", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("/v1/models")) {
        return new Response(
          JSON.stringify({ data: [{ id: "dphn/Dolphin-Mistral-24B-Venice-Edition" }] }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    const res = await connectModalFromInput(
      "jarvis-modal://pair?url=https%3A%2F%2Fdemo--jarvis-brain-serve.modal.run&voice=https%3A%2F%2Fdemo--jarvis-voice-web.modal.run&token=demo_tok_123456&preset=dolphin-24b-uncensored",
      { fetchImpl: fetchMock as unknown as typeof fetch, timeoutMs: 2000 },
    );

    expect(res.ok).toBe(true);
    expect(res.status.state).toBe("online");
    expect(res.status.brainOnline).toBe(true);
    expect(res.status.voiceOnline).toBe(true);
    expect(store.settings.provider).toBe("modal");
    expect(store.settings.modalUrl).toBe("https://demo--jarvis-brain-serve.modal.run/v1");
    expect(store.settings.modalVoiceUrl).toBe("https://demo--jarvis-voice-web.modal.run");
    expect(store.settings.unfilteredLocal).toBe(true);

    const woken = await wakeModalGpu({ fetchImpl: fetchMock as unknown as typeof fetch, timeoutMs: 2000 });
    expect(woken.state).toBe("online");
    expect(woken.activeModel).toBe("dphn/Dolphin-Mistral-24B-Venice-Edition");
  });

  it("dispatchModalDeployFromApp i pollLatestModalDeployRun pozwalają odpalić/zmienić Modal prosto z wnętrza JARVIS-a", async () => {
    let dispatchedBody: any = null;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/dispatches")) {
        dispatchedBody = JSON.parse(String(init?.body || "{}"));
        return new Response(null, { status: 204 });
      }
      if (String(url).includes("/runs?per_page=1")) {
        return new Response(
          JSON.stringify({
            workflow_runs: [
              {
                id: 999001,
                status: "completed",
                conclusion: "success",
                html_url: "https://github.com/Talent620/Jarvis/actions/runs/999001",
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(null, { status: 404 });
    });

    const dRes = await dispatchModalDeployFromApp({
      preset: "qwen3.6-35b-moe-uncensored",
      gpu: "A100-40GB",
      ttsEngine: "auto",
      githubToken: "demo_gh_pat_value",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(dRes.ok).toBe(true);
    expect(dispatchedBody.inputs.brain_preset).toBe("qwen3.6-35b-moe-uncensored");
    expect(dispatchedBody.inputs.gpu_override).toBe("A100-40GB");
    expect(store.settings.model).toBe("huihui-ai/Huihui-Qwen3.6-35B-A3B-abliterated");
    expect(store.settings.unfilteredLocal).toBe(true);

    const pRes = await pollLatestModalDeployRun({
      githubToken: "demo_gh_pat_value",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(pRes.ok).toBe(true);
    expect(pRes.runId).toBe(999001);
    expect(pRes.message).toMatch(/wdrożony pomyślnie/i);
  });

  it("chat auto-connect (looksLikeConnectInput + connectAnything) obsługuje wklejenie linku Modal bezpośrednio w czacie", async () => {
    expect(looksLikeConnectInput("https://demo--jarvis-brain-serve.modal.run/v1")).toBe(true);
    expect(looksLikeConnectInput("jarvis-modal://pair?url=https://demo--jarvis-brain-serve.modal.run/v1")).toBe(true);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ data: [{ id: "dphn/Dolphin-Mistral-24B-Venice-Edition" }] }), { status: 200 })),
    );

    const out = await connectAnything("https://demo--jarvis-brain-serve.modal.run/v1");
    expect(out.ok).toBe(true);
    expect(out.kind).toBe("modal");
    expect(store.settings.modalUrl).toBe("https://demo--jarvis-brain-serve.modal.run/v1");
  });
});

describe("WOW Voice Intelligence — emocjonalne lustro rozmówcy, semantyczny koniec tury i Colab Named Tunnel", () => {
  it("detectUserConversationalVibe dopasowuje ton i prozodię do stanu rozmówcy", () => {
    const stressed = detectUserConversationalVibe("Jestem dzisiaj strasznie zmęczony i zestresowany tym dniem");
    expect(stressed.vibe).toBe("stressed");
    expect(stressed.rateMult).toBeLessThan(1.0);
    expect(stressed.pitchDelta).toBeLessThan(0);

    const excited = detectUserConversationalVibe("Udało się!! To działa genialnie!");
    expect(excited.vibe).toBe("excited");
    expect(excited.rateMult).toBeGreaterThan(1.0);
    expect(excited.pitchDelta).toBeGreaterThan(0);

    const tech = detectUserConversationalVibe("Mam błąd crash na STM32 z API");
    expect(tech.vibe).toBe("focused_tech");
    expect(tech.promptCue).toMatch(/przyczyny źródłowej/i);
  });

  it("analyzePolishTurnCompleteness nie ucina urwanej polskiej myśli i natychmiast zamyka gotowe pytanie/rozkaz", () => {
    const midThought = analyzePolishTurnCompleteness("No bo wiesz, myślę, że");
    expect(midThought.complete).toBe(false);
    expect(midThought.extraSilenceMs).toBeGreaterThanOrEqual(600);

    const trailingEllipsis = analyzePolishTurnCompleteness("Czekaj chwilkę...");
    expect(trailingEllipsis.complete).toBe(false);

    const doneQuestion = analyzePolishTurnCompleteness("Jak to najlepiej ustawić?");
    expect(doneQuestion.complete).toBe(true);
    expect(doneQuestion.extraSilenceMs).toBe(0);

    const shortCmd = analyzePolishTurnCompleteness("Dawaj");
    expect(shortCmd.complete).toBe(true);
  });

  it("katalog Modal ma 9 zweryfikowanych presetów (w tym Mistral Small 3.2 24B), a Colab wspiera stały Named Tunnel CF_TUNNEL_TOKEN", () => {
    expect(MODAL_BRAIN_PRESET_CATALOG.length).toBeGreaterThanOrEqual(9);
    expect(MODAL_BRAIN_PRESET_CATALOG.some((p) => p.id === "mistral-small-3.2-24b-uncensored")).toBe(true);

    const nbRaw = fs.readFileSync(path.join(REPO_ROOT, "JARVIS_COLAB_LIVE_PHONE.ipynb"), "utf8");
    expect(nbRaw).toContain("CF_TUNNEL_TOKEN");
    expect(nbRaw).toContain("CF_PUBLIC_URL");
    expect(nbRaw).toContain("JARVIS_API_TOKEN");
    expect(nbRaw).toContain("Huihui-Mistral-Small-3.2-24B-Instruct-2506-abliterated");
  });
});
