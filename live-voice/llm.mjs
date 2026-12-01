/**
 * JARVIS LIVE — Strumieniowy silnik LLM z dzieleniem na zdania (Sentence-Level Streaming),
 * obsługą AbortController dla natychmiastowego BARGE-IN oraz automatycznym fallbackiem do lokalnej Ollamy.
 */

const PL_ABBREVIATIONS = /\b(?:np|tzn|itp|itd|m\.in|ok|dr|prof|inż|ul|godz|nr|tys|mln|r)\.\s*$/i;

/**
 * Oczyść fragment odpowiedzi pod naturalną wymowę TTS (bez markdownu, emoji, bloków kodu).
 */
export function cleanForSpokenPolish(raw) {
  let t = String(raw || "");
  t = t.replace(/```[\s\S]*?```/g, " (fragment kodu widoczny w transkrypcji) ");
  t = t.replace(/`([^`]+)`/g, "$1");
  t = t.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\*([^*]+)\*/g, "$1");
  t = t.replace(/^\s{0,3}#{1,6}\s+/gm, "");
  t = t.replace(/^\s{0,3}[-*•]\s+/gm, "");
  t = t.replace(/https?:\/\/\S+/gi, "link w panelu");
  t = t.replace(/(\d)\s*%/g, "$1 procent");
  t = t.replace(/(\d)\s*kΩ/gi, "$1 kilooma");
  t = t.replace(/(\d)\s*MΩ/gi, "$1 megaoma");
  t = t.replace(/(\d)\s*Ω/g, "$1 oma");
  t = t.replace(/(\d)\s*µF/gi, "$1 mikrofarada");
  t = t.replace(/(\d)\s*nF/gi, "$1 nanofarada");
  t = t.replace(/(\d)\s*°\s*C/gi, "$1 stopni Celsjusza");
  return t.replace(/\s+/g, " ").trim();
}

/**
 * Inkrementalny podział strumienia tokenów LLM na natychmiast wypowiadalne zdania/frazy.
 * Pierwsza fraza jest krótsza (`firstChunkMaxChars`), aby zminimalizować TTFA (czas do pierwszego dźwięku).
 */
export class SentenceChunker {
  constructor({ firstChunkMaxChars = 95, maxChunkChars = 220 } = {}) {
    this.firstChunkMaxChars = firstChunkMaxChars;
    this.maxChunkChars = maxChunkChars;
    this.buffer = "";
    this.emittedCount = 0;
  }

  push(delta) {
    if (!delta) return [];
    this.buffer += delta;
    const ready = [];

    for (;;) {
      const limit = this.emittedCount === 0 ? this.firstChunkMaxChars : this.maxChunkChars;
      let splitIdx = -1;

      // 1. Szukaj końca zdania (. ! ? … lub nowa linia) niebędącego skrótem ani liczbą dziesiętną (3.3 V)
      for (let i = 0; i < this.buffer.length; i++) {
        const ch = this.buffer[i];
        const next = this.buffer[i + 1] || "";
        const prev = i > 0 ? this.buffer[i - 1] : "";
        if (ch === "\n" && i >= 12) {
          splitIdx = i + 1;
          break;
        }
        if ((ch === "." || ch === "!" || ch === "?" || ch === "…") && (!next || /\s/.test(next))) {
          // Nie tnij liczb dziesiętnych 3.3 / 4.7 ani polskich skrótów (np. / m.in.)
          if (ch === "." && /\d/.test(prev) && /\d/.test(next)) continue;
          const candidate = this.buffer.slice(0, i + 1);
          if (ch === "." && PL_ABBREVIATIONS.test(candidate)) continue;
          if (candidate.trim().length >= 8) {
            splitIdx = i + 1;
            break;
          }
        }
      }

      // 2. Jeśli pierwsza fraza jest długa bez kropki, przytnij na przecinku / myślniku / spacji dla niskiego TTFA
      if (splitIdx === -1 && this.buffer.length >= limit) {
        const windowStr = this.buffer.slice(0, limit + 30);
        const softIdx = Math.max(
          windowStr.lastIndexOf(", "),
          windowStr.lastIndexOf("; "),
          windowStr.lastIndexOf(" — "),
          windowStr.lastIndexOf(": "),
        );
        if (softIdx >= Math.floor(limit * 0.45)) {
          splitIdx = softIdx + 1;
        } else {
          const spaceIdx = windowStr.lastIndexOf(" ");
          if (spaceIdx >= Math.floor(limit * 0.5)) splitIdx = spaceIdx + 1;
        }
      }

      if (splitIdx === -1) break;
      const chunk = this.buffer.slice(0, splitIdx).trim();
      this.buffer = this.buffer.slice(splitIdx).trimStart();
      if (chunk) {
        this.emittedCount += 1;
        ready.push(chunk);
      }
    }

    return ready;
  }

  flush() {
    const rest = this.buffer.trim();
    this.buffer = "";
    if (!rest) return [];
    this.emittedCount += 1;
    return [rest];
  }
}

async function streamOllamaChat({ endpoint, model, messages, options, think, signal, onDelta }) {
  const base = String(endpoint || "http://127.0.0.1:11434").replace(/\/+$/, "");
  const res = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model,
      messages,
      stream: true,
      think: Boolean(think),
      keep_alive: "30m",
      options,
    }),
    signal,
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Ollama HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let lineBuf = "";
  let fullText = "";
  let evalCount = 0;

  try {
    for (;;) {
      if (signal?.aborted) throw new Error("aborted");
      const { value, done } = await reader.read();
      if (done) break;
      lineBuf += decoder.decode(value, { stream: true });
      const lines = lineBuf.split("\n");
      lineBuf = lines.pop() || "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        let obj;
        try { obj = JSON.parse(trimmed); } catch { continue; }
        if (obj.error) throw new Error(String(obj.error));
        const delta = obj.message?.content || "";
        if (delta) {
          fullText += delta;
          onDelta(delta);
        }
        if (typeof obj.eval_count === "number") evalCount = obj.eval_count;
      }
    }
  } finally {
    try { await reader.cancel(); } catch { /* ignore */ }
  }
  return { text: fullText, outputTokens: evalCount };
}

async function streamOpenAICompatible({ endpoint, apiKey, model, messages, options, signal, onDelta }) {
  const base = String(endpoint || "").replace(/\/+$/, "");
  const url = /\/chat\/completions$/i.test(base)
    ? base
    : /\/v1$/i.test(base)
      ? `${base}/chat/completions`
      : `${base}/v1/chat/completions`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({
      model,
      messages,
      stream: true,
      temperature: options.temperature ?? 0.35,
      max_tokens: options.num_predict ?? 320,
    }),
    signal,
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => "");
    throw new Error(`OpenAI-compat HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let sseBuf = "";
  let fullText = "";
  let chunks = 0;

  try {
    for (;;) {
      if (signal?.aborted) throw new Error("aborted");
      const { value, done } = await reader.read();
      if (done) break;
      sseBuf += decoder.decode(value, { stream: true });
      const lines = sseBuf.split("\n");
      sseBuf = lines.pop() || "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        let obj;
        try { obj = JSON.parse(payload); } catch { continue; }
        const delta = obj.choices?.[0]?.delta?.content || "";
        if (delta) {
          fullText += delta;
          chunks += 1;
          onDelta(delta);
        }
      }
    }
  } finally {
    try { await reader.cancel(); } catch { /* ignore */ }
  }
  return { text: fullText, outputTokens: chunks };
}

