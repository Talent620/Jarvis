<!-- GENERATED: scripts/sync-project-state.mjs · sha256:f8224de992babb755511c424942219aa27df31ffc7b9ca5558eef5cf1a378085 · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-03T01:20:35.444Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `f08d1f2` na `feat/jarvis-live-voice` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (21 modułów, 155 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | f08d1f2 | 0 | 2026-12-03T01:11:22.731Z | kod wyjścia 0 dla bieżącego stanu · Skan sekretów: czysto. |
| lint | **PASS** | f08d1f2 | 0 | 2026-12-03T01:11:53.409Z | kod wyjścia 0 dla bieżącego stanu · ✖ 1 problem (0 errors, 1 warning) |
| test | **PASS** | f08d1f2 | 0 | 2026-12-03T01:18:33.059Z | kod wyjścia 0 dla bieżącego stanu · Test Files  409 passed (409) · Tests  3465 passed (3465) |
| build | **PASS** | f08d1f2 | 0 | 2026-12-03T01:19:30.597Z | kod wyjścia 0 dla bieżącego stanu · built in 18.10s |
| apk | **PASS** | f08d1f2 | — | 2026-12-03T01:20:34.092Z | zielony build + asset .apk dla HEAD · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 415 · `src/lib` 348 · `src/components` 95 · `project-memory` 89 · `android` 65 · `docs` 47 · `electron` 27 · `(root)` 24 · `scripts` 23 · `ios` 15 · `forge` 13 · `proxy` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `f08d1f2` fix(android,voice,search,studio): add NativeSTT SpeechRecognizer, zero-key web/news/OSM search, local photo ed
- `261d2ee` chore(memory): record whole-system Built-in AI polish & APK/OTA 3c6269b (all 5 checks PASS)
- `3c6269b` fix(ux,diagnostics): unify Built-in Zero-Key AI across Guardian, SystemStatus, SelfHeal, AutoSetup, BossMode &
- `32ed290` chore(memory): record 4-stage ReadinessGate, 1-click zero-key AI & APK/OTA eff7223 (all checks PASS)
- `eff7223` feat(readiness,ux): add 4-stage ReadinessGate, 1-click zero-key built-in AI, module feature locks & plain Poli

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

## Dziennik agentów (66/66 poprawnych)
- 2026-12-03T01:20:35.100Z · antigravity · `fix-broken-zero-key-voice-search-studio-paths` → Zainstalować nowe podpisane APK (dla natywnego NativeSTT) i przetestować mikrofon, rozmowę Live, wys
- 2026-12-03T00:38:15.602Z · antigravity · `jarvis-whole-system-polish-and-capability-audit` → Oczekiwanie na testy wlasciciela na telefonie i ewentualna zgode na merge feat/jarvis-live-voice do 
- 2026-12-03T00:01:09.884Z · antigravity · `staged-readiness-gate-zero-key-ai` → Przetestować na telefonie 1-klik Wbudowane AI oraz odblokowanie 4 etapów po aktualizacji OTA lub ins
- 2026-12-02T18:46:25.090Z · antigravity · `full-autonomy-a-to-z-direct-sms-call` → User installs updated jarvis-apex-v4.apk (2026-12-02 18:39 / b2229b8) in place over JARVIS Apex, ena
- 2026-12-02T18:20:34.294Z · antigravity · `modal-colab-resilience-and-beginner-phone-ux` → User installs OTA 2026-12-02 18:13 (898298b) on phone, taps 1-click Modal 72B or 0 zl offline mode, 
- **Następny krok (ostatnie zdarzenie):** Zainstalować nowe podpisane APK (dla natywnego NativeSTT) i przetestować mikrofon, rozmowę Live, wyszukiwanie oraz Studio na telefonie.

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed), ADR-0011-full-autonomy-direct-phone-actions (proposed), ADR-0012-staged-readiness-gate-and-zero-key-ai (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
