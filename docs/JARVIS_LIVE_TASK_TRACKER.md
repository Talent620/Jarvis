# JARVIS LIVE — Task Tracker (Autonomous Execution)

**Gałąź robocza:** `feat/jarvis-live-voice` (utworzona z czystego commita bazowego `87b4185`)  
**Zasada odhaczania:** pozycję oznaczamy `[x]` **wyłącznie** po kompilacji/walidacji i przejściu testów.

---

## Faza 1: Audyt istniejącego Jarvisa i stan bazowy
- [x] Sprawdzenie `git status`, `git log`, `project-memory/CURRENT_STATE.md`, `failed-attempts.md`, ADR i środowiska sprzętowego (`2 vCPU Xeon 2.30 GHz`, `7.8 GiB RAM`, `Node 22.23.5` z `ws` i `node:sqlite`, `Python 3.12.16` z `sqlite3/fastapi/uvicorn`, lokalna `Ollama` z `qwen3:4b-instruct-2507-q4_K_M` i `qwen2.5-coder:3b`)
- [x] Utworzenie `docs/JARVIS_LIVE_TASK_TRACKER.md`
- [x] Utworzenie kompletnego audytu architektury i mapy integracji w `docs/JARVIS_LIVE_AUDIT.md`
- [x] Potwierdzenie wyników testów bazowych (głos + pamięć: `7/7` plików, `47/47` testów `PASS`)

## Faza 2: Ekosystem Google Colab Pro+ i dynamiczne profile
- [x] Konfiguracja dynamicznych profili `config/voice_profiles.json` (FAST / SMART / DEEP + działające domyślne profile lokalne)
- [x] Kompletny, zweryfikowany składniowo notebook `JARVIS_LIVE_COLAB.ipynb` (diagnostyka GPU/VRAM/kwantyzacji, montowanie Drive, twardy bezpiecznik **MAX 120 CU** na koncie 1219,31 CU, benchmark Qwen/Gemma/GPT-OSS/Bielik, potok Silero VAD → faster-whisper → Streaming LLM → Piper/ElevenLabs/XTTS/Chatterbox, ocena HF `speech-to-speech`, VibeVoice Streaming ASR i VibeVoice Realtime TTS po polsku, eksport `benchmark_report.json` i raportu MD, opcjonalny autoryzowany endpoint sesyjny zgodny z ToS bez keep-alive)
- [x] Skrypt `scripts/apply_colab_benchmark.py` (walidacja, backup, atomowa aktualizacja `config/voice_profiles.json`, `--dry-run`) + weryfikacja `--dry-run`

## Faza 3: Silnik `JARVIS LIVE VOICE ENGINE` (`live-voice/`)
- [x] `live-voice/config.mjs` — ładowanie/hot-reload `config/voice_profiles.json`, bezpieczne maskowanie sekretów
- [x] `live-voice/vad.mjs` — strumieniowe VAD na ramkach 16 kHz PCM16 (adapter Silero VAD ONNX/Python + wbudowany detektor harmoniczno-spektralny z ochroną przed echem podczas mówienia)
- [x] `live-voice/asr.mjs` — niskoopóźnieniowe ASR PL (adaptery `faster-whisper` / Colab / Modal / Groq + kontekstowy korektor polskich liczb, jednostek i elektroniki/IT `STM32`, `ESP32`, `I2C`, `SPI`, `UART`, `MOSFET`, `kΩ`, `µF`)
- [x] `live-voice/router.mjs` — router intencji `FAST` / `SMART` / `DEEP` (auto + ręczne nadpisanie) z automatycznym fallbackiem do lokalnej Ollamy
- [x] `live-voice/llm.mjs` — strumieniowe generowanie odpowiedzi z `SentenceChunker` (sentence-level streaming do TTS) i pełnym `AbortController` przy barge-in (zachowanie wypowiedzianego prefiksu)
- [x] `live-voice/tts.mjs` — modularne strumieniowe TTS PCM16 24 kHz (Piper, ElevenLabs, Colab/Modal, wbudowany lokalny syntezator PCM/espeak-ng)
- [x] `live-voice/server.mjs` — dwukierunkowy serwer WebSocket `/ws/live` (binarne ramki PCM + zdarzenia JSON) + REST API na `127.0.0.1:3230` z twardą autoryzacją loopback

