# ADR-0021: Dual Cortex v6.0 — Gemini Live Native Audio + Qwen3.8-27B, Drive Model Cache & CaMeL Red-Team Hardening

- **Status:** Accepted
- **Date:** 2026-12-09
- **Authors:** Antigravity (Principal AI Systems Architect, Electron/TS Engineer, Red-Team Security)
- **Supersedes / Extends:** ADR-0020 (Zero-Touch Autonomous AI Gateway), ADR-0018 (Command Center 3), ADR-0013 (Ubuntu <-> Android Transport)

## Kontekst

Po scaleniu PR #20, PR #22 oraz PR #23 (`main` @ `355e3e2`):
1. Rozmowa głosowa **Gemini Live Native Audio** działa naturalnie po polsku i steruje pulpitem przez OMNI-PILOT, ale brakowało wyspecjalizowanego mózgu wykonawczego do głębokiego planowania/kodu oraz wystąpiły regresje UI przy wyborze silnika `gemini` w `LiveOverlay.tsx`.
2. Model `Qwen/Qwen3.8-27B` wymaga świadomego dopasowania wariantów kwantyzacji (MXFP4 / GGUF / FP8 / BF16) do rzeczywistego VRAM GPU (L4 24 GB vs A100 40 GB vs A100 80 GB), a wielokrotne pobieranie wag po każdym restarcie Colab marnowało czas i jednostki CU.
3. Audyt bezpieczeństwa wykazał luki wymagające domknięcia na poziomie architektury: brak kwarantanny skażonych tur **CaMeL** przy treściach WWW/mail/MCP, ryzyko 2-call self-bypass w warstwie narzędzi głosowych, globalne mutacje buforów cytatów/pamięci między współbieżnymi turami, wielorazowe bilety WebSocket w `live-voice/server.mjs` oraz możliwość eskalacji `UNRESTRICTED` z sieci LAN.

## Decyzja architektoniczna

1. **Rozdział Dual Cortex (`src/lib/qwenDualCortex.ts` + `src/lib/liveVoice.ts`):**
   - **Cortex A (Gemini Live Native Audio)** pozostaje wyłącznym silnikiem rozmowy na żywo, Barge-In, `sessionResumption`, `contextWindowCompression` i `goAway`.
   - **Cortex B (`Qwen/Qwen3.8-27B`)** obsługuje delegowane zadania wieloetapowe przez `jarvis_delegate_task`, selektywny `buildDelegationContext()` z redakcją sekretów (w tym `KGAT_` i `hf_`) oraz trwały cykl życia z checkpointami i limitem 2 równoległych zadań.
   - Rozgraniczono nazewnictwo od starszego mostu Ubuntu <-> Android (`dual_cortex_*`).

2. **Uczciwa matryca GPU i trwały Cache Google Drive (`scripts/qwen_drive_cache.py`, `scripts/qwen38_gpu_selftest.py`, `src/lib/driveWarehouse.ts`):**
   - T4 (16 GB) zostaje jawnie oznaczony jako `UNSUPPORTED_GPU`; brak fizycznego GPU raportuje `UNVERIFIED_NEEDS_LIVE_GPU`.
   - Trwały cache w `MyDrive/JARVIS_MODELS/Qwen3.8-27B/` współistnieje z `JARVIS_AI_MODELS/`, używa atomowego katalogu `.tmp_*`, zapisuje `manifest.json` z jawnym pochodzeniem sum SHA-256 i wymusza staging na lokalny dysk `/content/` (nigdy bezpośrednie ładowanie vLLM z Drive FUSE).
   - W `JARVIS_COLAB_LIVE_PHONE.ipynb` zachowano domyślne `ENABLE_QWEN38_DRIVE_MODEL_CACHE = False` (ochrona przed wymuszonym oknem OAuth na telefonie) oraz `chmod 0o600` na plikach gotowości/tokena.

3. **2-Poziomowa Selekcja Narzędzi & Konsolidacja Kosztów (`src/lib/toolSelector.ts`, `src/lib/globalCostLedger.ts`):**
   - `selectToolsTwoTier()` ogranicza początkową ekspozycję do maksymalnie **28** narzędzi + dynamiczne odkrywanie domen (`discover_domain_tools`).
   - `GlobalCostLedger` rozdziela `geminiApiSpentUsd`, `geminiLiveAudioMinutes`, `geminiRateLimitEvents`, `openaiSpentUsd`, `anthropicSpentUsd`, `cacheStagingRuns` oraz uczciwie oznacza nieznane saldo Colab CU jako `null`.

4. **CaMeL Quarantine, TurnExecutionScope i Red-Team Hardening:**
   - Wprowadzono `markTurnTainted` / `isTurnTaintedForTool` (`permissions.ts`, `computerUseShield.ts`, `tools.ts`, `mcp.ts`), zamykając obejście 2-call w `createLiveToolExecutor` i kwarantannując krytyczne akcje nawet w trybie `UNRESTRICTED` aż do zgody właściciela lub `clearTurnTaint()`.
   - Wprowadzono `TurnExecutionScope` (`tools.ts`, `memory.ts`, `brain.ts`) izolujący cytaty i kontekst pamięci per tura oraz przesunięto dynamiczny znacznik czasu na koniec `systemPrompt`.
   - Opt-in weryfikacja powykonawcza `verifyPostAction` w `omniPilot.ts` degraduje niezmieniony ekran do `ATTEMPTED`.
   - W `live-voice/llm.mjs` ograniczono env-klucze API do pasujących oficjalnych hostów, a w `live-voice/server.mjs` wymuszono jednorazowość biletów `/api/ws-ticket` (`consumeTicket: true`) i ograniczono `UNRESTRICTED` (REST, WS query oraz `set_autonomy`) wyłącznie do loopbacka (chyba że jawnie włączono `allowLanUnrestricted`).
   - Naprawiono wszystkie 6 regresji `gemini` i dodano pasek **Dual-Brain Status Strip** w `src/components/LiveOverlay.tsx`.

## Konsekwencje

- **Pozytywne:** Zachowanie jakości głosu Gemini Live przy jednoczesnym pełnym wsparciu delegacji rozumującej/kodu do Qwen3.8-27B, szybsze powtórne uruchamianie Colab z trwałym cache i dyskiem `/content/`, znacznie silniejsza izolacja przed prompt-injection i nadużyciami po LAN/WS.
- **Ograniczenia (uczciwość wdrożeniowa):** Fizyczne testy na L4 24 GB / A100 40 GB / A100 80 GB, realne czasy pobierania HF i kopiowania Drive -> `/content`, zużycie CU w Colab, sesja Wayland oraz fizyczne audio mikrofon/głośnik pozostają oznaczone jako `UNVERIFIED_NEEDS_LIVE_GPU` / `NEEDS_LIVE_HARDWARE` do uruchomienia przez właściciela na docelowym sprzęcie.
- **Weryfikacja:** `tests/jarvisDualCortexQwen.test.ts`, `tests/qwenDriveModelCache.test.ts`, `tests/camelSecurityRedTeam.test.ts`, pełny zestaw Vitest + `tsc -b` + `lint` + `build` + `secret-scan` + `memory:check`.
