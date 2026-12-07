# ADR-0020: Zero-Touch Autonomous AI Gateway, Self-Healing Auth & Cost-Aware SOTA Router

- **Status:** Accepted
- **Date:** 2026-12-07
- **Authors:** Antigravity (Principal Distributed Systems & AI Infrastructure Architect)
- **Supersedes / Extends:** ADR-0019 (Kaggle Engine & Intelligence Mesh 4.0)

## Kontekst

Wcześniejsza ścieżka komunikacji z modelami AI miała kilka krytycznych punktów blokujących pełną autonomię bez udziału człowieka:
1. Zawisające wywołania `fetch()` / WebSocket (szczególnie w wygasłych tunelach Colab `trycloudflare.com` / `ngrok` i lokalnym serwerze głosowym), brak twardych timeoutów połączenia przed nagłówkami oraz brak obsługi bezczynności strumienia SSE.
2. Pętle OAuth (`electron/google.cjs`) zawieszające się przy nieprawidłowym `state`/braku `code`, brak cache'owania tokenów z proaktywnym odświeżaniem (`exp - 300 s`), oraz osierocone pliki `connection.json` / `.lock` po awariach procesów (`PID ESRCH`).
3. Brak jednego abstrakcyjnego kontrolera Circuit Breaker + SOTA Cascade nad `.env`, multi-key poolingiem Gemini, bezobsługowym odkrywaniem Colab (`Tailscale` + `colab_heartbeat.json`) i twardym pre-flight checkiem kredytów/budżetu przed płatnym ruchem.

## Decyzja architektoniczna

Wprowadzono architekturę **Zero-Touch Autonomous AI Gateway** bez dodawania zewnętrznych zależności npm i przy zachowaniu kompatybilności **Chrome 79 / Samsung S9 (`es2019`)**:

1. **SystemDoctor (`src/lib/systemDoctor.ts`, budżet < 500 ms na starcie):**
   - Synchronicznie leczy uszkodzone wpisy `localStorage` JSON, usuwa wygasłe blokady bootowania Colab i przeterminowane tokeny sesyjne OAuth.
   - Odblokowuje pułapki konfiguracji (`unblockConfigurationTraps`), hydratuje `CredentialVault` z `.env` / Electron IPC i uruchamia `SilentTokenRefresher`.
   - Na desktopie sprząta osierocone `connection.json` i `.lock` (`PID ESRCH`) oraz weryfikuje/odłącza przestarzałe tunele efemeryczne w granicach budżetu `< 500 ms`.

2. **UnifiedLLMGateway + Circuit Breaker (`src/lib/unifiedLlmGateway.ts`, integracja w `src/lib/brain.ts` i `src/lib/autocore/gateway.ts`):**
   - Rozdzielono `connectTimeoutMs` (`1500 ms` dla Colab / serwerów zdalnych / Ollama; `3000 ms` dla chmury API) w `fetchWithConnectTimeout()` (`src/lib/http.ts`) i `live-voice/llm.mjs` od wolnego czytania nagłówków / strumienia (`readChunkWithIdleTimeout`).
   - Pierwszy błąd sieciowy (`ECONNREFUSED`, `ETIMEDOUT`, `502`, `503`, `504`, `530`) oznacza endpoint jako `OPEN (COOLDOWN)` na **120 sekund** i przełącza na kolejnego kandydata w `< 50 ms` (`fastFailover: true` pomija zbędny backoff gdy istnieje alternatywa).
   - `401 / 403`: wykonuje maksymalnie **1x** ciche odświeżenie tokenu w tle (`trySilentRefreshOnce`), w razie porażki oznacza klucz `INVALID_AUTH` i bezgłośnie loguje odkażony wpis diagnostyczny.
   - `429 Too Many Requests`: rotuje klucz w puli / schodzi w kaskadzie z cooldownem zgodnym z `Retry-After` (domyślnie **60 s**).
   - `402 Payment Required` / brak środków: oznacza endpoint jako `NO_CREDITS` na **30 minut**, uruchamia okresowy probe w tle i bezpiecznie przełącza ruch bez przerywania pracy.

3. **FrontierCascadeRouter & Cost Guard (`src/lib/frontierCascadeRouter.ts`):**
   - Hierarchia jakościowa SOTA: `TIER1_FREE_SOTA` ($0: Gemini Pool, OpenRouter `:free`, Groq, Cerebras) -> `TIER2_COLAB_GPU` ($0 Zero-Touch) -> `TIER3_PAID_BURST` (Claude / Gemini Pro / OpenRouter Paid) -> `TIER4_LOCAL_SURVIVAL` (Ollama `127.0.0.1:11434` / WebLLM).
   - Flaga `criticalReasoning: true` może awansować `TIER3_PAID_BURST` przed darmowe modele, o ile przejdzie strażnik kosztów.
   - **Pre-Flight Credit & Budget Guard:** dla płatnego ruchu OpenRouter sprawdza `GET https://openrouter.ai/api/v1/auth/key` (cache **60 s**, próg `limit_remaining > 0.05` USD) oraz egzekwuje dzienny limit `MAX_DAILY_BUDGET_USD` (domyślnie **$2.00**).

4. **Colab Zero-Touch Discovery & `colab_autopilot_node.py` (`src/lib/colabZeroTouchDiscovery.ts`, `scripts/colab_autopilot_node.py`):**
   - Kanał A (stały host Tailscale) + Kanał B (`colab_heartbeat.json` odświeżany co 25 s z TTL **90 s** i twardym pingiem `/v1/models` `/api/tags` **<= 1500 ms**).
   - Gdy `last_seen > 90 s` lub ping przekracza `1500 ms`, Colab jest natychmiast oznaczany `SLEEPING` i pomijany w `0 ms`.

5. **CredentialVault, `.env.example` i dyskretny badge Autopilota (`src/lib/credentialVault.ts`, `src/lib/autopilotStatus.ts`):**
   - Szablon `.env.example` i biała lista odczytu `.env` przez bezpieczny kanał Electron IPC (bez ujawniania wartości kluczy).
   - Pula round-robin dla `GEMINI_API_KEYS` ze śledzeniem RPM/RPD oraz proaktywny `SilentTokenRefresher` (`exp - 300 s` co 60 s).
   - Dyskretny przycisk `.autopilot-status-badge` w topbarze (`🟢 Autopilot: SOTA Free (...)`, `🟢 Autopilot: Colab GPU Connected`, `🟡 Autopilot: SOTA Paid Burst ($X.XX today)`, `🟠 Autopilot: Local Offline Mode`).

## Konsekwencje

- **Pozytywne:** Zero ekranów ponownego logowania ani długich zawieszeń przy martwych tunelach Colab / wygasłych sesjach; natychmiastowy (< 50 ms) failover w ramach kaskady SOTA; kontrolowany budżet dzienny i brak crashy na brakach kredytów (`402`).
- **Neutralne / Ryzyka:** Wymagane okresowe utrzymanie listy modeli `:free` w `registry.ts` / `frontierCascadeRouter.ts` zgodnie z ofertą OpenRouter.
- **Weryfikacja:** `tests/zeroTouchGatewayChaos.test.ts` (Chaos & Failover Suite) + `npm run memory:check`.
