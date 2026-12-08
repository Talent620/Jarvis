<!-- GENERATED: scripts/sync-project-state.mjs · sha256:59ffa1bc6d3b952143293acc65568317c392fe63b6bb970bc2dd6bc369a984ef · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-08T04:26:06.039Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `a87dcbb` na `feat/modal-first-always-ready-autonomy-v540` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@5.4.0 · manifest JARVIS 5.4.0 (29 modułów, 171 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | a87dcbb | 0 | 2026-12-08T04:16:40.163Z | kod wyjścia 0 dla bieżącego stanu · Skan sekretów: czysto. |
| lint | **PASS** | a87dcbb | 0 | 2026-12-08T04:17:24.582Z | kod wyjścia 0 dla bieżącego stanu · ✖ 1 problem (0 errors, 1 warning) |
| test | **PASS** | a87dcbb | 0 | 2026-12-08T04:25:49.229Z | kod wyjścia 0 dla bieżącego stanu · Test Files  434 passed (434) · Tests  3690 passed (3690) |
| build | **PASS** | a87dcbb | 0 | 2026-12-08T04:18:26.591Z | kod wyjścia 0 dla bieżącego stanu · built in 20.56s |
| apk | **STALE** | 88a4b3f | — | 2026-12-07T21:15:27.311Z | APK zbudowany z 88a4b3f, nie z HEAD · v5.2.0-jarvis-mesh-4 · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 440 · `src/lib` 374 · `project-memory` 128 · `src/components` 99 · `android` 65 · `docs` 47 · `scripts` 37 · `(root)` 29 · `electron` 29 · `ios` 15 · `live-voice` 14 · `forge` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `a87dcbb` test(benchmark): add 31-scenario Polish Modal-First autonomy benchmark & bump to v5.4.0
- `e602711` feat(autonomy): idempotent task checkpoint ledger, ComputerUseShield, Colab CLI AUTO & dual-GPU cost ledger
- `bff7d0a` feat(live): Modal-First Always-Ready BootCoordinator, Polish speech shaping & Dolphin tool_call rescue
- `90e62df` Merge pull request #19 from Talent620/fix/ubuntu-post-download-updater-v532
- `3fb37cc` chore(memory): record ubuntu-post-download-updater-fix-v532 event & sync state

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

## Dziennik agentów (97/97 poprawnych)
- 2026-12-08T04:26:05.744Z · antigravity · `modal-first-always-ready-autonomy-v540` → Przejrzeć i scalić PR v5.4.0 do main oraz zweryfikować sesję głosową na fizycznym mikrofonie i żywym
- 2026-12-08T01:57:45.173Z · antigravity · `ubuntu-post-download-updater-fix-v532` → Uruchom na Ubuntu 1-komendową aktualizację install-ubuntu-ready.sh --deb do v5.3.2; kolejne aktualiz
- 2026-12-08T01:20:12.400Z · antigravity · `colab-turbo-voice-l4-priority-v531` → Monitoruj telemetrię opóźnień STT/LLM/TTS na Colab L4/T4 oraz zużycie CU po wdrożeniu v5.3.1.
- 2026-12-07T23:53:16.665Z · antigravity · `zero-touch-google-colab-kaggle-v530` → Merge PR to main and publish v5.3.0-zero-touch-sota APK and Ubuntu packages
- 2026-12-07T22:53:03.415Z · antigravity · `zero-touch-ai-gateway` → Podpięcie lokalnego pliku .env wg .env.example na stacji roboczej oraz uruchomienie colab_autopilot_
- **Następny krok (ostatnie zdarzenie):** Przejrzeć i scalić PR v5.4.0 do main oraz zweryfikować sesję głosową na fizycznym mikrofonie i żywym kontenerze Modal GPU.

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed), ADR-0011-full-autonomy-direct-phone-actions (proposed), ADR-0012-staged-readiness-gate-and-zero-key-ai (proposed), ADR-0013-dual-cortex-ubuntu-android (proposed), ADR-0014-auto-updates-and-fault-immunity (proposed), ADR-0015-owner-unrestricted-autonomy (proposed), ADR-0016-voice-popup-auto-accept-and-live-priority (proposed), ADR-0017-colab-full-parity-and-unrestricted-tools (proposed), ADR-0018-jarvis-autonomy-and-command-center-3 (proposed), ADR-0019-jarvis-autonomous-intelligence-mesh-4 (proposed), ADR-0020-zero-touch-autonomous-ai-gateway (Accepted) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
