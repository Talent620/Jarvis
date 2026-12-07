# ADR-0017 — Równoważność Google Colab GPU z Modalem (Pełne Narzędzia i Rozmowa `:3230`)

- **Status:** proposed
- **Data:** 2026-12-06
- **Autor:** Antigravity
- **Decyzja właściciela:** Właściciel zapytał, czy rozmowa przez Google Colab ma ten sam poziom i pełne uprawnienia co Modal, i zlecił pełne wyrównanie obu ścieżek.

## Kontekst
1. Profil właściciela `UNRESTRICTED` ([`ADR-0015`](ADR-0015-owner-unrestricted-autonomy.md)) działał już globalnie dla uprawnień UI/akcji, jednak dla samego dostawcy Google Colab (`provider === "modal"` z tunelem `*.trycloudflare.com`) w `src/lib/brain.ts` nadal obowiązywała twarda blokada `attemptTools = isColabAttempt ? [] : ...`. W efekcie w trybie czatu lub pętli głosowej `loop` opartej wyłącznie na Colabie model AI nie otrzymywał listy narzędzi (nawet `voice_confirm_popup`, `dual_cortex_execute`, `antigravity_k53_run`, `add_task`, `gmail_send`), mimo że serwer `JARVIS_COLAB_LIVE_PHONE.ipynb` wspiera już OpenAI `tools` (do 64 funkcji).
2. Lokalny serwer Full-Duplex `live-voice` (`:3230`) potrafił korzystać z Colaba jako modelu LLM (`/api/colab/connect`), ale nie przekazywał flag `voice_tts`/`voice_asr` ani protokołu Colaba (`/v1/audio/speech` i `/v1/audio/transcriptions`) do `asr.mjs` i `tts.mjs` oraz nie wysyłał nagłówka `x-colab-token` i `chat_template_kwargs: { enable_thinking: false }`.

## Decyzja
1. **Inteligentne odblokowanie narzędzi dla Google Colab (`src/lib/toolSelector.ts`, `src/lib/brain.ts`, `src/lib/providers/openai.ts`):**
   - Dodano funkcję `selectToolsForColabGpu(query, defs, systemChars, maxTools = 64)` oraz sklasyfikowano `voice_confirm_popup` w grupach `desktop` i `android` (z polskimi wyzwalaczami głosowymi typu *„potwierdzam”*, *„akceptuj”*, *„zezwól”*, *„okienko”*).
   - W `askJarvis` (`src/lib/brain.ts`) usunięto sztywne `tools = []` dla Colaba: dla zwykłych powitań/luźnej rozmowy nadal leci `[]` (zachowanie szybkości i testów `0` narzutu), a dla poleceń zadaniowych, systemowych, poczty lub klikania okienek model Colaba dostaje dopasowane narzędzia (maks. `64` funkcje) wraz z nagłówkiem `X-Colab-Token`.
   - Rozszerzono samonaprawę w `src/lib/providers/openai.ts`: jeśli wybrany model bez cenzury (`uncensored`) na Colabie lub vLLM odrzuci schematy narzędzi (`400` / `--enable-auto-tool-choice` / `chat template`), klient ponawia żądanie bez `tools`, zamiast przerywać rozmowę.
2. **Pełna integracja audio i LLM Colaba w serwerze Full-Duplex `:3230` (`live-voice/`):**
   - `live-voice/asr.mjs`: obsługa `/v1/audio/transcriptions` (`FormData` WAV + `Bearer` + `X-Colab-Token`, raportowane jako `colab_whisper_gpu`) równorzędnie z `/v1/stt` Modala.
   - `live-voice/tts.mjs`: obsługa `/v1/audio/speech` (strumień WAV/PCM oraz dekodowanie MP3 przez `ffmpeg` gdy dostępny, z natychmiastowym przerywaniem barge-in i bezstratnym fallbackiem na lokalny TTS) obok `/v1/tts` Modala.
   - `live-voice/llm.mjs`: przekazywanie `x-colab-token` oraz `chat_template_kwargs: { enable_thinking: false }` dla modeli Qwen3.
   - `live-voice/server.mjs`: przechowywanie w RAM flag `voiceTts`, `voiceAsr` i `ttsVoice` z `/health` Colaba (z pełną redakcją sekretów w odpowiedziach REST) i automatyczne przekazywanie ich do `asrEngine.transcribe` oraz `ttsEngine.synthesizeSentenceStream`.
