<!-- GENERATED: scripts/sync-project-state.mjs · sha256:e991aa5c8539ec0d5791b6e499cafe57d63759754c5a60bf3b318efbaf408708 · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-07T19:15:00.379Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `e9f0c45` na `feat/jarvis-intelligence-mesh-4` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (28 modułów, 171 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | e9f0c45 | 0 | 2026-12-07T19:07:03.120Z | kod wyjścia 0 dla bieżącego stanu · Skan sekretów: czysto. |
| lint | **PASS** | e9f0c45 | 0 | 2026-12-07T19:07:30.442Z | kod wyjścia 0 dla bieżącego stanu |
| test | **PASS** | e9f0c45 | 0 | 2026-12-07T19:13:48.896Z | kod wyjścia 0 dla bieżącego stanu · Test Files  430 passed (430) · Tests  3635 passed (3635) |
| build | **PASS** | e9f0c45 | 0 | 2026-12-07T19:14:41.105Z | kod wyjścia 0 dla bieżącego stanu · built in 16.42s |
| apk | **STALE** | bad83f9 | — | 2026-12-04T09:39:35.563Z | APK zbudowany z bad83f9, nie z HEAD · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 436 · `src/lib` 362 · `project-memory` 120 · `src/components` 99 · `android` 65 · `docs` 47 · `scripts` 34 · `electron` 29 · `(root)` 28 · `ios` 15 · `live-voice` 14 · `forge` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `e9f0c45` feat(mesh-4.0): JARVIS Autonomous Intelligence Mesh 4.0 — Colab CU recovery, Kaggle T4x2, Modal Live :3230 & $
- `b3e3742` chore(merge): sync origin/main (PR #9 / 34be65d) cleanly into feat/jarvis-intelligence-mesh-4
- `c530f5f` feat(autonomy,colab,live,updater): JARVIS Autonomy & Command Center 3.0 (ADR-0018)
- `141f46e` feat(colab): full tool-calling autonomy and live-voice audio parity with Modal (ADR-0017)
- `4044078` feat(voice): voice popup auto-accept clicker and expanded Live autonomy (ADR-0016)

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

## Dziennik agentów (90/90 poprawnych)
- 2026-12-07T19:15:00.111Z · antigravity · `jarvis-intelligence-mesh-4` → Zmergować PR na main po przeglądzie właściciela, wykonać git pull na ASUS K53TK oraz zalogować CLI c
- 2026-12-07T17:16:56.872Z · antigravity · `jarvis-command-center-3` → Przetestowac synchronizacje colab usage na fizycznym desktopie Ubuntu z zalogowanym google-colab-cli
- 2026-12-07T00:14:59.546Z · antigravity · `colab-full-parity-and-unrestricted-tools` → Opcjonalny test głosowy z żywym tunelem Google Colab GPU i serwerem :3230
- 2026-12-06T23:19:54.232Z · antigravity · `voice-popup-auto-accept-and-live-priority` → Opcjonalny test manualny na fizycznej maszynie Ubuntu i telefonie Android w sesji Live Voice
- 2026-12-06T22:45:02.385Z · antigravity · `owner-unrestricted-autonomy-and-gdrive-backup` → Przetestować fizyczne działanie trybu UNRESTRICTED na Ubuntu + Android po połączeniu w sieci LAN/Tai
- **Następny krok (ostatnie zdarzenie):** Zmergować PR na main po przeglądzie właściciela, wykonać git pull na ASUS K53TK oraz zalogować CLI colab/kaggle/modal na hoście.

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed), ADR-0011-full-autonomy-direct-phone-actions (proposed), ADR-0012-staged-readiness-gate-and-zero-key-ai (proposed), ADR-0013-dual-cortex-ubuntu-android (proposed), ADR-0014-auto-updates-and-fault-immunity (proposed), ADR-0015-owner-unrestricted-autonomy (proposed), ADR-0016-voice-popup-auto-accept-and-live-priority (proposed), ADR-0017-colab-full-parity-and-unrestricted-tools (proposed), ADR-0018-jarvis-autonomy-and-command-center-3 (proposed), ADR-0019-jarvis-autonomous-intelligence-mesh-4 (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
