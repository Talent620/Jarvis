/**
 * JARVIS SOVEREIGN NEXUS v5.0 — Silnik Samorozwoju Funkcji (`selfCapabilityBuilder.ts`).
 *
 * Pozwala JARVIS-owi na prośbę właściciela utworzyć, przetestować, zapisać i od razu aktywować
 * nową umiejętność (kalkulator formuł, szablon odpowiedzi lub workflow wielokrokowy),
 * bez użycia `eval` ani `new Function`, z ochroną wbudowanych narzędzi.
 * 100% ES2019 safe.
 */
import { buildSkillPackage, removeSkill, type SkillDomain } from "./skillsManager";
import type { ToolDef } from "./tools";

export type CapabilityExecutionMode = "formula" | "template" | "workflow" | "http_json";

export interface DynamicCapabilityInput {
  name: string;
  description: string;
  required?: boolean;
}

export interface DynamicCapabilitySpec {
  id: string;
  toolName: string;
  name: string;
  domain: SkillDomain;
  description: string;
  mode: CapabilityExecutionMode;
  formulaExpr?: string;
  templateOutput?: string;
  workflowSteps?: string[];
  httpUrl?: string;
  jsonPath?: string;
  inputs: DynamicCapabilityInput[];
  createdAt: number;
  enabled: boolean;
}

export type DynamicToolExecutor = (input: Record<string, unknown>) => Promise<string> | string;
export type DynamicRegisterFn = (def: ToolDef, run: DynamicToolExecutor, opts?: { replace?: boolean }) => void;

