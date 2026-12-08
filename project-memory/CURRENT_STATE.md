<!-- GENERATED: scripts/sync-project-state.mjs · sha256:f1df41752328e5aac0bfebb00f86579276c137f2dc4e9fa837141cebf5f21525 · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-08T13:38:09.475Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `39a9684` na `feat/modal-first-always-ready-autonomy-v540` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@5.4.0 · manifest JARVIS 5.4.0 (29 modułów, 171 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | 39a9684 | 0 | 2026-12-08T13:29:23.688Z | kod wyjścia 0 dla bieżącego stanu · Skan sekretów: czysto. |
| lint | **PASS** | 39a9684 | 0 | 2026-12-08T13:29:55.394Z | kod wyjścia 0 dla bieżącego stanu · ✖ 1 problem (0 errors, 1 warning) |
| test | **PASS** | 39a9684 | 0 | 2026-12-08T13:37:56.039Z | kod wyjścia 0 dla bieżącego stanu · Test Files  434 passed (434) · Tests  3690 passed (3690) |
| build | **PASS** | 39a9684 | 0 | 2026-12-08T13:30:51.753Z | kod wyjścia 0 dla bieżącego stanu · built in 17.88s |
| apk | **STALE** | 88a4b3f | — | 2026-12-07T21:15:27.311Z | APK zbudowany z 88a4b3f, nie z HEAD · v5.2.0-jarvis-mesh-4 · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 440 · `src/lib` 374 · `project-memory` 130 · `src/components` 99 · `android` 65 · `docs` 47 · `scripts` 37 · `(root)` 29 · `electron` 29 · `ios` 15 · `live-voice` 14 · `forge` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `39a9684` fix(voice,tests): synchronous resume-intent check in voiceLoop & harden CI Chromium CDP startup
- `db00bb3` chore(memory): record v540 pre-merge sync and verification
- `b2fa79a` chore(release): sync origin/main, restore Colab form cellView & set v5.4.0 default tag in android-v2.yml
- `1e00de1` chore(memory): record modal-first-always-ready-autonomy-v540 event & sync state
- `a87dcbb` test(benchmark): add 31-scenario Polish Modal-First autonomy benchmark & bump to v5.4.0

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

## Dziennik agentów (99/99 poprawnych)
- 2026-12-08T13:38:09.194Z · antigravity · `v540-voiceloop-sync-and-ci-hardening` → Potwierdzić zielone CI na PR #20, scalić do main i wydać paczki Ubuntu + Android v5.4.0.
- 2026-12-08T13:14:13.813Z · antigravity · `v540-premerge-sync-and-release-prep` → Scalić PR #20 do main i opublikować paczki Ubuntu oraz Android APK v5.4.0.
- 2026-12-08T04:26:05.744Z · antigravity · `modal-first-always-ready-autonomy-v540` → Przejrzeć i scalić PR v5.4.0 do main oraz zweryfikować sesję głosową na fizycznym mikrofonie i żywym
- 2026-12-08T01:57:45.173Z · antigravity · `ubuntu-post-download-updater-fix-v532` → Uruchom na Ubuntu 1-komendową aktualizację install-ubuntu-ready.sh --deb do v5.3.2; kolejne aktualiz
- 2026-12-08T01:20:12.400Z · antigravity · `colab-turbo-voice-l4-priority-v531` → Monitoruj telemetrię opóźnień STT/LLM/TTS na Colab L4/T4 oraz zużycie CU po wdrożeniu v5.3.1.
- **Następny krok (ostatnie zdarzenie):** Potwierdzić zielone CI na PR #20, scalić do main i wydać paczki Ubuntu + Android v5.4.0.

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed), ADR-0011-full-autonomy-direct-phone-actions (proposed), ADR-0012-staged-readiness-gate-and-zero-key-ai (proposed), ADR-0013-dual-cortex-ubuntu-android (proposed), ADR-0014-auto-updates-and-fault-immunity (proposed), ADR-0015-owner-unrestricted-autonomy (proposed), ADR-0016-voice-popup-auto-accept-and-live-priority (proposed), ADR-0017-colab-full-parity-and-unrestricted-tools (proposed), ADR-0018-jarvis-autonomy-and-command-center-3 (proposed), ADR-0019-jarvis-autonomous-intelligence-mesh-4 (proposed), ADR-0020-zero-touch-autonomous-ai-gateway (Accepted) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
