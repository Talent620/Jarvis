<!-- GENERATED: scripts/sync-project-state.mjs · sha256:66081a20d24018f6d2f7926177476b34f37f6fd5d46092a0888f8b6ed9e11d49 · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-02T03:14:34.799Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `4c73a15` na `feat/jarvis-live-voice` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (19 modułów, 154 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **STALE** | 44ad05f | 0 | 2026-12-02T03:06:42.235Z | raport z commita 44ad05f, HEAD to 4c73a15 — kod się różni · Skan sekretów: czysto. |
| lint | **STALE** | 44ad05f | 0 | 2026-12-02T03:07:11.822Z | raport z commita 44ad05f, HEAD to 4c73a15 — kod się różni |
| test | **STALE** | 44ad05f | 0 | 2026-12-02T03:13:09.588Z | raport z commita 44ad05f, HEAD to 4c73a15 — kod się różni · Test Files  401 passed (401) · Tests  3383 passed (3383) |
| build | **STALE** | 44ad05f | 0 | 2026-12-02T03:13:58.986Z | raport z commita 44ad05f, HEAD to 4c73a15 — kod się różni · built in 17.36s |
| apk | **STALE** | 2afee4f | — | 2026-11-24T16:46:50.811Z | sprawdzenie starsze niż 7 dni · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 407 · `src/lib` 337 · `src/components` 87 · `project-memory` 66 · `android` 64 · `docs` 47 · `(root)` 24 · `scripts` 23 · `electron` 19 · `ios` 15 · `forge` 13 · `proxy` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `4c73a15` fix(reliability): eliminate Gemini 400 search+tools collision, ellipsis empty-reply mask, mid-stream hangs & T
- `44ad05f` chore(memory): record Colab stability, uncensored 18+ routing & readability upgrade
- `a254120` fix(colab,brain,ux): stop Colab disconnects, fix OpenRouter :free:online & tool-use, add 1-click 18+ uncensore
- `c29aaab` chore(memory): record full autonomy & always-responds upgrade
- `40ad4ac` feat(autonomy,brain,ux): zero-friction config, chat auto-connect, trap unblocking & unbreakable failover so mo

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

## Dziennik agentów (46/46 poprawnych)
- 2026-12-02T03:14:34.518Z · antigravity · `reliability-hardening-and-v7-release` → Opublikować świeże buildy Release v7-jarvis-live (Android APK + Ubuntu .deb/.AppImage) z gałęzi feat
- 2026-12-01T22:44:18.043Z · antigravity · `colab-stability-uncensored-readability` → Opcjonalnie zbudować świeży Release Android APK i Ubuntu .deb/.AppImage na feat/jarvis-live-voice or
- 2026-12-01T20:53:23.879Z · antigravity · `full-autonomy-always-responds` → Otwórz JARVIS, kliknij Ustaw wszystko automatycznie lub wklej dowolny klucz/link Colab w czacie albo
- 2026-12-01T20:34:24.937Z · antigravity · `live-voice-studio-2` → Otwórz nowy notatnik Colab i przetestuj na fizycznym mikrofonie TTFA oraz hands-free barge-in względ
- 2026-12-01T20:06:21.650Z · antigravity · `central-drive-model-warehouse-l4-a100` → Zbudowac swieze paczki CI (ubuntu.yml i android-v2.yml) na v7-jarvis-live oraz udostepnic niezmienne
- **Następny krok (ostatnie zdarzenie):** Opublikować świeże buildy Release v7-jarvis-live (Android APK + Ubuntu .deb/.AppImage) z gałęzi feat/jarvis-live-voice i zweryfikować artefakty.

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
