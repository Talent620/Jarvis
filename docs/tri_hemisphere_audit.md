# Faza 0 — Audyt Sprzętowy, Mapa Repo i Benchmark `TRI-HEMISPHERE OS 2.0` + `CINEMA-DUPLEX`

> **Data:** `2026-12-21` · **Gałąź:** `feat/jarvis-sovereign-nexus-v5` · **Baza:** `57d0f91`  
> **Źródło prawdy konfiguracji:** [jarvis.default.config.json](file:///home/ubuntu/Jarvis-latest/jarvis.default.config.json) (zsynchronizowane 1:1 z [config/jarvis.default.config.json](file:///home/ubuntu/Jarvis-latest/config/jarvis.default.config.json) oraz [src/config/jarvis.default.config.json](file:///home/ubuntu/Jarvis-latest/src/config/jarvis.default.config.json)).

---

## 1. Mapa istniejących modułów (zero duplikowania aplikacji)

| Obszar | Istniejące pliki | Rola w `TRI-HEMISPHERE 2.0` + `CINEMA-DUPLEX` |
|---|---|---|
| **Live Voice (`:3230`)** | `live-voice/server.mjs`, `live-voice/llm.mjs`, `live-voice/vad.mjs`, `live-voice/tts.mjs`, `live-voice/asr.mjs`, `live-voice/memory.mjs`, `live-voice/router.mjs`, `live-voice/config.mjs` | Rozbudowa o `tri-hemisphere-sqlite.mjs` (`negative_knowledge` + `task_contracts`), `backchannel_ack`, `cutOffUnheard` (`Spoken-Only Commit`), `Resume-Cut-Thought` i `connectTimeoutMs = 1500` dla Ollamy |
| **Głos w UI (Renderer)** | `src/lib/voice.ts`, `src/lib/liveVoice.ts`, `src/lib/liveVoicePro.ts`, `src/lib/desktopWakeWord.ts`, `src/lib/conversationSession.ts`, `src/components/LiveDock.tsx` | Nowy centralny silnik `src/lib/omni/cinemaDuplex.ts` (re-eksport w `liveVoicePro.ts`) + lekki pasek `Cinema-Duplex Epistemic HUD` w `LiveDock.tsx` |
| **Routery LLM & Sejf** | `src/lib/brain.ts`, `src/lib/unifiedLlmGateway.ts`, `src/lib/autocore/catalog.ts`, `src/lib/autocore/gateway.ts`, `src/lib/providers/registry.ts`, `src/lib/providers/ollama.ts` | Nowy `src/lib/triHemisphereRouter.ts` (równoległa bramka regułowa, `ProviderHealthMonitor`, `QuotaGovernor`, `HardwareBudgetGovernor`, `redactSecretsBeforeCloud`) |
| **Forge / Operator / Trust** | `forge/engine.mjs`, `electron/browser-operator.cjs`, `src/lib/sovereignActionLedger.ts`, `src/lib/omni/jarvisCritic.ts` | Nowy `src/lib/omni/trustEngine.ts` (`NegativeKnowledgeStore`, `ShadowProofRunner`, `TaskContract`, `DEEP_TOURNAMENT`, pub/sub `EpistemicState`) |
| **AETHER / HUD** | `src/lib/aether/`, `src/components/LiveDock.tsx` | Mapowanie stanów epistemicznych (`verified: emerald`, `falsified: crimson`, `unverified: amber`) i rejestrów (`triage` / `sparring` / `late_night`) |
| **SQLite / Pamięć** | `live-voice/memory.mjs`, `electron/doc-brain-fts5.cjs` | Nowy `live-voice/tri-hemisphere-sqlite.mjs` (WAL, `chmod 0600`, fallback JSON) |

### Wykryte hardcoded ID modeli / parametry
- `src/lib/providers/ollama.ts:176` i `live-voice/llm.mjs:209,532`: **już poprawnie przekazują `think: Boolean(...)`** dla Ollama `0.40.21`!
- `live-voice/config.mjs`: domyślne profile miały wpisane na sztywno `qwen3:4b-instruct-2507-q4_K_M` i `qwen2.5-coder:3b`.
- `live-voice/llm.mjs`: `streamOllamaChat` nie miało `connectTimeoutMs` (wisząca/wyłączona Ollama czekała pełny `stallTimeoutMs = 9000 ms`), a `fallbackCandidates` pomijał `GEMINI_API_KEY` i `CEREBRAS_API_KEY`.
- `config/voice_profiles.json` pozostaje zachowany dla kompatybilności wstecznej, a nowym **jednym źródłem prawdy** staje się `jarvis.default.config.json` (schema `2.0.0`).

---

## 2. Realne wyniki benchmarku sprzętowego i sond API (bez wycieku sekretów)

### 2.1. Maszyna aktualna vs docelowy budżet `GTX 1050 Ti 4 GB`
- **Bieżący PC (`jarvis-hdd`):** `AMD FX(tm)-4100 Quad-Core Processor` (`sse4_2`, `avx`, **brak `avx2`**), `NVIDIA GeForce GT 520` (`2 GB VRAM`, `Mesa NVD9`), `7,7 GiB RAM` (`5,1 GiB` dostępnego), HDD `465 GB` (`386 GB` wolnego).
- **Wersja Ollama:** `0.40.21` (demon nieuruchomiony w spoczynku — bezpiecznie przed `SIGILL` na CPU bez `AVX2`).
- **Docelowy profil z `jarvis.default.config.json`:** `i5-6600K` + `16 GB DDR4` + `GTX 1050 Ti 4 GB` → **`max_concurrent_gpu_models: 1`** (GPU: wyłącznie 1 lekki model Ollama `qwen3:4b` lub `qwen3.5:2b`, `think: false`, `num_ctx: 2048`), a na CPU przypięte: `silero_vad`, `piper_tts`, `faster_whisper_fallback`, `sqlite_fts5` + krótkotrwały `qwen3-embedding:0.6b` (`keep_alive: 2m`).

### 2.2. Benchmark lokalnego **Piper PL** (`pl_PL-darkman-medium.onnx` na CPU)
- **Zdanie testowe (PL, 13 słów):** *„Nie wywalaj kontenera. Port osiem tysięcy trzyma osierocony proces po poprzednim restarcie.”*
- **Długość audio:** `6,17 s` (`22050 Hz` mono)
- **Czas syntezy:** `4 348 ms`
- **Współczynnik `RTF` (Real-Time Factor):** **`0,705`** *(szybciej niż czas rzeczywisty nawet na starym CPU bez `AVX2`!)*
- **Szczytowy RAM (RSS):** **`168,2 MB`**
- **Wniosek:** na nowym `i5-6600K` (z `AVX2`) RTF spadnie znacznie poniżej `0,2`, co czyni `Piper PL` idealnym, lekkim fallbackiem offline bez dotykania 4 GB VRAM.

### 2.3. Sondy dostępności API z `~/.config/jarvis/.env` (tylko kody HTTP i czas)
| Dostawca | Status HTTP | Opóźnienie sondy `/v1/models` | Uwaga |
|---|---:|---:|---|
| **`nvidia_nim`** | **`200`** | **`281 ms`** | Gotowy do szybkiej ścieżki `FAST_VOICE` |
| **`cohere`** | **`200`** | **`315 ms`** | Szybki fallback |
| **`mistral`** | **`200`** | `6 441 ms` | Dostępny (monitorować `TTFT` dla głosu) |
| **`cerebras`** | **`200`** | `12 376 ms` | Dostępny (wysoka latencja sondy `/models` — chronić progiem `max_ttft_ms_for_voice = 2500 ms`!) |
| **`xai`** | **`403`** | `14 524 ms` | Trafia automatycznie do `BILLING_QUARANTINE` |

*(Brakujące darmowe klucze w `.env`: `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY` — po ich dopisaniu automatycznie aktywują się ścieżki `google_ai_studio`, `groq` i `openrouter_free` z `jarvis.default.config.json`.)*
