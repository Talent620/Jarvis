# ADR-0019 — JARVIS Autonomous Intelligence Mesh 4.0

- **Status:** proposed
- **Data:** 2026-12-07
- **Autor:** Antigravity
- **Decyzja właściciela:** Właściciel zlecił misję `JARVIS AUTONOMOUS INTELLIGENCE MESH 4.0` w celu usunięcia blokad Google Colab CU, odtworzenia jakości i płynności rozmowy Live znanej z Modal oraz zintegrowania Kaggle, Modal, Colab i modeli lokalnych pod jednym autonomicznym zarządzaniem przy domyślnym dodatkowym koszcie `$0`.

## Kontekst
1. **Blokada Google Colab GPU (`CU_ESTIMATE_PER_HOUR`) i błąd proweniencji `"48.39 CU"` / `"Saldo konta nieznane"`:**
   - Domyślna wartość `CU_ESTIMATE_PER_HOUR = 0.0` w notebookach Colab bezpiecznie zatrzymywała worker (`RuntimeError`), gdy uruchamiacze headless nie przekazywały znanej stawki `CU/h` ani jawnej flagi ograniczonej sesji testowej, a równocześnie odczytywały surowy notebook sprzed scalenia PR.
   - `colabTelemetry.ts` sklejał w jednym polu `remainingPoolCu` rzeczywiste saldo z Colab CLI (`cli_real`), ręczną kalibrację (`manual`) oraz lokalny budżet ochronny (`configured_budget`), a `App.tsx`, `CostPanel.tsx` i `tools.ts` pomijały gałąź `balanceSource === "cli_real"`. Dodatkowo akcja `"Wyczyść ręczne dane"` kasowała cały stan zamiast wyłącznie kalibracji ręcznej, usuwając też rzeczywiste saldo CLI.
2. **Brak wpiętego darmowego zaplecza wsadowego Kaggle (`T4×2` / 30 h/tydz.):**
   - Kosztowne zadania wsadowe (embeddingi, indeksy RAG, ewaluacje, fine-tuning LoRA) nie miały dedykowanego mostka bez powłoki ani twardego zabezpieczenia wykluczającego ruch Live (`canServeLive: false`).
3. **Brak pełnej ścieżki Modal Live na porcie `:3230` i OOM `qwen3-32b-awq` na L4 (`FA-005`):**
   - Serwer `:3230` (`live-voice/server.mjs`) nie eksponował `/api/modal/connect` ani `/api/sessions/import`, `live-voice/tts.mjs` nie priorytetyzował `"modal_voice_tts"`, a preset `qwen3-32b-awq` na GPU L4 24 GB miał `max_len: 24576` powodujący CUDA OOM.
   - Brakowało koordynatora sesji odpornego na zmianę dostawcy w trakcie rozmowy (utrata kontekstu lub ryzyko podwójnego audio przy failoverze).

## Decyzja
1. **Colab CU Recovery & Provenance Governance (`src/lib/colabTelemetry.ts`, `colabAutoLauncher.ts`, `JARVIS_COLAB_LIVE_PHONE.ipynb`, `JARVIS_LIVE_COLAB.ipynb`, `ColabAutoControlCard.tsx`, `App.tsx`, `CostPanel.tsx`, `tools.ts`):**
   - Rozdzielono telemetrycznie 5 obwiedni (`CuMetricEnvelope`): `realAccountBalance` (`cli_real` z `ageMs` i wykrywaniem nieaktualności `stale` po 6 h), `manualBalance`, `localBudgetRemaining`, `activeGpuRate` oraz `sessionSpent`.
   - Wprowadzono oddzielne profile stawek `CU/h` per GPU (`T4`, `L4`, `A100-40GB`, `A100-80GB`, `H100`, `G4`) bez kopiowania stawek między typami GPU, autokalibrację z delty CLI wyłącznie dla pojedynczego aktywnego runtime'u (`>= 10 min`, delta `>= 0.1 CU`) oraz `clearManualColabCalibration()` zachowujące saldo CLI.
   - Dodano dwutrybowy **Start Gate** (`full_cost_control` przy znanej stawce `CU/h` i limicie sesji albo `bounded_test_session` z twardym limitem czasu `15–120 min` i statusem kosztu `unknown`), nie osłabiając bezpiecznika `RuntimeError` przy `CU_ESTIMATE_PER_HOUR = 0.0`.
   - Dodano ochronę aktywnych zadań (`beginColabActiveTask` / `getActiveColabTaskCount` + `requests_in_flight` po stronie notebooka) przed przedwczesnym idle auto-stop oraz wymóg weryfikacji `/v1/chat/completions` przed `READY`.
2. **Integracja Kaggle T4×2 Free Compute (`electron/kaggle-bridge.cjs`, `electron/main.cjs`, `electron/preload.cjs`, `src/lib/desktop.ts`, `src/lib/kaggleProvider.ts`):**
   - Zaimplementowano natywny mostek oparty wyłącznie o `child_process.execFile` z redakcją sekretów (`KGAT_...`, `kaggle.json`) i wymuszeniem `"machine_shape": "NvidiaTeslaT4"` dla GPU oraz wystawiono jego trasy w `:3230` wyłącznie dla ruchu loopback (`403` dla LAN/zewnętrznych IP).
   - Utrzymano twardą zasadę `KAGGLE_CAPABILITIES.canServeLive === false` (`rejectLiveWorkloadOnKaggle()`), reset tygodniowej puli 30 h w sobotę `00:00 UTC`, limit 2 równoległych zadań GPU i skrypty z checkpointingiem (`markKaggleJobInterrupted` / `resumeInterruptedKaggleJob`).
