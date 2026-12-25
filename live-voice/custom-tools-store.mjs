/**
 * JARVIS — Wspólny, trwały magazyn samorozszerzalnych narzędzi (`custom-tools.json`, chmod 0600).
 *
 * ZERO `eval`, ZERO `new Function`, pełna ochrona SSRF dla trybu `http_json`
 * (tylko publiczne `https://`, zakaz IP prywatnych/loopback/link-local, timeout 4,5 s, limit 32 KB).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const DEFAULT_CUSTOM_TOOLS_PATH = path.join(
  os.homedir(),
  ".config",
  "jarvis-ai-assistant",
  "custom-tools.json",
);

const UNSAFE_EXPR_RE =
  /(?:<script\b|javascript:|eval\s*\(|new\s+Function|__proto__|constructor|window\.|globalThis\.|process\.)/i;

const PRIVATE_HOST_RE =
  /^(?:localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[::1\]|172\.(?:1[6-9]|2\d|3[01])\.|.*\.local$|.*\.internal$)/i;

export function sanitizeSlug(raw) {
  return (
    String(raw || "custom")
      .toLowerCase()
      .replace(/[ą]/g, "a")
      .replace(/[ć]/g, "c")
      .replace(/[ę]/g, "e")
      .replace(/[ł]/g, "l")
      .replace(/[ń]/g, "n")
      .replace(/[ó]/g, "o")
      .replace(/[ś]/g, "s")
      .replace(/[źż]/g, "z")
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "funkcja"
  );
}

/**
 * Bezpieczny ewaluator wyrażeń matematycznych (+ - * / ^ nawiasy oraz zmienne).
 */
