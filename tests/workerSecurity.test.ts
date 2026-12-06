import { describe, it, expect, vi } from "vitest";
vi.mock("cloudflare:sockets", () => ({ connect: () => ({}) }));
import { blocksCloudMetadata, noCRLF, openaiHostAllowed, envKeyForHost, passthroughAllowed, normalizeModalUrl } from "../proxy/worker.js";

describe("worker passthroughAllowed — opt-in allowlista (zgodność wstecz)", () => {
  it("brak konfiguracji (puste) → wpuszcza wszystko (jak dotąd)", () => {
    expect(passthroughAllowed("home.local", "")).toBe(true);
    expect(passthroughAllowed("api.example.com", undefined)).toBe(true);
  });
  it("ustawione PASSTHROUGH_HOSTS → tylko host lub subdomena z listy", () => {
    const env = "home.local, fal.media";
    expect(passthroughAllowed("home.local", env)).toBe(true);
    expect(passthroughAllowed("cdn.fal.media", env)).toBe(true); // subdomena
    expect(passthroughAllowed("evil.com", env)).toBe(false);
    expect(passthroughAllowed("fal.media.evil.com", env)).toBe(false); // anty-podszywanie
  });
});

describe("worker blocksCloudMetadata — anty-SSRF (metadane chmury)", () => {
  it("blokuje link-local 169.254.x (AWS/GCP/Azure IMDS)", () => {
    expect(blocksCloudMetadata("http://169.254.169.254/latest/meta-data/")).toBe(true);
    expect(blocksCloudMetadata("https://169.254.1.1/")).toBe(true);
  });
  it("blokuje metadata.google.internal i Alibaba 100.100.100.200", () => {
    expect(blocksCloudMetadata("http://metadata.google.internal/")).toBe(true);
    expect(blocksCloudMetadata("http://100.100.100.200/")).toBe(true);
  });
  it("blokuje IPv6 fd00:ec2::254 (AWS IMDS v6)", () => {
    expect(blocksCloudMetadata("http://[fd00:ec2::254]/")).toBe(true);
  });
  it("PRZEPUSZCZA LAN (Home Assistant) i publiczne hosty", () => {
    expect(blocksCloudMetadata("http://192.168.0.10:8123/")).toBe(false);
    expect(blocksCloudMetadata("http://10.0.0.5/")).toBe(false);
    expect(blocksCloudMetadata("https://api.example.com/")).toBe(false);
  });
  it("nieparsowalny URL → blokuje (fail-safe)", () => {
    expect(blocksCloudMetadata("nie-jest-urlem")).toBe(true);
    expect(blocksCloudMetadata("")).toBe(true);
  });
});

describe("worker noCRLF — anty-injection nagłówków SMTP/MIME", () => {
  it("usuwa CR/LF i przycina", () => {
    expect(noCRLF("a\r\nBcc: ofiara@x.pl")).toBe("a Bcc: ofiara@x.pl");
    expect(noCRLF("  cześć\n")).toBe("cześć");
  });
  it("null/undefined → pusty string", () => {
    expect(noCRLF(null)).toBe("");
    expect(noCRLF(undefined)).toBe("");
  });
});

describe("worker openaiHostAllowed — ścisła biała lista hostów", () => {
  it("przepuszcza dokładne hosty z listy", () => {
    expect(openaiHostAllowed("api.groq.com")).toBe(true);
    expect(openaiHostAllowed("openrouter.ai")).toBe(true);
    expect(openaiHostAllowed("integrate.api.nvidia.com")).toBe(true);
    expect(openaiHostAllowed("models.github.ai")).toBe(true);
    expect(openaiHostAllowed("api.cohere.ai")).toBe(true); // nowy dostawca Cohere przez proxy
    expect(openaiHostAllowed("api.together.xyz")).toBe(true); // dostawca Together AI przez proxy
    expect(openaiHostAllowed("talent620--jarvis-brain-serve.modal.run")).toBe(true); // Modal Brain
  });
  it("przepuszcza subdomeny dozwolonych hostów", () => {
    expect(openaiHostAllowed("eu.api.groq.com")).toBe(true);
  });
  it("ODRZUCA podszywanie się sufiksem (wyciek klucza Bearer)", () => {
    expect(openaiHostAllowed("api.groq.com.attacker.tld")).toBe(false);
    expect(openaiHostAllowed("openrouter.ai.evil.com")).toBe(false);
    expect(openaiHostAllowed("modal.run.evil.com")).toBe(false);
    expect(openaiHostAllowed("evil-modal.run")).toBe(false);
    expect(openaiHostAllowed("notgroq.com")).toBe(false);
    expect(openaiHostAllowed("evil.com")).toBe(false);
  });
  it("każdy endpoint makeOpenAICompatible z rejestru dostawców przechodzi przez /openai proxy", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../src/lib/providers/registry.ts", import.meta.url), "utf8");
    const urls = Array.from(src.matchAll(/makeOpenAICompatible\(\s*"(https:\/\/[^"]+)"/g)).map((m) => m[1]);
    expect(urls.length).toBeGreaterThan(3);
    for (const u of urls) expect(openaiHostAllowed(new URL(u).hostname), u).toBe(true);
  });
  it("mapuje opcjonalne klucze serwerowe Cerebras/Mistral/Cohere/Together", () => {
    const env = { CEREBRAS_API_KEY: "c", MISTRAL_API_KEY: "m", COHERE_API_KEY: "co", TOGETHER_API_KEY: "t" };
    expect(envKeyForHost("api.cerebras.ai", env)).toBe("c");
    expect(envKeyForHost("api.mistral.ai", env)).toBe("m");
    expect(envKeyForHost("api.cohere.ai", env)).toBe("co");
    expect(envKeyForHost("api.together.xyz", env)).toBe("t");
  });
});

describe("worker envKeyForHost — mapowanie host → sekret env", () => {
  const env = {
    GROQ_API_KEY: "g",
    OPENROUTER_API_KEY: "o",
    NVIDIA_API_KEY: "n",
    GITHUB_MODELS_TOKEN: "gh",
    MODAL_BRAIN_URL: "https://talent620--jarvis-brain-serve.modal.run/v1",
    VLLM_API_KEY: "jvllm_secret",
  };
  it("dobiera właściwy klucz po hoście", () => {
    expect(envKeyForHost("api.groq.com", env)).toBe("g");
    expect(envKeyForHost("openrouter.ai", env)).toBe("o");
    expect(envKeyForHost("integrate.api.nvidia.com", env)).toBe("n");
    expect(envKeyForHost("models.github.ai", env)).toBe("gh");
    expect(envKeyForHost("talent620--jarvis-brain-serve.modal.run", env)).toBe("jvllm_secret");
  });
  it("NIE wycieka VLLM_API_KEY do innego hosta *.modal.run niż MODAL_BRAIN_URL", () => {
    expect(envKeyForHost("attacker--fake.modal.run", env)).toBeUndefined();
  });
  it("normalizuje MODAL_BRAIN_URL do /v1/chat/completions", () => {
    expect(normalizeModalUrl("https://u--jarvis-brain-serve.modal.run")).toBe("https://u--jarvis-brain-serve.modal.run/v1/chat/completions");
    expect(normalizeModalUrl("https://u--jarvis-brain-serve.modal.run/v1")).toBe("https://u--jarvis-brain-serve.modal.run/v1/chat/completions");
  });
  it("nieznany host → undefined (spadnie na nagłówek authorization klienta)", () => {
    expect(envKeyForHost("api.example.com", env)).toBeUndefined();
  });
});