3. **Seamless Modal Live `:3230` + `SessionCoordinator` (`live-voice/server.mjs`, `live-voice/tts.mjs`, `deploy/modal_brain.py`, `src/lib/sessionCoordinator.ts`, `src/components/LiveOverlay.tsx`):**
   - W `deploy/modal_brain.py` obniżono `max_len` dla `qwen3-32b-awq` na `L4` z `24576` do `8192` zgodnie z bilansem VRAM (`FA-005`).
   - W `:3230` dodano `/api/modal/status|connect|disconnect`, `/api/sessions/import`, routing głosowy `"modal_voice_tts"` / ASR Modal Voice, 15-sekundowy heartbeat WS oraz obsługę `session.resume`.
   - `SessionCoordinator` utrzymuje stan sesji niezależnie od dostawcy, kolejkuje planowe przełączenia dokładnie na granicy tury (`waiting_turn_boundary`), blokuje podwójne odtwarzanie wyłączną blokadą (`claimAudioOutputLock`), zachowuje prefiks wypowiedziany przy awaryjnym failoverze oraz jawnie zgłasza degradację możliwości (np. utratę vision lub trybu bez cenzury).
4. **11-Dostawcowa `IntelligenceMesh` & 8-Kategorii `GlobalCostLedger` (`src/lib/intelligenceMesh.ts`, `src/lib/globalCostLedger.ts`):**
   - Złożono centralny rejestr 9 `ManagedEngineId` (`ALL_MANAGED_ENGINE_IDS` zachowane = 9) z `kaggle`, `local-device` i `cloud-free` w jednolitą siatkę 11 dostawców i 10-rolny `ModelRouter` z regułą anti-waste (odmowa budzenia zimnego płatnego GPU dla prostych zapytań) oraz bonusem dla już rozgrzanego GPU.
   - `GlobalCostLedger` domyślnie pracuje w trybie `FREE-FIRST` (dodatkowy budżet gotówkowy = `$0` bez `grantExplicitPaidConsent`) i bezwzględnie izoluje `modal_compute_credits` od zewnętrznych płatnych API (`MODAL_CREDITS_COMPUTE_ONLY`).
5. **Rozbudowa `AutonomousSupervisor` i `JarvisCommandCenter` (`src/lib/autonomousSupervisor.ts`, `src/components/JarvisCommandCenter.tsx`, `src/lib/selfManifest.ts`):**
   - Dodano `startAutonomousSupervisor`, `stopAutonomousSupervisor`, `runAutonomousSelfDiagnostics`, `repairAutonomousSystem`, `switchSupervisorProvider` przy zachowaniu nieusuwalnego `RiskGuard`, oraz zintegrowano w panelu `START JARVIS LIVE`, separację źródeł CU Colab, Cost Gate i sekcje 3C (Kaggle) oraz 3D (Intelligence Mesh + Cost Ledger).
6. **Android APK Standalone + Paired Auto-Pairing (`src/lib/hostBridgeResolver.ts`, `live-voice/server.mjs`, `src/components/LiveOverlay.tsx`, `src/lib/githubReleaseUpdater.ts`, `scripts/update-jarvis.sh`):**
   - Wprowadzono `hostBridgeResolver.ts` obsługujący 2 tryby bez założeń `window.electronAPI` ani sztywnego `127.0.0.1:3230`: czysty **Standalone Mobile** (LTE / bezpośrednie tunele HTTPS Colab & Modal + Gemini/WebSpeech przy koszcie `$0`) oraz **Paired Host Bridge** (`LAN -> Tailscale -> Standalone` automatyczny failover na `online` i `visibilitychange` bez podwójnego audio).
   - Utwardzono `live-voice/server.mjs`: trwały token `~/.config/jarvis/bridge-token.json` (`0600`), nagłówki `Authorization: Bearer` / `X-Jarvis-Token` + post-connect ramka WS `{ type: "auth", token }` (bez tokenów w URL), CORS z `Access-Control-Allow-Private-Network: true`, wykrywanie Tailscale `100.64.0.0/10`, Magic Link `jarvis-live://` / `#jarvisPair=...` z natychmiastowym czyszczeniem paska adresu (`history.replaceState`) oraz delegacja `/api/colab/cli-*` i `/api/kaggle/*` dla sparowanych adresów LAN/Tailscale przy `--lan`.
   - Zintegrowano odblokowanie `AudioContext` na pierwszym dotyku w Android WebView, `WakeLock`, przyciski i pola `>= 44px`, wbudowane sprawdzanie wydań APK z GitHub Releases (`v5.1.0-jarvis-mesh-4`) oraz 1-poleceniową aktualizację Ubuntu (`npm run jarvis:update`).

## Konsekwencje
- **Pozytywne:** Wyeliminowano źródło awarii `CU_ESTIMATE_PER_HOUR`, usunięto sprzeczne etykiety `"48.39 CU"` / `"Saldo konta nieznane"`, zapewniono `$0` domyślnego dodatkowego kosztu, dodano pełną autonomię Android APK zarówno poza domem jak i w parze z Ubuntu przez LAN/Tailscale oraz odtwarzalne testy E2E i jednostkowe (z użyciem stubów CLI i mocków serwerów w chmurowej VM).
- **Ograniczenia i wymagania na hoście docelowym:** Chmurowa VM nie posiada zalogowanych lokalnych binarnych narzędzi `colab`, `kaggle`, `modal` ani lokalnego demona `ollama` — pełna aktywacja produkcyjna na ASUS K53TK wymaga jednorazowego zalogowania tych narzędzi CLI po `git pull`.

## Weryfikacja
- `npm run scan:secrets`, `npm run lint`, `npx tsc -b`, `npm test`, `npm run build` oraz `npm run memory:check` i `npm run memory:verify` (szczegóły w `project-memory/reports/`).
