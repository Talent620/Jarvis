<!-- GENERATED: scripts/sync-project-state.mjs · sha256:ac924e14913e8aaf9d97a63b0fd7509ed1c23ec0958edb8f6aedbf9958d0812e · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-20T23:47:55.112Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `5aa7b75` na `feat/jarvis-sovereign-nexus-v5` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@6.3.3 · manifest JARVIS 6.3.3 (30 modułów, 265 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **STALE** | 4c0d75e | 0 | 2026-12-20T10:06:43.406Z | raport z commita 4c0d75e, HEAD to 5aa7b75 — kod się różni · Skan sekretów: czysto. |
| lint | **STALE** | d9ef13c | 1 | 2026-12-20T10:55:10.837Z | raport z commita d9ef13c, HEAD to 5aa7b75 — kod się różni · ✖ 4 problems (1 error, 3 warnings) |
| test | **STALE** | d9ef13c | 1 | 2026-12-20T11:00:37.456Z | raport z commita d9ef13c, HEAD to 5aa7b75 — kod się różni · Test Files  1 failed \| 498 passed (499) · Tests  1 failed \| 4594 passed (4595) |
| build | **STALE** | d9ef13c | 1 | 2026-12-20T11:01:43.193Z | raport z commita d9ef13c, HEAD to 5aa7b75 — kod się różni |
| apk | **STALE** | eddd44b | — | 2026-12-11T01:15:59.721Z | sprawdzenie starsze niż 7 dni · v6.3.3-deb-startup-fix · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 508 · `src/lib` 453 · `docs` 259 · `project-memory` 165 · `src/components` 129 · `skills` 104 · `QA` 73 · `android` 65 · `electron` 55 · `scripts` 52 · `(root)` 31 · `portable` 30

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `5aa7b75` perf(bundle): lazy ErrorRemedyCard & async task recovery (index-*.js 200.66 kB, -90.8%)
- `6839f13` feat(sovereign-core): implement JARVIS 7.0 Sovereign Pioneer Upgrade (5 pillars)
- `8890dcf` refactor(audit): buildSanitizedChildEnv, sanitizeFts5Query, async pair BrowserBridge, Pre-Roll 560ms Jabra i l
- `961a8fa` chore(export): zawężenie skanu dokładnych wartości .env do zmiennych sekretnych
- `7995532` docs(ai-studio): przewodnik architektoniczny PL i pełny eksporter anty-wyciekowy dla Google AI Studio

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

## Dziennik agentów (133/133 poprawnych)
- 2026-12-20T23:47:54.856Z · antigravity · `install-latest-defaults-consents-integrations` → Opcjonalnie uruchomić sudo dpkg -i release-desktop/JARVIS.deb oraz sudo apt install brakujących narz
- 2026-12-20T16:48:19.603Z · antigravity · `bundle-split-under-201kb` → Restart DISPLAY=:0 i finalna aktualizacja 8 plików Google Drive AI Studio
- 2026-12-20T16:37:03.649Z · antigravity · `jarvis7-sovereign-pioneer-upgrade` → Restart DISPLAY=:0 i aktualizacja 8 plików Google Drive AI Studio
- 2026-12-20T15:23:58.532Z · antigravity · `post-audit-hardening-and-decomp` → Fizyczna weryfikacja barge-in z pre-roll 560 ms na Jabra Link 370 oraz ewentualna dalsza dekompozycj
- 2026-12-20T13:26:12.872Z · antigravity · `ubuntu-sovereign-os-upgrade` → Opcjonalnie: systemctl --user enable --now jarvis.service, załadowanie XPI w Firefox i instalacja Ta
- **Następny krok (ostatnie zdarzenie):** Opcjonalnie uruchomić sudo dpkg -i release-desktop/JARVIS.deb oraz sudo apt install brakujących narzędzi systemowych

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed), ADR-0011-full-autonomy-direct-phone-actions (proposed), ADR-0012-staged-readiness-gate-and-zero-key-ai (proposed), ADR-0013-dual-cortex-ubuntu-android (proposed), ADR-0014-auto-updates-and-fault-immunity (proposed), ADR-0015-owner-unrestricted-autonomy (proposed), ADR-0016-voice-popup-auto-accept-and-live-priority (proposed), ADR-0017-colab-full-parity-and-unrestricted-tools (proposed), ADR-0018-jarvis-autonomy-and-command-center-3 (proposed), ADR-0019-jarvis-autonomous-intelligence-mesh-4 (proposed), ADR-0020-zero-touch-autonomous-ai-gateway (Accepted), ADR-0021-gemini-live-qwen38-dual-cortex (Accepted) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
