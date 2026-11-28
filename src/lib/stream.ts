// Strumieniowanie odpowiedzi (SSE) dla API zgodnego z OpenAI. Akumulator składa fragmenty
// treści i wywołań narzędzi przychodzące w deltach — testowalny niezależnie od sieci.

export interface StreamToolCall {
  id: string;
  name: string;
  arguments: string;
}

export class OAIStreamAccumulator {
  content = "";
  usage?: { inputTokens: number; outputTokens: number };
  finishReason: string | null = null;
  private tc: StreamToolCall[] = [];

  /** Wchłoń jeden obiekt JSON z linii `data:`. Zwraca PRZYROST treści (deltę) do onToken. */
  push(obj: any): string {
    const choice = obj?.choices?.[0];
    const delta = choice?.delta || {};
    let out = "";
    if (typeof delta.content === "string" && delta.content) {
      this.content += delta.content;
      out = delta.content;
    }
    if (Array.isArray(delta.tool_calls)) {
      for (const t of delta.tool_calls) {
        const i = typeof t.index === "number" ? t.index : 0;
        const cur = this.tc[i] || (this.tc[i] = { id: "", name: "", arguments: "" });
        if (t.id) cur.id = t.id;
        if (t.function?.name) cur.name += t.function.name;
        if (t.function?.arguments) cur.arguments += t.function.arguments;
      }
    }
    if (choice?.finish_reason) this.finishReason = choice.finish_reason;
    if (obj?.usage) {
      this.usage = {
        inputTokens: obj.usage.prompt_tokens || 0,
        outputTokens: obj.usage.completion_tokens || 0,
      };
    }
    return out;
  }

  /** Zebrane (kompletne) wywołania narzędzi, bez „dziur". */
  toolCalls(): StreamToolCall[] {
    return this.tc.filter((t) => t && t.name);
  }
}

/**
 * Wyodrębnij kompletne zdarzenia SSE z bufora tekstu. Zwraca sparsowane obiekty `data:`
 * (pomija `[DONE]` i nie-data linie) oraz RESZTĘ bufora (niedokończona linia) do doklejenia.
 */
export function drainSSE(buffer: string): { events: any[]; rest: string } {
  const events: any[] = [];
  // Zdarzenia rozdzielone podwójnym newline (LF lub CRLF z proxy HTTP/1.1); trzymamy ostatni fragment.
  const parts = buffer.split(/\r?\n\r?\n/);
  const rest = parts.pop() ?? "";
  for (const block of parts) {
    for (const line of block.split(/\r?\n/)) {
      const m = line.match(/^data:\s?(.*)$/);
      if (!m) continue;
      const payload = m[1].trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        events.push(JSON.parse(payload));
      } catch {
        /* niekompletny/uszkodzony fragment — pomiń */
      }
    }
  }
  return { events, rest };
}

// --- Anthropic (Claude) — zdarzenia SSE typu message_start / content_block_delta / ... ---
// UWAGA: w trybie strumieniowym wyłączamy „thinking" (caller), więc bloki to tekst + tool_use.

interface AnthBlock {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: unknown;
  _json?: string;
}

export class AnthStreamAccumulator {
  usage = { inputTokens: 0, outputTokens: 0 };
  stopReason: string | null = null;
  private blocks: AnthBlock[] = [];

  push(obj: any): string {
    const t = obj?.type;
    if (t === "message_start") {
      this.usage.inputTokens += obj.message?.usage?.input_tokens || 0;
      return "";
    }
    if (t === "content_block_start") {
      const cb = obj.content_block || {};
      this.blocks[obj.index] = {
        type: cb.type,
        id: cb.id,
        name: cb.name,
        ...(cb.type === "text" ? { text: "" } : {}),
        ...(cb.type === "tool_use" ? { _json: "" } : {}),
      };
      return "";
    }
    if (t === "content_block_delta") {
      const d = obj.delta || {};
      const b = this.blocks[obj.index] || (this.blocks[obj.index] = { type: "text", text: "" });
      if (d.type === "text_delta") {
        b.text = (b.text || "") + (d.text || "");
        return d.text || "";
      }
      if (d.type === "input_json_delta") {
        b._json = (b._json || "") + (d.partial_json || "");
      }
      return "";
    }
    if (t === "content_block_stop") {
      const b = this.blocks[obj.index];
      if (b && b._json !== undefined) {
        try { b.input = JSON.parse(b._json || "{}"); } catch { b.input = {}; }
      }
      return "";
    }
    if (t === "message_delta") {
      if (obj.delta?.stop_reason) this.stopReason = obj.delta.stop_reason;
      // `message_delta.usage.output_tokens` to BIEŻĄCA SUMA (kumulatyw), nie przyrost — przy wielu
      // zdarzeniach delta `+=` zawyżałoby koszt. Przypisujemy najnowszą wartość (jak akumulator OpenAI).
      if (typeof obj.usage?.output_tokens === "number") this.usage.outputTokens = obj.usage.output_tokens;
      return "";
    }
    return "";
  }

  /** Bloki treści w formacie API (text + tool_use z poskładanym input). */
  content(): { type: string; text?: string; id?: string; name?: string; input?: unknown }[] {
    return this.blocks
      .filter((b) => b && b.type)
      .map((b) =>
        b.type === "text"
          ? { type: "text", text: b.text || "" }
          : { type: b.type, id: b.id, name: b.name, input: b.input ?? {} },
      );
  }
}

// --- Gemini — SSE z candidates[0].content.parts[] (text lub functionCall) ---

export class GeminiStreamAccumulator {
  usage = { inputTokens: 0, outputTokens: 0 };
  text = "";
  finishReason: string | null = null;
  groundingChunks: any[] = [];
  private functionCalls: { name: string; args: unknown; thoughtSignature?: string; id?: string }[] = [];

  push(obj: any): string {
    let out = "";
    const cand = obj?.candidates?.[0];
    if (cand?.finishReason) this.finishReason = cand.finishReason;
    const gmChunks = cand?.groundingMetadata?.groundingChunks;
    if (Array.isArray(gmChunks) && gmChunks.length) {
      this.groundingChunks = gmChunks;
    }
    const parts = cand?.content?.parts;
    if (Array.isArray(parts)) {
      for (const p of parts) {
        // Nie dołączaj wewnętrznego łańcucha myślowego Gemini 2.5 (`p.thought === true`) do odpowiedzi dla użytkownika.
        if (p.thought === true) continue;
        if (typeof p.text === "string" && p.text) {
          this.text += p.text;
          out += p.text;
        }
        if (p.functionCall?.name) {
          // Zachowaj podpis rozumowania (thoughtSignature) i id wywołania — Gemini potrzebuje ich,
          // by NIE zgubić własnego planu między kolejnymi narzędziami.
          this.functionCalls.push({
            name: p.functionCall.name,
            args: p.functionCall.args ?? {},
            thoughtSignature: typeof p.thoughtSignature === "string" ? p.thoughtSignature : undefined,
            id: typeof p.functionCall.id === "string" ? p.functionCall.id : undefined,
          });
        }
      }
    }
    const u = obj?.usageMetadata;
    if (u) {
      this.usage.inputTokens = u.promptTokenCount || this.usage.inputTokens;
      // thoughtsTokenCount (tokeny myślenia Gemini) liczą się do kosztu — dolicz do output.
      const out2 = (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0);
      this.usage.outputTokens = out2 || this.usage.outputTokens;
    }
    return out;
  }

  calls(): { name: string; args: unknown; thoughtSignature?: string; id?: string }[] {
    return this.functionCalls;
  }
}

