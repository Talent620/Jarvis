<!-- GENERATED: scripts/sync-project-state.mjs · sha256:4f732dc92465a503733079e35720d9962382843935ec5376b2a30d01a636ec5a · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-02T08:39:03.553Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `136bef2` na `feat/jarvis-live-voice` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (21 modułów, 155 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | 136bef2 | 0 | 2026-12-02T08:29:31.538Z | kod wyjścia 0 dla bieżącego stanu · Skan sekretów: czysto. |
| lint | **PASS** | 136bef2 | 0 | 2026-12-02T08:30:01.133Z | kod wyjścia 0 dla bieżącego stanu |
| test | **PASS** | 136bef2 | 0 | 2026-12-02T08:36:17.437Z | kod wyjścia 0 dla bieżącego stanu · Test Files  407 passed (407) · Tests  3444 passed (3444) |
| build | **PASS** | 136bef2 | 0 | 2026-12-02T08:37:09.447Z | kod wyjścia 0 dla bieżącego stanu · built in 17.21s |
| apk | **PASS** | 136bef2 | — | 2026-12-02T08:39:02.921Z | zielony build + asset .apk dla HEAD · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 413 · `src/lib` 346 · `src/components` 94 · `project-memory` 72 · `android` 64 · `docs` 47 · `electron` 27 · `(root)` 24 · `scripts` 23 · `ios` 15 · `forge` 13 · `proxy` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `136bef2` feat(horizon-v2): SYMBIONT Ghost AR, 3D Hologram, BrowserBridge, Integrations Hub, Autonomy Center & Desktop O
- `e114565` chore(memory): record JARVIS Horizon OS spatial UI, 3D Neural Galaxy & 3-persona Chrome audit
- `cc34e6e` feat(ui): JARVIS Horizon OS spatial command center, live Split-View, pioneering 3D Neural Galaxy & multi-perso
- `b537708` chore(memory): record autonomous Colab Auto-Launcher (MCP API, Desktop CLI & headless boot)
- `76868d0` test(security): extend secretsVault audit to verify all 18 SENSITIVE_STRING_KEYS incl. Colab OAuth tokens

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

## Dziennik agentów (51/51 poprawnych)
- 2026-12-02T08:39:03.244Z · antigravity · `horizon-os-v2-full-polish-and-release` → Przetestowac instalacje/aktualizacje OTA 1-klikiem na fizycznym telefonie Android oraz paczki Ubuntu
- 2026-12-02T06:06:35.082Z · antigravity · `horizon-os-ui` → Optionally trigger Android APK & Ubuntu Desktop CI builds on feat/jarvis-live-voice to publish Relea
- 2026-12-02T05:12:04.466Z · antigravity · `colab-autonomous-self-start-from-jarvis` → Zbudowac i zweryfikowac swieze paczki Release v7-jarvis-live (Android APK + Ubuntu .deb/.AppImage) z
- 2026-12-02T04:30:34.738Z · antigravity · `modal-in-app-launcher-wow-voice-and-v7-release` → Uruchomic workflowy android-v2.yml i ubuntu.yml dla v7-jarvis-live, zweryfikowac podpisany APK (apks
- 2026-12-02T03:47:55.136Z · antigravity · `hyper-live-3-modal-colab-1150cu` → Opcjonalnie przebudować Release v7-jarvis-live (Android APK + Ubuntu .deb/.AppImage) z commitu Hyper
- **Następny krok (ostatnie zdarzenie):** Przetestowac instalacje/aktualizacje OTA 1-klikiem na fizycznym telefonie Android oraz paczki Ubuntu .deb/.AppImage

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
