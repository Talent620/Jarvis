<!-- GENERATED: scripts/sync-project-state.mjs · sha256:ac0d3907ff8387eed8e94ba7745c9e5e3a9eec97ddbbe0fae37c2cc2e46d50c2 · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-02T16:55:00.145Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `61e2ca5` na `feat/jarvis-live-voice` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (21 modułów, 155 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | 61e2ca5 | 0 | 2026-12-02T16:47:14.016Z | kod wyjścia 0 dla bieżącego stanu · Skan sekretów: czysto. |
| lint | **PASS** | 61e2ca5 | 0 | 2026-12-02T16:47:42.346Z | kod wyjścia 0 dla bieżącego stanu · ✖ 1 problem (0 errors, 1 warning) |
| test | **PASS** | 61e2ca5 | 0 | 2026-12-02T16:54:43.135Z | kod wyjścia 0 dla bieżącego stanu · Test Files  407 passed (407) · Tests  3450 passed (3450) |
| build | **PASS** | 61e2ca5 | 0 | 2026-12-02T16:48:35.012Z | kod wyjścia 0 dla bieżącego stanu · built in 16.64s |
| apk | **PASS** | 61e2ca5 | — | 2026-12-02T16:54:59.563Z | zielony build + asset .apk dla HEAD · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 413 · `src/lib` 346 · `src/components` 94 · `project-memory` 82 · `android` 64 · `docs` 47 · `electron` 27 · `(root)` 24 · `scripts` 23 · `ios` 15 · `forge` 13 · `proxy` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `61e2ca5` feat(models,live): 1-click best model selection, live status board, Modal 72B HUD & Gemini Live WS auto-failov
- `66f4f8f` chore(memory): record live Modal Qwen2.5-72B + Voice PL deployment, E2E verification & OTA
- `aef648b` fix(voice): decode audio directly to float32 PCM via ffmpeg in Modal & Colab Whisper to bypass PyAV 14 metadat
- `627918d` fix(modal-voice): normalize all audio formats to 16kHz WAV via ffmpeg in /v1/stt & add 1-tap deployed Modal co
- `b553ad7` feat(modal): set Qwen2.5-72B-Instruct-AWQ (A100-80GB, 32K ctx) + Modal Voice PL as default & add live E2E veri

## Otwarte sprawy z istniejącej dokumentacji (21)
- K4. Dodać bootstrap Ubuntu — `docs/JARVIS_REPAIR_PLAN.md:43`
- K5. Zbudować i sprawdzić paczki Linux — `docs/JARVIS_REPAIR_PLAN.md:56`
- W4. MCP stdio na Ubuntu — fundament wykonany — `docs/JARVIS_REPAIR_PLAN.md:95`
- R1. Trwały agent wykonawczy — `docs/JARVIS_REPAIR_PLAN.md:155`
- R2. Bezpieczne narzędzia generowane — `docs/JARVIS_REPAIR_PLAN.md:170`
- R3. Pamięć decyzji — `docs/JARVIS_REPAIR_PLAN.md:182`
- R1: Zgłoszony przez użytkownika błąd 500 (Google/Gemini + druga funkcja równolegle) — `docs/horizon-memory.md:175`
- R2: Cel S9/Chrome 79 (es2019, bez `\p{L}`, bez lookbehind) i pułapka cudzysłowów — `docs/horizon-memory.md:177`
- R3: Brak fizycznego urządzenia elektroniki w sesji — protokół urządzeń wymaga — `docs/horizon-memory.md:179`
- BFF fail-closed `APP_TOKEN` na trasach relay — może zerwać wdrożenie bez `APP_TOKEN`. — `docs/DEVLOG.md:15`
- `admin.ts` — sekret szyfrowany numerem telefonu (hash w bundlu) → zmiana logowania właściciela + migracja. — `docs/DEVLOG.md:16`
- consent fail-closed dla outbound — zmienia tryb live (hands-free). — `docs/DEVLOG.md:17`
- `brain.ts` globalny stan modułu → parametry — poprawne, ale zmienia treść promptu w trybie live. — `docs/DEVLOG.md:18`
- Keystore w repo + rotacja klucza; self-signed EXE — nieodwracalne wobec Sklepu Play. — `docs/DEVLOG.md:19`
- … +7 w CURRENT_STATE.json

## Dziennik agentów (61/61 poprawnych)
- 2026-12-02T16:54:59.851Z · antigravity · `one-click-model-status-and-live-voice-failover` → User installs OTA update on phone (Settings -> Dane -> Aktualizacja JARVISA), taps Modal 72B (1-tap 
- 2026-12-02T16:23:14.616Z · antigravity · `deploy-and-verify-modal-72b-and-voice-live` → W aplikacji pobierz aktualizację OTA, wejdź w Modal GPU (24B-72B), wklej swój klucz VLLM_API_KEY i k
- 2026-12-02T15:48:39.866Z · antigravity · `surface-modal-gpu-flagships-ui` → Pobierz aktualizację OTA w aplikacji i wybierz zakładkę Modal GPU (24B-72B) albo potwierdź na czacie
- 2026-12-02T14:44:05.296Z · antigravity · `colab-live-voice-and-clean-settings` → W aplikacji JARVIS kliknij Sprawdź i zainstaluj aktualizację OTA, a w Ustawieniach zrestartuj serwer
- 2026-12-02T13:47:18.577Z · antigravity · `colab-background-boot-ux` → User taps Update (OTA), starts Colab GPU and exits Settings immediately while watching live progress
- **Następny krok (ostatnie zdarzenie):** User installs OTA update on phone (Settings -> Dane -> Aktualizacja JARVISA), taps Modal 72B (1-tap with VLLM_API_KEY) or 'Ustaw najlepszy model (1 klik)' and v

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
