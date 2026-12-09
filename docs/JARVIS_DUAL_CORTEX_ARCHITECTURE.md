# JARVIS v6.0 — Architektura Dual Cortex (Gemini Live + Qwen3.8-27B)

**Status:** Implementacja na gałęzi `feat/jarvis-dual-cortex-qwen` (baseline `main` @ `355e3e2`)  
**Wersja docelowa architektury:** Dual Cortex v6.0 (Cortex A głosowy + Cortex B rozumujący/wykonawczy)

---

## 1. Zestawienie Phase 0 — stan bazowy przed zmianami (Listy A, B i C)

### Lista A — Problemy nadal istniejące na baseline `main` (`355e3e2`)
1. Brak kwarantanny skażonej tury **CaMeL / Tainted-Turn Quarantine** oraz brak ochrony przed obejściem autoryzacji metodą **2-call LLM self-bypass** przy treściach zewnętrznych (`web`, `mail`, `mcp`, `drive`, `screen`).
2. Brak dedykowanego mechanizmu delegacji złożonych zadań do wyspecjalizowanego mózgu wykonawczego (`jarvis_delegate_task`) oraz brak selektywnego Context Buildera z kontrolą budżetu tokenów.
3. Brak obsługi modelu **`Qwen/Qwen3.8-27B`** (`Qwen3_5ForConditionalGeneration`) w katalogach `modelHub.ts`, `driveWarehouse.ts` oraz notebookach Colab.
4. Antywzorzec uruchamiania serwerów vLLM/llama.cpp bezpośrednio z zamontowanego Google Drive FUSE zamiast stagingu na lokalny dysk NVMe (`/content/JARVIS_MODELS/Qwen3.8-27B/`).
5. Brak orchestratora zmiany profilu / GPU (`L4 <-> A100`) zachowującego aktywną sesję Gemini Live i checkpointy zadań.
6. Drobna usterka ścieżki logu w [`electron/colab-auto.cjs`](../electron/colab-auto.cjs) (`/tmp/jarvis_colab.log` vs rzeczywisty plik `/tmp/jarvis_colab_boot.log`).
7. Ryzyko wycieku kluczy między dostawcami oraz cichego fallbacku chmurowego w trybie prywatnym w [`live-voice/llm.mjs`](../live-voice/llm.mjs).
8. Wielorazowe bilety `/api/ws-ticket` oraz możliwość zdalnego podniesienia trybu `UNRESTRICTED` z hostów LAN w [`live-voice/server.mjs`](../live-voice/server.mjs).
9. Mieszanie kosztów Gemini / OpenAI / Anthropic oraz niepodłączone zliczanie zdarzeń `429` w [`src/lib/globalCostLedger.ts`](../src/lib/globalCostLedger.ts) i [`src/lib/unifiedLlmGateway.ts`](../src/lib/unifiedLlmGateway.ts).
10. Eksponowanie nadmiarowej liczby schematów narzędzi (>170) oraz niestabilny statyczny prefiks promptu w [`src/lib/brain.ts`](../src/lib/brain.ts) (dynamiczny czas na górze promptu + globalny współdzielony bufor cytatów/pamięci między współbieżnymi turami).
11. Brak opt-in weryfikacji powykonawczej stanu klatki / UI między krokami w [`src/lib/omniPilot.ts`](../src/lib/omniPilot.ts).

### Lista B — Problemy rozwiązane wcześniej przez PR #20, #22 i #23
1. Kuratorowany zestaw 24 narzędzi desktopowych dla sesji głosowej i integracja z OMNI-PILOT (`desktop_visual_act`, `desktop_ui_tree`, `desktop_omni_task`, Unicode typing).
2. Obsługa `toolCallCancellation`, deduplikacji wywołań oraz twardy głosowy **STOP** przerywający bieżący ruch kursora/generację.
3. Trwały rejestr checkpointów [`src/lib/taskCheckpointLedger.ts`](../src/lib/taskCheckpointLedger.ts) z atomowym zapisem `.bak` i sumą FNV-1a.
4. Pojedynczy koordynator startowy [`src/lib/bootCoordinator.ts`](../src/lib/bootCoordinator.ts) oraz prymitywy [`src/lib/computerUseShield.ts`](../src/lib/computerUseShield.ts).
5. Współistnienie Modal 72B z Colabem i samoleczący polling MCP po PR #22.

