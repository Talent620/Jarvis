# ADR-0010: JARVIS LIVE — Dwukierunkowy Silnik Rozmowy Głosowej Real-Time (Full-Duplex WebSocket PCM16)

- **Status:** proposed
- **Data:** 2026-12-01
- **Autor:** antigravity
- **Zakres:** `live-voice/*`, `config/voice_profiles.json`, `JARVIS_LIVE_COLAB.ipynb`, `scripts/apply_colab_benchmark.py`, `deploy/systemd/jarvis-live.service`, `scripts/install-live-service.sh`, `electron/local-live.cjs`, `electron/main.cjs`, `electron/preload.cjs`, `src/lib/desktop.ts`, `src/lib/jarvisLiveClient.ts`, `src/components/LiveOverlay.tsx`, `src/styles/index.css`, `src/types.ts`, `src/lib/store.ts`, `tests/jarvisLiveVoice.test.ts`, `tests/jarvisLiveColabScripts.test.ts`, `tests/jarvis_live_20_pl_scenarios/*`, `docs/JARVIS_LIVE_*.md`

## Kontekst
Audyt istniejącej warstwy głosowej Jarvisa (`docs/JARVIS_LIVE_AUDIT.md`) ujawnił, że aplikacja posiadała dwa skrajne tory głosowe:
1. `src/lib/liveVoice.ts` (Gemini Live WebSocket) — zależny wyłącznie od płatnego/chmurowego klucza Google Gemini i bez lokalnej pamięci SQLite ani lokalnych narzędzi repozytorium.
2. `src/lib/voiceLoop.ts` (`ConversationLoop`) — półdupleksowa pętla oparta o `SpeechRecognition` + `speechSynthesis` po zakończeniu całej wypowiedzi, bez prawdziwego strumieniowania ramek PCM16, bez natychmiastowego barge-in z zachowaniem wypowiedzianego prefiksu, bez routingu `FAST`/`SMART`/`DEEP`, bez trwałej bazy SQLite/FTS5 i bez integracji z benchmarkami GPU z Google Colab Pro+.

Dodatkowo brakowało stałej usługi systemowej (`systemd --user`), automatycznego startu lokalnego silnika głosowego w Electronie, dynamicznego systemu profili oraz dedykowanej analizy kosztów serwera GPU 24/7 oddzielonej od Colaba.

## Decyzja
1. **Dedykowany silnik `live-voice/` w Node.js 22 ESM (0 nowych zależności npm — używa wbudowanego `node:sqlite` + istniejącego `ws`):**
   - `live-voice/server.mjs` — dwukierunkowy serwer WebSocket `/ws/live` + REST na `127.0.0.1:3230` (loopback-only, blokada `Origin: null`, 256-bitowy token sesyjny `0600` w `.jarvis-live/runtime/connection.json`). Protokół binarny: klient wysyła ciągłe ramki PCM16 16 kHz, serwer zwraca ramki `[turnId:u32LE | sampleRate:u32LE | PCM16 24 kHz]`.
   - `live-voice/vad.mjs` — strumieniowy VAD na ramkach 32 ms z pre-roll ~96 ms, auto-detekcją Silero VAD oraz adaptacyjnym detektorem harmoniczno-spektralnym i **Echo-Guard** dla niezawodnego **Barge-In**.
   - `live-voice/asr.mjs` — wieloadapterowe ASR PL (`faster-whisper`, zdalny GPU, Groq Whisper) z deterministycznym normalizatorem polskich terminów elektronicznych i IT (`STM32`, `ESP32`, `I2C`, `SPI`, `MOSFET`, `kΩ`, `µF`, `TypeScript`, `SQLite`).
   - `live-voice/router.mjs` — router intencji `FAST` / `SMART` / `DEEP` (auto + ręczne nadpisanie z UI), chroniący lekką rozmowę przed ciężkimi modelami, z automatycznym lokalnym fallbackiem Ollama.
   - `live-voice/llm.mjs` — strumieniowe LLM (Ollama NDJSON + OpenAI SSE) z `SentenceChunker` (sentence-level pipelining do TTS bez cięcia liczb dziesiętnych i polskich skrótów) oraz pełnym `AbortController` przerywającym generowanie i zapisującym `spokenPrefix` przy barge-in.
   - `live-voice/tts.mjs` — modularny strumieniowy TTS 24 kHz PCM16 (`Piper`, zdalny GPU, `ElevenLabs`, `espeak-ng`, deterministyczny `builtin_pcm`).
   - `live-voice/memory.mjs` — trwała baza SQLite WAL + FTS5 (`DatabaseSync` ładowane przez `createRequire(import.meta.url)("node:sqlite")` dla 100% zgodności z Node 22 ESM i Vitest/Vite 5) z oddzielną pamięcią krótkoterminową sesji (auto-podsumowanie >12 tur) i selektywną pamięcią długoterminową (odrzucanie szumu, RAG FTS5 + 64-dim wektory trigramowe + opcjonalny most HTTP do ChromaDB + pełny CRUD).
   - `live-voice/tools.mjs` — bezpieczny most narzędzi (Git, pliki/kod z granicą `realpathSync` i blokadą `.env`/symlinków, dokumentacja układów, testy/build, Forge, pamięć) oraz **twarda bramka potwierdzenia** dla akcji destrukcyjnych (`delete_file`, `send_message`, `dangerous_command`).
