<!-- GENERATED: scripts/sync-project-state.mjs · sha256:211a2926355a832e072c6fd62e467d74cfe3f71c0b2d930c6764832cbc7100e6 · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-01T15:19:45.852Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `90489b3` na `feat/jarvis-live-voice` · zmiany w drzewie (poza project-memory): nie
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (19 modułów, 150 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **STALE** | 719aacf | 0 | 2026-12-01T12:07:19.561Z | raport z commita 719aacf, HEAD to 90489b3 — kod się różni · Skan sekretów: czysto. |
| lint | **STALE** | 719aacf | 0 | 2026-12-01T12:07:43.451Z | raport z commita 719aacf, HEAD to 90489b3 — kod się różni |
| test | **STALE** | 719aacf | 0 | 2026-12-01T12:13:06.058Z | raport z commita 719aacf, HEAD to 90489b3 — kod się różni · Test Files  386 passed (386) · Tests  3278 passed (3278) |
| build | **STALE** | 719aacf | 0 | 2026-12-01T12:13:49.541Z | raport z commita 719aacf, HEAD to 90489b3 — kod się różni · built in 16.21s |
| apk | **STALE** | 2afee4f | — | 2026-11-24T16:46:50.811Z | APK zbudowany z 2afee4f, nie z HEAD · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 392 · `src/lib` 326 · `src/components` 85 · `android` 64 · `project-memory` 51 · `docs` 47 · `(root)` 22 · `scripts` 21 · `electron` 19 · `ios` 15 · `forge` 13 · `proxy` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `90489b3` fix(brain): real autonomous stall failover, Colab GPU fast compact mode & 45s watchdog, live selfHeal Colab pr
- `09c167b` docs(memory): record jarvis-colab-transformers-import-fix event
- `9a44482` fix(colab): avoid transformers sys.modules mismatch via importlib.util.find_spec, purge stale cache & add AUTO
- `1b69cd5` docs(memory): record jarvis-colab-mistral3-loader-fix event
- `e7ad164` fix(colab): support Mistral3Config/Qwen3.6/Gemma3 via AutoModelForImageTextToText universal loader & strict ro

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

## Dziennik agentów (31/31 poprawnych)
- 2026-12-01T15:19:45.563Z · antigravity · `jarvis-autonomous-failover-and-colab-speed` → Zbudować podpisany APK v7-jarvis-live z poprawkami autonomicznego failoveru i szybkości Colab GPU.
- 2026-12-01T14:37:39.095Z · antigravity · `jarvis-colab-transformers-import-fix` → Użytkownik otwiera odświeżony link JARVIS_COLAB_LIVE_PHONE.ipynb i klika ▶.
- 2026-12-01T14:32:35.859Z · antigravity · `jarvis-colab-mistral3-loader-fix` → Użytkownik ponownie otwiera link JARVIS_COLAB_LIVE_PHONE.ipynb (lub odświeża kartę z GitHub) i klika
- 2026-12-01T14:27:32.676Z · antigravity · `jarvis-colab-zero-edit-ready` → Użytkownik otwiera gotowy link Colab na telefonie, klika ▶ i kopiuje kod do JARVIS v2 APK.
- 2026-12-01T14:08:31.446Z · antigravity · `jarvis-colab-phone-1click` → Użytkownik otwiera JARVIS_COLAB_LIVE_PHONE.ipynb na telefonie, klika ▶ i wkleja kod do APK v7-jarvis
- **Następny krok (ostatnie zdarzenie):** Zbudować podpisany APK v7-jarvis-live z poprawkami autonomicznego failoveru i szybkości Colab GPU.

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