export function safeEvaluateMathFormula(expr, vars = {}) {
  const clean = String(expr || "").trim();
  if (!clean || UNSAFE_EXPR_RE.test(clean)) {
    return { ok: false, error: "Wyrażenie zawiera niedozwolone znaki lub jest puste." };
  }
  const tokens = [];
  let i = 0;
  while (i < clean.length) {
    const ch = clean[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = "";
      while (i < clean.length && /[0-9.]/.test(clean[i])) {
        numStr += clean[i];
        i += 1;
      }
      const n = Number(numStr);
      if (!Number.isFinite(n)) return { ok: false, error: `Nieprawidłowa liczba: ${numStr}` };
      tokens.push({ type: "num", val: String(n) });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let ident = "";
      while (i < clean.length && /[a-zA-Z0-9_]/.test(clean[i])) {
        ident += clean[i];
        i += 1;
      }
      const val = Object.prototype.hasOwnProperty.call(vars, ident) ? vars[ident] : NaN;
      if (!Number.isFinite(val)) {
        return { ok: false, error: `Brak wartości liczbowej zmiennej „${ident}”.` };
      }
      tokens.push({ type: "num", val: String(val) });
      continue;
    }
    if (ch === "+" || ch === "-" || ch === "*" || ch === "/" || ch === "^") {
      tokens.push({ type: "op", val: ch });
      i += 1;
      continue;
    }
    if (ch === "(" || ch === ")") {
      tokens.push({ type: "paren", val: ch });
      i += 1;
      continue;
    }
    return { ok: false, error: `Niedozwolony symbol w formule: ${ch}` };
  }

  let pos = 0;
  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++];

  const parseExpr = () => {
    let left = parseTerm();
    while (peek() && peek().type === "op" && (peek().val === "+" || peek().val === "-")) {
      const op = consume().val;
      const right = parseTerm();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  };
  const parseTerm = () => {
    let left = parsePower();
    while (peek() && peek().type === "op" && (peek().val === "*" || peek().val === "/")) {
      const op = consume().val;
      const right = parsePower();
      if (op === "/") {
        if (right === 0) throw new Error("Dzielenie przez zero");
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  };
  const parsePower = () => {
    const base = parseFactor();
    if (peek() && peek().type === "op" && peek().val === "^") {
      consume();
      const exp = parsePower();
      return Math.pow(base, exp);
    }
    return base;
  };
  const parseFactor = () => {
    const tok = peek();
    if (!tok) throw new Error("Nieoczekiwany koniec wyrażenia");
    if (tok.type === "op" && (tok.val === "-" || tok.val === "+")) {
      consume();
      const v = parseFactor();
      return tok.val === "-" ? -v : v;
    }
    if (tok.type === "paren" && tok.val === "(") {
      consume();
      const v = parseExpr();
      const close = consume();
      if (!close || close.val !== ")") throw new Error("Brak zamykającego nawiasu");
      return v;
    }
    if (tok.type === "num") {
      consume();
      return Number(tok.val);
    }
    throw new Error(`Nieoczekiwany token: ${tok.val}`);
  };

  try {
    const result = parseExpr();
    if (pos < tokens.length) {
      return { ok: false, error: `Nieoczekiwany znak na końcu formuły: ${tokens[pos].val}` };
    }
    if (!Number.isFinite(result)) return { ok: false, error: "Wynik nie jest skończoną liczbą." };
    return { ok: true, value: Math.round(result * 1000000) / 1000000 };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export function validatePublicHttpsUrl(rawUrl) {
  let u;
  try {
    u = new URL(String(rawUrl || "").trim());
  } catch {
    return { ok: false, error: "Nieprawidłowy adres URL." };
  }
  if (u.protocol !== "https:") {
    return { ok: false, error: "Tryb http_json akceptuje wyłącznie publiczne adresy HTTPS." };
  }
  if (u.username || u.password) {
    return { ok: false, error: "Adres URL nie może zawierać poświadczeń." };
  }
  const host = u.hostname.toLowerCase();
  if (!host || PRIVATE_HOST_RE.test(host)) {
    return { ok: false, error: `Zablokowano adres prywatny/lokalny (ochrona SSRF): ${host}` };
  }
  return { ok: true, url: u.toString() };
}

function extractJsonPath(data, jsonPath) {
  const clean = String(jsonPath || "").trim();
  if (!clean) return data;
  const parts = clean.split(".").filter(Boolean);
  let cur = data;
  for (const part of parts) {
    if (cur === null || cur === undefined) return undefined;
    if (part === "__proto__" || part === "constructor" || part === "prototype") return undefined;
    if (Array.isArray(cur) && /^\d+$/.test(part)) {
      cur = cur[Number(part)];
    } else if (typeof cur === "object" && Object.prototype.hasOwnProperty.call(cur, part)) {
      cur = cur[part];
    } else {
      return undefined;
    }
  }
  return cur;
}

function atomicWriteJson0600(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const fd = fs.openSync(tmp, "w", 0o600);
  try {
    fs.writeFileSync(fd, JSON.stringify(data, null, 2), "utf8");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, filePath);
  if (process.platform !== "win32") {
    try {
      fs.chmodSync(filePath, 0o600);
    } catch {
      /* ignore */
    }
  }
}

export function createCustomToolsStore({ filePath = DEFAULT_CUSTOM_TOOLS_PATH, fetchImpl = fetch } = {}) {
  function list() {
    try {
      if (!fs.existsSync(filePath)) return [];
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveAll(items) {
    atomicWriteJson0600(filePath, items.slice(0, 60));
  }

  function findByNameOrId(nameOrId) {
    const clean = String(nameOrId || "").trim().toLowerCase();
    return list().find(
      (item) =>
        String(item.id || "").toLowerCase() === clean ||
        String(item.toolName || "").toLowerCase() === clean ||
        String(item.name || "").toLowerCase() === clean,
    );
  }

  async function runSpec(spec, input = {}, { skipNetworkTest = false } = {}) {
    if (!spec || typeof spec !== "object") {
      return { ok: false, output: "Brak definicji narzędzia." };
    }
    if (spec.mode === "formula" && spec.formulaExpr) {
      const vars = {};
      const inputs = Array.isArray(spec.inputs) ? spec.inputs : [];
      for (const inp of inputs) {
        const raw = input[inp.name] !== undefined ? input[inp.name] : 1;
        const n = Number(String(raw).replace(",", "."));
        vars[inp.name] = Number.isFinite(n) ? n : 1;
      }
      for (const [k, v] of Object.entries(input || {})) {
        if (!Object.prototype.hasOwnProperty.call(vars, k)) {
          const n = Number(String(v).replace(",", "."));
          if (Number.isFinite(n)) vars[k] = n;
        }
      }
      const res = safeEvaluateMathFormula(spec.formulaExpr, vars);
      if (!res.ok) return { ok: false, output: `Błąd formuły (${spec.name}): ${res.error}` };
      return {
        ok: true,
        output: `[${spec.name}] ${spec.formulaExpr} = ${res.value} (dane: ${JSON.stringify(vars)})`,
        value: res.value,
      };
    }

    if (spec.mode === "workflow" && Array.isArray(spec.workflowSteps) && spec.workflowSteps.length > 0) {
      const query = String(input.query || "").trim();
      const header = query ? `[${spec.name} · Cel: ${query}]` : `[${spec.name}]`;
      return {
        ok: true,
        output: `${header}\n${spec.workflowSteps.map((st, idx) => `${idx + 1}. ${st}`).join("\n")}`,
      };
    }

    if (spec.mode === "http_json") {
      let targetUrl = String(spec.httpUrl || "").trim();
      for (const [k, v] of Object.entries(input || {})) {
        targetUrl = targetUrl.split(`{{${k}}}`).join(encodeURIComponent(String(v ?? "")));
      }
      const check = validatePublicHttpsUrl(targetUrl);
      if (!check.ok) return { ok: false, output: check.error };
      if (skipNetworkTest) {
        return { ok: true, output: `[${spec.name}] Zweryfikowano URL HTTPS (${check.url}).` };
      }
      try {
        const res = await fetchImpl(check.url, {
          method: "GET",
          redirect: "manual",
          signal: AbortSignal.timeout(4500),
          headers: { accept: "application/json,text/plain;q=0.9,*/*;q=0.5" },
        });
        if (!res.ok) {
          return { ok: false, output: `[${spec.name}] Serwer zwrócił HTTP ${res.status}.` };
        }
        const rawText = (await res.text()).slice(0, 32_768);
        let output = rawText;
        try {
          const parsed = JSON.parse(rawText);
          const picked = extractJsonPath(parsed, spec.jsonPath);
          output =
            picked === undefined
              ? rawText.slice(0, 600)
              : typeof picked === "object"
                ? JSON.stringify(picked).slice(0, 600)
                : String(picked);
        } catch {
          output = rawText.slice(0, 600);
        }
        return { ok: true, output: `[${spec.name}] ${output}` };
      } catch (err) {
        return {
          ok: false,
          output: `[${spec.name}] Błąd pobrania danych: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }

    let txt = String(spec.templateOutput || `${spec.name}: wykonano pomyślnie.`);
    for (const [k, v] of Object.entries(input || {})) {
      txt = txt.split(`{{${k}}}`).join(String(v ?? ""));
    }
    return { ok: true, output: txt };
  }

  async function upsert(params = {}) {
    const name = String(params.name || "").trim();
    const description = String(params.description || "").trim();
    if (name.length < 2 || description.length < 4) {
      return { ok: false, error: "Podaj czytelną nazwę oraz krótki opis działania narzędzia." };
    }
    const combined = `${name} ${description} ${params.formulaExpr || ""} ${params.templateOutput || ""} ${params.httpUrl || ""}`;
    if (UNSAFE_EXPR_RE.test(combined)) {
      return { ok: false, error: "Odrzucono niebezpieczny kod (eval / script / prototype pollution)." };
    }
    const slug = sanitizeSlug(name).slice(0, 42);
    const id = params.id ? String(params.id) : `custom-${slug.split("_").join("-")}`;
    const toolName = params.toolName ? String(params.toolName) : `custom_${slug}`;
    const mode =
      params.mode ||
      (params.httpUrl
        ? "http_json"
        : params.formulaExpr
          ? "formula"
          : Array.isArray(params.workflowSteps) && params.workflowSteps.length
            ? "workflow"
            : "template");

    if (mode === "http_json") {
      const check = validatePublicHttpsUrl(String(params.httpUrl || "").replace(/\{\{[^}]+\}\}/g, "test"));
      if (!check.ok) return { ok: false, error: check.error };
    }

    const inputs =
      Array.isArray(params.inputs) && params.inputs.length > 0
        ? params.inputs
        : mode === "formula"
          ? [{ name: "x", description: "Wartość wejściowa x", required: false }]
          : [{ name: "query", description: "Treść / parametr zadania", required: false }];

    const spec = {
      id,
      toolName,
      name,
      domain: params.domain || "automation",
      description,
      mode,
      ...(params.formulaExpr ? { formulaExpr: String(params.formulaExpr) } : {}),
      ...(params.httpUrl ? { httpUrl: String(params.httpUrl) } : {}),
      ...(params.jsonPath ? { jsonPath: String(params.jsonPath) } : {}),
      ...(params.templateOutput ? { templateOutput: String(params.templateOutput) } : {}),
      ...(Array.isArray(params.workflowSteps) ? { workflowSteps: params.workflowSteps.map(String) } : {}),
      inputs,
      createdAt: params.createdAt || Date.now(),
      enabled: params.enabled !== false,
    };

    const sampleInput = {};
    for (const inp of inputs) sampleInput[inp.name] = mode === "formula" ? 10 : "test";
    const dryRun = await runSpec(spec, sampleInput, { skipNetworkTest: true });
    if (!dryRun.ok) return { ok: false, error: dryRun.output };

    const next = list().filter((c) => c.toolName !== toolName && c.id !== id);
    next.unshift(spec);
    saveAll(next);
    return { ok: true, spec, testOutput: dryRun.output };
  }

  async function run(nameOrId, input = {}) {
    const found = findByNameOrId(nameOrId);
    if (!found) return { ok: false, output: `Nie znaleziono własnego narzędzia „${nameOrId}”.` };
    return runSpec(found, input);
  }

  function remove(nameOrId) {
    const all = list();
    const clean = String(nameOrId || "").trim().toLowerCase();
    const next = all.filter(
      (c) =>
        String(c.id || "").toLowerCase() !== clean &&
        String(c.toolName || "").toLowerCase() !== clean,
    );
    if (next.length === all.length) return { ok: false, message: `Nie znaleziono narzędzia „${nameOrId}”.` };
    saveAll(next);
    return { ok: true, message: `Usunięto własne narzędzie „${nameOrId}”.` };
  }

  return {
    filePath,
    list,
    findByNameOrId,
    upsert,
    run,
    remove,
    runSpec,
  };
}
