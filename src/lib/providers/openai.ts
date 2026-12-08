import { fetchTimeout, fetchWithConnectTimeout, readChunkWithIdleTimeout, createLinkedAbort, appTokenHeader } from "../http";
import { OAIStreamAccumulator, drainSSE } from "../stream";
import type { AskCtx, JarvisReply } from "./types";

interface OAIMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: { id: string; type: string; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

export interface ExtractedEmbeddedToolResult {
  cleanedText: string;
  toolCalls: { id: string; type: string; function: { name: string; arguments: string } }[];
}

/**
 * Pure: wyodrębnia wywołania narzędzi wyemitowane w tekście (`<tool_call>{...}</tool_call>` lub
 * bloki ```tool_call / ```json {"name":...,"arguments":...}) dla modeli bez natywnego parsera
 * w vLLM (np. Dolphin-Mistral-24B-Venice-Edition), czyszcząc surowy JSON z tekstu mowy.
 */
export function extractEmbeddedToolCalls(
  rawText: string,
  allowedToolNames?: Set<string>,
): ExtractedEmbeddedToolResult {
  const src = String(rawText || "");
  if (!src) return { cleanedText: "", toolCalls: [] };

  const found: { id: string; type: string; function: { name: string; arguments: string } }[] = [];
  let seq = 0;

  const tryAccept = (candidateJson: string): boolean => {
    const trimmed = String(candidateJson || "").trim();
    if (!trimmed) return false;
    try {
      const parsed = JSON.parse(trimmed) as { name?: unknown; arguments?: unknown; parameters?: unknown };
      const name = typeof parsed?.name === "string" ? parsed.name.trim() : "";
      if (!name) return false;
      if (allowedToolNames && allowedToolNames.size > 0 && !allowedToolNames.has(name)) return false;
      const argsVal = parsed.arguments !== undefined ? parsed.arguments : parsed.parameters;
      const argsStr =
        typeof argsVal === "string"
          ? argsVal
          : JSON.stringify(argsVal && typeof argsVal === "object" ? argsVal : {});
      seq += 1;
      found.push({
        id: `rescue_tc_${seq}`,
        type: "function",
        function: { name, arguments: argsStr },
      });
      return true;
    } catch {
      return false;
    }
  };

  let cleaned = src.replace(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi, (full, inner) =>
    tryAccept(inner) ? "" : full,
  );

  if (found.length === 0) {
    cleaned = cleaned.replace(/```(?:tool_call|json)?\s*([\s\S]*?)\s*```/gi, (full, inner) =>
      tryAccept(inner) ? "" : full,
    );
  }

  return {
    cleanedText: cleaned.replace(/\n{3,}/g, "\n\n").trim(),
    toolCalls: found,
  };
}

// Wspólny adapter dla dostawców z API zgodnym z OpenAI (chat/completions + function calling).
export function makeOpenAICompatible(
  endpoint: string,
  opts: {
    extraHeaders?: Record<string, string>;
    onlineSuffix?: boolean;
    extraBody?: Record<string, unknown>;
    allowStream?: boolean;
    omitAuthHeader?: boolean;
  } = {},
) {
  return async function ask(ctx: AskCtx): Promise<JarvisReply> {
    const execTool = async (name: string, input: unknown): Promise<string> => {
      if (ctx.signal?.aborted) throw new Error("aborted");
      const fn = ctx.runTool ?? (await import("../tools")).runTool;
      return fn(name, input);
    };

    const isZeroKeyDirect = Boolean(opts.omitAuthHeader || ctx.apiKey === "__jarvis_zero_key__");
    const effectiveProxy = isZeroKeyDirect ? undefined : ctx.proxyUrl;
    const url = effectiveProxy ? `${effectiveProxy}/openai?u=${encodeURIComponent(endpoint)}` : endpoint;

    // OpenRouter potrafi włączyć web search przez sufiks ":online", ale NIE wolno go doklejać
    // do modeli z istniejącym wariantem (np. ":free" → ":free:online" jest niepoprawnym ID i zwraca 400/404!).
    const model =
      opts.onlineSuffix && ctx.webSearch && !ctx.model.includes(":")
        ? `${ctx.model}:online`
        : ctx.model;

    const tools = ctx.tools.map((d) => ({
      type: "function",
      function: { name: d.name, description: d.description, parameters: d.input_schema },
    }));
    const hasTools = tools.length > 0;

    const messages: OAIMessage[] = [
      { role: "system", content: ctx.system },
      ...ctx.history.map((m) =>
        m.image
          ? ({
              role: m.role,
              content: [
                { type: "text", text: m.content || "Opisz, co widzisz na zdjęciu." },
                { type: "image_url", image_url: { url: `data:${m.image.mediaType};base64,${m.image.data}` } },
              ],
            } as unknown as OAIMessage)
          : ({ role: m.role, content: m.content } as OAIMessage),
      ),
    ];
    const used = new Set<string>();
    let inTok = 0;
    let outTok = 0;
    let guard = 0;
    let lastFinishReason: string | undefined;
    let canStream = opts.allowStream === false ? false : !!ctx.onToken; // strumieniujemy tylko, gdy caller chce deltami i serwer wspiera SSE

    const isModalServerless = /\.modal\.run/i.test(endpoint);
    const isColabTunnel = /trycloudflare\.com|ngrok|127\.0\.0\.1:8765/i.test(endpoint);
    const isGpuRemote = isModalServerless || isColabTunnel;
    const headers: Record<string, string> = {
      "content-type": "application/json",
      ...(isZeroKeyDirect ? {} : { authorization: `Bearer ${ctx.apiKey}` }),
      ...(!isZeroKeyDirect && !effectiveProxy && isColabTunnel && ctx.apiKey ? { "x-colab-token": ctx.apiKey } : {}),
      ...opts.extraHeaders,
      ...(effectiveProxy ? appTokenHeader() : {}),
    };
    // extraBody płytko domieszane — domyślnie puste (zero zmian dla pozostałych dostawców);
    // Ollama dokłada tu keep_alive/options (Zadanie 4).
    // Niektóre modele lokalne (np. dolphin-mistral) NIE obsługują narzędzi i odrzucają request
    // z `tools` błędem 400. Trzymamy to przełączalnie i przy takim błędzie ponawiamy BEZ tools.
    let useTools = hasTools;
    const isMinimalVoice = ctx.reasoningProfile === "minimal";
    const maxTokensCap = isMinimalVoice ? 384 : 8192;
    const extraNoThink =
      isMinimalVoice && isGpuRemote && /qwen3/i.test(model)
        ? { chat_template_kwargs: { enable_thinking: false } }
        : {};
    const body = (): Record<string, unknown> =>
      // Budżet odpowiedzi: 384 w trybie szybkim głosowym (minimal) albo 8192 dla pełnych odpowiedzi / stron WWW.
      ({
        model,
        messages,
        ...(useTools ? { tools, tool_choice: "auto" } : {}),
        max_tokens: maxTokensCap,
        ...extraNoThink,
        ...(opts.extraBody || {}),
      });

    const makeApiError = (res: Response, data: { error?: { message?: string }; detail?: string } | null): Error => {
      const msg = data?.error?.message || (typeof data?.detail === "string" ? data.detail : "") || "Błąd API";
      const err = new Error(`${msg} (${res.status})`) as Error & { status?: number; retryAfter?: string };
      err.status = res.status;
      const retryAfter = res.headers?.get?.("retry-after");
      if (retryAfter) err.retryAfter = retryAfter;
      return err;
    };

    const reqTimeoutMs = isGpuRemote ? 180_000 : 120_000;
    const streamIdleMs = ctx.streamIdleTimeoutMs ?? 30_000;
    const sleepAbortable = (ms: number, signal?: AbortSignal): Promise<void> =>
      new Promise((resolve, reject) => {
        if (signal?.aborted) { reject(new Error("aborted")); return; }
        const onAbort = () => { clearTimeout(t); reject(new Error("aborted")); };
        const t = setTimeout(() => { signal?.removeEventListener("abort", onAbort); resolve(); }, ms);
        signal?.addEventListener("abort", onAbort, { once: true });
      });

    // Pełna odpowiedź (bez strumienia) — ścieżka klasyczna / fallback.
    const requestFull = async (): Promise<OAIMessage> => {
      const res = ctx.connectTimeoutMs && ctx.connectTimeoutMs > 0
        ? await fetchWithConnectTimeout(
            url,
            {
              method: "POST",
              headers,
              body: JSON.stringify(body()),
              signal: ctx.signal,
              connectTimeoutMs: ctx.connectTimeoutMs,
              totalTimeoutMs: reqTimeoutMs,
            },
            reqTimeoutMs,
          )
        : await fetchTimeout(url, { method: "POST", headers, body: JSON.stringify(body()), signal: ctx.signal }, reqTimeoutMs);
      // Brama/proxy może oddać HTML zamiast JSON — parsuj bezpiecznie i dołącz kod statusu.
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) throw makeApiError(res, data);
      if (data.usage) { inTok += data.usage.prompt_tokens || 0; outTok += data.usage.completion_tokens || 0; }
      const choice = data.choices?.[0];
      if (choice?.finish_reason) lastFinishReason = choice.finish_reason;
      const m: OAIMessage | undefined = choice?.message;
      if (!m) throw new Error("Pusta odpowiedź modelu.");
      return m;
    };

    // Strumieniowanie (SSE) — treść leci deltami przez ctx.onToken; narzędzia składamy z fragmentów.
    const requestStream = async (): Promise<OAIMessage> => {
      const headerTimeoutMs = ctx.connectTimeoutMs && ctx.connectTimeoutMs > 0 ? ctx.connectTimeoutMs : reqTimeoutMs;
      const linked = createLinkedAbort(ctx.signal, headerTimeoutMs);
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
      const dec = new TextDecoder();
      const acc = new OAIStreamAccumulator();
      let buf = "";
      try {
        const res = await fetch(url, {
          method: "POST",
          headers,
          body: JSON.stringify({ ...body(), stream: true, stream_options: { include_usage: true } }),
          signal: linked.signal,
        });
        linked.clearTimeoutOnly();
        if (!res.ok) {
          const data = await res.json().catch(() => null);
          throw makeApiError(res, data);
        }
        reader = res.body?.getReader();
        if (!reader) throw new Error("stream-unsupported"); // brak strumienia → fallback do pełnej
        for (;;) {
          if (ctx.signal?.aborted || linked.signal.aborted) throw new Error("aborted");
          const { done, value } = await readChunkWithIdleTimeout(reader, streamIdleMs, ctx.signal);
          if (done) break;
          buf += dec.decode(value, { stream: true });
          const { events, rest } = drainSSE(buf);
          buf = rest;
          for (const ev of events) {
            const delta = acc.push(ev);
            if (delta) ctx.onToken?.(delta);
          }
        }
      } catch (err) {
        if (reader) {
          try { await reader.cancel(); } catch { /* ignore */ }
        }
        throw err;
      } finally {
        linked.dispose();
        if (reader) {
          try { reader.releaseLock(); } catch { /* ignore */ }
        }
      }
      const tail = drainSSE(buf + "\n\n");
      for (const ev of tail.events) {
        const delta = acc.push(ev);
        if (delta) ctx.onToken?.(delta);
      }
      if (acc.usage) { inTok += acc.usage.inputTokens; outTok += acc.usage.outputTokens; }
      if (acc.finishReason) lastFinishReason = acc.finishReason;
      const tcs = acc.toolCalls();
      return {
        role: "assistant",
        content: acc.content || null,
        ...(tcs.length ? { tool_calls: tcs.map((t) => ({ id: t.id, type: "function", function: { name: t.name, arguments: t.arguments } })) } : {}),
      };
    };

    let transientRetries = 0;
    const maxTransientRetries = ctx.fastFailover ? 0 : (isModalServerless ? 2 : 1);
    while (guard++ < 8) {
      if (ctx.signal?.aborted) throw new Error("aborted");
      let msg: OAIMessage;
      try {
        msg = canStream ? await requestStream() : await requestFull();
      } catch (e) {
        const em = e instanceof Error ? e.message : String(e);
        // Model bez obsługi narzędzi (np. dolphin-mistral, OpenRouter uncensored „No endpoints found that support tool use")
        // → ponów BEZ tools, zamiast wywalać całą turę lub podmieniać model na ocenzurowany!
        if (
          useTools &&
          /does not support tools|tool.?use.*not support|not support.*tool|support tool.?use|no endpoints.*tool|function calling.*not (?:enabled|support)|tools? (?:are )?not (?:yet )?support|tool_choice.*not support|--enable-auto-tool-choice|auto-tool-choice|chat template.*tool|tool.*chat template|Żądanie narzędzi|Niepoprawny schemat narzędzia|niepoprawną listę tool_calls/i.test(
            em,
          )
        ) {
          useTools = false;
          continue;
        }
        // Chwilowy hiccup tunelu Cloudflare / budzącego się Modala / sieci (502/503/504/52x/530/fetch drop) → ponów z krótką przerwą.
        if (
          transientRetries < maxTransientRetries &&
          !ctx.signal?.aborted &&
          /\b(502|503|504|520|521|522|523|524|525|526|530)\b|cloudflare|tunnel|failed to fetch|load failed|network|socket|econnreset|pusta odpowied[źz]/i.test(
            em,
          )
        ) {
          transientRetries++;
          const waitMs = isModalServerless ? (transientRetries === 1 ? 1200 : 2200) : 250;
          await sleepAbortable(waitMs, ctx.signal);
          canStream = false; // non-stream retry jest odporniejszy na zrywanie chunków przez proxy/Android WebView
          continue;
        }
        // Hiccup strumienia (nie sieć/timeout ani błąd autoryzacji/limitu 401/402/403/404/422/429) → zdegraduj do pełnej odpowiedzi.
        if (canStream && !ctx.signal?.aborted && !/timeout|abort|failed to fetch|load failed|network|\((?:401|402|403|404|422|429)\)/i.test(em)) {
          canStream = false;
          msg = await requestFull();
        } else {
          throw e;
        }
      }
      if (!msg.tool_calls?.length && useTools && msg.content && ctx.tools.length > 0) {
        const allowedSet = new Set(ctx.tools.map((t) => t.name));
        const rescued = extractEmbeddedToolCalls(msg.content, allowedSet);
        if (rescued.toolCalls.length > 0) {
          msg.tool_calls = rescued.toolCalls;
          msg.content = rescued.cleanedText || null;
        }
      }

      messages.push(msg);

      if (msg.tool_calls?.length) {
        for (const tc of msg.tool_calls) {
          used.add(tc.function.name);
          let args: unknown = {};
          try {
            args = JSON.parse(tc.function.arguments || "{}");
          } catch {
            /* puste argumenty */
          }
          const out = await execTool(tc.function.name, args);
          messages.push({ role: "tool", tool_call_id: tc.id, content: out });
        }
        continue;
      }

      return {
        text: (msg.content || "").trim() || "…",
        tools: [...used],
        usage: { inputTokens: inTok, outputTokens: outTok },
        ...(lastFinishReason ? { finishReason: lastFinishReason } : {}),
      };
    }
    return { text: "Zapętliłem się przy realizacji zadania.", tools: [...used], usage: { inputTokens: inTok, outputTokens: outTok } };
  };
}
