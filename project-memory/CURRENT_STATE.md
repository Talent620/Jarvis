<!-- GENERATED: scripts/sync-project-state.mjs · sha256:255ab74927cb5155ad0b3546a7712ecd34a4704f2fb31fa1b603c9f388c99230 · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-01T12:25:40.542Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `08cd40d` na `feat/jarvis-live-voice` · zmiany w drzewie (poza project-memory): nie
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (19 modułów, 150 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **STALE** | 719aacf | 0 | 2026-12-01T12:07:19.561Z | raport z commita 719aacf, HEAD to 08cd40d — kod się różni · Skan sekretów: czysto. |
| lint | **STALE** | 719aacf | 0 | 2026-12-01T12:07:43.451Z | raport z commita 719aacf, HEAD to 08cd40d — kod się różni |
| test | **STALE** | 719aacf | 0 | 2026-12-01T12:13:06.058Z | raport z commita 719aacf, HEAD to 08cd40d — kod się różni · Test Files  386 passed (386) · Tests  3278 passed (3278) |
| build | **STALE** | 719aacf | 0 | 2026-12-01T12:13:49.541Z | raport z commita 719aacf, HEAD to 08cd40d — kod się różni · built in 16.21s |
| apk | **STALE** | 2afee4f | — | 2026-11-24T16:46:50.811Z | APK zbudowany z 2afee4f, nie z HEAD · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 392 · `src/lib` 326 · `src/components` 85 · `android` 64 · `docs` 47 · `project-memory` 44 · `(root)` 21 · `scripts` 20 · `electron` 19 · `ios` 15 · `forge` 13 · `proxy` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `08cd40d` feat(live-voice,apk): add natural zero-preach voice personas, secure LAN/Tailscale APK pairing & 1-command Ubu
- `fca61ee` docs(memory): record jarvis-live-voice-intelligence event & verified state (386/386, 3278/3278, 20/20 PL E2E)
- `8b0ddca` test(live-voice,docs): Phase 6 unit/integration suites, 20/20 PL live-Ollama E2E, KV-cache/tools fixes, ADR-00
- `719aacf` feat(live-voice): Phase 3-5 real-time WebSocket engine, SQLite/ChromaDB memory, security gate, systemd service
- `b9d1f00` feat(live-voice): Phase 1-2 audit, dynamic voice_profiles.json, Colab Pro+ notebook (120 CU guard) & benchmark

## Otwarte sprawy z istniejącej dokumentacji (25)
- K4. Dodać bootstrap Ubuntu — `docs/JARVIS_REPAIR_PLAN.md:43`
- K5. Zbudować i sprawdzić paczki Linux — `docs/JARVIS_REPAIR_PLAN.md:56`
- W2. Intuicyjny kreator integracji — `docs/JARVIS_REPAIR_PLAN.md:79`
- W4. MCP stdio na Ubuntu — fundament wykonany — `docs/JARVIS_REPAIR_PLAN.md:93`
- O1. Podział testów — `docs/JARVIS_REPAIR_PLAN.md:115`
- O3. Lekki profil lokalny — `docs/JARVIS_REPAIR_PLAN.md:131`
- R1. Trwały agent wykonawczy — `docs/JARVIS_REPAIR_PLAN.md:149`
- R2. Bezpieczne narzędzia generowane — `docs/JARVIS_REPAIR_PLAN.md:164`
- R3. Pamięć decyzji — `docs/JARVIS_REPAIR_PLAN.md:176`
- R4. Centrum autonomii — `docs/JARVIS_REPAIR_PLAN.md:185`
- R1: Zgłoszony przez użytkownika błąd 500 (Google/Gemini + druga funkcja równolegle) — `docs/horizon-memory.md:175`
- R2: Cel S9/Chrome 79 (es2019, bez `\p{L}`, bez lookbehind) i pułapka cudzysłowów — `docs/horizon-memory.md:177`
- R3: Brak fizycznego urządzenia elektroniki w sesji — protokół urządzeń wymaga — `docs/horizon-memory.md:179`
- BFF fail-closed `APP_TOKEN` na trasach relay — może zerwać wdrożenie bez `APP_TOKEN`. — `docs/DEVLOG.md:15`
- … +11 w CURRENT_STATE.json

## Dziennik agentów (24/24 poprawnych)
- 2026-12-01T12:25:40.267Z · antigravity · `jarvis-live-apk-and-1click-start` → Uruchom na Ubuntu npm run jarvis:start:apk (albo utwórz ikonę npm run jarvis:shortcut), wklej kod pa
- 2026-12-01T12:15:18.492Z · antigravity · `jarvis-live-voice-intelligence` → Na fizycznym Ubuntu uruchom ./scripts/install-live-service.sh, opcjonalnie zainstaluj faster-whisper
- 2026-11-29T19:30:45.692Z · antigravity · `jarvis-independent-deep-audit` → Wykonać odbiór na fizycznym Ubuntu według docs/JARVIS_PHYSICAL_HANDOFF_GUIDE.md (natywny Electron, I
- 2026-11-29T01:14:18.485Z · antigravity · `jarvis-hyper-wisdom-error-doctor` → Odbiór fizycznego Ubuntu wg JARVIS_PHYSICAL_HANDOFF_GUIDE.md lub zlecenie lokalnego scalenia do main
- 2026-11-28T05:03:05.381Z · antigravity · `universal-master-engineer-audit` → Wykonać odbiór fizyczny na docelowym Ubuntu wg docs/JARVIS_PHYSICAL_HANDOFF_GUIDE.md (natywny Electr
- **Następny krok (ostatnie zdarzenie):** Uruchom na Ubuntu npm run jarvis:start:apk (albo utwórz ikonę npm run jarvis:shortcut), wklej kod parowania w APK → Ustawienia → Głos, a opcjonalnie uruchom JAR

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
