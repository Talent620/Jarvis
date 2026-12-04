const fs = require("fs");
const path = require("path");
const { inside } = require("./workspace-tools.cjs");

const ALLOWED_COMMANDS = new Set(["node", "npx", "python", "python3", "uvx", "docker", "bun", "deno"]);
const BLOCKED_ENV_KEYS = new Set([
  "PATH",
  "ELECTRON_RUN_AS_NODE",
  "NODE_OPTIONS",
  "NODE_EXTRA_CA_CERTS",
  "NODE_TLS_REJECT_UNAUTHORIZED",
  "SSL_CERT_FILE",
  "LD_PRELOAD",
  "LD_LIBRARY_PATH",
  "LD_AUDIT",
  "GCONV_PATH",
  "DYLD_INSERT_LIBRARIES",
  "DYLD_LIBRARY_PATH",
  "PYTHONPATH",
  "PYTHONSTARTUP",
  "PYTHONHOME",
  "PYTHONUSERBASE",
  "PERL5OPT",
  "RUBYOPT",
  "GIT_SSH_COMMAND",
  "BASH_ENV",
  "ENV",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "ALL_PROXY",
  "NPM_CONFIG_REGISTRY",
  "NPM_CONFIG_USERCONFIG",
  "NODE_PATH",
  "DOCKER_HOST",
  "DOCKER_CONFIG",
  "PIP_INDEX_URL",
  "UV_INDEX_URL",
]);
const CONNECT_TIMEOUT = 20_000;
const CALL_TIMEOUT = 120_000;

function commandName(command) {
  return path.basename(String(command || "")).toLowerCase().replace(/\.(exe|cmd|bat)$/i, "");
}

function hasUnsafePreScriptNodeFlag(args) {
  let beforeScript = true;
  for (const a of args) {
    if (a === "--") {
      beforeScript = false;
      continue;
    }
    if (beforeScript && a.startsWith("-")) {
      if (
        /^(?:--eval|--print|--import|--require|--loader|--experimental-loader)(?:=|$)/i.test(a) ||
        /^-(?!-)[a-z0-9]*[epri]/i.test(a)
      ) {
        return true;
      }
    } else if (!a.startsWith("-")) {
      beforeScript = false;
    }
  }
  return false;
}

function cleanConfig(root, raw = {}) {
  const name = String(raw.name || "").trim().slice(0, 60);
  const command = String(raw.command || "").trim();
  if (!/^[a-z0-9 _.-]+$/i.test(name)) throw new Error("Nazwa serwera MCP jest nieprawidłowa.");
  if ((command.includes("/") || command.includes("\\")) && command !== process.execPath) {
    throw new Error("Ścieżki do zewnętrznych binarek w poleceniu MCP są zablokowane — podaj nazwę programu z PATH.");
  }
  const cmdBase = commandName(command);
  if (!ALLOWED_COMMANDS.has(cmdBase)) {
    throw new Error(`Program „${cmdBase || command}” nie znajduje się na allowliście MCP.`);
  }
  const args = Array.isArray(raw.args) ? raw.args.map(String).slice(0, 80) : [];
  if (args.some((arg) => arg.length > 4096 || /[\r\n\0]/.test(arg))) {
    throw new Error("Argument MCP jest zbyt długi lub nieprawidłowy.");
  }
  if (
    ((cmdBase === "node" || cmdBase === "bun") && hasUnsafePreScriptNodeFlag(args)) ||
    ((cmdBase === "python" || cmdBase === "python3") &&
      args.some((a) => (/^-[a-z0-9]*[ci]/i.test(a) && !a.startsWith("--")) || /^--command(?:=|$)/i.test(a))) ||
    (cmdBase === "deno" && args.some((a) => String(a).toLowerCase() === "eval")) ||
    (cmdBase === "npx" && args.some((a) => /^-(?!-)[a-z0-9]*c/i.test(a) || /^--call(?:=|$)/i.test(a)))
  ) {
    throw new Error("Flagi wykonywania kodu inline (-e/-c/eval) w serwerze MCP są zablokowane.");
  }
  const env = {};
  if (raw.env && typeof raw.env === "object" && !Array.isArray(raw.env)) {
    for (const [key, value] of Object.entries(raw.env).slice(0, 50)) {
      const upper = String(key || "").toUpperCase();
      if (BLOCKED_ENV_KEYS.has(upper)) {
        throw new Error(`Zmienna środowiskowa „${key}” jest zablokowana przez politykę bezpieczeństwa MCP.`);
      }
      if (/^[A-Z_][A-Z0-9_]*$/i.test(key) && String(value).length <= 10_000) env[key] = String(value);
    }
  }
  return {
    name,
    command,
    args,
    cwd: inside(root, raw.cwd || "."),
    env,
  };
}

