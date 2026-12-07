<!-- GENERATED: scripts/sync-project-state.mjs · sha256:3f9c1a70a783ddfd3cb74ab3875a3dcfa2e6f98341458790622a15331ebeb0bf · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-07T20:23:14.551Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `7c3f65a` na `main` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: origin/main
- Projekt: jarvis-ai-assistant@5.1.0 · manifest JARVIS 5.1.0 (28 modułów, 171 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | 20dd5b6 | 0 | 2026-12-07T20:02:47.299Z | kod wyjścia 0 — kod identyczny z commitem raportu 20dd5b6 (różnice tylko w project-memory/) · Skan sekretów: czysto. |
| lint | **PASS** | 20dd5b6 | 0 | 2026-12-07T20:03:31.869Z | kod wyjścia 0 — kod identyczny z commitem raportu 20dd5b6 (różnice tylko w project-memory/) |
| test | **PASS** | 20dd5b6 | 0 | 2026-12-07T20:10:51.499Z | kod wyjścia 0 — kod identyczny z commitem raportu 20dd5b6 (różnice tylko w project-memory/) · Test Files  431 passed (431) · Tests  3639 passed (3639) |
| build | **PASS** | 20dd5b6 | 0 | 2026-12-07T20:11:49.798Z | kod wyjścia 0 — kod identyczny z commitem raportu 20dd5b6 (różnice tylko w project-memory/) · built in 17.82s |
| apk | **PASS** | 7c3f65a | — | 2026-12-07T20:23:14.537Z | zielony build + asset .apk dla HEAD · v5.1.0-jarvis-mesh-4 · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 437 · `src/lib` 364 · `project-memory` 122 · `src/components` 99 · `android` 65 · `docs` 47 · `scripts` 35 · `electron` 29 · `(root)` 28 · `ios` 15 · `live-voice` 14 · `forge` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `7c3f65a` Merge pull request #12 from Talent620/feat/jarvis-apk-autonomy-5.1
- `6159d9f` chore(memory): record verified reports and event for APK autonomy parity v5.1.0
- `20dd5b6` fix(live-voice): remove duplicate session_resume case for clean lint
- `8661284` feat(apk): full mobile autonomy parity, LAN/Tailscale auto-pairing & v5.1.0 release setup
- `00fd26b` Merge pull request #11 from Talent620/feat/jarvis-intelligence-mesh-4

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

## Dziennik agentów (91/91 poprawnych)
- 2026-12-07T20:12:04.867Z · antigravity · `jarvis-mesh-4-apk-autonomy-release` → Merge PR #11 into main, run android-v2.yml release v5.1.0-jarvis-mesh-4 and verify signed APK
- 2026-12-07T19:15:00.111Z · antigravity · `jarvis-intelligence-mesh-4` → Zmergować PR na main po przeglądzie właściciela, wykonać git pull na ASUS K53TK oraz zalogować CLI c
- 2026-12-07T17:16:56.872Z · antigravity · `jarvis-command-center-3` → Przetestowac synchronizacje colab usage na fizycznym desktopie Ubuntu z zalogowanym google-colab-cli
- 2026-12-07T00:14:59.546Z · antigravity · `colab-full-parity-and-unrestricted-tools` → Opcjonalny test głosowy z żywym tunelem Google Colab GPU i serwerem :3230
- 2026-12-06T23:19:54.232Z · antigravity · `voice-popup-auto-accept-and-live-priority` → Opcjonalny test manualny na fizycznej maszynie Ubuntu i telefonie Android w sesji Live Voice
- **Następny krok (ostatnie zdarzenie):** Merge PR #11 into main, run android-v2.yml release v5.1.0-jarvis-mesh-4 and verify signed APK

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed), ADR-0011-full-autonomy-direct-phone-actions (proposed), ADR-0012-staged-readiness-gate-and-zero-key-ai (proposed), ADR-0013-dual-cortex-ubuntu-android (proposed), ADR-0014-auto-updates-and-fault-immunity (proposed), ADR-0015-owner-unrestricted-autonomy (proposed), ADR-0016-voice-popup-auto-accept-and-live-priority (proposed), ADR-0017-colab-full-parity-and-unrestricted-tools (proposed), ADR-0018-jarvis-autonomy-and-command-center-3 (proposed), ADR-0019-jarvis-autonomous-intelligence-mesh-4 (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