2. **Ekosystem Google Colab Pro+ i dynamiczne profile (`config/voice_profiles.json`, `JARVIS_LIVE_COLAB.ipynb`, `scripts/apply_colab_benchmark.py`):**
   - Natychmiast działające domyślne profile lokalne (Ollama `qwen3:4b-instruct-2507-q4_K_M` / `qwen2.5-coder:3b`).
   - Notebook Colab Pro+ z twardym bezpiecznikiem `MAX_CU_BUDGET = 120.0 CU` (przy saldzie 1219,31 CU), montowaniem Drive, porównaniem Qwen/Gemma/GPT-OSS/Bielik, potoku Silero/faster-whisper/Piper/ElevenLabs/XTTS/Chatterbox, HF `speech-to-speech` i VibeVoice oraz opcjonalnym tokenowanym endpointem zgodnym z ToS (bez keep-alive).
   - Atomowy importer `apply_colab_benchmark.py` z walidacją sekretów, kopią `.bak` i zachowaniem lokalnego fallbacku.
3. **Usługa systemowa, Electron IPC i wsteczna kompatybilność UI:**
   - `deploy/systemd/jarvis-live.service` + `scripts/install-live-service.sh` dla stałej pracy w tle na Ubuntu.
   - `electron/local-live.cjs` + IPC `jarvis:live-ensure-local` w `electron/main.cjs` (bez nadpisywania CORS dla `:3230` i z zamknięciem w `will-quit`).
   - Modernizacja `src/components/LiveOverlay.tsx` + `src/lib/jarvisLiveClient.ts` (ES2019 / Chrome 79 safe) z zachowaniem 100% wstecznej kompatybilności z Gemini Live, `ConversationLoop` oraz testem E2E Flow F (`OLLAMA (LOKALNY)` gdy `:3230` jest wyłączony).

## Konsekwencje
- **Pozytywne:**
  - Prawdziwy full-duplex PCM16 z natychmiastowym barge-in, trwałą pamięcią między restartami i bramką bezpieczeństwa bez dodawania ani jednej zewnętrznej zależności npm.
  - Zero regresji w istniejących trybach głosowych i teście Xvfb E2E Flow F.
  - Uczciwe oddzielenie lokalnych wyników pomiarowych od przyszłych wyników GPU Colab Pro+ i osobnego planu kosztów serwera 24/7 (`docs/JARVIS_LIVE_DEDICATED_SERVER_COSTS.md`).
- **Ryzyka / uwagi operacyjne:**
  - Na maszynie bez GPU (2 vCPU) TTFT lokalnej Ollamy 4B/3B jest ograniczone wydajnością CPU; docelowe opóźnienia `< 700 ms` wymagają akceleracji GPU (lokalne RTX / Colab Pro+ / dedykowany serwer GPU).
  - `node:sqlite` w Node 22 emituje ostrzeżenie `ExperimentalWarning` na stderr — jest to zachowanie spodziewane i nie wpływa na stabilność ani kod wyjścia.
