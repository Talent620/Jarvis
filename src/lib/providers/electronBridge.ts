/**
 * JARVIS Providers Shared Bridge & Tool-Call Normalizer (ES2019 safe)
 *
 * 1) Mostek HTTPS/SSE do procesu głównego Electrona (`cloudLlmRequest` / `cloudLlmStreamStart`)
 *    eliminujący obecność kluczy `.env` w Rendererze oraz błędy CORS (Cohere, NVIDIA NIM).
 * 2) Normalizator historii `tool_calls` i odpowiedzi `role: "tool"` między dostawcami OpenAI
 *    (NVIDIA Qwen/Nemotron) a Cohere (`command-a-03-2025`), zapobiegający błędom HTTP 400.
 */

import { Capacitor, CapacitorHttp } from "@capacitor/core";
import { desktop, isDesktop } from "../desktop";
import { isMainVaultHandle } from "../keys";

const CLOUD_BRIDGE_HOST_RE =
  /^https:\/\/(?:integrate\.api\.nvidia\.com|api\.cohere\.(?:ai|com)|api\.together\.xyz|models\.github\.ai|api\.anthropic\.com|api\.x\.ai|api\.cerebras\.ai|api\.mistral\.ai|api\.groq\.com|openrouter\.ai|generativelanguage\.googleapis\.com)\//i;

export function isNativeAndroidRuntime(): boolean {
  try {
    return Capacitor.getPlatform?.() === "android";
  } catch {
    return false;
  }
}

function normalizeResponseHeaders(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== "object") return out;
  const entries = Object.entries(raw as Record<string, unknown>);
  for (let i = 0; i < entries.length; i++) {
    out[String(entries[i][0] || "").toLowerCase()] = String(entries[i][1] ?? "");
  }
  return out;
}

async function capacitorJsonPost(params: {
  url: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<{ ok: boolean; status: number; headers: Record<string, string>; json: any }> {
  if (params.signal?.aborted) throw new Error("aborted");
  let data: unknown = params.body;
  try {
    const parsed = JSON.parse(params.body);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      data = { ...(parsed as Record<string, unknown>), stream: false };
    }
  } catch {
    /* zachowaj surowy body */
  }
  const resp = await CapacitorHttp.request({
    url: params.url,
    method: "POST",
    headers: params.headers,
    data,
    connectTimeout: Math.max(4000, params.timeoutMs || 15000),
    readTimeout: Math.max(30000, params.timeoutMs || 30000),
  });
  if (params.signal?.aborted) throw new Error("aborted");
  let parsedJson: any = null;
  if (resp.data && typeof resp.data === "object") {
    parsedJson = resp.data;
  } else if (typeof resp.data === "string" && resp.data.trim()) {
    try {
      parsedJson = JSON.parse(resp.data);
    } catch {
      parsedJson = { error: { message: resp.data.slice(0, 300) } };
    }
  }
  const status = Number(resp.status || 0);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: normalizeResponseHeaders(resp.headers),
    json: parsedJson,
  };
}

export interface UnifiedToolMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: unknown;
  tool_calls?: Array<{
    id: string;
    type: string;
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
  name?: string;
  reasoning_content?: unknown;
  thinking?: unknown;
  refusal?: unknown;
}

export interface CompletedToolTurnEntry {
  id: string;
  name: string;
  arguments: string;
  output: string;
}

/**
 * Normalizuje historię wiadomości i `tool_calls` pod konkretnego dostawcę docelowego (szczególnie Cohere vs NVIDIA/OpenAI):
 * - usuwa `reasoning_content`, `thinking`, `refusal` (Cohere zwraca na nie HTTP 400),
 * - usuwa pole `name` z `role: "tool"` i ustawia `content: ""` w `assistant` z `tool_calls`,
 * - usuwa osierocone wiadomości `tool` i niedomknięte `tool_calls`, zachowując spójne pary `assistant -> tool`.
 */
