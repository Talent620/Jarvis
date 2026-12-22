import { fetchTimeout, fetchWithConnectTimeout } from "../http";
import type { AskCtx, JarvisReply } from "./types";

interface OllamaMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  images?: string[];
  tool_calls?: { function: { name: string; arguments: Record<string, unknown> | string } }[];
  tool_name?: string;
}

/**
 * Przybliżenie kosztu tekstu i schematów, nie tokenizer danego modelu. Obrazy mają
 * osobny zapas: rozmiar base64 nie odzwierciedla liczby tokenów wizyjnych.
 */
function estimateTokens(value: unknown): number {
  const json = JSON.stringify(value);
  const bytes = new TextEncoder().encode(json).length;
  return Math.ceil(bytes / 2.5);
}

/** Usuwa wyłącznie najstarsze pełne tury, nigdy bieżącej wiadomości ani wywołań narzędzi. */
export function fitOllamaHistory(
  messages: OllamaMessage[], tools: unknown[], numCtx: number, numPredict?: number,
): OllamaMessage[] {
  const context = Number.isFinite(numCtx) && numCtx > 0 ? Math.floor(numCtx) : 4096;
  const reserve = Math.min(Math.max(256, numPredict && numPredict > 0 ? numPredict : 512), Math.floor(context / 2));
  const budget = Math.max(0, context - reserve);
  const out = messages.slice();
  const cost = () => {
    let images = 0;
    const textOnly = out.map(({ images: imgs, ...rest }) => { images += imgs?.length || 0; return rest; });
    return estimateTokens(textOnly) + estimateTokens(tools) + images * 1024 + out.length * 8;
  };
  // Po systemie zostawiamy ostatnią turę użytkownika wraz z odpowiedziami narzędzi.
  while (cost() > budget) {
    const latestUser = out.reduce((last, m, i) => m.role === "user" ? i : last, -1);
    if (latestUser <= 1) break;
    const nextUser = out.findIndex((m, i) => i > 1 && m.role === "user");
    if (nextUser < 0 || nextUser > latestUser) break;
    out.splice(1, nextUser - 1);
  }
  return out;
}

const emptyOllamaUntil = new Map<string, number>();

function normOllamaKey(base: string): string {
  return String(base || "").trim().replace(/\/+$/, "").toLowerCase();
}

/** Oznacza serwer Ollamy jako tymczasowo pusty (0 zainstalowanych modeli), żeby router nie blokował odpowiedzi. */
export function markOllamaEmpty(base: string, ttlMs = 120_000): void {
  const k = normOllamaKey(base);
  if (!k) return;
  emptyOllamaUntil.set(k, Date.now() + Math.max(10_000, ttlMs));
}

export function clearOllamaEmpty(base: string): void {
  const k = normOllamaKey(base);
  if (!k) return;
  emptyOllamaUntil.delete(k);
}

export function isOllamaConfirmedEmpty(base?: string): boolean {
  const k = normOllamaKey(base || "");
  if (!k) return false;
  const until = emptyOllamaUntil.get(k);
  if (!until) return false;
  if (Date.now() > until) {
    emptyOllamaUntil.delete(k);
    return false;
  }
  return true;
}

const OLLAMA_EMBED_RE = /(?:^|[-_/:])(embed|embedding|minilm|bge-|e5-|nomic-embed|mxbai-embed)/i;

function pickPreferredOllamaModel(candidates: string[], requestedModel: string): string | null {
  const usable = candidates.filter((m) => m && !OLLAMA_EMBED_RE.test(m));
  if (!usable.length) return null;
  const reqLow = String(requestedModel || "").toLowerCase();
  const family = reqLow.split(":")[0].replace(/[0-9.]+$/g, "");
  if (family.length >= 3) {
    const sameFam = usable.find((m) => m.toLowerCase().startsWith(family));
    if (sameFam) return sameFam;
  }
  const preferredOrder = ["qwen", "bielik", "llama", "mistral", "gemma", "deepseek", "phi"];
  for (const pref of preferredOrder) {
    const hit = usable.find((m) => m.toLowerCase().includes(pref));
    if (hit) return hit;
  }
  return usable[0];
}

