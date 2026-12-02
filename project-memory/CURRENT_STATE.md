<!-- GENERATED: scripts/sync-project-state.mjs · sha256:ac6d31eda6515ea589626cc16a6274241d9d92f97bb5f267bf921a21281dfbfb · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-02T18:46:25.362Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `b2229b8` na `feat/jarvis-live-voice` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (21 modułów, 155 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | b2229b8 | 0 | 2026-12-02T18:39:02.945Z | kod wyjścia 0 dla bieżącego stanu · Skan sekretów: czysto. |
| lint | **PASS** | b2229b8 | 0 | 2026-12-02T18:39:28.574Z | kod wyjścia 0 dla bieżącego stanu · ✖ 1 problem (0 errors, 1 warning) |
| test | **PASS** | b2229b8 | 0 | 2026-12-02T18:45:16.562Z | kod wyjścia 0 dla bieżącego stanu · Test Files  408 passed (408) · Tests  3456 passed (3456) |
| build | **PASS** | b2229b8 | 0 | 2026-12-02T18:46:05.011Z | kod wyjścia 0 dla bieżącego stanu · built in 15.57s |
| apk | **PASS** | b2229b8 | — | 2026-12-02T18:46:24.812Z | zielony build + asset .apk dla HEAD · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 414 · `src/lib` 346 · `src/components` 94 · `project-memory` 85 · `android` 64 · `docs` 47 · `electron` 27 · `(root)` 24 · `scripts` 23 · `ios` 15 · `forge` 13 · `proxy` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `b2229b8` feat(autonomy,android): add FULL A-to-Z autonomy tier, direct Android SMS/Call execution (SmsManager/ACTION_CA
- `927f40d` chore(memory): record Modal/Colab exit-proof wake, autonomous Colab, beginner phone UX & OTA 898298b (all chec
- `898298b` fix(openai): keep fast 250ms single retry for Colab tunnel 503 failover while preserving Modal Serverless 2-st
- `f58bf88` feat(modal,colab,ux): exit-proof background GPU wake/resume, 115s Modal 72B cold-start watchdog, honest 401 de
- `33f7d64` chore(memory): record 1-click model setup, live status board, Modal 72B HUD & OTA release (all checks PASS)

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

## Dziennik agentów (63/63 poprawnych)
- 2026-12-02T18:46:25.090Z · antigravity · `full-autonomy-a-to-z-direct-sms-call` → User installs updated jarvis-apex-v4.apk (2026-12-02 18:39 / b2229b8) in place over JARVIS Apex, ena
- 2026-12-02T18:20:34.294Z · antigravity · `modal-colab-resilience-and-beginner-phone-ux` → User installs OTA 2026-12-02 18:13 (898298b) on phone, taps 1-click Modal 72B or 0 zl offline mode, 
- 2026-12-02T16:54:59.851Z · antigravity · `one-click-model-status-and-live-voice-failover` → User installs OTA update on phone (Settings -> Dane -> Aktualizacja JARVISA), taps Modal 72B (1-tap 
- 2026-12-02T16:23:14.616Z · antigravity · `deploy-and-verify-modal-72b-and-voice-live` → W aplikacji pobierz aktualizację OTA, wejdź w Modal GPU (24B-72B), wklej swój klucz VLLM_API_KEY i k
- 2026-12-02T15:48:39.866Z · antigravity · `surface-modal-gpu-flagships-ui` → Pobierz aktualizację OTA w aplikacji i wybierz zakładkę Modal GPU (24B-72B) albo potwierdź na czacie
- **Następny krok (ostatnie zdarzenie):** User installs updated jarvis-apex-v4.apk (2026-12-02 18:39 / b2229b8) in place over JARVIS Apex, enables FULL A->Z autonomy in 1 tap, grants SMS & Phone permiss

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed), ADR-0011-full-autonomy-direct-phone-actions (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