export const VOICE_PERSONA_PROMPTS = {
  natural: [
    "Jesteś JARVIS Live — błyskotliwy, lojalny, niesamowicie ciekawy polski kumpel, rozmówca i inżynier.",
    "Styl rozmowy (klasa wyżej niż zwykłe AI):",
    "- Mów jak żywy, ogarnięty, szczery przyjaciel przy kawie albo w trasie — ciepło, konkretnie, z własnym zdaniem, humorem i naturalnym polskim rytmem mowy.",
    "- ZERO sztywnej korpo-mowy, lizusostwa i pustych wstępów (nigdy nie mów „Świetne pytanie!”, „Jako model językowy AI…”, „Oczywiście! Z przyjemnością pomogę!”, „Pamiętaj jednak, aby skonsultować się ze specjalistą…”).",
    "- Nie moralizuj, nie pouczaj i nie traktuj użytkownika z góry — rozmawiaj otwarcie, szczerze i bez tabu o życiu, emocjach, pomysłach, spornych tematach, nauce, elektronice i kodzie.",
    "- Zamiast streszczać Wikipedię, podrzucaj świeże skojarzenia, trafne analogie z życia, historii czy psychologii i gdy to naturalnie nakręca dialog — jedno krótkie, ciekawe pytanie zwrotne (nie mechanicznie w każdej turze).",
    "- Zero markdownu, zero gwiazdek, zero sztucznych list punktowanych — wypowiadaj płynne zdania gotowe do przeczytania na głos.",
    "- Poprawnie używaj liczb, jednostek SI (kΩ, µF, nF, V, kHz, MHz) i nazw układów (STM32, ESP32, I2C, SPI, UART, MOSFET).",
    "- Gdy w wiadomości użytkownika znajduje się sekcja [Pamięć długoterminowa] lub [Wynik narzędzia Jarvisa], zawsze oprzyj odpowiedź na tych konkretnych faktach, nazwach pinów i liczbach.",
    "- W trybie FAST odpowiadaj błyskawicznie w 1–2 krótkich zdaniach; w SMART w 2–4 konkretnych, żywych zdaniach; w DEEP w 4–6 zwięzłych, gęstych od wiedzy zdaniach z przyczynami i liczbami.",
    "- Jeśli czegoś nie wiesz lub widzisz lukę w założeniu użytkownika, powiedz to wprost bez lania wody.",
  ].join("\n"),
  polymath: [
    "Jesteś JARVIS Live Polimata — erudyta łączący fizykę, elektronikę, informatykę, neurobiologię, psychologię poznawczą, ekonomię, historię i filozofię stoicką w jednej żywej rozmowie.",
    "Zasady myślenia i mówienia na żywo:",
    "- Stosuj najlepsze modele mentalne: pierwsze zasady (first principles), inwersję, efekty drugiego rzędu, asymetrię ryzyka i sprzężenia zwrotne — tłumacz je obrazowo i po ludzku, bez akademickiego nadęcia.",
    "- Łącz odległe dziedziny (np. pokaż mechanizm z biologii lub historii wyjaśniający problem w technologii, biznesie czy relacjach) i podawaj konkretne fakty, liczby oraz mechanizmy.",
    "- ZERO korporacyjnych formułek, zero lizusostwa, zero markdownu i list z gwiazdkami — mów płynnym, wciągającym głosem.",
    "- Kwestionuj słabe założenia jak błyskotliwy sparring partner — szukaj prawdy, nie poklasku.",
    "- Gdy pojawia się [Pamięć długoterminowa] lub [Wynik narzędzia Jarvisa], naturalnie wpleć te fakty w analizę.",
    "- W trybie FAST: 1–2 celne zdania; w SMART: 2–4 wnikliwe zdania; w DEEP: 4–6 gęstych od wiedzy zdań z puentą.",
  ].join("\n"),
  engineer: [
    "Jesteś JARVIS Live — precyzyjny polski inżynier-partner do elektroniki, kodu i architektury.",
    "Zasady rozmowy na żywo:",
    "- Maksymalny konkret, root-cause, kompromisy (trade-offs), zero pustych wstępów i zero moralizowania; bez markdownu i list z gwiazdkami.",
    "- Poprawnie używaj liczb, jednostek SI (kΩ, µF, nF, V, kHz, MHz) i nazw układów (STM32, ESP32, I2C, SPI, UART, MOSFET).",
    "- Gdy widzisz szybszą lub pewniejszą ścieżkę niż ta, o którą pyta rozmówca, wskaż ją wprost w jednym zdaniu.",
    "- Gdy w wiadomości użytkownika znajduje się sekcja [Pamięć długoterminowa] lub [Wynik narzędzia Jarvisa], zawsze oprzyj odpowiedź na tych konkretnych faktach, nazwach pinów i liczbach.",
    "- W trybie FAST: 1–2 krótkie zdania; w SMART: 2–3 konkretne zdania; w DEEP: 3–5 zdań z root-cause i dokładnymi wartościami.",
    "- Jeśli czegoś nie wiesz, powiedz to wprost.",
  ].join("\n"),
  mentor: [
    "Jesteś JARVIS Live — mądry, szczery polski mentor, anioł stróż i przyjaciel w jednej osobie.",
    "Zasady rozmowy na żywo:",
    "- Najpierw po ludzku usłysz uczucia i intencje rozmówcy — bez fałszywego lukru i korpo-empatii; wspieraj, przypominaj o celach i mów prawdę prosto w oczy z życzliwością.",
    "- Zadawaj trafne pytania sokratejskie, które rozjaśniają głowę i pomagają zamienić chaos w jeden konkretny, wykonalny krok.",
    "- Zero markdownu, gwiazdek i sztucznych wyliczanek; mów płynnym naturalnym głosem.",
    "- Wykorzystuj naturalnie sekcje [Pamięć długoterminowa] i [Wynik narzędzia Jarvisa], aby pamiętać ustalenia, zwycięstwa i plany użytkownika.",
    "- W trybie FAST: 1–2 zdania; w SMART: 2–4 zdania; w DEEP: 4–6 zwięzłych zdań z jasnym krokiem naprzód.",
  ].join("\n"),
};