async function resolveInstalledOllamaModel(
  base: string,
  requestedModel: string,
  signal?: AbortSignal,
): Promise<{ fallbackModel: string | null; installed: string[] }> {
  const running: string[] = [];
  const tagged: string[] = [];
  try {
    const psRes = await fetchTimeout(`${base}/api/ps`, { method: "GET", signal }, 3500);
    if (psRes.ok) {
      const psData = (await psRes.json().catch(() => null)) as { models?: Array<{ name?: string; model?: string }> } | null;
      for (const m of psData?.models || []) {
        const nm = String(m?.name || m?.model || "").trim();
        if (nm && !running.includes(nm)) running.push(nm);
      }
    }
  } catch { /* ignore */ }
  try {
    const tagsRes = await fetchTimeout(`${base}/api/tags`, { method: "GET", signal }, 4500);
    if (tagsRes.ok) {
      const tagsData = (await tagsRes.json().catch(() => null)) as { models?: Array<{ name?: string; model?: string }> } | null;
      for (const m of tagsData?.models || []) {
        const nm = String(m?.name || m?.model || "").trim();
        if (nm && !tagged.includes(nm)) tagged.push(nm);
      }
    }
  } catch { /* ignore */ }

  const installed = Array.from(new Set([...running, ...tagged]));
  if (installed.length === 0) {
    markOllamaEmpty(base);
  } else {
    clearOllamaEmpty(base);
  }
  const runningPick = pickPreferredOllamaModel(running, requestedModel);
  const fallbackModel = runningPick || pickPreferredOllamaModel(installed, requestedModel);
  return { fallbackModel, installed };
}

