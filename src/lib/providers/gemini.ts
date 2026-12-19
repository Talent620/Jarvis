import { fetchTimeout, fetchWithConnectTimeout, readChunkWithIdleTimeout, createLinkedAbort, appTokenHeader } from "../http";
import { GeminiStreamAccumulator, drainSSE } from "../stream";
import { isMainVaultHandle } from "../keys";
import { bridgeJsonPost, bridgeStreamPost, shouldUseElectronMainBridge } from "./electronBridge";
import type { AskCtx, JarvisReply } from "./types";
import { geminiThinkingConfig, supportsGrounding, parseGroundingCitations } from "../geminiCapabilities";

// Gemini odrzuca niektóre pola JSON Schema (np. additionalProperties) — także
// w zagnieżdżonych obiektach/tablicach. Usuwamy je rekurencyjnie.
function sanitize(node: any): any {
  if (Array.isArray(node)) return node.map(sanitize);
  if (node && typeof node === "object") {
    const out: any = {};
    for (const [k, v] of Object.entries(node)) {
      if (k === "additionalProperties" || k === "$schema") continue;
      out[k] = sanitize(v);
    }
    return out;
  }
  return node;
}

function cleanSchema(schema: Record<string, unknown>): Record<string, unknown> | undefined {
  const props = (schema.properties as Record<string, unknown>) || {};
  if (Object.keys(props).length === 0) return undefined; // brak argumentów -> bez parameters
  return sanitize({
    type: "object",
    properties: props,
    required: (schema.required as string[]) || [],
  });
}

interface Part {
  text?: string;
  thought?: boolean;
  inlineData?: { mimeType: string; data: string };
  functionCall?: { name: string; args: Record<string, unknown>; id?: string };
  functionResponse?: { name: string; id?: string; response: { result: string } };
  /** Podpis rozumowania Gemini (thinking) — MUSI wrócić nietknięty w kolejnych krokach. */
  thoughtSignature?: string;
}

/** Pure: klucz tożsamości wywołania narzędzia (nazwa + argumenty) — do wykrywania pętli. */
export function callSignature(name: string, args: unknown): string {
  let a = "";
  try { a = JSON.stringify(args ?? {}); } catch { a = String(args); }
  return `${name}:${a}`;
}
interface Content {
  role: "user" | "model";
  parts: Part[];
}

