<!-- GENERATED: scripts/sync-project-state.mjs · sha256:58b9133fcd2d387de6e1f04f143e8b305af71a7e9a6c628433c7fc3dd42738af · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-04T12:26:08.205Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `e76b745` na `feat/jarvis-live-voice` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (24 modułów, 163 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | e76b745 | 0 | 2026-12-04T12:17:47.341Z | kod wyjścia 0 dla bieżącego stanu · Skan sekretów: czysto. |
| lint | **PASS** | e76b745 | 0 | 2026-12-04T12:18:15.869Z | kod wyjścia 0 dla bieżącego stanu · ✖ 1 problem (0 errors, 1 warning) |
| test | **PASS** | e76b745 | 0 | 2026-12-04T12:24:33.526Z | kod wyjścia 0 dla bieżącego stanu · Test Files  413 passed (413) · Tests  3530 passed (3530) |
| build | **PASS** | e76b745 | 0 | 2026-12-04T12:25:28.167Z | kod wyjścia 0 dla bieżącego stanu · built in 17.71s |
| apk | **STALE** | bad83f9 | — | 2026-12-04T09:39:35.563Z | APK zbudowany z bad83f9, nie z HEAD · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 418 · `src/lib` 349 · `project-memory` 96 · `src/components` 95 · `android` 65 · `docs` 47 · `electron` 27 · `(root)` 24 · `scripts` 23 · `ios` 15 · `forge` 13 · `proxy` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `e76b745` fix(voice): przywroc dzwiek TTS na Androidzie i skroc latencje Qwen3/Colab w trybie glosowym
- `4279d0c` feat(live-voice): sharpen character, 130 mental models, sub-second clause TTS, WS tool curation & 6 voice refl
- `da0285f` feat(jarvis): full Android control, fast Gemini 2.5 Live Voice, xAI Grok & Google Drive KB
- `c1d25ac` chore(memory): record verified APK release build for bad83f9
- `bad83f9` chore(memory): sync project state for Google login Modal/Gemini key sync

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

## Dziennik agentów (73/73 poprawnych)
- 2026-12-04T12:26:07.923Z · antigravity · `live-voice-gemini-native-primary` → Fizyczny test na Samsungu: TTFA Gemini Live, efekt audioStreamEnd, wznowienie przy zmianie Wi-Fi/LTE
- 2026-12-04T11:50:24.441Z · antigravity · `live-voice-tts-and-qwen3-latency-fix` → OPUS 5.5 Priorytet 1: spojny silnik rozmowy - pickInitialEngine wybiera loop gdy Colab/Modal aktywny
- 2026-12-04T10:56:30.838Z · antigravity · `live-voice-audit-character-autonomy` → Dispatch sequential android-v2.yml (full_control=true) for latest and v4-jarvis-apex-safe, verify re
- 2026-12-04T10:23:19.563Z · antigravity · `jarvis-android-voice-grok-drive` → Dispatch android-v2.yml (full_control=true) for latest & v4-jarvis-apex-safe, verify assets, user gr
- 2026-12-04T09:30:32.851Z · antigravity · `google-login-modal-keys-sync` → Dispatch android-v2.yml (latest + v4-jarvis-apex-safe) on feat/jarvis-live-voice so Android phone pu
- **Następny krok (ostatnie zdarzenie):** Fizyczny test na Samsungu: TTFA Gemini Live, efekt audioStreamEnd, wznowienie przy zmianie Wi-Fi/LTE.

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed), ADR-0011-full-autonomy-direct-phone-actions (proposed), ADR-0012-staged-readiness-gate-and-zero-key-ai (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
