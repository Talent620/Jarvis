<!-- GENERATED: scripts/sync-project-state.mjs · sha256:7aedec470924065b6d89157737b07b696a644055e519e9f237200107eaccbb7f · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-16T23:07:34.909Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `192413f` na `feat/jarvis7-iteration2-workspace` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@6.3.3 · manifest JARVIS 6.3.3 (30 modułów, 238 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **STALE** | eddd44b | 0 | 2026-12-11T01:16:01.024Z | raport z commita eddd44b, HEAD to 192413f — kod się różni · Skan sekretów: czysto. |
| lint | **STALE** | eddd44b | 0 | 2026-12-11T01:16:38.160Z | raport z commita eddd44b, HEAD to 192413f — kod się różni · ✖ 1 problem (0 errors, 1 warning) |
| test | **STALE** | eddd44b | 0 | 2026-12-11T01:26:00.543Z | raport z commita eddd44b, HEAD to 192413f — kod się różni · Test Files  444 passed (444) · Tests  3841 passed (3841) |
| build | **STALE** | eddd44b | 0 | 2026-12-11T01:17:46.510Z | raport z commita eddd44b, HEAD to 192413f — kod się różni · built in 22.27s |
| apk | **STALE** | eddd44b | — | 2026-12-11T01:15:59.721Z | APK zbudowany z eddd44b, nie z HEAD · v6.3.3-deb-startup-fix · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 472 · `src/lib` 403 · `project-memory` 148 · `docs` 146 · `src/components` 114 · `android` 65 · `scripts` 44 · `electron` 37 · `(root)` 29 · `skills` 26 · `ios` 15 · `live-voice` 14

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `192413f` feat(iter2-p6): ImPULS Business Intelligence (7 ról BI, 30-dniowy Autopilot) i WorkspaceLayout
- `a01c9c1` feat(iter2-p5): Electronic Lab (Vision, BOM, KiCad/SVG), IoT Hub (STATE ACK, SIMULATED) i 3D Print Manager (Ch
- `8028d38` feat(iter2-p4): Universal Skills Manager (13 domen), adapter MCP i Playwright Browser Operator
- `167c332` feat(iter2-p3): platforma Agent Teams DAG (10 ról, A2A), 10 profili Model Routera, Cost Guard i Agent Workspac
- `7679244` feat(iter2-p2): przebudowa Kreatora Stron IDE, Forge, Autonomii DAG, Pulsu Dnia, CRM i Finansów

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

## Dziennik agentów (116/116 poprawnych)
- 2026-12-16T23:07:34.719Z · antigravity · `jarvis7-iter2-p5-p7` → Opcjonalne podlaczenie fizycznego brokera MQTT/ESP32 i portu USB Anycubic Chiron oraz testy glosowe 
- 2026-12-16T21:39:24.259Z · antigravity · `jarvis7-iter2-p1` → Etap P2: przebudowa WebStudio do 3-kolumnowego IDE, Jarvis Forge IDE, Task Center DAG/Evidence, Over
- 2026-12-16T19:42:58.742Z · antigravity · `jarvis-7-p0-p4` → W kolejnych iteracjach: P5 (A2A i Skills Manager), P6 (Playwright/IoT i pełny ImPULS CMS) oraz P7 (r
- 2026-12-16T18:25:49.775Z · antigravity · `premium-ui-autonomy-gpu-policy-local-skills` → Opcjonalnie pobrać qwen2.5:3b i nomic-embed-text w Ollama pod 8 GB RAM.
- 2026-12-16T16:39:00.104Z · antigravity · `real-hardware-autonomy-and-impuls` → Add owner SSH key / GitHub PAT / ImPULS /admin credentials in Serwer tab and merge fix/real-hardware
- **Następny krok (ostatnie zdarzenie):** Opcjonalne podlaczenie fizycznego brokera MQTT/ESP32 i portu USB Anycubic Chiron oraz testy glosowe live z mikrofonem Jabra.

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed), ADR-0011-full-autonomy-direct-phone-actions (proposed), ADR-0012-staged-readiness-gate-and-zero-key-ai (proposed), ADR-0013-dual-cortex-ubuntu-android (proposed), ADR-0014-auto-updates-and-fault-immunity (proposed), ADR-0015-owner-unrestricted-autonomy (proposed), ADR-0016-voice-popup-auto-accept-and-live-priority (proposed), ADR-0017-colab-full-parity-and-unrestricted-tools (proposed), ADR-0018-jarvis-autonomy-and-command-center-3 (proposed), ADR-0019-jarvis-autonomous-intelligence-mesh-4 (proposed), ADR-0020-zero-touch-autonomous-ai-gateway (Accepted), ADR-0021-gemini-live-qwen38-dual-cortex (Accepted) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
