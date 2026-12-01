<!-- GENERATED: scripts/sync-project-state.mjs · sha256:d594de4b10388c5a51f7e7209e070dbfb6204d8e41cb983c4e3420e4d131cbd6 · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-01T20:53:24.165Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `40ad4ac` na `feat/jarvis-live-voice` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (19 modułów, 154 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **STALE** | 46f6019 | 0 | 2026-12-01T20:44:54.590Z | raport z commita 46f6019, HEAD to 40ad4ac — kod się różni · Skan sekretów: czysto. |
| lint | **STALE** | 46f6019 | 0 | 2026-12-01T20:45:21.868Z | raport z commita 46f6019, HEAD to 40ad4ac — kod się różni |
| test | **STALE** | 46f6019 | 0 | 2026-12-01T20:51:17.201Z | raport z commita 46f6019, HEAD to 40ad4ac — kod się różni · Test Files  399 passed (399) · Tests  3367 passed (3367) |
| build | **STALE** | 46f6019 | 0 | 2026-12-01T20:52:04.133Z | raport z commita 46f6019, HEAD to 40ad4ac — kod się różni · built in 15.98s |
| apk | **STALE** | 2afee4f | — | 2026-11-24T16:46:50.811Z | sprawdzenie starsze niż 7 dni · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 405 · `src/lib` 337 · `src/components` 87 · `android` 64 · `project-memory` 64 · `docs` 47 · `(root)` 24 · `scripts` 23 · `electron` 19 · `ios` 15 · `forge` 13 · `proxy` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `40ad4ac` feat(autonomy,brain,ux): zero-friction config, chat auto-connect, trap unblocking & unbreakable failover so mo
- `46f6019` chore(memory): record JARVIS Live Studio 2.0
- `7305bde` feat(live-voice,colab,ui): JARVIS Live Studio 2.0 (zero-gap prefetch TTS, hands-free acoustic barge-in, univer
- `1bacf2f` chore(memory): record Central Google Drive AI Model Warehouse
- `5275997` feat(colab,drive,ui): Central Google Drive AI Model Warehouse (SHA256, resume, HF cache recovery, L4/A100 prof

## Otwarte sprawy z istniejącej dokumentacji (25)
- K4. Dodać bootstrap Ubuntu — `docs/JARVIS_REPAIR_PLAN.md:43`
- K5. Zbudować i sprawdzić paczki Linux — `docs/JARVIS_REPAIR_PLAN.md:56`
- W2. Intuicyjny kreator integracji — `docs/JARVIS_REPAIR_PLAN.md:79`
- W4. MCP stdio na Ubuntu — fundament wykonany — `docs/JARVIS_REPAIR_PLAN.md:93`
- O1. Podział testów — `docs/JARVIS_REPAIR_PLAN.md:115`
- O3. Lekki profil lokalny — `docs/JARVIS_REPAIR_PLAN.md:131`
- R1. Trwały agent wykonawczy — `docs/JARVIS_REPAIR_PLAN.md:149`
- R2. Bezpieczne narzędzia generowane — `docs/JARVIS_REPAIR_PLAN.md:164`
- R3. Pamięć decyzji — `docs/JARVIS_REPAIR_PLAN.md:176`
- R4. Centrum autonomii — `docs/JARVIS_REPAIR_PLAN.md:185`
- R1: Zgłoszony przez użytkownika błąd 500 (Google/Gemini + druga funkcja równolegle) — `docs/horizon-memory.md:175`
- R2: Cel S9/Chrome 79 (es2019, bez `\p{L}`, bez lookbehind) i pułapka cudzysłowów — `docs/horizon-memory.md:177`
- R3: Brak fizycznego urządzenia elektroniki w sesji — protokół urządzeń wymaga — `docs/horizon-memory.md:179`
- BFF fail-closed `APP_TOKEN` na trasach relay — może zerwać wdrożenie bez `APP_TOKEN`. — `docs/DEVLOG.md:15`
- … +11 w CURRENT_STATE.json

## Dziennik agentów (44/44 poprawnych)
- 2026-12-01T20:53:23.879Z · antigravity · `full-autonomy-always-responds` → Otwórz JARVIS, kliknij Ustaw wszystko automatycznie lub wklej dowolny klucz/link Colab w czacie albo
- 2026-12-01T20:34:24.937Z · antigravity · `live-voice-studio-2` → Otwórz nowy notatnik Colab i przetestuj na fizycznym mikrofonie TTFA oraz hands-free barge-in względ
- 2026-12-01T20:06:21.650Z · antigravity · `central-drive-model-warehouse-l4-a100` → Zbudowac swieze paczki CI (ubuntu.yml i android-v2.yml) na v7-jarvis-live oraz udostepnic niezmienne
- 2026-12-01T19:44:23.369Z · antigravity · `colab-turbo-vllm-gguf-and-drive-cache` → Zbudowac swieze paczki CI (ubuntu.yml i android-v2.yml) na v7-jarvis-live i zaktualizowac karty pobi
- 2026-12-01T19:30:48.946Z · antigravity · `colab-routing-audit-and-provenance-transparency` → Opcjonalnie przebudowac APK i Ubuntu po potwierdzeniu przez uzytkownika.
- **Następny krok (ostatnie zdarzenie):** Otwórz JARVIS, kliknij Ustaw wszystko automatycznie lub wklej dowolny klucz/link Colab w czacie albo Ustawieniach i przetestuj Sprawdź odpowiedź modelu

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
