import { fetchTimeout, fetchWithConnectTimeout, readChunkWithIdleTimeout, createLinkedAbort, appTokenHeader } from "../http";
import { AnthStreamAccumulator, drainSSE } from "../stream";
import { isMainVaultHandle } from "../keys";
import { bridgeJsonPost, bridgeStreamPost, shouldUseElectronMainBridge } from "./electronBridge";
import type { AskCtx, JarvisReply } from "./types";

const API_URL = "https://api.anthropic.com/v1/messages";

interface Block {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: unknown;
}
interface Resp {
  content: Block[];
  stop_reason: string;
  error?: { message: string };
  usage?: { input_tokens?: number; output_tokens?: number };
}
type AnthMsg = { role: "user" | "assistant"; content: any };

// Natywny adapter Claude — pełny tool-use + serwerowe wyszukiwanie w sieci.
export async function askAnthropic(ctx: AskCtx): Promise<JarvisReply> {
  const execTool = async (name: string, input: unknown): Promise<string> => {
    if (ctx.signal?.aborted) throw new Error("aborted");
    const fn = ctx.runTool ?? (await import("../tools")).runTool;
    return fn(name, input);
  };

  const endpoint = ctx.proxyUrl ? `${ctx.proxyUrl}/anthropic` : API_URL;
  const baseTools: any[] = ctx.tools.map((d) => ({
    name: d.name,
    description: d.description,
    input_schema: d.input_schema,
  }));
  let useWebSearch = !!ctx.webSearch;

  const messages: AnthMsg[] = ctx.history.map((m) => ({
    role: m.role,
    content: m.image
      ? [
          { type: "image", source: { type: "base64", media_type: m.image.mediaType, data: m.image.data } },
          { type: "text", text: m.content || "Opisz, co widzisz na zdjęciu." },
        ]
      : m.content,
  }));
  const used = new Set<string>();
  let inTok = 0;
  let outTok = 0;
  let guard = 0;
  // Niektóre modele/bramki nie przyjmują adaptacyjnego myślenia ani „effort".
  // Zaczynamy z nimi (najlepsza jakość), a przy błędzie 400 o ich braku — ponawiamy bez nich.
  // W trybie szybkim (ctx.fast) ORAZ przy STRUMIENIOWANIU pomijamy myślenie: niższe opóźnienie
  // i brak potrzeby rekonstrukcji bloków „thinking" (tury z narzędziami pozostają poprawne).
  let richThinking = !ctx.fast && !ctx.onToken;
  let canStream = !!ctx.onToken;

  const isVaultKey = isMainVaultHandle(ctx.apiKey);
  const useMainBridge = shouldUseElectronMainBridge(endpoint, ctx.apiKey, ctx.proxyUrl);
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...(isVaultKey ? {} : { "x-api-key": ctx.apiKey }),
    "anthropic-version": "2023-06-01",
    "anthropic-dangerous-direct-browser-access": "true",
    ...(ctx.proxyUrl ? appTokenHeader() : {}),
  };
  const buildBody = (): Record<string, unknown> => {
    const reqTools = useWebSearch
      ? [...baseTools, { type: "web_search_20260209", name: "web_search" }]
      : baseTools;
    const body: Record<string, unknown> = { model: ctx.model, max_tokens: 8192, system: ctx.system, tools: reqTools, messages };
    if (richThinking) { body.thinking = { type: "adaptive" }; body.output_config = { effort: "high" }; }
    return body;
  };

  const makeApiErrorFromMeta = (status: number, hdrs: Record<string, string> | Headers | undefined, data: Resp | null): Error => {
    const err = new Error(`${data?.error?.message || "Błąd API"} (${status})`) as Error & {
      status?: number;
      retryAfter?: string;
    };
    err.status = status;
    const retryAfter = hdrs && typeof (hdrs as Headers).get === "function"
      ? (hdrs as Headers).get("retry-after")
      : (hdrs as Record<string, string> | undefined)?.["retry-after"];
    if (retryAfter) err.retryAfter = retryAfter;
    return err;
  };

  // Pełna odpowiedź (bez strumienia) — ścieżka klasyczna / mostek Electrona.
  const requestFull = async (): Promise<{ content: Block[]; stop_reason: string }> => {
    if (useMainBridge) {
      const bRes = await bridgeJsonPost({
        url: endpoint,
        apiKey: ctx.apiKey,
        headers,
        body: JSON.stringify(buildBody()),
        timeoutMs: 120_000,
        signal: ctx.signal,
      });
      const data = bRes.json as Resp | null;
      if (!bRes.ok || !data) throw makeApiErrorFromMeta(bRes.status, bRes.headers, data);
      if (data.usage) { inTok += data.usage.input_tokens || 0; outTok += data.usage.output_tokens || 0; }
      return { content: data.content, stop_reason: data.stop_reason };
    }
    const res = ctx.connectTimeoutMs && ctx.connectTimeoutMs > 0
      ? await fetchWithConnectTimeout(
          endpoint,
          {
            method: "POST",
            headers,
            body: JSON.stringify(buildBody()),
            signal: ctx.signal,
            connectTimeoutMs: ctx.connectTimeoutMs,
            totalTimeoutMs: 120_000,
          },
          120_000,
        )
      : await fetchTimeout(endpoint, { method: "POST", headers, body: JSON.stringify(buildBody()), signal: ctx.signal }, 120000);
    const data = (await res.json().catch(() => null)) as Resp | null;
    if (!res.ok || !data) throw makeApiErrorFromMeta(res.status, res.headers, data);
    if (data.usage) { inTok += data.usage.input_tokens || 0; outTok += data.usage.output_tokens || 0; }
    return { content: data.content, stop_reason: data.stop_reason };
  };

  // Strumieniowanie (SSE) — tekst leci deltami przez ctx.onToken; tool_use składamy z fragmentów.
  const streamIdleMs = ctx.streamIdleTimeoutMs ?? 30_000;
  const requestStream = async (): Promise<{ content: Block[]; stop_reason: string }> => {
    const headerTimeoutMs = ctx.connectTimeoutMs && ctx.connectTimeoutMs > 0 ? ctx.connectTimeoutMs : 120_000;
    const acc = new AnthStreamAccumulator();
    let buf = "";
    if (useMainBridge) {
      const sRes = await bridgeStreamPost({
        url: endpoint,
        apiKey: ctx.apiKey,
        headers,
        body: JSON.stringify({ ...buildBody(), stream: true }),
        connectTimeoutMs: headerTimeoutMs,
        idleTimeoutMs: streamIdleMs,
        signal: ctx.signal,
        onChunk: (rawText) => {
          buf += rawText;
          const { events, rest } = drainSSE(buf);
          buf = rest;
          for (const ev of events) { const delta = acc.push(ev); if (delta) ctx.onToken?.(delta); }
        },
      });
      if (!sRes.ok) throw makeApiErrorFromMeta(sRes.status, sRes.headers, (sRes.nonStreamedJson as Resp | null) || null);
      if (sRes.nonStreamedJson) {
        const data = sRes.nonStreamedJson as Resp;
        if (data.usage) { inTok += data.usage.input_tokens || 0; outTok += data.usage.output_tokens || 0; }
        return { content: data.content, stop_reason: data.stop_reason };
      }
    } else {
      const linked = createLinkedAbort(ctx.signal, headerTimeoutMs);
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
      const dec = new TextDecoder();
      try {
        const res = await fetch(endpoint, { method: "POST", headers, body: JSON.stringify({ ...buildBody(), stream: true }), signal: linked.signal });
        linked.clearTimeoutOnly();
        if (!res.ok) {
          const data = (await res.json().catch(() => null)) as Resp | null;
          throw makeApiErrorFromMeta(res.status, res.headers, data);
        }
        reader = res.body?.getReader();
        if (!reader) throw new Error("stream-unsupported");
        for (;;) {
          if (ctx.signal?.aborted || linked.signal.aborted) throw new Error("aborted");
          const { done, value } = await readChunkWithIdleTimeout(reader, streamIdleMs, ctx.signal);
          if (done) break;
          buf += dec.decode(value, { stream: true });
          const { events, rest } = drainSSE(buf);
          buf = rest;
          for (const ev of events) { const delta = acc.push(ev); if (delta) ctx.onToken?.(delta); }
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
    }
    const tail = drainSSE(buf + "\n\n");
    for (const ev of tail.events) { const delta = acc.push(ev); if (delta) ctx.onToken?.(delta); }
    inTok += acc.usage.inputTokens; outTok += acc.usage.outputTokens;
    return { content: acc.content() as Block[], stop_reason: acc.stopReason || "end_turn" };
  };

  let retriedTransient = false;
  while (guard++ < 8) {
    if (ctx.signal?.aborted) throw new Error("aborted");
    let data: { content: Block[]; stop_reason: string };
    try {
      data = canStream ? await requestStream() : await requestFull();
    } catch (e) {
      const em = e instanceof Error ? e.message : String(e);
      // 400 o braku adaptacyjnego myślenia/effortu → ponów BEZ tych pól (oba tryby).
      if (richThinking && /\(400\)/.test(em) && /thinking|adaptive|effort|output_config|budget/i.test(em)) {
        richThinking = false; guard--; continue;
      }
      // 400 o nieobsługiwanym serwerowym narzędziu web_search (starsza bramka/model) → ponów BEZ web_search.
      if (useWebSearch && /\(400\)/.test(em) && /web_search|server_tool|unsupported.*tool|tool.*type/i.test(em)) {
        useWebSearch = false; guard--; continue;
      }
      // Chwilowe przeciążenie Anthropic (529 overloaded) lub hiccup 502/503/504/sieci → 1 szybka ponowna próba.
      if (
        !ctx.fastFailover &&
        !retriedTransient &&
        !ctx.signal?.aborted &&
        /\((?:502|503|504|529)\)|overloaded|failed to fetch|load failed|network|socket|econnreset/i.test(em)
      ) {
        retriedTransient = true;
        await new Promise((r) => setTimeout(r, 250));
        if (ctx.signal?.aborted) throw new Error("aborted");
        canStream = false;
        guard--;
        continue;
      }
      // Hiccup strumienia (nie sieć/timeout ani 400/401/402/403/404/429) → zdegraduj do pełnej odpowiedzi.
      if (canStream && !ctx.signal?.aborted && !/timeout|abort|failed to fetch|load failed|network|\((?:400|401|402|403|404|429)\)/i.test(em)) {
        canStream = false; guard--; continue;
      }
      throw e;
    }

    messages.push({ role: "assistant", content: data.content });
    for (const b of data.content) {
      if ((b.type === "tool_use" || b.type === "server_tool_use") && b.name) used.add(b.name);
    }

    if (data.stop_reason === "pause_turn") continue;

    const toolUses = data.content.filter((b) => b.type === "tool_use");
    if (data.stop_reason === "tool_use" && toolUses.length) {
      const results = [];
      for (const tu of toolUses) {
        const out = await execTool(tu.name!, tu.input ?? {});
        results.push({ type: "tool_result", tool_use_id: tu.id, content: out });
      }
      messages.push({ role: "user", content: results });
      continue;
    }

    const text = data.content
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("")
      .trim();
    // finishReason: „max_tokens" sygnalizuje UCIĘCIE (limit) — Kreator stron użyje tego do naprawy.
    return { text: text || "…", tools: [...used], usage: { inputTokens: inTok, outputTokens: outTok }, finishReason: data.stop_reason };
  }
  return { text: "Zapętliłem się przy realizacji zadania.", tools: [...used], usage: { inputTokens: inTok, outputTokens: outTok } };
}