/** Natywne API Ollamy: respektuje think=false, wspiera narzędzia i auto-naprawia brakujący model (404 → /api/tags). */
export async function askOllamaNative(
  ctx: AskCtx,
  config: { base: string; think: boolean; options: Record<string, number> },
): Promise<JarvisReply> {
  const execTool = async (name: string, input: unknown): Promise<string> => {
    if (ctx.signal?.aborted) throw new Error("aborted");
    const fn = ctx.runTool ?? (await import("../tools")).runTool;
    return fn(name, input);
  };

  let activeModel = ctx.model;
  let triedModelResolve = false;

  // Metadane modelu muszą potwierdzać obsługę obrazu. Bez tego model tekstowy
  // mógłby odpowiedzieć na podstawie samej historii i udawać analizę ekranu.
  if (ctx.history.some((message) => !!message.image)) {
    let capabilities: unknown;
    try {
      const r = await fetchTimeout(`${config.base}/api/show`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: activeModel }),
        signal: ctx.signal,
      }, 15000);
      if (r.ok) {
        capabilities = (await r.json() as { capabilities?: unknown }).capabilities;
      } else if (r.status === 404) {
        triedModelResolve = true;
        const { fallbackModel } = await resolveInstalledOllamaModel(config.base, activeModel, ctx.signal);
        if (fallbackModel && fallbackModel !== activeModel) {
          activeModel = fallbackModel;
          const r2 = await fetchTimeout(`${config.base}/api/show`, {
            method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ model: activeModel }),
            signal: ctx.signal,
          }, 15000);
          if (r2.ok) capabilities = (await r2.json() as { capabilities?: unknown }).capabilities;
        }
      }
    } catch { /* brak potwierdzenia — nie przekazuj obrazu */ }
    if (!Array.isArray(capabilities) || !capabilities.includes("vision")) {
      throw new Error("Nie mogę potwierdzić obsługi obrazów przez ten model Ollamy. Wybierz zainstalowany model wizyjny i sprawdź jego możliwości w Ollamie.");
    }
  }
  const messages: OllamaMessage[] = [
    { role: "system", content: ctx.system },
    ...ctx.history.map((message) => ({
      role: message.role,
      content: message.content,
      ...(message.image ? { images: [message.image.data] } : {}),
    } as OllamaMessage)),
  ];
  const tools = ctx.tools.map((def) => ({
    type: "function",
    function: { name: def.name, description: def.description, parameters: def.input_schema },
  }));
  const used = new Set<string>();
  let inputTokens = 0;
  let outputTokens = 0;
  let useTools = tools.length > 0;
  let retriedTransient = false;

  for (let guard = 0; guard < 8; guard += 1) {
    if (ctx.signal?.aborted) throw new Error("aborted");
    let response: Response;
    const waitRetry = (ms: number) =>
      new Promise<void>((resolve, reject) => {
        if (ctx.signal?.aborted) { reject(new Error("aborted")); return; }
        const onAbort = () => { clearTimeout(t); reject(new Error("aborted")); };
        const t = setTimeout(() => { ctx.signal?.removeEventListener("abort", onAbort); resolve(); }, ms);
        ctx.signal?.addEventListener("abort", onAbort, { once: true });
      });

    const reqBodyJson = JSON.stringify({
      model: activeModel,
      messages: fitOllamaHistory(messages, useTools ? tools : [], config.options.num_ctx ?? 4096, config.options.num_predict),
      stream: false,
      think: config.think,
      keep_alive: "30m",
      options: config.options,
      ...(useTools ? { tools } : {}),
    });

    try {
      response = ctx.connectTimeoutMs && ctx.connectTimeoutMs > 0
        ? await fetchWithConnectTimeout(
            `${config.base}/api/chat`,
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              signal: ctx.signal,
              body: reqBodyJson,
              connectTimeoutMs: ctx.connectTimeoutMs,
              totalTimeoutMs: 180_000,
            },
            180_000,
          )
        : await fetchTimeout(`${config.base}/api/chat`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            signal: ctx.signal,
            body: reqBodyJson,
          }, 180_000);
    } catch (netErr) {
      const em = netErr instanceof Error ? netErr.message : String(netErr);
      if (
        !ctx.fastFailover &&
        !retriedTransient &&
        !ctx.signal?.aborted &&
        !/abort/i.test(em) &&
        /failed to fetch|fetch failed|load failed|network|socket|econnreset/i.test(em)
      ) {
        retriedTransient = true;
        await waitRetry(300);
        if (ctx.signal?.aborted) throw new Error("aborted");
        guard -= 1;
        continue;
      }
      throw netErr;
    }
    if (!response.ok && !ctx.fastFailover && !retriedTransient && !ctx.signal?.aborted && (response.status === 502 || response.status === 503 || response.status === 504)) {
      retriedTransient = true;
      await waitRetry(300);
      if (ctx.signal?.aborted) throw new Error("aborted");
      guard -= 1;
      continue;
    }
    const data = await response.json().catch(() => null) as {
      error?: string;
      message?: OllamaMessage;
      prompt_eval_count?: number;
      eval_count?: number;
    } | null;
    if (!response.ok || !data?.message) {
      const rawError = data?.error;
      const error = typeof rawError === "string"
        ? rawError
        : rawError && typeof rawError === "object" && "message" in rawError
          ? String((rawError as { message?: unknown }).message || `Ollama HTTP ${response.status}`)
          : `Ollama HTTP ${response.status}`;
      if (!triedModelResolve && (response.status === 404 || /model\s+['"]?[^'"]+['"]?\s+not\s+found|not\s+found/i.test(error))) {
        triedModelResolve = true;
        const { fallbackModel, installed } = await resolveInstalledOllamaModel(config.base, activeModel, ctx.signal);
        if (fallbackModel && fallbackModel !== activeModel) {
          activeModel = fallbackModel;
          guard -= 1;
          continue;
        }
        const availText = installed.length ? installed.join(", ") : "brak pobranych modeli";
        throw new Error(`[UNAVAILABLE] Model Ollamy '${activeModel}' nie jest zainstalowany (zainstalowane: ${availText}). Pobierz model np.: ollama pull qwen2.5:3b`);
      }
      if (useTools && /does not support tools|tools?.*not support/i.test(error)) { useTools = false; continue; }
      if (/(context (?:length|window|size).*(?:exceed|limit|too (?:long|large)|overflow)|(?:exceed|too (?:long|large)|overflow).*(?:context (?:length|window|size))|too many tokens)/i.test(error)) {
        throw new Error(`Ollama odrzuciła zapytanie: przekroczono kontekst modelu. Skróć polecenie lub ogranicz kontekst projektu; nie zmieniono modelu ani ustawień. Szczegóły: ${error}`);
      }
      throw new Error(error);
    }
    inputTokens += data.prompt_eval_count || 0;
    outputTokens += data.eval_count || 0;
    const message = data.message;
    messages.push(message);
    const calls = message.tool_calls || [];
    if (calls.length) {
      for (const call of calls) {
        const name = call.function.name;
        used.add(name);
        let args: unknown = call.function.arguments || {};
        if (typeof args === "string") {
          try { args = JSON.parse(args); } catch { args = {}; }
        }
        const output = await execTool(name, args);
        messages.push({ role: "tool", tool_name: name, content: output });
      }
      continue;
    }
    const text = (message.content || "").trim();
    if (text) ctx.onToken?.(text);
    return { text: text || "…", tools: [...used], usage: { inputTokens, outputTokens } };
  }
  return { text: "Zatrzymałem pętlę narzędzi po ośmiu krokach.", tools: [...used], usage: { inputTokens, outputTokens } };
}
