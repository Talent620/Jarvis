<!-- GENERATED: scripts/sync-project-state.mjs · sha256:528b8249c63e264cbbfe283cd1e721194938ac66bcdf5657ec5d3ad3430ac9ad · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-08T01:20:12.675Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `1740812` na `fix/colab-turbo-voice-and-l4-priority` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@5.3.1 · manifest JARVIS 5.3.1 (29 modułów, 171 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | 1740812 | 0 | 2026-12-08T01:11:30.339Z | kod wyjścia 0 dla bieżącego stanu · Skan sekretów: czysto. |
| lint | **PASS** | 1740812 | 0 | 2026-12-08T01:12:02.241Z | kod wyjścia 0 dla bieżącego stanu · ✖ 1 problem (0 errors, 1 warning) |
| test | **PASS** | 1740812 | 0 | 2026-12-08T01:19:01.832Z | kod wyjścia 0 dla bieżącego stanu · Test Files  433 passed (433) · Tests  3658 passed (3658) |
| build | **PASS** | 1740812 | 0 | 2026-12-08T01:19:58.825Z | kod wyjścia 0 dla bieżącego stanu · built in 17.60s |
| apk | **STALE** | 88a4b3f | — | 2026-12-07T21:15:27.311Z | APK zbudowany z 88a4b3f, nie z HEAD · v5.2.0-jarvis-mesh-4 · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 439 · `src/lib` 371 · `project-memory` 126 · `src/components` 99 · `android` 65 · `docs` 47 · `scripts` 37 · `(root)` 29 · `electron` 29 · `ios` 15 · `live-voice` 14 · `forge` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `1740812` fix(colab): L4/A100 priority, AWQ Turbo Voice + Whisper v3-turbo, Drive heartbeat & Modal 72B restore (v5.3.1)
- `f316673` Merge pull request #15 from Talent620/feat/zero-touch-autonomous-ai-gateway
- `ea5593f` chore(memory): record v5.3.0 verification evidence & agent event
- `e5f182b` feat(v5.3.0): zero-touch Google/Drive/Colab/Kaggle sync, 1-click Ubuntu login & QR mobile export
- `90a12c2` chore(memory): record verified reports and event for Zero-Touch Autonomous AI Gateway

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

## Dziennik agentów (95/95 poprawnych)
- 2026-12-08T01:20:12.400Z · antigravity · `colab-turbo-voice-l4-priority-v531` → Monitoruj telemetrię opóźnień STT/LLM/TTS na Colab L4/T4 oraz zużycie CU po wdrożeniu v5.3.1.
- 2026-12-07T23:53:16.665Z · antigravity · `zero-touch-google-colab-kaggle-v530` → Merge PR to main and publish v5.3.0-zero-touch-sota APK and Ubuntu packages
- 2026-12-07T22:53:03.415Z · antigravity · `zero-touch-ai-gateway` → Podpięcie lokalnego pliku .env wg .env.example na stacji roboczej oraz uruchomienie colab_autopilot_
- 2026-12-07T21:10:11.881Z · antigravity · `jarvis-v5.2.0-universal-kaggle-engine` → Scalić PR do main, zbudować i zweryfikować podpisane wydanie APK v5.2.0-jarvis-mesh-4 w GitHub Relea
- 2026-12-07T20:12:04.867Z · antigravity · `jarvis-mesh-4-apk-autonomy-release` → Merge PR #11 into main, run android-v2.yml release v5.1.0-jarvis-mesh-4 and verify signed APK
- **Następny krok (ostatnie zdarzenie):** Monitoruj telemetrię opóźnień STT/LLM/TTS na Colab L4/T4 oraz zużycie CU po wdrożeniu v5.3.1.

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed), ADR-0011-full-autonomy-direct-phone-actions (proposed), ADR-0012-staged-readiness-gate-and-zero-key-ai (proposed), ADR-0013-dual-cortex-ubuntu-android (proposed), ADR-0014-auto-updates-and-fault-immunity (proposed), ADR-0015-owner-unrestricted-autonomy (proposed), ADR-0016-voice-popup-auto-accept-and-live-priority (proposed), ADR-0017-colab-full-parity-and-unrestricted-tools (proposed), ADR-0018-jarvis-autonomy-and-command-center-3 (proposed), ADR-0019-jarvis-autonomous-intelligence-mesh-4 (proposed), ADR-0020-zero-touch-autonomous-ai-gateway (Accepted) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
