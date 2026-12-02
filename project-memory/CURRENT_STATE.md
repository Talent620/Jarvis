<!-- GENERATED: scripts/sync-project-state.mjs · sha256:c7d8f8707e9561fc0580505ed4b8e2ddc67403057ee93cddf9aff4e83a7bc448 · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-02T06:14:36.769Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `cc34e6e` na `feat/jarvis-live-voice` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (19 modułów, 154 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | cc34e6e | 0 | 2026-12-02T06:07:15.448Z | kod wyjścia 0 dla bieżącego stanu · Skan sekretów: czysto. |
| lint | **PASS** | cc34e6e | 0 | 2026-12-02T06:07:42.641Z | kod wyjścia 0 dla bieżącego stanu |
| test | **PASS** | cc34e6e | 0 | 2026-12-02T06:13:45.474Z | kod wyjścia 0 dla bieżącego stanu · Test Files  405 passed (405) · Tests  3419 passed (3419) |
| build | **PASS** | cc34e6e | 0 | 2026-12-02T06:14:36.734Z | kod wyjścia 0 dla bieżącego stanu · built in 18.01s |
| apk | **STALE** | 2afee4f | — | 2026-11-24T16:46:50.811Z | sprawdzenie starsze niż 7 dni · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 411 · `src/lib` 340 · `src/components` 92 · `project-memory` 70 · `android` 64 · `docs` 47 · `(root)` 24 · `scripts` 23 · `electron` 20 · `ios` 15 · `forge` 13 · `proxy` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `cc34e6e` feat(ui): JARVIS Horizon OS spatial command center, live Split-View, pioneering 3D Neural Galaxy & multi-perso
- `b537708` chore(memory): record autonomous Colab Auto-Launcher (MCP API, Desktop CLI & headless boot)
- `76868d0` test(security): extend secretsVault audit to verify all 18 SENSITIVE_STRING_KEYS incl. Colab OAuth tokens
- `67e466c` feat(colab): autonomous self-starting & self-connecting Google Colab GPU from inside JARVIS (official Colab MC
- `9549765` chore(memory): record in-app Modal launcher, WOW voice intelligence, Colab Named Tunnel & O1 test:quick

## Otwarte sprawy z istniejącej dokumentacji (24)
- K4. Dodać bootstrap Ubuntu — `docs/JARVIS_REPAIR_PLAN.md:43`
- K5. Zbudować i sprawdzić paczki Linux — `docs/JARVIS_REPAIR_PLAN.md:56`
- W2. Intuicyjny kreator integracji — `docs/JARVIS_REPAIR_PLAN.md:79`
- W4. MCP stdio na Ubuntu — fundament wykonany — `docs/JARVIS_REPAIR_PLAN.md:93`
- O3. Lekki profil lokalny — `docs/JARVIS_REPAIR_PLAN.md:133`
- R1. Trwały agent wykonawczy — `docs/JARVIS_REPAIR_PLAN.md:151`
- R2. Bezpieczne narzędzia generowane — `docs/JARVIS_REPAIR_PLAN.md:166`
- R3. Pamięć decyzji — `docs/JARVIS_REPAIR_PLAN.md:178`
- R4. Centrum autonomii — `docs/JARVIS_REPAIR_PLAN.md:187`
- R1: Zgłoszony przez użytkownika błąd 500 (Google/Gemini + druga funkcja równolegle) — `docs/horizon-memory.md:175`
- R2: Cel S9/Chrome 79 (es2019, bez `\p{L}`, bez lookbehind) i pułapka cudzysłowów — `docs/horizon-memory.md:177`
- R3: Brak fizycznego urządzenia elektroniki w sesji — protokół urządzeń wymaga — `docs/horizon-memory.md:179`
- BFF fail-closed `APP_TOKEN` na trasach relay — może zerwać wdrożenie bez `APP_TOKEN`. — `docs/DEVLOG.md:15`
- `admin.ts` — sekret szyfrowany numerem telefonu (hash w bundlu) → zmiana logowania właściciela + migracja. — `docs/DEVLOG.md:16`
- … +10 w CURRENT_STATE.json

## Dziennik agentów (50/50 poprawnych)
- 2026-12-02T06:06:35.082Z · antigravity · `horizon-os-ui` → Optionally trigger Android APK & Ubuntu Desktop CI builds on feat/jarvis-live-voice to publish Relea
- 2026-12-02T05:12:04.466Z · antigravity · `colab-autonomous-self-start-from-jarvis` → Zbudowac i zweryfikowac swieze paczki Release v7-jarvis-live (Android APK + Ubuntu .deb/.AppImage) z
- 2026-12-02T04:30:34.738Z · antigravity · `modal-in-app-launcher-wow-voice-and-v7-release` → Uruchomic workflowy android-v2.yml i ubuntu.yml dla v7-jarvis-live, zweryfikowac podpisany APK (apks
- 2026-12-02T03:47:55.136Z · antigravity · `hyper-live-3-modal-colab-1150cu` → Opcjonalnie przebudować Release v7-jarvis-live (Android APK + Ubuntu .deb/.AppImage) z commitu Hyper
- 2026-12-02T03:14:34.518Z · antigravity · `reliability-hardening-and-v7-release` → Opublikować świeże buildy Release v7-jarvis-live (Android APK + Ubuntu .deb/.AppImage) z gałęzi feat
- **Następny krok (ostatnie zdarzenie):** Optionally trigger Android APK & Ubuntu Desktop CI builds on feat/jarvis-live-voice to publish Release with Horizon OS UI.

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