## Faza 4: Pamięć długoterminowa (SQLite + ChromaDB), narzędzia i bezpieczeństwo
- [x] `live-voice/memory.mjs` — SQLite WAL + FTS5 (oddzielona pamięć krótkoterminowa sesji i długoterminowa faktów, ekstrakcja selektywna bez śmieci, auto-podsumowania, RAG, pełny CRUD + opcjonalny adapter ChromaDB)
- [x] `live-voice/tools.mjs` — most narzędzi Jarvisa (Git, pliki/kod z ochroną symlink/traversal/`.env`, testy/build, Forge, dokumentacja układów, pamięć, analiza obrazu) + **twarda bramka potwierdzenia** dla akcji nieodwracalnych/destrukcyjnych

## Faza 5: Usługa systemowa, Electron IPC, koszty GPU 24/7 i premium UI
- [x] `deploy/systemd/jarvis-live.service` + `scripts/install-live-service.sh` (autostart systemd `--user`, auto-restart, `--status`, `--uninstall`)
- [x] `electron/local-live.cjs` + integracja IPC `jarvis:live-ensure-local` w `electron/main.cjs`, `electron/preload.cjs`, `src/lib/desktop.ts`
- [x] `docs/JARVIS_LIVE_DEDICATED_SERVER_COSTS.md` — analiza opcji i kosztów dedykowanego serwera GPU 24/7 (oddzielnie od Colaba)
- [x] `src/lib/jarvisLiveClient.ts` — klient WebSocket PCM16 (AEC/NS/AGC, AudioContext, instant flush przy barge-in, Mute, auto-reconnect, odtworzenie historii, fallback)
- [x] Modernizacja `src/components/LiveOverlay.tsx` + `src/styles/index.css` + `src/types.ts` + `src/lib/store.ts` (duży przycisk rozmowy, natychmiastowy Mute, animacje nasłuchu/przetwarzania/mówienia/barge-in, panel diagnostyczny na żywo, przełącznik FAST/SMART/DEEP, transkrypcja live, panel pamięci długoterminowej z edycją/usuwaniem, widoczne potwierdzenia niebezpiecznych akcji — przy zachowaniu 100% wstecznej kompatybilności z Gemini Live, ConversationLoop i E2E Flow F)

## Faza 6: Testy automatyczne, 20 scenariuszy PL, build i dokumentacja
- [x] Testy jednostkowe i integracyjne: `tests/jarvisLiveVoice.test.ts` (9/9 PASS) i `tests/jarvisLiveColabScripts.test.ts` (4/4 PASS)
- [x] Pakiet `tests/jarvis_live_20_pl_scenarios/` (20/20 scenariuszy PL PASS na strumieniu PCM16 WebSocket + żywa lokalna Ollama `qwen2.5-coder:3b`, raport zmierzonych lokalnie czasów w `LOCAL_E2E_REPORT.json`/`.md` + interaktywny skrypt i szablon porównawczy z ChatGPT Live)
- [x] Dokumentacja `docs/JARVIS_LIVE_GUIDE.md` + decyzja architektoniczna `project-memory/decisions/ADR-0010-jarvis-live-voice.md`
- [x] Pełna weryfikacja repozytorium: `npm run memory:check` (`secret-scan=PASS`, `lint=PASS`, wszystkie testy `vitest=PASS`, `build=PASS`), `npm run test:e2e:xvfb` (`10/10 PASS` z Flow F `LiveOverlay`), zapis zdarzenia agenta i `npm run memory:verify`

