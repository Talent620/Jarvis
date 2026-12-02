<!-- GENERATED: scripts/sync-project-state.mjs · sha256:4d305cb0ddd9a4e32d82f7aec4e2a8e3d65b23a1cf83eb7e870e1d1d082e3fc8 · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-02T04:30:35.128Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `b1a30ed` na `feat/jarvis-live-voice` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (19 modułów, 154 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | b1a30ed | 0 | 2026-12-02T04:23:10.251Z | kod wyjścia 0 dla bieżącego stanu · Skan sekretów: czysto. |
| lint | **PASS** | b1a30ed | 0 | 2026-12-02T04:23:36.803Z | kod wyjścia 0 dla bieżącego stanu |
| test | **PASS** | b1a30ed | 0 | 2026-12-02T04:29:35.715Z | kod wyjścia 0 dla bieżącego stanu · Test Files  403 passed (403) · Tests  3400 passed (3400) |
| build | **PASS** | b1a30ed | 0 | 2026-12-02T04:30:23.934Z | kod wyjścia 0 dla bieżącego stanu · built in 17.10s |
| apk | **STALE** | 2afee4f | — | 2026-11-24T16:46:50.811Z | sprawdzenie starsze niż 7 dni · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 409 · `src/lib` 338 · `src/components` 88 · `project-memory` 68 · `android` 64 · `docs` 47 · `(root)` 24 · `scripts` 23 · `electron` 19 · `ios` 15 · `forge` 13 · `proxy` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `b1a30ed` feat(modal,voice,colab): in-app Modal launcher & GPU pre-warm, emotional vibe mirroring, Polish turn completen
- `deddeca` chore(memory): record Hyper-Live 3.0 (Modal Serverless 2.0, Colab 1150 CU 70B/72B & emotional neural voice)
- `0a45e4c` feat(hyper-live,modal,colab): Hyper-Live 3.0 emotional prosody, faster TTFA, Modal Serverless 2.0 presets & vo
- `6f60e82` chore(memory): record reliability hardening (Gemini 400, empty failover, stream & TTS watchdogs)
- `4c73a15` fix(reliability): eliminate Gemini 400 search+tools collision, ellipsis empty-reply mask, mid-stream hangs & T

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

## Dziennik agentów (48/48 poprawnych)
- 2026-12-02T04:30:34.738Z · antigravity · `modal-in-app-launcher-wow-voice-and-v7-release` → Uruchomic workflowy android-v2.yml i ubuntu.yml dla v7-jarvis-live, zweryfikowac podpisany APK (apks
- 2026-12-02T03:47:55.136Z · antigravity · `hyper-live-3-modal-colab-1150cu` → Opcjonalnie przebudować Release v7-jarvis-live (Android APK + Ubuntu .deb/.AppImage) z commitu Hyper
- 2026-12-02T03:14:34.518Z · antigravity · `reliability-hardening-and-v7-release` → Opublikować świeże buildy Release v7-jarvis-live (Android APK + Ubuntu .deb/.AppImage) z gałęzi feat
- 2026-12-01T22:44:18.043Z · antigravity · `colab-stability-uncensored-readability` → Opcjonalnie zbudować świeży Release Android APK i Ubuntu .deb/.AppImage na feat/jarvis-live-voice or
- 2026-12-01T20:53:23.879Z · antigravity · `full-autonomy-always-responds` → Otwórz JARVIS, kliknij Ustaw wszystko automatycznie lub wklej dowolny klucz/link Colab w czacie albo
- **Następny krok (ostatnie zdarzenie):** Uruchomic workflowy android-v2.yml i ubuntu.yml dla v7-jarvis-live, zweryfikowac podpisany APK (apksigner + zipalign + SHA-256) oraz artefakty Ubuntu .deb/.AppI

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