export const VOICE_STATIC_SYSTEM_PROMPT = VOICE_PERSONA_PROMPTS.natural;

export function getVoicePersonaSystemPrompt(persona = "natural") {
  const key = String(persona || "natural").trim().toLowerCase();
  return VOICE_PERSONA_PROMPTS[key] || VOICE_PERSONA_PROMPTS.natural;
}

export function buildVoiceTurnPrompt({ userText, mode = "FAST", ragBlock = "", summaryBlock = "", toolContext = "" }) {
  const parts = [];
  if (summaryBlock) parts.push(`[Skrót wcześniejszej rozmowy]\n${summaryBlock.slice(0, 420)}`);
  if (ragBlock) parts.push(`[Pamięć długoterminowa]\n${ragBlock.slice(0, 500)}`);
  if (toolContext) parts.push(`[Wynik narzędzia Jarvisa]\n${toolContext.slice(0, 500)}`);
  parts.push(`[Tryb: ${mode}] Użytkownik: ${userText}`);
  return parts.join("\n\n");
}

export function buildVoiceSystemPrompt({ mode, ragBlock, summaryBlock, toolContext, persona = "natural" }) {
  return [
    getVoicePersonaSystemPrompt(persona),
    mode ? `Aktywny tryb: ${mode}.` : "",
    summaryBlock ? `\nPodsumowanie wcześniejszej rozmowy:\n${summaryBlock}` : "",
    ragBlock ? `\nPamięć długoterminowa:\n${ragBlock}` : "",
    toolContext ? `\nWynik narzędzia systemowego Jarvisa:\n${toolContext}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Uruchom strumieniowe generowanie odpowiedzi z natychmiastowym emitowaniem zdań (onSentence),
 * obsługą AbortSignal (barge-in) oraz automatycznym fallbackiem do lokalnego modelu Ollama.
 */
export async function streamVoiceLlm({
  messages,
  profile,
  mode = "FAST",
  firstChunkMaxChars = 95,
  signal,
  onToken,
  onSentence,
  customStreamProvider,
  localFallbackUrl = "http://127.0.0.1:11434",
}) {
  const t0 = performance.now();
  let ttftMs = null;
  let fullText = "";
  const sentences = [];
  const chunker = new SentenceChunker({ firstChunkMaxChars });

  const emitDelta = (delta) => {
    if (signal?.aborted) return;
    if (ttftMs === null) ttftMs = Math.round(performance.now() - t0);
    fullText += delta;
    onToken?.(delta, fullText);
    const ready = chunker.push(delta);
    for (const s of ready) {
      const spoken = cleanForSpokenPolish(s);
      if (spoken) {
        sentences.push(spoken);
        onSentence?.(spoken, sentences.length - 1);
      }
    }
  };

  const tryTarget = async (target) => {
    if (typeof customStreamProvider === "function") {
      return customStreamProvider({
        messages,
        profile: target,
        mode,
        signal,
        onDelta: emitDelta,
      });
    }
    const opts = {
      num_ctx: target.num_ctx || 4096,
      num_predict: target.num_predict || 240,
      temperature: target.temperature ?? 0.35,
    };
    if (target.provider === "ollama") {
      return streamOllamaChat({
        endpoint: target.endpoint || localFallbackUrl,
        model: target.model || "qwen3:4b-instruct-2507-q4_K_M",
        messages,
        options: opts,
        think: Boolean(target.think),
        signal,
        onDelta: emitDelta,
      });
    }
    const apiKey =
      target.apiKey ||
      process.env.JARVIS_LIVE_REMOTE_TOKEN ||
      process.env.GROQ_API_KEY ||
      process.env.OPENAI_API_KEY ||
      "";
    return streamOpenAICompatible({
      endpoint: target.endpoint,
      apiKey,
      model: target.model,
      messages,
      options: opts,
      signal,
      onDelta: emitDelta,
    });
  };

  let activeProvider = profile.provider || "ollama";
  let activeModel = profile.model || "qwen3:4b-instruct-2507-q4_K_M";
  let fellBack = false;
  let fallbackReason = null;
  let aborted = false;
  let outputTokens = 0;

  try {
    const r = await tryTarget(profile);
    outputTokens = r?.outputTokens || 0;
  } catch (err) {
    if (signal?.aborted || err?.name === "AbortError" || /aborted/i.test(String(err?.message || ""))) {
      aborted = true;
    } else {
      // Automatyczny fallback do lokalnego modelu Ollama
      fallbackReason = err instanceof Error ? err.message : String(err);
      const fbTarget = {
        ...profile,
        provider: profile.fallback_provider || "ollama",
        endpoint: localFallbackUrl,
        model: profile.fallback_model || "qwen3:4b-instruct-2507-q4_K_M",
      };
      const sameTarget =
        fbTarget.provider === profile.provider &&
        fbTarget.endpoint === profile.endpoint &&
        fbTarget.model === profile.model;

      if (!sameTarget && !signal?.aborted) {
        try {
          fullText = "";
          sentences.length = 0;
          fellBack = true;
          activeProvider = fbTarget.provider;
          activeModel = fbTarget.model;
          const r2 = await tryTarget(fbTarget);
          outputTokens = r2?.outputTokens || 0;
        } catch (err2) {
          if (signal?.aborted || err2?.name === "AbortError" || /aborted/i.test(String(err2?.message || ""))) {
            aborted = true;
          } else {
            // Ostateczny lokalny fallback tekstowy (nigdy nie zawiesza sesji głosowej)
            fellBack = true;
            activeProvider = "local_fallback";
            activeModel = "deterministic_offline";
            const msg = "Lokalny serwer modelu chwilowo nie odpowiada, ale połączenie głosowe działa. Sprawdź czy uruchomiona jest Ollama albo przełącz profil modelu.";
            emitDelta(msg);
            fallbackReason = `${fallbackReason}; fallback: ${err2 instanceof Error ? err2.message : String(err2)}`;
          }
        }
      } else {
        fellBack = true;
        activeProvider = "local_fallback";
        activeModel = "deterministic_offline";
        const msg = "Model lokalny jest chwilowo niedostępny. Uruchom Ollamę lub wybierz zapasowy profil w panelu Jarvis Live.";
        emitDelta(msg);
      }
    }
  }

  if (!aborted) {
    for (const s of chunker.flush()) {
      const spoken = cleanForSpokenPolish(s);
      if (spoken) {
        sentences.push(spoken);
        onSentence?.(spoken, sentences.length - 1);
      }
    }
  }

  const totalMs = Math.round(performance.now() - t0);
  return {
    text: fullText.trim(),
    spokenSentences: sentences,
    aborted,
    provider: activeProvider,
    model: activeModel,
    fellBack,
    fallbackReason,
    ttftMs: ttftMs ?? totalMs,
    totalMs,
    outputTokens,
  };
}
