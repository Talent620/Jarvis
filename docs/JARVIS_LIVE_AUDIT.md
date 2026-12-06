# JARVIS LIVE — Audyt Istniejącej Architektury i Mapa Integracji (Faza 1)

**Data audytu:** 2026-12-01  
**Gałąź:** `feat/jarvis-live-voice` (punkt startowy `87b4185`, `main` nienaruszony: `8bc8e0388539c41adad1729ae796c998becfefe8`)  
**Środowisko lokalne:** Linux x86_64 (VM Devbox), `2 vCPU` Intel Xeon @ `2.30 GHz`, `7.8 GiB` RAM (`7.2 GiB` wolne), `77 GiB` dysku, `Node.js v22.23.5` (z `ws` oraz wbudowanym `node:sqlite`), `Python 3.12.16` (`sqlite3 3.45.1`, `fastapi`, `uvicorn`, `aiohttp`, `pydantic`), lokalna `Ollama` (`qwen3:4b-instruct-2507-q4_K_M`, `qwen2.5-coder:3b`).

---

## 1. Stan wyjściowy istniejącego Jarvisa

### 1.1. Obsługa głosu (ASR, TTS, Live, Barge-In)
| Moduł | Rola obecna | Ograniczenia zidentyfikowane przed wdrożeniem Jarvis Live |
|---|---|---|
| `src/lib/liveVoice.ts` | Dwukierunkowy WebSocket do **Gemini Live API** (`BidiGenerateContent`, PCM16 16 kHz → 24 kHz, opcjonalna kamera 1 fps) | Działa **wyłącznie** z kluczem Google Gemini; korzysta z przestarzałego `ScriptProcessorNode`; brak lokalnego/niezależnego silnika real-time, brak routera `FAST/SMART/DEEP`, brak jawnej telemetrii opóźnień |
| `src/lib/voiceLoop.ts` | Pętla rozmowy `ConversationLoop` (`createListener` → `askJarvis` → `speak`) + `BargeInController` RMS | Tryb półdupleksowy („krótkofalówka”): czeka na koniec wypowiedzi przed pełnym zapytaniem HTTP LLM i pełną odpowiedzią przed TTS; brak strumieniowania zdaniowego (sentence-level LLM→TTS); przy przerwaniu nie zachowuje uciętego prefiksu odpowiedzi asystenta w historii |
| `src/lib/voice.ts` · `src/lib/streamingTts.ts` | TTS: Gemini, ElevenLabs, OpenAI TTS, Modal Voice TTS, Kokoro (`localTts.ts`, głównie EN), Web Speech API, Android `NativeTTS` | Brak adaptera lokalnego **Piper TTS**; brak zdalnego adaptera profilowanego z Colaba (`VibeVoice` / `XTTS`); brak jednego strumienia WebSocket audio PCM z natychmiastowym unieważnianiem `turnId` |
| `src/lib/whisperListener.ts` · `src/lib/localWhisper.ts` · `src/lib/mic.ts` | STT: Web Speech API, Groq Whisper (upload całego pliku po ciszy), `Xenova/whisper-base` (WASM/WebGPU), `micAudioConstraints` (AEC/NS/AGC) | Upload po zakończeniu wypowiedzi generuje wysokie opóźnienie; brak **Silero VAD** po stronie serwera strumieniowego i brak polskiego słownika kontekstowego/normalizatora elektroniki i IT (`STM32`, `ESP32`, `I2C`, `SPI`, `UART`, `MOSFET`, `kΩ`, `µF`) |
| `deploy/modal_voice.py` | Zdalny mikroserwis Modal GPU (`faster-whisper large-v3-turbo` + `Chatterbox`, `/v1/stt`, `/v1/tts`, `/v1/duplex`) | Wymaga płatnego GPU Modal i nie uruchamia lokalnego routera LLM/pamięci/narzędzi na komputerze użytkownika |

### 1.2. Dostawcy LLM i routing
- `src/lib/brain.ts`, `src/lib/providers/*`, `src/lib/modelRouter.ts`, `src/lib/autocore/*`: obsługują `anthropic`, `gemini`, `groq`, `cerebras`, `mistral`, `cohere`, `openrouter`, `nvidia`, `github`, `modal`, `ollama`, `webllm`.
- `forge/providers.mjs`: wielodostawcowa pula z preferencją lokalnej Ollamy (`qwen3:4b-instruct-2507-q4_K_M`, `qwen2.5-coder:3b`) oraz regułą zero-cost.
- **Luka dla Jarvis Live:** brak dedykowanego routera rozmowy głosowej **`FAST` / `SMART` / `DEEP`** opartego na dynamicznym pliku profili `config/voice_profiles.json` zasilanym przez benchmark Colab Pro+ (`benchmark_report.json`) z automatycznym fallbackiem do lokalnej Ollamy.

### 1.3. Pamięć (krótkoterminowa i długoterminowa)
- Przeglądarka/Electron: `localStorage` + `IndexedDB (Dexie)` w `src/lib/store.ts`, `src/lib/memory.ts` (wektory Gemini/Ollama/Transformers.js + MMR + RRF), `src/lib/coreMemory.ts`, `src/lib/episodicMemory.ts`, `src/lib/sleepCompute.ts`.
- Opcjonalny klient REST: `src/lib/memoryService.ts` (Mem0 + Qdrant z `server/docker-compose.yml`).
- **Luka dla Jarvis Live:** brak lokalnej, trwałej bazy **SQLite** (z FTS5 + wektorami i opcjonalnym adapterem **ChromaDB**) po stronie usługi głosowej, która przetrwa restart usługi/komputera, oddzieli sesję krótkoterminową od wyselekcjonowanych faktów długoterminowych (bez śmieci), wykona automatyczne podsumowanie długich rozmów i wystawi pełny CRUD (przegląd, edycja, usuwanie) w UI Live.

