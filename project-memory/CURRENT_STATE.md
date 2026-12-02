<!-- GENERATED: scripts/sync-project-state.mjs · sha256:4f6ca9b9708db1f571fc4255d82cfb8621a9e34e778c616a242bc27a8ed96f77 · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-02T15:48:40.174Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `85031d3` na `feat/jarvis-live-voice` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (21 modułów, 155 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | 85031d3 | 0 | 2026-12-02T15:44:40.382Z | kod wyjścia 0 dla bieżącego stanu · Skan sekretów: czysto. |
| lint | **PASS** | 85031d3 | 0 | 2026-12-02T15:45:11.666Z | kod wyjścia 0 dla bieżącego stanu · ✖ 1 problem (0 errors, 1 warning) |
| test | **STALE** | 84d07e3 | 0 | 2026-12-02T14:43:41.752Z | raport z commita 84d07e3, HEAD to 85031d3 — kod się różni · Test Files  407 passed (407) · Tests  3447 passed (3447) |
| build | **PASS** | 85031d3 | 0 | 2026-12-02T15:46:02.356Z | kod wyjścia 0 dla bieżącego stanu · built in 15.14s |
| apk | **PASS** | 85031d3 | — | 2026-12-02T15:48:39.597Z | zielony build + asset .apk dla HEAD · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 413 · `src/lib` 346 · `src/components` 94 · `project-memory` 80 · `android` 64 · `docs` 47 · `electron` 27 · `(root)` 24 · `scripts` 23 · `ios` 15 · `forge` 13 · `proxy` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `85031d3` feat(modal,settings): surface 1-tap Modal Serverless GPU (24B-72B) switcher in Settings Card 2, Brain Popover 
- `17bea49` chore(memory): record Colab Live Voice fix, 4-card Settings redesign & OTA release
- `84d07e3` fix(live,settings): fix Colab Live Voice end-to-end (CUDA/CPU Whisper + Gemini STT fallback) & redesign Settin
- `62133b4` chore(memory): record Colab background boot progress banner & OTA release
- `3da0a11` feat(colab): allow leaving Settings while Colab GPU boots in background with live top-bar progress banner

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

## Dziennik agentów (59/59 poprawnych)
- 2026-12-02T15:48:39.866Z · antigravity · `surface-modal-gpu-flagships-ui` → Pobierz aktualizację OTA w aplikacji i wybierz zakładkę Modal GPU (24B-72B) albo potwierdź na czacie
- 2026-12-02T14:44:05.296Z · antigravity · `colab-live-voice-and-clean-settings` → W aplikacji JARVIS kliknij Sprawdź i zainstaluj aktualizację OTA, a w Ustawieniach zrestartuj serwer
- 2026-12-02T13:47:18.577Z · antigravity · `colab-background-boot-ux` → User taps Update (OTA), starts Colab GPU and exits Settings immediately while watching live progress
- 2026-12-02T13:35:52.137Z · antigravity · `live-overlay-colab-autoswitch` → User taps Update (OTA) and verifies Rozmowa na żywo responds via Colab GPU + Colab neural PL TTS
- 2026-12-02T13:26:16.134Z · antigravity · `easy-model-picker-and-keys-ui` → User taps Update (OTA) on Samsung Android and uses top-bar pill to switch models or paste API keys i
- **Następny krok (ostatnie zdarzenie):** Pobierz aktualizację OTA w aplikacji i wybierz zakładkę Modal GPU (24B-72B) albo potwierdź na czacie, który model flagowy wdrożyć przez deploy-modal.yml.

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