function withTimeout(promise, timeout, message) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), timeout);
    }),
  ]).finally(() => clearTimeout(timer));
}

function createStdioMcpManager(options) {
  const root = path.resolve(options.root);
  const clients = new Map();
  const logDir = path.join(root, ".jarvis", "logs");
  fs.mkdirSync(logDir, { recursive: true });

  const audit = (action, server, ok, detail = "") => {
    const record = {
      at: new Date().toISOString(),
      transport: "stdio",
      action,
      server,
      ok,
      detail: String(detail || "").slice(0, 500),
    };
    fs.appendFileSync(path.join(logDir, "mcp.jsonl"), JSON.stringify(record) + "\n");
  };

  async function close(name) {
    const active = clients.get(name);
    if (!active) return { ok: true };
    clients.delete(name);
    try {
      await active.client.close();
      audit("disconnect", name, true);
      return { ok: true };
    } catch (error) {
      audit("disconnect", name, false, error?.message);
      return { ok: false, error: error?.message || String(error) };
    }
  }

  async function connect(rawConfig) {
    let config;
    try {
      config = cleanConfig(root, rawConfig);
      await close(config.name);
      const [{ Client }, { StdioClientTransport, getDefaultEnvironment }] = await Promise.all([
        import("@modelcontextprotocol/sdk/client/index.js"),
        import("@modelcontextprotocol/sdk/client/stdio.js"),
      ]);
      const transport = new StdioClientTransport({
        command: config.command,
        args: config.args,
        cwd: config.cwd,
        env: { ...getDefaultEnvironment(), ...config.env },
        stderr: "pipe",
      });
      const client = new Client({ name: "JARVIS", version: "2.0.0" }, { capabilities: {} });
      await withTimeout(client.connect(transport), CONNECT_TIMEOUT, "Serwer MCP nie odpowiedział podczas łączenia.");
      // Opróżniaj potok stderr w tle, aby gadatliwy serwer MCP nigdy nie zablokował się po zapełnieniu bufora 64 KB OS!
      if (transport.stderr && typeof transport.stderr.on === "function") {
        transport.stderr.on("data", () => {});
      }
      const listed = await withTimeout(client.listTools(), CONNECT_TIMEOUT, "Serwer MCP nie zwrócił listy narzędzi.");
      clients.set(config.name, { client, transport });
      const tools = Array.isArray(listed?.tools) ? listed.tools.map((tool) => ({
        name: String(tool.name || ""),
        description: String(tool.description || tool.name || ""),
        inputSchema: tool.inputSchema && typeof tool.inputSchema === "object"
          ? tool.inputSchema
          : { type: "object", properties: {} },
      })) : [];
      audit("connect", config.name, true, `${tools.length} tools`);
      return { ok: true, tools };
    } catch (error) {
      if (config?.name) await close(config.name);
      audit("connect", config?.name || String(rawConfig?.name || ""), false, error?.message);
      return { ok: false, error: error?.message || String(error), tools: [] };
    }
  }

  async function call(server, tool, args) {
    const active = clients.get(String(server || ""));
    if (!active) return { ok: false, error: "Serwer MCP nie jest połączony." };
    try {
      const result = await withTimeout(
        active.client.callTool({ name: String(tool || ""), arguments: args && typeof args === "object" ? args : {} }),
        CALL_TIMEOUT,
        "Narzędzie MCP przekroczyło limit czasu.",
      );
      audit("call", server, true, tool);
      return { ok: true, result };
    } catch (error) {
      audit("call", server, false, `${tool}: ${error?.message || error}`);
      return { ok: false, error: error?.message || String(error) };
    }
  }

  async function closeAll() {
    await Promise.all([...clients.keys()].map(close));
  }

  return { connect, call, close, closeAll };
}

module.exports = { ALLOWED_COMMANDS, cleanConfig, createStdioMcpManager };