export function normalizeToolMessagesForProvider<T extends UnifiedToolMessage>(
  messages: T[],
  endpointOrProvider: string,
): T[] {
  const target = String(endpointOrProvider || "").toLowerCase();
  const isCohere = target.indexOf("cohere") !== -1;

  // Krok 1: wyczyść pola niekompatybilne i zbierz mapę poprawnych par (tool_call_id)
  const cleaned: UnifiedToolMessage[] = [];
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (!m || !m.role) continue;

    if (m.role === "assistant") {
      const copy: UnifiedToolMessage = {
        role: "assistant",
        content: m.content === null || m.content === undefined ? (m.tool_calls && m.tool_calls.length ? "" : "") : m.content,
      };
      if (Array.isArray(m.tool_calls) && m.tool_calls.length > 0) {
        copy.tool_calls = m.tool_calls.map((tc, idx) => ({
          id: String(tc.id || `tc_${i}_${idx}`).replace(/[^A-Za-z0-9_-]/g, "_") || `tc_${i}_${idx}`,
          type: "function",
          function: {
            name: String(tc.function?.name || "tool"),
            arguments: typeof tc.function?.arguments === "string"
              ? tc.function.arguments
              : JSON.stringify(tc.function?.arguments || {}),
          },
        }));
      }
      // Wyraźnie NIE kopiujemy reasoning_content / thinking / refusal
      cleaned.push(copy);
      continue;
    }

    if (m.role === "tool") {
      const cleanId = String(m.tool_call_id || "").replace(/[^A-Za-z0-9_-]/g, "_");
      const outContent = typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? "");
      const copy: UnifiedToolMessage = {
        role: "tool",
        tool_call_id: cleanId || "tc_fallback",
        content: outContent,
      };
      if (!isCohere && m.name) copy.name = String(m.name);
      cleaned.push(copy);
      continue;
    }

    cleaned.push({ role: m.role, content: m.content });
  }

  // Krok 2: walidacja par `assistant(tool_calls)` -> `tool(tool_call_id)`
  const validOut: UnifiedToolMessage[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const cur = cleaned[i];
    if (cur.role === "tool") {
      // Znajdź najbliższy wstecz assistant (pomijając inne tool z tej samej grupy)
      let owner: UnifiedToolMessage | null = null;
      for (let back = validOut.length - 1; back >= 0; back--) {
        if (validOut[back].role === "tool") continue;
        if (validOut[back].role === "assistant") owner = validOut[back];
        break;
      }
      const hasMatch = Boolean(
        owner &&
        Array.isArray(owner.tool_calls) &&
        owner.tool_calls.some((tc) => tc.id === cur.tool_call_id),
      );
      if (hasMatch) validOut.push(cur);
      continue;
    }

    if (cur.role === "assistant" && Array.isArray(cur.tool_calls) && cur.tool_calls.length > 0) {
      // Zbierz ID następujących zaraz po sobie wiadomości `tool`
      const followingToolIds = new Set<string>();
      for (let f = i + 1; f < cleaned.length; f++) {
        if (cleaned[f].role !== "tool") break;
        if (cleaned[f].tool_call_id) followingToolIds.add(cleaned[f].tool_call_id!);
      }
      const matchedCalls = cur.tool_calls.filter((tc) => followingToolIds.has(tc.id));
      if (matchedCalls.length === 0) {
        // Niedomknięte wywołanie narzędzia: usuwamy `tool_calls`, żeby kolejny dostawca nie odrzucił historii HTTP 400
        const textOnly = typeof cur.content === "string" ? cur.content.trim() : "";
        if (textOnly) validOut.push({ role: "assistant", content: textOnly });
      } else {
        validOut.push({ ...cur, tool_calls: matchedCalls });
      }
      continue;
    }

    validOut.push(cur);
  }

  return validOut as T[];
}

export function shouldUseElectronMainBridge(url: string, apiKey: string, proxyUrl?: string): boolean {
  if (proxyUrl) return false;
  const cleanUrl = String(url || "").trim();
  if (cleanUrl.indexOf("https://") !== 0) return false;
  // Android APK: natywny transport CapacitorHttp omija CORS dla NVIDIA NIM 2x, Cohere, OpenRouter, Groq itd.
  if (isNativeAndroidRuntime() && CLOUD_BRIDGE_HOST_RE.test(cleanUrl)) {
    return true;
  }
  if (typeof window === "undefined" || !isDesktop()) return false;
  const desk = desktop();
  if (!desk || typeof desk.cloudLlmRequest !== "function") return false;
  // W Electronie każdy ruch do zaufanej chmury z uchwytem sejfu `main` LUB do API bez CORS (Cohere/NVIDIA/Anthropic/Together/GitHub)
  // idzie bezpiecznie przez mostek procesu głównego (zero wycieku klucza i zero CORS).
  if (isMainVaultHandle(apiKey)) return true;
  return CLOUD_BRIDGE_HOST_RE.test(cleanUrl);
}

