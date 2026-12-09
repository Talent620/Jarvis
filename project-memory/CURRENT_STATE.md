<!-- GENERATED: scripts/sync-project-state.mjs · sha256:ee24cf8e026058036b6c535baa2107dfc1b76b10c4c39e30f6874a6b4a81f538 · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-09T13:12:29.526Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `b7fd622` na `feat/jarvis-operator-autonomy-v62` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@5.4.0 · manifest JARVIS 5.4.0 (29 modułów, 188 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | b7fd622 | 0 | 2026-12-09T13:02:53.676Z | kod wyjścia 0 dla bieżącego stanu · Skan sekretów: czysto. |
| lint | **PASS** | b7fd622 | 0 | 2026-12-09T13:03:27.919Z | kod wyjścia 0 dla bieżącego stanu · ✖ 1 problem (0 errors, 1 warning) |
| test | **PASS** | b7fd622 | 0 | 2026-12-09T13:12:16.344Z | kod wyjścia 0 dla bieżącego stanu · Test Files  441 passed (441) · Tests  3778 passed (3778) |
| build | **PASS** | b7fd622 | 0 | 2026-12-09T13:04:30.151Z | kod wyjścia 0 dla bieżącego stanu · built in 19.20s |
| apk | **STALE** | 88a4b3f | — | 2026-12-07T21:15:27.311Z | APK zbudowany z 88a4b3f, nie z HEAD · v5.2.0-jarvis-mesh-4 · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 447 · `src/lib` 381 · `project-memory` 136 · `src/components` 100 · `android` 65 · `docs` 51 · `scripts` 43 · `electron` 33 · `(root)` 29 · `ios` 15 · `live-voice` 14 · `forge` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `b7fd622` fix: harden Ubuntu desktop autonomy, channel isolation, kgx/XDG files, Wayland bridge & Ollama recovery
- `cbc9ab2` Merge pull request #24 from Talent620/feat/jarvis-dual-cortex-qwen
- `87ad07f` chore(memory): record jarvis-v6-dual-cortex-qwen verification & ADR-0021
- `bf7c0af` fix(security,live,tests): CaMeL quarantine, TurnExecutionScope, LiveOverlay UI, 3 suites & docs
- `8014f07` feat(dual-cortex): Gemini Live + Qwen3.8-27B engine, Drive Model Cache & Colab updates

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

## Dziennik agentów (104/104 poprawnych)
- 2026-12-09T13:12:29.209Z · antigravity · `operator-autonomy-v62` → Przejrzeć i scalić PR, a następnie wykonać fizyczną weryfikację na realnym pulpicie Ubuntu Wayland/G
- 2026-12-09T12:44:21.368Z · antigravity · `true-desktop-autonomy-v61` → Przejrzeć i scalić PR, a następnie wykonać fizyczną weryfikację na realnym pulpicie Ubuntu Wayland/G
- 2026-12-09T07:25:14.766Z · antigravity · `jarvis-v6-dual-cortex-qwen` → Recenzja PR i wykonanie scripts/qwen38_gpu_selftest.py na fizycznym GPU Colab L4/A100
- 2026-12-09T05:08:04.214Z · antigravity · `gemini-live-real-desktop-autonomy` → Review and merge PR to main after CI Tests and Build Ubuntu pass, then verify live microphone and GN
- 2026-12-08T15:24:22.437Z · antigravity · `autonomous-live-modal-colab-resilience` → Po akceptacji właściciela scalić PR do main i opublikować zaktualizowane paczki Ubuntu (.deb/.AppIma
- **Następny krok (ostatnie zdarzenie):** Przejrzeć i scalić PR, a następnie wykonać fizyczną weryfikację na realnym pulpicie Ubuntu Wayland/GNOME (tmux, wl-clipboard, Smart Downloads, Playwright MCP, X

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed), ADR-0011-full-autonomy-direct-phone-actions (proposed), ADR-0012-staged-readiness-gate-and-zero-key-ai (proposed), ADR-0013-dual-cortex-ubuntu-android (proposed), ADR-0014-auto-updates-and-fault-immunity (proposed), ADR-0015-owner-unrestricted-autonomy (proposed), ADR-0016-voice-popup-auto-accept-and-live-priority (proposed), ADR-0017-colab-full-parity-and-unrestricted-tools (proposed), ADR-0018-jarvis-autonomy-and-command-center-3 (proposed), ADR-0019-jarvis-autonomous-intelligence-mesh-4 (proposed), ADR-0020-zero-touch-autonomous-ai-gateway (Accepted), ADR-0021-gemini-live-qwen38-dual-cortex (Accepted) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
