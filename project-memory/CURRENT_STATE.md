<!-- GENERATED: scripts/sync-project-state.mjs · sha256:fa6965e039639e393cc4c58f0007a2849481f036b033f8cebfeb83ea864cd66b · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-09T15:46:26.219Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `e36bdc2` na `feat/jarvis-operator-autonomy-v62` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@6.3.0 · manifest JARVIS 6.3.0 (30 modułów, 195 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | e36bdc2 | 0 | 2026-12-09T15:37:03.548Z | kod wyjścia 0 dla bieżącego stanu · Skan sekretów: czysto. |
| lint | **PASS** | e36bdc2 | 0 | 2026-12-09T15:37:38.493Z | kod wyjścia 0 dla bieżącego stanu · ✖ 1 problem (0 errors, 1 warning) |
| test | **PASS** | e36bdc2 | 0 | 2026-12-09T15:46:15.749Z | kod wyjścia 0 dla bieżącego stanu · Test Files  442 passed (442) · Tests  3798 passed (3798) |
| build | **PASS** | e36bdc2 | 0 | 2026-12-09T15:38:39.986Z | kod wyjścia 0 dla bieżącego stanu · built in 19.07s |
| apk | **STALE** | 88a4b3f | — | 2026-12-07T21:15:27.311Z | APK zbudowany z 88a4b3f, nie z HEAD · v5.2.0-jarvis-mesh-4 · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 448 · `src/lib` 383 · `project-memory` 138 · `src/components` 100 · `android` 65 · `docs` 52 · `scripts` 43 · `electron` 33 · `(root)` 29 · `ios` 15 · `live-voice` 14 · `forge` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `e36bdc2` feat(operator-v6.3): unify CapabilityRegistry, verified tmux, pinned MCP ecosystem & WOW extensions
- `3ce02ea` feat(autonomy): add tmux, Smart Clipboard, Context Engine, Event Engine, MissionManager, WorkflowRecorder, MCP
- `b7fd622` fix: harden Ubuntu desktop autonomy, channel isolation, kgx/XDG files, Wayland bridge & Ollama recovery
- `cbc9ab2` Merge pull request #24 from Talent620/feat/jarvis-dual-cortex-qwen
- `87ad07f` chore(memory): record jarvis-v6-dual-cortex-qwen verification & ADR-0021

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

## Dziennik agentów (106/106 poprawnych)
- 2026-12-09T15:46:25.926Z · antigravity · `jarvis-v63-release-update` → Scalenie PR #26 do main i publikacja instalatorow v6.3.0 (.deb, .AppImage, .apk, OTA) w GitHub Relea
- 2026-12-09T15:21:09.743Z · antigravity · `jarvis-v63-wow-autonomous-operator` → Po przejsciu GitHub Actions scalic PR #26 do main i wykonac checkliste na Ubuntu Wayland.
- 2026-12-09T13:12:29.209Z · antigravity · `operator-autonomy-v62` → Przejrzeć i scalić PR, a następnie wykonać fizyczną weryfikację na realnym pulpicie Ubuntu Wayland/G
- 2026-12-09T12:44:21.368Z · antigravity · `true-desktop-autonomy-v61` → Przejrzeć i scalić PR, a następnie wykonać fizyczną weryfikację na realnym pulpicie Ubuntu Wayland/G
- 2026-12-09T07:25:14.766Z · antigravity · `jarvis-v6-dual-cortex-qwen` → Recenzja PR i wykonanie scripts/qwen38_gpu_selftest.py na fizycznym GPU Colab L4/A100
- **Następny krok (ostatnie zdarzenie):** Scalenie PR #26 do main i publikacja instalatorow v6.3.0 (.deb, .AppImage, .apk, OTA) w GitHub Releases.

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed), ADR-0011-full-autonomy-direct-phone-actions (proposed), ADR-0012-staged-readiness-gate-and-zero-key-ai (proposed), ADR-0013-dual-cortex-ubuntu-android (proposed), ADR-0014-auto-updates-and-fault-immunity (proposed), ADR-0015-owner-unrestricted-autonomy (proposed), ADR-0016-voice-popup-auto-accept-and-live-priority (proposed), ADR-0017-colab-full-parity-and-unrestricted-tools (proposed), ADR-0018-jarvis-autonomy-and-command-center-3 (proposed), ADR-0019-jarvis-autonomous-intelligence-mesh-4 (proposed), ADR-0020-zero-touch-autonomous-ai-gateway (Accepted), ADR-0021-gemini-live-qwen38-dual-cortex (Accepted) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