export async function bridgeJsonPost(params: {
  url: string;
  apiKey: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<{ ok: boolean; status: number; headers: Record<string, string>; json: any }> {
  const desk = desktop();
  if (!desk?.cloudLlmRequest) {
    if (isNativeAndroidRuntime()) return capacitorJsonPost(params);
    throw new Error("Brak mostka Electron cloudLlmRequest.");
  }
  if (params.signal?.aborted) throw new Error("aborted");

  const vaultHandle = isMainVaultHandle(params.apiKey) ? params.apiKey : undefined;
  const res = await desk.cloudLlmRequest({
    url: params.url,
    method: "POST",
    headers: params.headers,
    body: params.body,
    vaultHandle,
    timeoutMs: params.timeoutMs,
  });

  if (params.signal?.aborted) throw new Error("aborted");

  let parsed: any = null;
  if (res.bodyText) {
    try {
      parsed = JSON.parse(res.bodyText);
    } catch {
      parsed = null;
    }
  }
  return {
    ok: Boolean(res.ok),
    status: Number(res.status || 0),
    headers: res.headers || {},
    json: parsed,
  };
}

export async function bridgeStreamPost(params: {
  url: string;
  apiKey: string;
  headers: Record<string, string>;
  body: string;
  connectTimeoutMs: number;
  idleTimeoutMs: number;
  signal?: AbortSignal;
  onChunk: (rawTextChunk: string) => void;
}): Promise<{ ok: boolean; status: number; headers: Record<string, string>; nonStreamedJson?: any }> {
  const desk = desktop();
  if (!desk?.cloudLlmStreamStart || !desk.onCloudLlmStreamEvent) {
    const r = await bridgeJsonPost({
      url: params.url,
      apiKey: params.apiKey,
      headers: params.headers,
      body: params.body,
      timeoutMs: Math.max(30000, params.idleTimeoutMs || 0, params.connectTimeoutMs || 0),
      signal: params.signal,
    });
    return { ok: r.ok, status: r.status, headers: r.headers, nonStreamedJson: r.json };
  }

  if (params.signal?.aborted) throw new Error("aborted");

  const streamId = `st_${Date.now()}_${Math.random().toString(16).slice(2, 10)}`;
  const vaultHandle = isMainVaultHandle(params.apiKey) ? params.apiKey : undefined;

  let settled = false;
  let resolveDone!: () => void;
  let rejectDone!: (err: Error) => void;
  const donePromise = new Promise<void>((res, rej) => {
    resolveDone = res;
    rejectDone = rej;
  });

  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  const resetIdle = () => {
    if (idleTimer !== null) clearTimeout(idleTimer);
    if (params.idleTimeoutMs > 0) {
      idleTimer = setTimeout(() => {
        if (!settled) {
          settled = true;
          void desk.cloudLlmStreamAbort?.(streamId).catch(() => {});
          const e = new Error(`Stream stalled after ${params.idleTimeoutMs}ms (ETIMEDOUT)`) as Error & { code?: string };
          e.code = "ETIMEDOUT";
          rejectDone(e);
        }
      }, params.idleTimeoutMs);
    }
  };

  const unsub = desk.onCloudLlmStreamEvent((ev) => {
    if (!ev || ev.streamId !== streamId || settled) return;
    if (ev.kind === "chunk") {
      resetIdle();
      if (ev.text) params.onChunk(ev.text);
    } else if (ev.kind === "end") {
      settled = true;
      resolveDone();
    } else if (ev.kind === "error") {
      settled = true;
      rejectDone(new Error(ev.error || "Błąd strumienia mostka chmurowego"));
    }
  });

  const onAbort = () => {
    if (!settled) {
      settled = true;
      void desk.cloudLlmStreamAbort?.(streamId).catch(() => {});
      rejectDone(new Error("aborted"));
    }
  };
  params.signal?.addEventListener("abort", onAbort, { once: true });

  try {
    resetIdle();
    const startRes = await desk.cloudLlmStreamStart({
      streamId,
      url: params.url,
      method: "POST",
      headers: params.headers,
      body: params.body,
      vaultHandle,
      connectTimeoutMs: params.connectTimeoutMs,
    });

    if (!startRes.ok) {
      settled = true;
      let errJson: any = null;
      if (startRes.bodyText) {
        try { errJson = JSON.parse(startRes.bodyText); } catch { errJson = { error: { message: startRes.bodyText.slice(0, 300) } }; }
      } else if (startRes.error) {
        errJson = { error: { message: startRes.error } };
      }
      return {
        ok: false,
        status: Number(startRes.status || 0),
        headers: startRes.headers || {},
        nonStreamedJson: errJson,
      };
    }

    if (startRes.nonStreamed) {
      settled = true;
      let parsed: any = null;
      if (startRes.bodyText) {
        try { parsed = JSON.parse(startRes.bodyText); } catch { parsed = null; }
      }
      return {
        ok: true,
        status: Number(startRes.status || 200),
        headers: startRes.headers || {},
        nonStreamedJson: parsed,
      };
    }

    await donePromise;
    return {
      ok: true,
      status: Number(startRes.status || 200),
      headers: startRes.headers || {},
    };
  } finally {
    if (idleTimer !== null) clearTimeout(idleTimer);
    params.signal?.removeEventListener("abort", onAbort);
    unsub();
  }
}
