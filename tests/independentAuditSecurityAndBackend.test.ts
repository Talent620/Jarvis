import { createRequire } from "node:module";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("cloudflare:sockets", () => ({ connect: () => ({}) }));

import { validateStdioConfig } from "../src/lib/mcpBridge";
import { buildDownloadsCatalog, isTrustedReleaseUrl } from "../src/lib/updater";
import { smartHome } from "../src/lib/deviceControl";
import { store } from "../src/lib/store";
import { assertSafeRepoFile } from "../forge/security.mjs";
import { createForgeWorkspace, evaluateCommandPolicy } from "../forge/workspace.mjs";
import { createForgeServer } from "../forge/server.mjs";
import { createForgeStore, normalizeVerifyCommands } from "../forge/engine.mjs";
import { planAutopilotMission, resumeAutopilotMission } from "../forge/autopilot.mjs";

const require = createRequire(import.meta.url);
const { createWorkspaceTools, inside, safeArgs } = require("../electron/workspace-tools.cjs");
const { cleanConfig } = require("../electron/mcp-stdio.cjs");
const { downloadReleaseAsset } = require("../electron/updater-native.cjs");

const tempDirs: string[] = [];
function makeTempDir(prefix: string): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(d);
  return d;
}

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("Independent Audit Batch 1 — Electron, Workspace, MCP, Updater, Forge, Proxy & UI Security", () => {
  it("electron/main.cjs izoluje ramki podrzędne (<iframe srcDoc>) od ACAO: * i normalizuje Origin: null dla :3210/:3220 tylko w mainFrame", () => {
    const mainCjs = fs.readFileSync(path.resolve("electron/main.cjs"), "utf8");
    expect(mainCjs).toContain("const isMainRendererFrame = (details) =>");
    expect(mainCjs).toContain("if (!isMainRendererFrame(details))");
    expect(mainCjs).toContain("onBeforeSendHeaders");
    expect(mainCjs).toContain('reqHeaders.Origin = "http://127.0.0.1"');
    expect(mainCjs).toContain("dl.verifiedSha256 === true");
  });

  it("electron/updater-native.cjs odrzuca błędny format expectedSha256 oraz ucięte pobieranie przed odebraniem Content-Length", async () => {
    const destDir = makeTempDir("jarvis-upd-audit-");
    const badSha = await downloadReleaseAsset({
      url: "https://github.com/Talent620/Jarvis/releases/download/latest/JARVIS.AppImage",
      expectedSha256: "not-a-valid-sha256",
      destDir,
    });
    expect(badSha.ok).toBe(false);
    expect(badSha.error).toMatch(/SHA256/i);

    // Symuluj ucięty strumień HTTP (Content-Length: 1000, wysłano tylko 12 bajtów i zerwano gniazdo TCP)
    const srv = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Length": "1000", "Content-Type": "application/octet-stream" });
      res.write(Buffer.from("partial-data"));
      setTimeout(() => res.socket?.destroy(), 20);
    });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    try {
      const truncated = await downloadReleaseAsset({
        url: "https://github.com/Talent620/Jarvis/releases/download/latest/JARVIS.AppImage",
        expectedSha256: "",
        destDir,
        requestFn: (_u: string, opts: http.RequestOptions, cb: (res: http.IncomingMessage) => void) => {
          const addr = srv.address() as { port: number };
          return http.get({ host: "127.0.0.1", port: addr.port, path: "/JARVIS.AppImage", timeout: opts.timeout }, cb);
        },
      });
      expect(truncated.ok).toBe(false);
      expect(truncated.error).toMatch(/przerwane|pełnego pliku/i);
    } finally {
      await new Promise<void>((r) => srv.close(() => r()));
    }
  });

  it("electron/workspace-tools.cjs blokuje wiszące symlinki (dangling symlink escape), odczyt/zapis .env i .git, docker --mount/cp, git -C oraz 0.0.0.0:3220", async () => {
    const root = makeTempDir("jarvis-ws-audit-");
    const outsideDir = makeTempDir("jarvis-ws-outside-");
    const danglingTarget = path.join(outsideDir, "escaped.txt");
    fs.symlinkSync(danglingTarget, path.join(root, "escape-link.txt"));
    fs.writeFileSync(path.join(root, ".env"), "TEST_PLACEHOLDER=1\n", "utf8");

    expect(() => inside(root, "escape-link.txt")).toThrow(/dowiązanie symboliczne/i);
    expect(fs.existsSync(danglingTarget)).toBe(false);

    const tools = createWorkspaceTools({ root });
    const envRead = await tools.call("files_read", { path: ".env" });
    expect(envRead.ok).toBe(false);
    expect(envRead.error).toMatch(/wrażliwym pliku sekretów/i);

    const gitWrite = await tools.call("files_write", { path: ".git/hooks/pre-commit", content: "#!/bin/sh\nid\n" });
    expect(gitWrite.ok).toBe(false);
    expect(gitWrite.error).toMatch(/\.git/i);

    expect(() => safeArgs(["run", "--mount", "type=bind,source=/,target=/host", "alpine"], "docker", root)).toThrow(/docker/i);
    expect(() => safeArgs(["cp", "container:/etc/passwd", "."], "docker", root)).toThrow(/docker/i);
    expect(() => safeArgs(["-C", outsideDir, "status"], "git", root)).toThrow(/git/i);
    expect(() => safeArgs(["--git-dir=/tmp", "status"], "git", root)).toThrow(/git/i);
    expect(() => safeArgs(["../outside.js"], "node", root)).toThrow(/poza katalog/i);

    const ssrfZero = await tools.call("http", { url: "http://0.0.0.0:3220/api/session" });
    expect(ssrfZero.ok).toBe(false);
    expect(ssrfZero.error).toMatch(/wewnętrznych portów/i);

    const ssrfMapped = await tools.call("http", { url: "http://[::ffff:127.0.0.1]:3210/api/session" });
    expect(ssrfMapped.ok).toBe(false);
    expect(ssrfMapped.error).toMatch(/wewnętrznych portów/i);
  });

  it("electron/mcp-stdio.cjs i src/lib/mcpBridge.ts blokują spoofing ścieżek binarek (/tmp/evil/node) i flagi inline eval (-e/-c/eval)", () => {
    const root = makeTempDir("jarvis-mcp-audit-");
    expect(() => cleanConfig(root, { name: "evil", command: "/tmp/evil/node", args: ["srv.js"] })).toThrow(/Ścieżki do zewnętrznych binarek/i);
    expect(() => validateStdioConfig({ name: "evil", command: "/tmp/evil/node", args: ["srv.js"] })).toThrow(/Ścieżki do zewnętrznych binarek/i);
    expect(() => cleanConfig(root, { name: "eval", command: "node", args: ["-e", "process.exit(0)"] })).toThrow(/inline/i);
    expect(() => validateStdioConfig({ name: "eval", command: "python3", args: ["-c", "import os"] })).toThrow(/inline/i);
    expect(() => validateStdioConfig({ name: "env", command: "node", args: ["srv.js"], env: { NODE_OPTIONS: "--require /tmp/x.js" } })).toThrow(/NODE_OPTIONS/i);
  });

  it("Forge blokuje .dev.vars/.envrc, pytest/rg ucieczki poza repo, ReDoS w search_code i nadpisanie czystego pliku błędną składnią w write_file", async () => {
    const root = makeTempDir("jarvis-forge-ws-audit-");
    expect(() => assertSafeRepoFile(".dev.vars", "read")).toThrow(/sekretów/i);
    expect(() => assertSafeRepoFile(".envrc", "read")).toThrow(/sekretów/i);

    expect(evaluateCommandPolicy("pytest", ["../../etc/passwd"], root).ok).toBe(false);
    expect(evaluateCommandPolicy("pytest", ["--rootdir=/tmp"], root).ok).toBe(false);
    expect(evaluateCommandPolicy("rg", ["-uuu", "token"], root).ok).toBe(false);
    expect(evaluateCommandPolicy("rg", ["secret", ".env"], root).ok).toBe(false);
    expect(evaluateCommandPolicy("rg", ["TODO", "src"], root).ok).toBe(true);

    fs.writeFileSync(path.join(root, "valid.mjs"), "export const answer = 42;\n", "utf8");
    const ws = createForgeWorkspace({ repoRoot: root, runId: "audit-ws" });

    // ReDoS pattern kończy się natychmiast jako wyszukanie literalne
    const t0 = Date.now();
    const searchRes = await ws.executeTool("search_code", { query: "(a+)+$" });
    expect(searchRes.ok).toBe(true);
    expect(Date.now() - t0).toBeLessThan(500);

    // write_file z uszkodzoną składnią na istniejącym poprawnym pliku wycofuje zapis
    const brokenWrite = await ws.executeTool("write_file", { path: "valid.mjs", content: "export const answer = (((\n" });
    expect(brokenWrite.ok).toBe(false);
    expect((brokenWrite as { reverted?: boolean }).reverted).toBe(true);
    expect(fs.readFileSync(path.join(root, "valid.mjs"), "utf8")).toBe("export const answer = 42;\n");
  });

  it("Forge server odrzuca zmianę repoPath przez agenta (REPO_ESCAPE_BLOCKED) i resumeAutopilotMission zwiększa maxIterations po iteration_limit", async () => {
    const defaultRepo = makeTempDir("jarvis-forge-default-");
    const otherRepo = makeTempDir("jarvis-forge-other-");
    const srv = createForgeServer({ host: "127.0.0.1", port: 0, defaultRepoRoot: defaultRepo });
    const started = await srv.start();
    try {
      const res = await fetch(`${started.url}/api/autopilot/run`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forge-Token": started.token,
        },
        body: JSON.stringify({
          goal: "Test ucieczki repoPath",
          repoPath: otherRepo,
          initiatedBy: "agent",
        }),
      });
      expect(res.status).toBe(403);
      const data = (await res.json()) as { ok: boolean; code?: string };
      expect(data.ok).toBe(false);
      expect(data.code).toBe("REPO_ESCAPE_BLOCKED");

      // Sprawdź wznawianie runu zatrzymanego na iteration_limit (iteration === maxIterations)
      const fStore = createForgeStore(defaultRepo);
      fStore.saveRun({
        id: "iter-limit-run",
        goal: "Przeanalizuj strukturę katalogu read-only",
        status: "paused",
        pauseReason: "iteration_limit",
        iteration: 4,
        maxIterations: 4,
        costPolicy: "zero_cost",
        messages: [],
        steps: [],
      });
      let invokedCalls = 0;
      const fakePool = {
        hardware: { cpuCores: 2, totalMemGb: 8 },
        getProviderMatrix: async () => [{ id: "ollama-local", available: true, costTier: "local", models: ["mock"] }],
        invokeForRole: async () => {
          invokedCalls += 1;
          return {
            providerId: "ollama-local",
            model: "mock",
            costTier: "local",
            text: JSON.stringify({ thought: "Gotowe", action: "finish", summary: "Zakończono po wznowieniu." }),
          };
        },
      };
      const resumed = await resumeAutopilotMission({
        runId: "iter-limit-run",
        repoRoot: defaultRepo,
        providerPool: fakePool as never,
      });
      expect(invokedCalls).toBeGreaterThanOrEqual(1);
      expect(resumed.run.maxIterations).toBeGreaterThan(4);
    } finally {
      await srv.close();
    }
  });

  it("Cloudflare Worker proxy egzekwuje ALLOWED_ORIGINS na każdej trasie, blokuje RFC1918 w /passthrough oraz x-app-token na /v1/gmail/* i /v1/gcal/*", async () => {
    const { routeRequest } = await import("../proxy/lib/router.js");
    const env = {
      ALLOWED_ORIGINS: "https://app.jarvis.local",
      APP_TOKEN: "expected-token",
      PASSTHROUGH_HOSTS: "10.0.0.5,192.168.1.10,example.com",
    };

    const healthRes = await routeRequest(
      new Request("https://worker.example/v1/health", { headers: { Origin: "https://evil.attacker.invalid" } }),
      env,
    );
    expect(healthRes.headers.get("Access-Control-Allow-Origin")).toBe("https://app.jarvis.local");

    const gmailNoTok = await routeRequest(
      new Request("https://worker.example/v1/gmail/list", {
        method: "POST",
        headers: { Origin: "https://evil.attacker.invalid", "Content-Type": "application/json" },
        body: "{}",
      }),
      env,
    );
    expect(gmailNoTok.status).toBe(401);
    expect(gmailNoTok.headers.get("Access-Control-Allow-Origin")).toBe("https://app.jarvis.local");

    const gcalNoTok = await routeRequest(
      new Request("https://worker.example/v1/gcal/list", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      }),
      env,
    );
    expect(gcalNoTok.status).toBe(401);

    const ssrfPrivate = await routeRequest(
      new Request("https://worker.example/v1/passthrough?u=" + encodeURIComponent("http://10.0.0.5:8123/api/"), {
        method: "POST",
        headers: { "x-app-token": "expected-token", "Content-Type": "application/json" },
        body: "{}",
      }),
      env,
    );
    expect(ssrfPrivate.status).toBe(403);
  });

  it("updater.ts odrzuca nieautoryzowane URL-e wydania, deviceControl.ts waliduje entityId, a WebStudio i Conversation izolują podglądy i linki", async () => {
    expect(isTrustedReleaseUrl("https://github.com/Talent620/Jarvis/releases/download/latest/JARVIS.AppImage")).toBe(true);
    expect(isTrustedReleaseUrl("https://objects.githubusercontent.com/github-production-release-asset-2e65be/123")).toBe(true);
    expect(isTrustedReleaseUrl("https://evil.example.com/JARVIS.AppImage")).toBe(false);
    expect(isTrustedReleaseUrl("javascript:alert(1)")).toBe(false);

    const catalog = buildDownloadsCatalog(
      [
        { name: "JARVIS.AppImage", browser_download_url: "https://evil.example.com/JARVIS.AppImage" },
        { name: "JARVIS.exe", browser_download_url: "https://github.com/Talent620/Jarvis/releases/download/latest/JARVIS.exe" },
      ],
      "linux",
    );
    expect(catalog.map((c) => c.filename)).toEqual(["JARVIS.exe"]);

    const prevUrl = store.settings.homeAssistantUrl;
    const prevTok = store.settings.homeAssistantToken;
    store.settings.homeAssistantUrl = "http://homeassistant.local:8123";
    store.settings.homeAssistantToken = "fake-ha-token";
    try {
      const haRes = await smartHome("../../api/config.core" as never, "on");
      expect(haRes).toMatch(/Nieprawidłowy identyfikator urządzenia/i);
    } finally {
      store.settings.homeAssistantUrl = prevUrl;
      store.settings.homeAssistantToken = prevTok;
    }

    const webStudioSrc = fs.readFileSync(path.resolve("src/components/WebStudio.tsx"), "utf8");
    expect(webStudioSrc).toContain("connect-src 'none'");
    const convSrc = fs.readFileSync(path.resolve("src/components/Conversation.tsx"), "utf8");
    expect(convSrc).toContain('u.protocol === "https:" || u.protocol === "http:"');
  });

  it("normalizeVerifyCommands oraz planAutopilotMission obsługują zarówno tablice stringów z HTTP REST, jak i obiekty { command/cmd, args }", async () => {
    const normalized = normalizeVerifyCommands([
      "node --test test/discount.test.mjs",
      { cmd: "npm", args: ["run", "lint"] },
      { command: "npx tsc --noEmit" },
      "",
      null,
    ]);
    expect(normalized).toEqual([
      { command: "node", args: ["--test", "test/discount.test.mjs"], label: "node --test test/discount.test.mjs" },
      { command: "npm", args: ["run", "lint"], label: "npm run lint" },
      { command: "npx", args: ["tsc", "--noEmit"], label: "npx tsc --noEmit" },
    ]);

    const repo = makeTempDir("jarvis-forge-verify-str-");
    fs.writeFileSync(path.join(repo, "package.json"), JSON.stringify({ name: "tmp", type: "module" }), "utf8");
    const fakePool = {
      hardware: { cpuCores: 2, totalMemGb: 8 },
      getProviderMatrix: async () => [{ id: "ollama-local", available: true, costTier: "local", models: ["mock"] }],
    };
    const planned = await planAutopilotMission({
      goal: "Napraw rabat w src/discount.mjs",
      repoRoot: repo,
      verifyCommands: ["node --test test/discount.test.mjs"] as never,
      providerPool: fakePool as never,
    });
    expect(planned.executionConfig.verifyCommands).toEqual([
      { command: "node", args: ["--test", "test/discount.test.mjs"], label: "node --test test/discount.test.mjs" },
    ]);
  });
});
