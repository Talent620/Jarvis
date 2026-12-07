<!-- GENERATED: scripts/sync-project-state.mjs · sha256:dc334edb29489c3f503f572c7aaf399cde2f8722e68829a767c928322547a57f · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-07T00:14:59.807Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `4044078` na `feat/dual-cortex-voice-os` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (26 modułów, 171 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | 4044078 | 0 | 2026-12-07T00:06:43.148Z | kod wyjścia 0 dla bieżącego stanu · Skan sekretów: czysto. |
| lint | **PASS** | 4044078 | 0 | 2026-12-07T00:07:16.345Z | kod wyjścia 0 dla bieżącego stanu |
| test | **PASS** | 4044078 | 0 | 2026-12-07T00:13:53.079Z | kod wyjścia 0 dla bieżącego stanu · Test Files  422 passed (422) · Tests  3609 passed (3609) |
| build | **PASS** | 4044078 | 0 | 2026-12-07T00:14:51.649Z | kod wyjścia 0 dla bieżącego stanu · built in 19.03s |
| apk | **STALE** | bad83f9 | — | 2026-12-04T09:39:35.563Z | APK zbudowany z bad83f9, nie z HEAD · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 427 · `src/lib` 356 · `project-memory` 115 · `src/components` 98 · `android` 65 · `docs` 47 · `scripts` 34 · `(root)` 28 · `electron` 28 · `ios` 15 · `live-voice` 14 · `forge` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `4044078` feat(voice): voice popup auto-accept clicker and expanded Live autonomy (ADR-0016)
- `5bd9b93` feat(permissions): owner UNRESTRICTED zero-click autonomy across UI, desktop, Android & Live Voice (ADR-0015)
- `b5ff10a` feat(resilience,updater): automatic background updates and multi-layer fault immunity (ADR-0014)
- `dbe7d45` feat(dual-cortex): autonomous Ubuntu 24.04 + Android voice OS control system (ADR-0013)
- `4efd972` feat(desktop): run Antigravity inside JARVIS with ASUS K53TK QEMU compat + laptop MCP control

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

## Dziennik agentów (88/88 poprawnych)
- 2026-12-07T00:14:59.546Z · antigravity · `colab-full-parity-and-unrestricted-tools` → Opcjonalny test głosowy z żywym tunelem Google Colab GPU i serwerem :3230
- 2026-12-06T23:19:54.232Z · antigravity · `voice-popup-auto-accept-and-live-priority` → Opcjonalny test manualny na fizycznej maszynie Ubuntu i telefonie Android w sesji Live Voice
- 2026-12-06T22:45:02.385Z · antigravity · `owner-unrestricted-autonomy-and-gdrive-backup` → Przetestować fizyczne działanie trybu UNRESTRICTED na Ubuntu + Android po połączeniu w sieci LAN/Tai
- 2026-12-06T22:14:23.788Z · antigravity · `auto-updates-and-fault-immunity` → Przetestować cykl auto-aktualizacji na docelowym pakiecie AppImage / APK po kolejnym wydaniu GitHub 
- 2026-12-06T21:41:20.239Z · antigravity · `dual-cortex-ubuntu-android` → Przetestować fizyczne parowanie telefonu po LAN/Tailscale i opcjonalnie skonfigurować uinput (--setu
- **Następny krok (ostatnie zdarzenie):** Opcjonalny test głosowy z żywym tunelem Google Colab GPU i serwerem :3230

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed), ADR-0011-full-autonomy-direct-phone-actions (proposed), ADR-0012-staged-readiness-gate-and-zero-key-ai (proposed), ADR-0013-dual-cortex-ubuntu-android (proposed), ADR-0014-auto-updates-and-fault-immunity (proposed), ADR-0015-owner-unrestricted-autonomy (proposed), ADR-0016-voice-popup-auto-accept-and-live-priority (proposed), ADR-0017-colab-full-parity-and-unrestricted-tools (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