### Lista C — Nowe problemy wykryte i usunięte po integracjach
1. Kolizja nazewnicza: starsze narzędzia `dual_cortex_*` dotyczą transportu **Ubuntu ↔ Android**, natomiast nowy Dual Cortex oznacza **Gemini Live (Cortex A) ↔ Qwen3.8-27B (Cortex B)** (`src/lib/qwenDualCortex.ts`). Nazwy zostały wyraźnie rozgraniczone.
2. Sześć regresji UI w [`src/components/LiveOverlay.tsx`](../src/components/LiveOverlay.tsx) dla silnika `gemini` (po PR #23):
   - ukrywanie transkrypcji i klawiatury hybrydowej gdy `engine === "gemini"`,
   - nadpisywanie jawnej preferencji `"gemini"` na `"auto"`,
   - ciche przejmowanie jawnej sesji Gemini przez sondę w tle `:3230`,
   - przedwczesna mutacja `activateModalServerlessForLive()` zanim zakolejkowana zmiana modelu się wykona,
   - błędne przeliczanie RTT ms na `tok/s` (`1000 / latencyMs`),
   - brak dedykowanego paska statusu Dual-Brain (`GEMINI LIVE` + `QWEN CORTEX`).
3. Wykluczenie narzędzi `mcp_*` z kwarantanny skażonych tur mimo pochodzenia z zewnętrznych serwerów.

---

## 2. Podział ról Dual Cortex

- **Cortex A — Gemini Live Native Audio (`src/lib/liveVoice.ts`):**
  * Pozostaje głównym silnikiem rozmowy, głosu, polskiego Full-Duplex, `sessionResumption`, `contextWindowCompression`, `goAway` i Barge-In.
  * Nigdy nie jest zastępowany pętlą `STT -> LLM -> TTS` podczas pracy Qwena w tle.
  * Proste komendy wykonuje natychmiast przez OmniReflex / narzędzia podstawowe; złożone zadania deleguje przez `jarvis_delegate_task`.

- **Cortex B — `Qwen/Qwen3.8-27B` (`src/lib/qwenDualCortex.ts`):**
  * Planowanie DAG, głęboka analiza kodu i błędów, selekcja narzędzi, weryfikacja przez `ResultVerifier` i wznawianie przerwanych zadań.
  * Dostaje wyłącznie kompaktowy kontekst z `buildDelegationContext()` (kontrola budżetu znaków, automatyczna redakcja sekretów).
  * Posiada trwały cykl życia zadania: `CREATED -> PLANNING -> VALIDATING -> READY -> RUNNING -> VERIFYING -> COMPLETED` (+ `WAITING_FOR_USER`, `PAUSED`, `CANCELLED`, `FAILED`, `RECOVERY_REQUIRED`), idempotencję i limit **2** równoległych zadań.

---

## 3. Inteligentny Router (TIER 0..4) i 2-Poziomowa Selekcja Narzędzi

1. **Router (`resolveDualCortexTier`):**
   - `TIER_0_OMNI_REFLEX`: krótkie deterministyczne refleksy i sterowanie UI bez LLM.
   - `TIER_1_GEMINI_LIVE`: rozmowa na żywo i szybkie reakcje głosowe.
   - `TIER_2_QWEN_L4`: domyślny profil `NORMAL` na L4 24 GB (wyłącznie po potwierdzeniu testem).
   - `TIER_3_QWEN_A100`: profil `DEEP` na A100 40/80 GB (chroniony bramką budżetu/CU).
   - `TIER_4_FALLBACK`: jawny fallback na Modal / Cloud API / lokalną Ollamę — **zakaz cichego downgrade'u i zakaz fałszywego `CONNECTED` bez pełnego health + tożsamość + inferencja**.
2. **Dynamic Tool-Gating (`selectToolsTwoTier`, `listToolsForDomain`):**
   - Początkowa pula nigdy nie przekracza **28** narzędzi (zamiast ponad 170 schematów).
   - Dodatkowe domeny (`desktop`, `mail`, `drive`, `git`, `forge`, `kaggle` itp.) są odkrywane na żądanie przez `discover_domain_tools`.

---

## 4. Red-Team Hardening & Izolacja Tur

- **CaMeL Tainted-Turn Quarantine:** odczyt niezaufanych źródeł (`web`, `mail`, `mcp`, `drive`, `screen`) oznacza turę jako skażoną (`markTurnTainted`) i blokuje auto-wykonanie narzędzi destrukcyjnych/zapisu/outbound nawet w trybach `OPERATOR`, `FULL` i `UNRESTRICTED`, a także blokuje próbę 2-call self-bypass w `createLiveToolExecutor`.
- **TurnExecutionScope (`src/lib/tools.ts`, `src/lib/memory.ts`, `src/lib/brain.ts`):** izoluje cytaty i pamięć pomiędzy współbieżnymi turami.
- **Hardening `server.mjs` & `llm.mjs`:** jednorazowe bilety `/api/ws-ticket`, blokada eskalacji `UNRESTRICTED` z hostów LAN (poza jawnie włączonym `opts.allowLanUnrestricted`), ścisłe przypisanie kluczy API do oficjalnych hostów oraz brak cichego fallbacku do chmury w trybie prywatnym/on-device.
