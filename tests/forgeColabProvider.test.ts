// @vitest-environment node
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createProviderPool } from "../forge/providers.mjs";
import { createForgeWorkspace } from "../forge/workspace.mjs";

const servers: http.Server[] = [];
const pools: ReturnType<typeof createProviderPool>[] = [];

afterEach(async () => {
  for (const pool of pools.splice(0)) pool.close();
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
});

async function localEndpoint(handler: (req: http.IncomingMessage, body: any, res: http.ServerResponse) => void) {
  const server = http.createServer((req, res) => {
    let raw = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => { raw += chunk; });
    req.on("end", () => {
      let body: any = {};
      try { body = raw ? JSON.parse(raw) : {}; } catch { /* test server returns a safe failure */ }
      handler(req, body, res);
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Nie udało się uruchomić lokalnego serwera testowego.");
  return `http://127.0.0.1:${address.port}`;
}

describe("Forge Colab provider", () => {
  it("wymaga allow_paid, jawnego limitu CU i przekazuje OpenAI tool_calls z aktywnej sesji", async () => {
    const seen: any[] = [];
    const endpoint = await localEndpoint((req, body, res) => {
      if (req.url === "/api/limits") {
        expect(req.headers.authorization).toBe(`Bearer ${"t".repeat(32)}`);
        seen.push({ path: req.url, body });
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, cu_limit: body.cu_limit }));
        return;
      }
      if (req.url === "/v1/chat/completions") {
        seen.push({ path: req.url, body });
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: null, tool_calls: [
          { id: "call_local_1", type: "function", function: { name: "read_file", arguments: '{"path":"README.md"}' } },
        ] } }], usage: { prompt_tokens: 18, completion_tokens: 9 } }));
        return;
      }
      res.writeHead(404).end();
    });
    const pool = createProviderPool({ env: {
      JARVIS_COLAB_URL: endpoint,
      JARVIS_COLAB_TOKEN: "t".repeat(32),
      JARVIS_COLAB_MAX_CU: "3.5",
      OLLAMA_URL: "http://127.0.0.1:1",
    } });
    pools.push(pool);

    const zeroCost = await pool.getProviderMatrix({ costPolicy: "zero_cost", probeLocal: false });
    const allowPaid = await pool.getProviderMatrix({ costPolicy: "allow_paid", probeLocal: false });
    expect(zeroCost.find((p: any) => p.id === "colab")?.allowedInPolicy).toBe(false);
    expect(allowPaid.find((p: any) => p.id === "colab")?.allowedInPolicy).toBe(true);

    const result = await pool.invokeForRole("developer", {
      costPolicy: "allow_paid",
      preferredProvider: "colab",
      system: "Test",
      messages: [{ role: "user", content: "Odczytaj README." }],
      tools: [{ name: "read_file", description: "Czyta plik", parameters: { type: "object", properties: { path: { type: "string" } } } }],
    });
    expect(result.provider).toBe("colab");
    expect(result.toolCalls).toEqual([{ id: "call_local_1", name: "read_file", arguments: { path: "README.md" } }]);
    expect(seen).toHaveLength(2);
    expect(seen[0].body).toEqual({ cu_limit: 3.5 });
    expect(seen[1].body.tools[0].function.name).toBe("read_file");
  });

  it("odmawia Colabowi przy braku jawnego limitu CU", async () => {
    const endpoint = await localEndpoint((_req, _body, res) => res.writeHead(200).end("{}"));
    const pool = createProviderPool({ env: {
      JARVIS_COLAB_URL: endpoint,
      JARVIS_COLAB_TOKEN: "t".repeat(32),
      OLLAMA_URL: "http://127.0.0.1:1",
    } });
    pools.push(pool);
    await expect(pool.invokeForRole("developer", {
      costPolicy: "allow_paid",
      preferredProvider: "colab",
      system: "Test",
      messages: [{ role: "user", content: "test" }],
      tools: [],
    })).rejects.toMatchObject({ code: "ALL_PROVIDERS_FAILED" });
  });

  it("odzyskuje po krótkim błędzie tunelu 503 z ograniczoną liczbą ponowień", async () => {
    let chatAttempts = 0;
    const endpoint = await localEndpoint((req, body, res) => {
      if (req.url === "/api/limits") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, cu_limit: body.cu_limit }));
        return;
      }
      if (req.url === "/v1/chat/completions") {
        chatAttempts += 1;
        if (chatAttempts === 1) {
          res.writeHead(503, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: { message: "worker reconnecting" } }));
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: null, tool_calls: [
          { id: "call_after_reconnect", type: "function", function: { name: "read_file", arguments: '{"path":"README.md"}' } },
        ] } }] }));
        return;
      }
      res.writeHead(404).end();
    });
    const pool = createProviderPool({ env: {
      JARVIS_COLAB_URL: endpoint,
      JARVIS_COLAB_TOKEN: "r".repeat(32),
      JARVIS_COLAB_MAX_CU: "2",
      OLLAMA_URL: "http://127.0.0.1:1",
    } });
    pools.push(pool);

    const result = await pool.invokeForRole("developer", {
      costPolicy: "allow_paid",
      preferredProvider: "colab",
      system: "Test reconnect",
      messages: [{ role: "user", content: "Odczytaj README." }],
      tools: [{ name: "read_file", description: "Czyta plik", parameters: { type: "object", properties: { path: { type: "string" } } } }],
    });
    expect(chatAttempts).toBe(2);
    expect(result.provider).toBe("colab");
    expect(result.toolCalls[0]).toMatchObject({ id: "call_after_reconnect", name: "read_file", arguments: { path: "README.md" } });
  });

  it("blokuje model, gdy worker nie potwierdza żądanego limitu CU", async () => {
    let chatCalls = 0;
    const endpoint = await localEndpoint((req, body, res) => {
      if (req.url === "/api/limits") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, cu_limit: Number(body.cu_limit) + 1 }));
        return;
      }
      chatCalls += 1;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "unexpected" } }] }));
    });
    const pool = createProviderPool({ env: {
      JARVIS_COLAB_URL: endpoint,
      JARVIS_COLAB_TOKEN: "c".repeat(32),
      JARVIS_COLAB_MAX_CU: "2",
      OLLAMA_URL: "http://127.0.0.1:1",
    } });
    pools.push(pool);
    await expect(pool.invokeForRole("developer", {
      costPolicy: "allow_paid", preferredProvider: "colab", system: "Test CU",
      messages: [{ role: "user", content: "test" }], tools: [],
    })).rejects.toMatchObject({ code: "ALL_PROVIDERS_FAILED" });
    expect(chatCalls).toBe(0);
  });

  it("przekazuje tool call z Colaba do lokalnego Forge i wraca z wynikiem do modelu", async () => {
    const seenMessages: any[][] = [];
    const endpoint = await localEndpoint((req, body, res) => {
      if (req.url === "/api/limits") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, cu_limit: body.cu_limit }));
        return;
      }
      if (req.url === "/v1/chat/completions") {
        seenMessages.push(body.messages);
        res.writeHead(200, { "content-type": "application/json" });
        if (seenMessages.length === 1) {
          res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: null, tool_calls: [
            { id: "call_edit_local", type: "function", function: { name: "edit_file", arguments: JSON.stringify({ path: "src/app.mjs", search: '"old"', replace: '"updated"' }) } },
          ] } }] }));
        } else {
          res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "Plik został poprawiony lokalnie i wynik wykonania wrócił do modelu." } }] }));
        }
        return;
      }
      res.writeHead(404).end();
    });
    const pool = createProviderPool({ env: {
      JARVIS_COLAB_URL: endpoint,
      JARVIS_COLAB_TOKEN: "e".repeat(32),
      JARVIS_COLAB_MAX_CU: "2",
      OLLAMA_URL: "http://127.0.0.1:1",
    } });
    pools.push(pool);
    const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-colab-forge-"));
    fs.mkdirSync(path.join(repoRoot, "src"), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, "src", "app.mjs"), 'export const status = "old";\n');

    try {
      const tools = [{ name: "edit_file", description: "Edytuj plik przez lokalny Forge", parameters: { type: "object", properties: { path: { type: "string" }, search: { type: "string" }, replace: { type: "string" } } } }];
      const initialMessages = [{ role: "user", content: "Zaktualizuj status w src/app.mjs." }];
      const proposal = await pool.invokeForRole("developer", {
        costPolicy: "allow_paid", preferredProvider: "colab", system: "Test przepływu narzędzi", messages: initialMessages, tools,
      });
      expect(proposal.toolCalls).toHaveLength(1);

      const localForge = createForgeWorkspace({ repoRoot, runId: "colab-roundtrip" });
      const action = proposal.toolCalls[0];
      const localResult = await localForge.executeTool(action.name, action.arguments);
      expect(localResult.ok).toBe(true);
      expect(fs.readFileSync(path.join(repoRoot, "src", "app.mjs"), "utf8")).toContain('"updated"');

      const final = await pool.invokeForRole("developer", {
        costPolicy: "allow_paid", preferredProvider: "colab", system: "Test przepływu narzędzi", tools,
        messages: [
          ...initialMessages,
          { role: "assistant", content: proposal.content, toolCalls: proposal.toolCalls },
          { role: "tool", toolCallId: action.id, toolName: action.name, content: JSON.stringify(localResult) },
        ],
      });
      expect(final.content).toContain("wynik wykonania wrócił");
      expect(seenMessages[1].some((message) => message.role === "assistant" && message.tool_calls?.[0]?.id === "call_edit_local")).toBe(true);
      expect(seenMessages[1].some((message) => message.role === "tool" && message.tool_call_id === "call_edit_local" && message.content.includes('"ok":true'))).toBe(true);
    } finally {
      fs.rmSync(repoRoot, { recursive: true, force: true });
    }
  });
});
