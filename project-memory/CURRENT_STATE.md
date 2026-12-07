<!-- GENERATED: scripts/sync-project-state.mjs · sha256:a3c6ca3e25c38d9cfe5187ed809ede84449719c022dd3e2c2852d106c03c9ae8 · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-07T21:24:17.083Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `88a4b3f` na `main` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: origin/main
- Projekt: jarvis-ai-assistant@5.2.0 · manifest JARVIS 5.2.0 (28 modułów, 171 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | 88a4b3f | 0 | 2026-12-07T21:15:35.322Z | kod wyjścia 0 dla bieżącego stanu · Skan sekretów: czysto. |
| lint | **PASS** | 88a4b3f | 0 | 2026-12-07T21:16:09.242Z | kod wyjścia 0 dla bieżącego stanu |
| test | **PASS** | 88a4b3f | 0 | 2026-12-07T21:23:15.540Z | kod wyjścia 0 dla bieżącego stanu · Test Files  432 passed (432) · Tests  3643 passed (3643) |
| build | **PASS** | 88a4b3f | 0 | 2026-12-07T21:24:17.047Z | kod wyjścia 0 dla bieżącego stanu · built in 19.92s |
| apk | **PASS** | 88a4b3f | — | 2026-12-07T21:15:27.311Z | zielony build + asset .apk dla HEAD · v5.2.0-jarvis-mesh-4 · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 438 · `src/lib` 365 · `project-memory` 123 · `src/components` 99 · `android` 65 · `docs` 47 · `scripts` 35 · `electron` 29 · `(root)` 28 · `ios` 15 · `live-voice` 14 · `forge` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `88a4b3f` Merge pull request #13 from Talent620/feat/jarvis-kaggle-universal-5.2
- `c1b48ba` chore(memory): record verified reports and event for Universal Kaggle Engine v5.2.0
- `17969d6` feat(kaggle,apk,ubuntu): JARVIS v5.2.0 — Universal Kaggle T4x2 Engine (Standalone APK + Ubuntu Zero-CLI)
- `ea1f005` chore(memory): record verified v5.1.0-jarvis-mesh-4 signed APK release on main
- `7c3f65a` Merge pull request #12 from Talent620/feat/jarvis-apk-autonomy-5.1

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

## Dziennik agentów (92/92 poprawnych)
- 2026-12-07T21:10:11.881Z · antigravity · `jarvis-v5.2.0-universal-kaggle-engine` → Scalić PR do main, zbudować i zweryfikować podpisane wydanie APK v5.2.0-jarvis-mesh-4 w GitHub Relea
- 2026-12-07T20:12:04.867Z · antigravity · `jarvis-mesh-4-apk-autonomy-release` → Merge PR #11 into main, run android-v2.yml release v5.1.0-jarvis-mesh-4 and verify signed APK
- 2026-12-07T19:15:00.111Z · antigravity · `jarvis-intelligence-mesh-4` → Zmergować PR na main po przeglądzie właściciela, wykonać git pull na ASUS K53TK oraz zalogować CLI c
- 2026-12-07T17:16:56.872Z · antigravity · `jarvis-command-center-3` → Przetestowac synchronizacje colab usage na fizycznym desktopie Ubuntu z zalogowanym google-colab-cli
- 2026-12-07T00:14:59.546Z · antigravity · `colab-full-parity-and-unrestricted-tools` → Opcjonalny test głosowy z żywym tunelem Google Colab GPU i serwerem :3230
- **Następny krok (ostatnie zdarzenie):** Scalić PR do main, zbudować i zweryfikować podpisane wydanie APK v5.2.0-jarvis-mesh-4 w GitHub Releases

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed), ADR-0011-full-autonomy-direct-phone-actions (proposed), ADR-0012-staged-readiness-gate-and-zero-key-ai (proposed), ADR-0013-dual-cortex-ubuntu-android (proposed), ADR-0014-auto-updates-and-fault-immunity (proposed), ADR-0015-owner-unrestricted-autonomy (proposed), ADR-0016-voice-popup-auto-accept-and-live-priority (proposed), ADR-0017-colab-full-parity-and-unrestricted-tools (proposed), ADR-0018-jarvis-autonomy-and-command-center-3 (proposed), ADR-0019-jarvis-autonomous-intelligence-mesh-4 (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