const STORAGE_KEY = "jarvis.dynamicCapabilities.v1";
const UNSAFE_EXPR_RE = /(?:<script\b|javascript:|eval\s*\(|new\s+Function|__proto__|constructor|window\.|globalThis\.|process\.)/i;

function sanitizeSlug(raw: string): string {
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
 * Bezpieczny, deterministyczny parser i ewaluator wyrażeń matematycznych (+ - * / ^ nawiasy oraz zmienne).
 * Nie używa eval ani new Function — 100% bezpieczny przed wstrzyknięciem kodu.
 */
export function safeEvaluateMathFormula(expr: string, vars: Record<string, number> = {}): { ok: boolean; value?: number; error?: string } {
  const clean = String(expr || "").trim();
  if (!clean || UNSAFE_EXPR_RE.test(clean)) {
    return { ok: false, error: "Wyrażenie zawiera niedozwolone znaki lub jest puste." };
  }

  // Tokenizacja liczb, zmiennych, operatorów i nawiasów
  const tokens: Array<{ type: "num" | "op" | "paren"; val: string }> = [];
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

  const parseExpr = (): number => {
    let left = parseTerm();
    while (peek() && peek()!.type === "op" && (peek()!.val === "+" || peek()!.val === "-")) {
      const op = consume().val;
      const right = parseTerm();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parsePower();
    while (peek() && peek()!.type === "op" && (peek()!.val === "*" || peek()!.val === "/")) {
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

  const parsePower = (): number => {
    const base = parseFactor();
    if (peek() && peek()!.type === "op" && peek()!.val === "^") {
      consume();
      const exp = parsePower();
      return Math.pow(base, exp);
    }
    return base;
  };

  const parseFactor = (): number => {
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

export function listDynamicCapabilities(): DynamicCapabilitySpec[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveDynamicCapabilities(list: DynamicCapabilitySpec[]): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    }
  } catch {
    /* ignore */
  }
}

function validateSafePublicHttpsUrl(rawUrl: string): { ok: boolean; error?: string } {
  const s = String(rawUrl || "").trim();
  if (!/^https:\/\//i.test(s)) {
    return { ok: false, error: "Tryb http_json akceptuje wyłącznie publiczne adresy HTTPS." };
  }
  if (/^https:\/\/(?:localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[::1\]|172\.(?:1[6-9]|2\d|3[01])\.)/i.test(s)) {
    return { ok: false, error: "Zablokowano prywatny/lokalny adres URL (ochrona SSRF)." };
  }
  return { ok: true };
}

function syncSpecToLocalBridge(spec: DynamicCapabilitySpec): void {
  if (typeof fetch !== "function" || typeof window === "undefined") return;
  try {
    void fetch("http://127.0.0.1:3230/api/custom-tools", {
      method: "POST",
      headers: { "content-type": "application/json", "X-Live-Client": "jarvis-ui" },
      body: JSON.stringify(spec),
    }).catch(() => { /* serwer :3230 może być chwilowo wyłączony */ });
  } catch {
    /* ignore */
  }
}

function executeDynamicSpec(spec: DynamicCapabilitySpec, input: Record<string, unknown>): string {
  if (spec.mode === "http_json" && spec.httpUrl) {
    let url = String(spec.httpUrl || "").trim();
    for (const k of Object.keys(input)) {
      url = url.split(`{{${k}}}`).join(encodeURIComponent(String(input[k] ?? "")));
    }
    const chk = validateSafePublicHttpsUrl(url);
    if (!chk.ok) return `Błąd http_json (${spec.name}): ${chk.error}`;
    return `[${spec.name}] Gotowe zapytanie HTTPS: ${url}${spec.jsonPath ? ` (pole: ${spec.jsonPath})` : ""}`;
  }

  if (spec.mode === "formula" && spec.formulaExpr) {
    const vars: Record<string, number> = {};
    for (let i = 0; i < spec.inputs.length; i++) {
      const k = spec.inputs[i].name;
      const numVal = Number(String(input[k] !== undefined ? input[k] : 1).replace(",", "."));
      vars[k] = Number.isFinite(numVal) ? numVal : 1;
    }
    for (const k of Object.keys(input)) {
      if (!Object.prototype.hasOwnProperty.call(vars, k)) {
        const numVal = Number(String(input[k]).replace(",", "."));
        if (Number.isFinite(numVal)) vars[k] = numVal;
      }
    }
    const res = safeEvaluateMathFormula(spec.formulaExpr, vars);
    if (!res.ok) return `Błąd formuły (${spec.name}): ${res.error}`;
    return `[${spec.name}] Formuła \`${spec.formulaExpr}\` = ${res.value} (dane: ${JSON.stringify(vars)})`;
  }

  if (spec.mode === "workflow" && Array.isArray(spec.workflowSteps) && spec.workflowSteps.length > 0) {
    const query = String(input.query || "").trim();
    const header = query ? `[${spec.name} · Cel: ${query}]` : `[${spec.name}]`;
    return `${header}\n${spec.workflowSteps.map((st, idx) => `${idx + 1}. ${st}`).join("\n")}`;
  }

  let txt = String(spec.templateOutput || `${spec.name}: wykonano pomyślnie.`);
  for (const k of Object.keys(input)) {
    const val = String(input[k] ?? "");
    txt = txt.split(`{{${k}}}`).join(val);
  }
  return txt;
}

export function registerCapabilityIntoTools(spec: DynamicCapabilitySpec, registerFn: DynamicRegisterFn): boolean {
  if (!spec.enabled) return false;
  const props: Record<string, { type: "string" | "number"; description: string }> = {};
  const required: string[] = [];

  for (let i = 0; i < spec.inputs.length; i++) {
    const inp = spec.inputs[i];
    props[inp.name] = {
      type: spec.mode === "formula" ? "number" : "string",
      description: inp.description || inp.name,
    };
    if (inp.required) required.push(inp.name);
  }
  if (Object.keys(props).length === 0) {
    props.query = { type: "string", description: "Parametr wejściowy funkcji" };
  }

  const def: ToolDef = {
    name: spec.toolName,
    description: `[Dodana funkcja] ${spec.name}: ${spec.description}`,
    input_schema: {
      type: "object",
      properties: props,
      ...(required.length ? { required } : {}),
    },
  };

  registerFn(
    def,
    async (rawInput) => {
      const inp = rawInput && typeof rawInput === "object" ? (rawInput as Record<string, unknown>) : {};
      if (spec.mode === "http_json" && typeof fetch === "function") {
        let targetUrl = String(spec.httpUrl || "").trim();
        for (const k of Object.keys(inp)) {
          targetUrl = targetUrl.split(`{{${k}}}`).join(encodeURIComponent(String(inp[k] ?? "")));
        }
        const chk = validateSafePublicHttpsUrl(targetUrl);
        if (!chk.ok) return `Błąd (${spec.name}): ${chk.error}`;
        try {
          const bridgeRes = await fetch("http://127.0.0.1:3230/api/custom-tools/run", {
            method: "POST",
            headers: { "content-type": "application/json", "X-Live-Client": "jarvis-ui" },
            body: JSON.stringify({ toolName: spec.toolName, input: inp }),
          });
          if (bridgeRes.ok) {
            const j = (await bridgeRes.json()) as { output?: string };
            if (j && j.output) return j.output;
          }
        } catch {
          /* fallback poniżej */
        }
      }
      return executeDynamicSpec(spec, inp);
    },
    { replace: true },
  );
  return true;
}

/**
 * Tworzy, testuje, zapisuje trwale i aktywuje w JARVIS-ie nową funkcję/umiejętność.
 */
export function createAndInstallDynamicCapability(
  params: {
    name: string;
    description: string;
    domain?: SkillDomain;
    mode?: CapabilityExecutionMode;
    formulaExpr?: string;
    templateOutput?: string;
    workflowSteps?: string[];
    httpUrl?: string;
    jsonPath?: string;
    inputs?: DynamicCapabilityInput[];
  },
  deps: { registerFn?: DynamicRegisterFn } = {},
): { ok: boolean; spec?: DynamicCapabilitySpec; testOutput?: string; error?: string } {
  const name = String(params.name || "").trim();
  const description = String(params.description || "").trim();
  if (name.length < 2 || description.length < 4) {
    return { ok: false, error: "Podaj czytelną nazwę oraz krótki opis działania nowej funkcji." };
  }
  const combined = `${name} ${description} ${params.formulaExpr || ""} ${params.templateOutput || ""} ${params.httpUrl || ""}`;
  if (UNSAFE_EXPR_RE.test(combined)) {
    return { ok: false, error: "Odrzucono niebezpieczny kod (eval / script / prototype pollution)." };
  }

  const slug = sanitizeSlug(name).slice(0, 42);
  const id = `custom-${slug.split("_").join("-")}`;
  const toolName = `custom_${slug}`;
  const mode: CapabilityExecutionMode =
    params.mode ||
    (params.httpUrl ? "http_json" : params.formulaExpr ? "formula" : params.workflowSteps?.length ? "workflow" : "template");

  if (mode === "http_json") {
    const chk = validateSafePublicHttpsUrl(String(params.httpUrl || "").replace(/\{\{[^}]+\}\}/g, "test"));
    if (!chk.ok) return { ok: false, error: chk.error };
  }

  const inputs = Array.isArray(params.inputs) && params.inputs.length > 0
    ? params.inputs
    : mode === "formula"
      ? [{ name: "x", description: "Wartość wejściowa x", required: false }]
      : [{ name: "query", description: "Treść / parametr zadania", required: false }];

  const spec: DynamicCapabilitySpec = {
    id,
    toolName,
    name,
    domain: params.domain || "automation",
    description,
    mode,
    formulaExpr: params.formulaExpr,
    templateOutput: params.templateOutput || `${name}: wykonano dla „{{query}}”.`,
    workflowSteps: params.workflowSteps,
    httpUrl: params.httpUrl,
    jsonPath: params.jsonPath,
    inputs,
    createdAt: Date.now(),
    enabled: true,
  };

  // Próbne uruchomienie przed rejestracją (walidacja end-to-end)
  const testInput: Record<string, unknown> = {};
  for (let i = 0; i < inputs.length; i++) {
    testInput[inputs[i].name] = mode === "formula" ? 10 : "test";
  }
  const testOutput = executeDynamicSpec(spec, testInput);
  if (/^Błąd (?:formuły|http_json)/i.test(testOutput)) {
    return { ok: false, error: testOutput };
  }

  // Zapis do Skills Manager + LocalStorage + mostek lokalny :3230
  buildSkillPackage({
    id,
    name,
    domain: spec.domain,
    description,
    requiredTools: [toolName],
    riskLevel: "LOCAL_REVERSIBLE",
  });

  const existing = listDynamicCapabilities().filter((c) => c.toolName !== toolName);
  existing.unshift(spec);
  saveDynamicCapabilities(existing.slice(0, 50));
  syncSpecToLocalBridge(spec);

  if (deps.registerFn) {
    registerCapabilityIntoTools(spec, deps.registerFn);
  }

  return { ok: true, spec, testOutput };
}

export function testDynamicCapability(toolName: string, sampleInput: Record<string, unknown> = {}): { ok: boolean; output: string } {
  const found = listDynamicCapabilities().find((c) => c.toolName === toolName || c.id === toolName);
  if (!found) return { ok: false, output: `Nie znaleziono funkcji „${toolName}”.` };
  return { ok: true, output: executeDynamicSpec(found, sampleInput) };
}

export function removeDynamicCapability(
  toolNameOrId: string,
  unregisterFn?: (name: string) => boolean,
): { ok: boolean; message: string } {
  const all = listDynamicCapabilities();
  const target = all.find((c) => c.toolName === toolNameOrId || c.id === toolNameOrId);
  if (!target) {
    return { ok: false, message: `Nie znaleziono dodanej funkcji „${toolNameOrId}”.` };
  }
  const next = all.filter((c) => c.toolName !== target.toolName);
  saveDynamicCapabilities(next);
  if (unregisterFn) unregisterFn(target.toolName);
  removeSkill(target.id);
  return { ok: true, message: `Usunięto dodaną funkcję „${target.name}” (${target.toolName}).` };
}

export function hydrateDynamicCapabilities(registerFn: DynamicRegisterFn): number {
  const list = listDynamicCapabilities();
  let count = 0;
  for (let i = 0; i < list.length; i++) {
    if (registerCapabilityIntoTools(list[i], registerFn)) count += 1;
  }
  return count;
}
