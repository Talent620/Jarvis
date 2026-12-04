<!-- GENERATED: scripts/sync-project-state.mjs · sha256:0bcc2ec42f874a2078a8d34edf9495d605be678496d4e2649a31b7992cb96b39 · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-04T07:47:48.696Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `71ee9c1` na `feat/jarvis-live-voice` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (21 modułów, 155 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | 71ee9c1 | 0 | 2026-12-04T07:40:18.023Z | kod wyjścia 0 dla bieżącego stanu · Skan sekretów: czysto. |
| lint | **PASS** | 71ee9c1 | 0 | 2026-12-04T07:40:44.121Z | kod wyjścia 0 dla bieżącego stanu · ✖ 1 problem (0 errors, 1 warning) |
| test | **PASS** | 71ee9c1 | 0 | 2026-12-04T07:46:44.943Z | kod wyjścia 0 dla bieżącego stanu · Test Files  410 passed (410) · Tests  3478 passed (3478) |
| build | **PASS** | 71ee9c1 | 0 | 2026-12-04T07:47:34.255Z | kod wyjścia 0 dla bieżącego stanu · built in 16.57s |
| apk | **STALE** | f08d1f2 | — | 2026-12-03T01:20:34.092Z | APK zbudowany z f08d1f2, nie z HEAD · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 416 · `src/lib` 348 · `src/components` 95 · `project-memory` 91 · `android` 65 · `docs` 47 · `electron` 27 · `(root)` 24 · `scripts` 23 · `ios` 15 · `forge` 13 · `proxy` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `71ee9c1` fix(colab): remove SystemExit in bootstrap & parse Colab MCP executionError name/value
- `b1e6a47` chore(memory): sync project state and record evolution-2.1 event
- `8021db2` test(vault): cover liveVoiceToken as 19th SENSITIVE_STRING_KEYS field
- `cd042e9` feat(evolution-2.1): harden multi-agent DAG, Live Voice streaming, memory & security
- `c9aa759` chore(memory): record NativeSTT, zero-key search/studio & freeMode fixes f08d1f2 (all 5 checks PASS)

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

## Dziennik agentów (68/68 poprawnych)
- 2026-12-04T07:47:48.450Z · antigravity · `fix-colab-boot-empty-error` → Dispatch android-v2.yml (release_tag=latest) on feat/jarvis-live-voice after owner confirmation to d
- 2026-12-04T06:06:39.655Z · antigravity · `evolution-2.1` → Run real hardware mic + live Ollama/Modal GPU voice E2E verification and review PR feat/jarvis-live-
- 2026-12-03T01:20:35.100Z · antigravity · `fix-broken-zero-key-voice-search-studio-paths` → Zainstalować nowe podpisane APK (dla natywnego NativeSTT) i przetestować mikrofon, rozmowę Live, wys
- 2026-12-03T00:38:15.602Z · antigravity · `jarvis-whole-system-polish-and-capability-audit` → Oczekiwanie na testy wlasciciela na telefonie i ewentualna zgode na merge feat/jarvis-live-voice do 
- 2026-12-03T00:01:09.884Z · antigravity · `staged-readiness-gate-zero-key-ai` → Przetestować na telefonie 1-klik Wbudowane AI oraz odblokowanie 4 etapów po aktualizacji OTA lub ins
- **Następny krok (ostatnie zdarzenie):** Dispatch android-v2.yml (release_tag=latest) on feat/jarvis-live-voice after owner confirmation to deliver OTA web-bundle/APK to Android.

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed), ADR-0011-full-autonomy-direct-phone-actions (proposed), ADR-0012-staged-readiness-gate-and-zero-key-ai (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
