// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { detectProvider, PROVIDERS } from "../src/lib/providers/registry";
import { PROFILES } from "../src/lib/autocore/catalog";
import { providerShortName } from "../src/lib/providerNames";
import { ALL_KNOWLEDGE, KNOWLEDGE, matchVoiceKnowledge, retrieveKnowledgeItems } from "../src/lib/knowledge";
import { COLAB_OAUTH_SCOPES } from "../src/lib/colabAutoLauncher";
import {
  buildDriveKnowledgeContextBlock,
  clearDriveKnowledgeCache,
  driveListFiles,
  driveReadFile,
  isDriveScopeMissing,
  syncDriveKnowledgeCache,
} from "../src/lib/googleDriveKnowledge";
import { store } from "../src/lib/store";

describe("xAI Grok + OpenRouter Grok + Proxy", () => {
  it("rejestruje dostawcę xai (Grok) w registry, autocore/catalog, providerNames, store i proxy", () => {
    expect(PROVIDERS.xai).toBeDefined();
    expect(PROVIDERS.xai.models.map((m) => m.id)).toContain("grok-4");
    expect(PROVIDERS.xai.models.map((m) => m.id)).toContain("grok-3-mini");
    expect(PROFILES.xai.id).toBe("xai");
    expect(detectProvider("xai-fake-key-for-test")).toBe("xai");
    expect(providerShortName("xai")).toBe("Grok (xAI)");
    expect("xai" in store.settings.keys).toBe(true);

    const orModels = PROVIDERS.openrouter.models.map((m) => m.id);
    expect(orModels).toContain("x-ai/grok-4");
    expect(orModels).toContain("x-ai/grok-3");

    const proxySrc = fs.readFileSync(path.resolve(process.cwd(), "proxy/lib/providers.js"), "utf8");
    expect(proxySrc).toContain('"api.x.ai"');
    expect(proxySrc).toContain("env.XAI_API_KEY");
  });
});

describe("Wiedza wbudowana (KNOWLEDGE + ALL_KNOWLEDGE + matchVoiceKnowledge)", () => {
  it("zachowuje 66 rdzeniowych modeli i rozszerza bazę ALL_KNOWLEDGE do >= 95 unikalnych wpisów z zwięzłym trybem głosowym", () => {
    expect(KNOWLEDGE).toHaveLength(66);
    expect(ALL_KNOWLEDGE.length).toBeGreaterThanOrEqual(95);
    expect(new Set(ALL_KNOWLEDGE.map((k) => k.title)).size).toBe(ALL_KNOWLEDGE.length);

    const extHit = retrieveKnowledgeItems("Samowiedza o możliwościach JARVIS-a", 3);
    expect(extHit.some((x) => x.title.includes("JARVIS"))).toBe(true);

    const hit = matchVoiceKnowledge("entropia i teoria gier w systemach", 420);
    expect(hit).toContain("Wskazówka wiedzy");
    expect(hit.length).toBeLessThanOrEqual(420);
  });
});

describe("Google Drive Personal Knowledge Base (googleDriveKnowledge.ts)", () => {
  beforeEach(() => {
    clearDriveKnowledgeCache();
    store.setSettings({
      colabOAuthAccessToken: "ya29.fake-drive-test-token",
      colabOAuthRefreshToken: "",
      colabQuotaProject: "quantum-flow-497601-p7",
    });
  });

  it("zawiera scope drive.readonly w COLAB_OAUTH_SCOPES i poprawnie wykrywa brak zakresu", () => {
    expect(COLAB_OAUTH_SCOPES).toContain("https://www.googleapis.com/auth/drive.readonly");
    expect(isDriveScopeMissing(403, '{"error":{"errors":[{"reason":"insufficientPermissions"}]}}')).toBe(true);
    expect(isDriveScopeMissing(401, "Unauthorized")).toBe(true);
    expect(isDriveScopeMissing(404, "Not found")).toBe(false);
  });

  it("listuje, czyta Google Docs + pliki TXT i buduje lokalny cache RAG", async () => {
    const mockFetch = async (input: RequestInfo | URL): Promise<Response> => {
      const url = String(input);
      // 1) Szukanie folderu JARVIS_Wiedza
      if (url.includes("mimeType+%3D+'application%2Fvnd.google-apps.folder'") || url.includes("mimeType%20%3D%20'application%2Fvnd.google-apps.folder'")) {
        if (url.includes("JARVIS_Wiedza")) {
          return new Response(JSON.stringify({ files: [{ id: "folder_jarvis_1", name: "JARVIS_Wiedza" }] }), { status: 200 });
        }
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }
      // 2) Listowanie plików w folderze
      if (url.includes("/files?q=") && !url.includes("/export")) {
        return new Response(
          JSON.stringify({
            files: [
              { id: "doc_123456789012345678", name: "Cennik usług AI", mimeType: "application/vnd.google-apps.document", modifiedTime: "2026-12-04T00:00:00Z" },
              { id: "txt_123456789012345678", name: "Notatki Elektronika", mimeType: "text/plain", modifiedTime: "2026-12-03T00:00:00Z" },
            ],
          }),
          { status: 200 },
        );
      }
      // 3) Metadane pojedynczego pliku
      if (url.includes("/files/doc_123456789012345678?fields=")) {
        return new Response(JSON.stringify({ id: "doc_123456789012345678", name: "Cennik usług AI", mimeType: "application/vnd.google-apps.document" }), { status: 200 });
      }
      if (url.includes("/files/txt_123456789012345678?fields=")) {
        return new Response(JSON.stringify({ id: "txt_123456789012345678", name: "Notatki Elektronika", mimeType: "text/plain" }), { status: 200 });
      }
      // 4) Eksport Google Docs / odczyt TXT
      if (url.includes("/files/doc_123456789012345678/export")) {
        return new Response("Automatyzacja i wdrożenie AI dla firm: od 4500 zł netto.", { status: 200 });
      }
      if (url.includes("/files/txt_123456789012345678?alt=media")) {
        return new Response("STM32H7 wymaga zewnętrznego kwarcu 25 MHz oraz kondensatorów odsprzęgających.", { status: 200 });
      }
      return new Response("{}", { status: 404 });
    };

    const listed = await driveListFiles({ fetchImpl: mockFetch as typeof fetch });
    expect(listed.ok).toBe(true);
    expect(listed.folderName).toBe("JARVIS_Wiedza");
    expect(listed.files.length).toBe(2);

    const readDoc = await driveReadFile("doc_123456789012345678", { fetchImpl: mockFetch as typeof fetch });
    expect(readDoc.ok).toBe(true);
    expect(readDoc.content).toContain("4500 zł netto");

    const syncRes = await syncDriveKnowledgeCache({ fetchImpl: mockFetch as typeof fetch });
    expect(syncRes.ok).toBe(true);
    expect(syncRes.count).toBe(2);

    const ctxBlock = buildDriveKnowledgeContextBlock("ile kosztuje wdrożenie AI", 600);
    expect(ctxBlock).toContain("Cennik usług AI");
    expect(ctxBlock).toContain("4500 zł netto");
  });
});
