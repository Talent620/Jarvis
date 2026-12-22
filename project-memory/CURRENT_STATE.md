<!-- GENERATED: scripts/sync-project-state.mjs · sha256:c76e51b77b1bc1d430644ef1b45cbfeec9419d1802966c955f64275321ec293e · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-22T14:27:09.113Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `a6fa226` na `feat/jarvis-sovereign-nexus-v5` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@6.3.3 · manifest JARVIS 6.3.3 (30 modułów, 267 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **STALE** | 0e99ab5 | 0 | 2026-12-22T14:03:46.966Z | raport z commita 0e99ab5, HEAD to a6fa226 — kod się różni · Skan sekretów: czysto. |
| lint | **STALE** | 0e99ab5 | 0 | 2026-12-22T14:04:49.043Z | raport z commita 0e99ab5, HEAD to a6fa226 — kod się różni |
| test | **STALE** | 0e99ab5 | 1 | 2026-12-22T14:13:21.860Z | raport z commita 0e99ab5, HEAD to a6fa226 — kod się różni · Test Files  28 failed \| 503 passed (531) · Tests  38 failed \| 4812 passed (4850) |
| build | **STALE** | 0e99ab5 | 0 | 2026-12-22T14:15:26.179Z | raport z commita 0e99ab5, HEAD to a6fa226 — kod się różni · built in 47.74s |
| apk | **STALE** | eddd44b | — | 2026-12-11T01:15:59.721Z | sprawdzenie starsze niż 7 dni · v6.3.3-deb-startup-fix · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 537 · `src/lib` 463 · `docs` 271 · `project-memory` 175 · `src/components` 147 · `skills` 104 · `QA` 73 · `android` 65 · `electron` 56 · `scripts` 52 · `(root)` 36 · `portable` 30

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `a6fa226` feat(forge): add sovereign mission control and secure phone tunnel
- `080ec99` chore(forge-24x7): Styl partnerski w nocnej burzy mózgów [live_dialogue_cinema_duplex_05_e1]
- `fe27d22` chore(forge-24x7): Blokada Anthropic, Modal i Colab w zero_cost [provider_router_resilience_03_e1]
- `6b6cc2c` chore(forge-24x7): Walidacja argumentów bez wstrzykiwania powłoki [desktop_ubuntu_reflexes_03_e1]
- `04c8fb9` chore(forge-24x7): Test znaków specjalnych w zapytaniach FTS5 [memory_and_search_03_e1]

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

## Dziennik agentów (143/143 poprawnych)
- 2026-12-22T14:03:10.613Z · codex · `blue-sovereign-forge-control` → Kontynuować run forge-20261222T114955Z-967b14 w local_only; sprawdzić wynik lokalnego qwen2.5-coder:
- 2026-12-22T13:30:02.567Z · codex · `blue-sovereign-forge-control` → Wdrożyć commit do Jarvis-latest i wznowić misję w worktree.
- 2026-12-21T13:12:19.914Z · antigravity · `jarvis-forge-10` → Opcjonalnie uruchomić testy głosowe mikrofonu Jabra na żywo i ocenić użyteczność Auto-Routera na pra
- 2026-12-21T12:43:21.126Z · antigravity · `jarvis-forge-9-standalone-ide-daemon-guardrails-stream-json` → Użytkownik może 1 klikiem otworzyć osobne okno Forge IDE oraz zalogować opcjonalnie claude_code/gh/A
- 2026-12-21T11:41:09.856Z · antigravity · `jarvis-forge-8-matrix-foundry-harnesses-and-accounts` → Po kliknięciu Zaloguj OAuth na karcie Claude Code użytkownik dokończy sesję Anthropic w Chrome (4/5 
- **Następny krok (ostatnie zdarzenie):** Kontynuować run forge-20261222T114955Z-967b14 w local_only; sprawdzić wynik lokalnego qwen2.5-coder:3b i zreviewować diff w worktree.

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed), ADR-0011-full-autonomy-direct-phone-actions (proposed), ADR-0012-staged-readiness-gate-and-zero-key-ai (proposed), ADR-0013-dual-cortex-ubuntu-android (proposed), ADR-0014-auto-updates-and-fault-immunity (proposed), ADR-0015-owner-unrestricted-autonomy (proposed), ADR-0016-voice-popup-auto-accept-and-live-priority (proposed), ADR-0017-colab-full-parity-and-unrestricted-tools (proposed), ADR-0018-jarvis-autonomy-and-command-center-3 (proposed), ADR-0019-jarvis-autonomous-intelligence-mesh-4 (proposed), ADR-0020-zero-touch-autonomous-ai-gateway (Accepted), ADR-0021-gemini-live-qwen38-dual-cortex (Accepted) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