### 1.4. Narzędzia, MCP, demony lokalne i bezpieczeństwo
- Narzędzia klienta: `src/lib/tools.ts` (`150` narzędzi), `src/lib/permissions.ts` (`riskOf`, `requestConsent` fail-closed, `audit`), `src/lib/mcp.ts`, `src/lib/mcpBridge.ts`.
- Narzędzia lokalne desktop/Electron: `electron/workspace-tools.cjs` (pliki z `realpathSync`, `git`, `terminal`, `docker`, `sqlite`, `http`, `browser`), `electron/mcp-stdio.cjs`, `electron/main.cjs`, `electron/preload.cjs`.
- Istniejące wzorce lokalnych demonów loopback (zgodne z architekturą bezpieczeństwa Jarvisa):
  - **Site OS:** `site-os/server.mjs` → `127.0.0.1:3210` (`electron/local-siteos.cjs`)
  - **Jarvis Forge:** `forge/server.mjs` → `127.0.0.1:3220` (`electron/local-forge.cjs`)
- **Spójne rozszerzenie:** **Jarvis Live Voice Engine** jako trzeci natywny demon loopback: **`live-voice/server.mjs` → `127.0.0.1:3230`** + `electron/local-live.cjs` + usługa systemowa `deploy/systemd/jarvis-live.service`!

### 1.5. Interfejs rozmowy (`src/components/LiveOverlay.tsx`)
- Obecnie wspiera 2 silniki (`"gemini"` | `"loop"`), wyświetla pulsujący orb, podpis, opcjonalną kamerę i przycisk zakończenia.
- Kontrakt kompatybilności zweryfikowany w `scripts/e2e-xvfb-probe.cjs` (Flow F): w trybie `provider: "auto"` + `ollamaUrl` bez kluczy chmury okno musi pozostać odblokowane i pokazywać etykietę `OLLAMA (LOKALNY)` przy `0` błędach CORS i `0` wyjątkach JS.
- **Plan rozbudowy UI:** dodać natywny silnik `"jarvis-live"` (auto-wykrywający `:3230` z płynnym fallbackiem do `"loop"` / `"gemini"`), duży przycisk rozmowy + natychmiastowy `Mute`, animacje stanów (nasłuch, przetwarzanie, mówienie, **barge-in**), panel diagnostyczny na żywo (model, opóźnienie `ms`, GPU, pamięć, stan połączenia, przełącznik `AUTO / FAST / SMART / DEEP`), transkrypcję na żywo, szufladę pamięci długoterminowej (podgląd/edycja/usuwanie) oraz widoczną kartę potwierdzenia niebezpiecznych akcji.

---

## 2. Wyniki testów bazowych przed zmianami

Uruchomiono bazowy pakiet testów głosu i pamięci (`vitest run`):
- `tests/liveVoice.test.ts`: **10/10 PASS**
- `tests/voiceLoop.test.ts`: **5/5 PASS**
- `tests/voicePersona.test.ts`: **4/4 PASS**
- `tests/modalVoice.test.ts`: **4/4 PASS**
- `tests/streamingTts.test.ts`: **6/6 PASS**
- `tests/memory.test.ts`: **10/10 PASS**
- `tests/memoryService.test.ts`: **8/8 PASS**
- **Razem (stan bazowy):** **`7/7` plików · `47/47` testów `PASS` (`10.07 s`)**; pełny stan repozytorium przed startem: **`384/384` plików · `3265/3265` testów `PASS`**, `lint = PASS`, `build = PASS`, `secret-scan = PASS`.

---

## 3. Mapa integracji docelowej (`JARVIS LIVE`)

```text
[Mikrofon Klienta (AEC/NS/AGC, 16kHz PCM16)]
        │  WebSocket (binarne ramki PCM16 + JSON sterujące)
        ▼
[live-voice/server.mjs @ 127.0.0.1:3230 (token auth + loopback)]
  ├─ live-voice/vad.mjs      → Silero VAD (ONNX/Python) / Harmonic-Spectral VAD + Echo-Guard Barge-In
  ├─ live-voice/asr.mjs      → faster-whisper / Colab / Modal / Groq + Polski Korektor Techniczny (STM32/ESP32/I2C/IT)
  ├─ live-voice/memory.mjs   → SQLite (WAL + FTS5) + opcjonalny ChromaDB (krótkoterminowa sesja + długoterminowy RAG + CRUD)
  ├─ live-voice/router.mjs   → FAST / SMART / DEEP (config/voice_profiles.json ← scripts/apply_colab_benchmark.py ← JARVIS_LIVE_COLAB.ipynb)
  ├─ live-voice/llm.mjs      → Streaming LLM (Ollama / Colab / OpenAI-compat) + SentenceChunker + AbortController Barge-In
  ├─ live-voice/tools.mjs    → Git, pliki (realpathSync), testy/build, Forge (:3220), dokumentacja, pamięć + TWARDA BRAMKA ZGODY
  └─ live-voice/tts.mjs      → Streaming PCM16 24kHz (Piper / ElevenLabs / Colab VibeVoice/XTTS / builtin-pcm)
        │  WebSocket (binarne ramki PCM16 24kHz z turnId + transkrypcja/diagnostyka JSON)
        ▼
[src/lib/jarvisLiveClient.ts + src/components/LiveOverlay.tsx]
  ├─ AudioContext 24kHz (natychmiastowy flush kolejki przy barge-in)
  ├─ Auto-reconnect + odtworzenie sesji po restarcie + fallback do lokalnego modelu
  └─ Usługa systemowa: deploy/systemd/jarvis-live.service + scripts/install-live-service.sh + electron/local-live.cjs
```