// Adapter Google Gemini (AI Studio) — format contents/parts + functionDeclarations.
export async function askGemini(ctx: AskCtx): Promise<JarvisReply> {
  const execTool = async (name: string, input: unknown): Promise<string> => {
    if (ctx.signal?.aborted) throw new Error("aborted");
    const fn = ctx.runTool ?? (await import("../tools")).runTool;
    return fn(name, input);
  };

  // Bez proxy klucz idzie w URL — pusty/niepełny klucz daje mylący błąd Google
  // („Expected OAuth 2 access token"). Złap to od razu, z czytelnym komunikatem.
  if (!ctx.proxyUrl && !ctx.apiKey?.trim()) {
    throw new Error("Brak klucza Google Gemini (401). Wklej klucz w ⚙ → AI (Szybki start).");
  }
  const base = ctx.proxyUrl
    ? `${ctx.proxyUrl}/gemini?model=${encodeURIComponent(ctx.model)}`
    : `https://generativelanguage.googleapis.com/v1beta/models/${ctx.model}:generateContent`;

  const functionDeclarations = ctx.tools.map((d) => ({
    name: d.name,
    description: d.description,
    parameters: cleanSchema(d.input_schema),
  }));

  const contents: Content[] = ctx.history.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: m.image
      ? [
          { inlineData: { mimeType: m.image.mediaType, data: m.image.data } } as Part,
          { text: m.content || "Opisz, co widzisz na zdjęciu." },
        ]
      : [{ text: m.content }],
  }));
  const used = new Set<string>();
  let inTok = 0;
  let outTok = 0;
  let guard = 0;
  let lastFinishReason: string | undefined;
  let groundCites: { title: string; url: string }[] = []; // prawdziwe źródła z grounding (gdy są)
  // Strumieniujemy tylko BEZPOŚREDNIO (proxy /gemini mapuje na generateContent, nie SSE).
  let canStream = !!ctx.onToken && !ctx.proxyUrl;
  const isVaultKey = isMainVaultHandle(ctx.apiKey);
  const useMainBridge = shouldUseElectronMainBridge(base, ctx.apiKey, ctx.proxyUrl);
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...(ctx.proxyUrl ? appTokenHeader() : {}),
    ...(ctx.apiKey?.trim() && ctx.apiKey !== "proxy" && !isVaultKey ? { "x-goog-api-key": ctx.apiKey.trim() } : {}),
  };
  // Grounding (aktualne dane ze źródłami) tylko gdy webSearch on, model to wspiera i brak functionDeclarations:
  // Google Gemini API odrzuca łączenie googleSearch + functionDeclarations w jednym żądaniu błędem HTTP 400
  // (przy włączonych narzędziach JARVIS ma własne web_research). Dodatkowo przy 400 samonaprawiamy grounding/thinking.
  let useGrounding = Boolean(ctx.webSearch && supportsGrounding(ctx.model) && functionDeclarations.length === 0);
  let useThinking = Boolean(ctx.reasoningProfile);
  const buildBody = (): any => {
    const reqBody: any = { systemInstruction: { parts: [{ text: ctx.system }] }, contents };
    const reqTools: any[] = [];
    if (functionDeclarations.length) reqTools.push({ functionDeclarations });
    if (useGrounding) reqTools.push({ googleSearch: {} });
    if (reqTools.length) reqBody.tools = reqTools;
    // Adaptacyjne myślenie: profil → thinkingConfig (capability gate — model bez myślenia pomija pole).
    if (useThinking && ctx.reasoningProfile) {
      const tc = geminiThinkingConfig(ctx.model, ctx.reasoningProfile);
      if (tc) reqBody.generationConfig = { ...(reqBody.generationConfig || {}), thinkingConfig: tc };
    }
    return reqBody;
  };

  const makeApiErrorFromMeta = (status: number, hdrs: Record<string, string> | Headers | undefined, data: { error?: { message?: string } } | null): Error => {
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

  // Pełna odpowiedź — ścieżka klasyczna / mostek Electrona.
  const requestFull = async (): Promise<Part[]> => {
    if (useMainBridge) {
      const bRes = await bridgeJsonPost({
        url: base,
        apiKey: ctx.apiKey,
        headers,
        body: JSON.stringify(buildBody()),
        timeoutMs: 120_000,
        signal: ctx.signal,
      });
      const data = bRes.json;
      if (!bRes.ok) throw makeApiErrorFromMeta(bRes.status, bRes.headers, data);
      if (data?.usageMetadata) { inTok += data.usageMetadata.promptTokenCount || 0; outTok += (data.usageMetadata.candidatesTokenCount || 0) + (data.usageMetadata.thoughtsTokenCount || 0); }
      const cand = data?.candidates?.[0];
      if (cand?.finishReason) lastFinishReason = cand.finishReason;
      if (useGrounding) { const c = parseGroundingCitations(data); if (c.length) groundCites = c; }
      return cand?.content?.parts || [];
    }
    const res = ctx.connectTimeoutMs && ctx.connectTimeoutMs > 0
      ? await fetchWithConnectTimeout(
          base,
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
      : await fetchTimeout(base, { method: "POST", headers, body: JSON.stringify(buildBody()), signal: ctx.signal }, 120000);
    const data = await res.json().catch(() => null);
    if (!res.ok) throw makeApiErrorFromMeta(res.status, res.headers, data);
    // thoughtsTokenCount (tokeny myślenia) liczą się do kosztu — dolicz do output.
    if (data.usageMetadata) { inTok += data.usageMetadata.promptTokenCount || 0; outTok += (data.usageMetadata.candidatesTokenCount || 0) + (data.usageMetadata.thoughtsTokenCount || 0); }
    const cand = data.candidates?.[0];
    if (cand?.finishReason) lastFinishReason = cand.finishReason;
    // Grounding: prawdziwe źródła z metadanych (nie wymyślamy). Brak → zostaje pusto.
    if (useGrounding) { const c = parseGroundingCitations(data); if (c.length) groundCites = c; }
    return cand?.content?.parts || [];
  };

  // Strumieniowanie (SSE, tylko bezpośrednio) — tekst leci deltami; functionCall składamy.
  const streamUrl = `https://generativelanguage.googleapis.com/v1beta/models/${ctx.model}:streamGenerateContent?alt=sse`;
  const streamIdleMs = ctx.streamIdleTimeoutMs ?? 30_000;
  const requestStream = async (): Promise<Part[]> => {
    const headerTimeoutMs = ctx.connectTimeoutMs && ctx.connectTimeoutMs > 0 ? ctx.connectTimeoutMs : 120_000;
    const acc = new GeminiStreamAccumulator();
    let buf = "";
    if (useMainBridge) {
      const sRes = await bridgeStreamPost({
        url: streamUrl,
        apiKey: ctx.apiKey,
        headers,
        body: JSON.stringify(buildBody()),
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
      if (!sRes.ok) throw makeApiErrorFromMeta(sRes.status, sRes.headers, sRes.nonStreamedJson || null);
      if (sRes.nonStreamedJson) {
        const data = sRes.nonStreamedJson;
        if (data?.usageMetadata) { inTok += data.usageMetadata.promptTokenCount || 0; outTok += (data.usageMetadata.candidatesTokenCount || 0) + (data.usageMetadata.thoughtsTokenCount || 0); }
        const cand = data?.candidates?.[0];
        if (cand?.finishReason) lastFinishReason = cand.finishReason;
        return cand?.content?.parts || [];
      }
    } else {
      const linked = createLinkedAbort(ctx.signal, headerTimeoutMs);
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
      const dec = new TextDecoder();
      try {
        const res = await fetch(streamUrl, { method: "POST", headers, body: JSON.stringify(buildBody()), signal: linked.signal });
        linked.clearTimeoutOnly();
        if (!res.ok) {
          const data = await res.json().catch(() => null);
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
    if (acc.finishReason) lastFinishReason = acc.finishReason;
    if (useGrounding && acc.groundingChunks.length) {
      const c = parseGroundingCitations({ candidates: [{ groundingMetadata: { groundingChunks: acc.groundingChunks } }] });
      if (c.length) groundCites = c;
    }
    return [
      ...(acc.text ? [{ text: acc.text } as Part] : []),
      ...acc.calls().map((c) => {
        const fc: Part["functionCall"] = { name: c.name, args: (c.args as Record<string, unknown>) || {} };
        if (c.id) fc.id = c.id;
        const part: Part = { functionCall: fc };
        if (c.thoughtSignature) part.thoughtSignature = c.thoughtSignature; // zachowaj plan modelu
        return part;
      }),
    ];
  };

  const seenCalls = new Set<string>(); // tożsamości wywołań (nazwa+argumenty) — anty-zapętlenie
  let retriedTransient = false;
  while (guard++ < 8) {
    if (ctx.signal?.aborted) throw new Error("aborted");
    let parts: Part[];
    try {
      parts = canStream ? await requestStream() : await requestFull();
    } catch (e) {
      const em = e instanceof Error ? e.message : String(e);
      if (useGrounding && /\(400\)/.test(em) && /google.?search|grounding|search.*tool|multiple tools|tool use with function calling/i.test(em)) {
        useGrounding = false;
        guard--;
        continue;
      }
      if (useThinking && /\(400\)/.test(em) && /thinking|budget|level|generation_?config/i.test(em)) {
        useThinking = false;
        guard--;
        continue;
      }
      if (
        !ctx.fastFailover &&
        !retriedTransient &&
        !ctx.signal?.aborted &&
        /\((?:502|503|504)\)|failed to fetch|load failed|network|socket|econnreset/i.test(em)
      ) {
        retriedTransient = true;
        await new Promise((r) => setTimeout(r, 250));
        if (ctx.signal?.aborted) throw new Error("aborted");
        canStream = false;
        guard--;
        continue;
      }
      if (canStream && !ctx.signal?.aborted && !/timeout|abort|failed to fetch|load failed|network|\((?:400|401|402|403|404|429)\)/i.test(em)) {
        canStream = false; guard--; continue; // hiccup strumienia → pełna odpowiedź
      }
      throw e;
    }
    contents.push({ role: "model", parts });

    const calls = parts.filter((p) => p.functionCall);
    if (calls.length) {
      const responseParts: Part[] = [];
      for (const c of calls) {
        const name = c.functionCall!.name;
        const sig = callSignature(name, c.functionCall!.args);
        // Wykryj zapętlenie: IDENTYCZNE powtórzone wywołanie (ta sama nazwa+argumenty) → przerwij czytelnie.
        if (seenCalls.has(sig)) {
          return { text: `Przerwałem — narzędzie „${name}" było wywoływane w kółko z tymi samymi danymi.`, tools: [...used], usage: { inputTokens: inTok, outputTokens: outTok } };
        }
        seenCalls.add(sig);
        used.add(name);
        const out = await execTool(name, c.functionCall!.args || {});
        const rp: Part = { functionResponse: { name, response: { result: out } } };
        if (c.functionCall!.id) rp.functionResponse!.id = c.functionCall!.id; // dopasuj odpowiedź do wywołania
        responseParts.push(rp);
      }
      contents.push({ role: "user", parts: responseParts });
      continue;
    }

    const text = parts
      .filter((p) => p.text && !p.thought)
      .map((p) => p.text)
      .join("")
      .trim();
    return {
      text: text || "…",
      tools: [...used],
      usage: { inputTokens: inTok, outputTokens: outTok },
      ...(lastFinishReason ? { finishReason: lastFinishReason } : {}),
      ...(groundCites.length ? { citations: groundCites } : {}),
    };
  }
  return { text: "Zapętliłem się przy realizacji zadania.", tools: [...used], usage: { inputTokens: inTok, outputTokens: outTok } };
}
