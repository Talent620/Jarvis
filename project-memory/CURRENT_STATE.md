<!-- GENERATED: scripts/sync-project-state.mjs · sha256:725783262083fe510a39749fd80692fed595a5337e369c2406d14c6e77194667 · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-19T00:37:29.136Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `dee1f03` na `feat/jarvis-sovereign-nexus-v5` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@6.3.3 · manifest JARVIS 6.3.3 (30 modułów, 246 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | dee1f03 | 0 | 2026-12-19T00:05:48.228Z | kod wyjścia 0 dla bieżącego stanu · Skan sekretów: czysto. |
| lint | **PASS** | dee1f03 | 0 | 2026-12-19T00:06:45.845Z | kod wyjścia 0 dla bieżącego stanu · ✖ 2 problems (0 errors, 2 warnings) |
| test | **STALE** | dee1f03 | 0 | 2026-12-17T21:39:18.719Z | kod zmienił się po uruchomieniu (inny odcisk drzewa) · Test Files  491 passed (491) · Tests  4465 passed (4465) |
| build | **STALE** | dee1f03 | 0 | 2026-12-17T21:40:25.204Z | kod zmienił się po uruchomieniu (inny odcisk drzewa) · built in 17.96s |
| apk | **STALE** | eddd44b | — | 2026-12-11T01:15:59.721Z | sprawdzenie starsze niż 7 dni · v6.3.3-deb-startup-fix · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 496 · `src/lib` 433 · `docs` 257 · `project-memory` 150 · `src/components` 128 · `android` 65 · `scripts` 48 · `electron` 43 · `portable` 30 · `(root)` 29 · `skills` 26 · `ios` 15

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `dee1f03` chore(drive): add clean Google Drive exporter for Gemini browser audit
- `0bffc28` feat(vault,colab): permanent env defaults, 2026 NVIDIA/Cerebras models & headless resilient Colab
- `7c5806e` feat(wow): Live Director 5-act showcase, 0ms system commands & QA verification
- `f3371b6` fix(carbon-qa): stabilny BrowserOperator Playwright, UTF-8/wmctrl-lx w desktop-pilot, strict Action-Bound Voic
- `a96c475` feat(ui): JARVIS Adaptive Command Center v3.0 — resizable panels, 7 presets, 6-category nav, 3-pane Split-View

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

## Dziennik agentów (118/118 poprawnych)
- 2026-12-17T21:33:37.623Z · antigravity · `jarvis7-ultimate-phase0-to-5` → Eksport 7 czystych plikow i upload na Google Drive do folderu JARVIS_7_ULTIMATE_VERIFIED_2026-12-17.
- 2026-12-17T01:27:40.950Z · antigravity · `jarvis-omni-owner-v3` → Etap P10: wysłanie i zdalna weryfikacja 4-częściowego backupu na Google Drive właściciela (TEST Z).
- 2026-12-16T23:07:34.719Z · antigravity · `jarvis7-iter2-p5-p7` → Opcjonalne podlaczenie fizycznego brokera MQTT/ESP32 i portu USB Anycubic Chiron oraz testy glosowe 
- 2026-12-16T21:39:24.259Z · antigravity · `jarvis7-iter2-p1` → Etap P2: przebudowa WebStudio do 3-kolumnowego IDE, Jarvis Forge IDE, Task Center DAG/Evidence, Over
- 2026-12-16T19:42:58.742Z · antigravity · `jarvis-7-p0-p4` → W kolejnych iteracjach: P5 (A2A i Skills Manager), P6 (Playwright/IoT i pełny ImPULS CMS) oraz P7 (r
- **Następny krok (ostatnie zdarzenie):** Eksport 7 czystych plikow i upload na Google Drive do folderu JARVIS_7_ULTIMATE_VERIFIED_2026-12-17.

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed), ADR-0011-full-autonomy-direct-phone-actions (proposed), ADR-0012-staged-readiness-gate-and-zero-key-ai (proposed), ADR-0013-dual-cortex-ubuntu-android (proposed), ADR-0014-auto-updates-and-fault-immunity (proposed), ADR-0015-owner-unrestricted-autonomy (proposed), ADR-0016-voice-popup-auto-accept-and-live-priority (proposed), ADR-0017-colab-full-parity-and-unrestricted-tools (proposed), ADR-0018-jarvis-autonomy-and-command-center-3 (proposed), ADR-0019-jarvis-autonomous-intelligence-mesh-4 (proposed), ADR-0020-zero-touch-autonomous-ai-gateway (Accepted), ADR-0021-gemini-live-qwen38-dual-cortex (Accepted) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
