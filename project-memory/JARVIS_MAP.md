# JARVIS_MAP — Kompaktowa mapa aktualnego Jarvisa (oszczędność limitów)

> **JEDYNE AKTUALNE REPO:** `/home/qw/Jarvis-latest` (gałąź `main`, wskaźnik: `~/.config/jarvis/CURRENT_REPO.json`).
> **IGNORUJ** stare kopie w `~/JARVIS*`, `/mnt/ai_space/JARVIS*`, `~/Desktop/*` — nie są aktywne.
> **Przeznaczenie tego pliku:** szybko wskazać agentom (Antigravity, Claude Code, Codex, Forge) gdzie co jest i co jest **już gotowe**, bez skanowania całego repozytorium.

## 1. Jak działa kolejka zadań (3 poziomy wykonawców)
| Poziom (`tier`) | Kto wykonuje | Jakie zadania | Koszt |
|---|---|---|---|
| `free_auto` | **Forge 24/7 (`:3220`)** | Proste i bezpieczne: 1–2 niechronione pliki + istniejący plik testu. Praca w izolowanym Git Worktree + Poczekalnia (`Przed → Po`). | **0,00 zł** (`FREE_LOCK`) |
| `cli_agent` | **Claude Code / Codex / Gemini CLI** | Średnie (2–5 plików lub czułe moduły). 1-klik z zakładki **Lista zadań** w Forge (`POST /api/backlog/task/action` → `dispatch_cli`) lub przez CLI `scripts/jarvis-queue.mjs`. | Pakiet / CLI |
| `antigravity` | **Antigravity** | Złożone / architektoniczne / UI / bezpieczeństwo / `App.tsx` / `main.cjs`. | Plan Antigravity |

**Szybkie komendy CLI (`cd /home/qw/Jarvis-latest`):**
- `node scripts/jarvis-queue.mjs status` — stan kolejki, liczniki wg kategorii i wykonawców.
- `node scripts/jarvis-queue.mjs list --tier antigravity --status PENDING` — zadania do wzięcia.
- `node scripts/jarvis-queue.mjs next --agent antigravity --claim --format brief` — pobierz i zablokuj 1 zadanie jako krótki brief (~500 tokenów).
- `node scripts/jarvis-queue.mjs done <ID> --agent <agent> --commit <sha> --summary "..."` — zamknij zadanie i zaktualizuj migawkę `project-memory/FORGE_QUEUE.json`.
- `node scripts/jarvis-queue.mjs add --title "..." --prompt "..." --category ui --tier free_auto --files src/x.ts --test tests/x.test.ts --top` — dodaj nowe zadanie.

## 2. Gdzie co jest (mapa kluczowych plików)
### Frontend (`src/` — obowiązkowo **ES2019 / Chrome 79** i **Zero-Blur CSS**)
- `src/App.tsx` — główny kokpit Jarvisa (75/75 ekranów przez `lazyWithRetry`, Tryb Prosty ukrywa `18+/NSFW`).
- `src/lib/adaptiveLayout.ts` — presety układu (`standard`, `focus`, `developer` bez duplikatu `Logi & Routing`).
- `src/lib/brain.ts` — router modeli czatu i failover (`hasRealNextFailover`, `zeroKeyCloudEnabled`).
- `src/lib/kingContextBudget.ts` — budżet kontekstu 4096 z ochroną par `tool_call`/`tool`.
- `src/lib/kingToolRegistry.ts` — ujednolicony rejestr narzędzi + uczenie reguł z odrzuceń CRM.
- `src/lib/errorDoctor.ts` — diagnoza błędów po polsku (m.in. `LOCALITY_BLOCKED`).
- `src/lib/permissions.ts` — profile autonomii właściciela (`UNRESTRICTED`) i klasy ryzyka.
- `src/lib/liveVoice.ts` + `src/lib/geminiCapabilities.ts` + `src/components/LiveOverlay.tsx` — rozmowa na żywo (Zero-Leak WS, failover `gemini → jarvis-live :3230 → loop`, `✕ Zamknij`, `Brak danych`).
- `src/lib/selfCapabilityBuilder.ts` — samorozszerzalne narzędzia (`formula`, `template`, `workflow`, `http_json` SSRF-safe).
- `src/lib/screenBootGuard.ts` — ochrona ładowania ekranów po aktualizacji.
- `src/components/ForgeWorkspace.tsx` + `src/components/forge/*`:
  - `ForgeTaskBoardView.tsx` — zakładka **Lista zadań** (kategorie, filtry wykonawców, 1-klik 0 zł / Claude Code / Codex / Brief).
  - `ForgeSimpleCockpit.tsx` — prosty kokpit 5 zakładek (`Autonomia na żywo`, `Lista zadań`, `Zleć własne zadanie`, `Ile limitu mi zostało`, `Pamięć i ustawienia`).
  - `ForgeNavSidebar.tsx`, `ForgeContextualInspector.tsx`, `ForgeLiveCommandDeck.tsx`, `ForgeOverviewClassicPanels.tsx`.
- `src/lib/forgeMissionDisplay.ts` — czyste polskie tytuły misji (chowa surowe prompty w `<details>`).
- `src/lib/forgeClient.ts` — klient HTTP API Forge (`:3220`).

### Backendy lokalne (`electron/`, `live-voice/`, `forge/`)
- `electron/main.cjs` — proces główny Electrona (auto-start `:3230` i `:3220`, wstrzykiwanie `x-goog-api-key` dla Gemini Live WS, flagi `--voice`/`--forge`).
- `electron/main-env-vault.cjs` — sejf `.env` w RAM (`~/.config/jarvis/.env` + fallback `~/.gemini/.env`, Zero-Renderer-Leak).
- `electron/king-memory-vault.cjs` — jedna Pamięć Króla (SQLite WAL + FTS5, `0o600`, kopiująca migracja).
- `electron/local-forge.cjs` + `electron/local-live.cjs` — zarządzanie daemonami `:3220` i `:3230` (wzbogacony `PATH`).
- `live-voice/server.mjs` (`:3230`) — WebSocket `/ws/live`, przekaźnik Zero-Leak `/ws/gemini-live`, `/api/gemini-live/models`, `/api/custom-tools*`.
- `live-voice/llm.mjs` — natywny Gemini SSE (`x-goog-api-key`), NVIDIA NIM, Ollama (zimny start 5s/35s/45s), `$0` `gemini` CLI fallback, odcinanie `<think>`, strażnik pustej odpowiedzi.
- `live-voice/tools.mjs` + `live-voice/custom-tools-store.mjs` — narzędzia głosowe i trwały magazyn `custom-tools.json` (zero `eval`, blokada SSRF).
- `forge/server.mjs` (`:3220`) — API Beacon (`/api/status/now`), Backlog (`/api/backlog*`), kolejka (`/api/nonstop-queue/*`), projekty (`/api/projects`), CLI harnesses (`/api/harnesses/*`).
- `forge/task-board.mjs` — wspólna klasyfikacja tierów, kategorii PL, ochrona plików krytycznych i generator kompaktowych briefów.
- `forge/nonstop-autonomous-queue.mjs` — kolejka 24/7 (`AbortController`, zachowanie worktree przy 429, bezpiecznik `STOPPED_SAFE` odporny na przerwanie użytkownika, Poczekalnia `Przed → Po`).
- `forge/missions-20-future-pack.json` + `scripts/seed-forge-20-tasks.mjs` — 20 atomowych zadań przyszłości (`0,00 zł`).

## 3. Co jest JUŻ ZROBIONE (nie dubluj!)
- `3081c78` / `c0de4c4`: Forge Beacon (`/api/status/now` + SSE), SQLite WAL Quota Engine, 3-warstwowy Strażnik, hooki `.agents/hooks.json`, GhostOverlay Beacon, DST `Europe/Warsaw`.
- `4c2ec65`: `lazyWithRetry` ×75 w `App.tsx`, `king-memory-vault.cjs` (SQLite FTS5), `kingContextBudget.ts`, `LOCALITY_BLOCKED` w `errorDoctor.ts`, `kingToolRegistry.ts`.
- `7274163`: Zjednoczenie launchera (`~/.local/bin/jarvis`, OpenJarvis → `~/.local/bin/openjarvis`), ikona `icon-512.png` na pasku GNOME, sync darmowych kluczy (`~/.config/jarvis/.env` `0o600`), Zero-Leak Gemini Live WS relay (`setupComplete=true`), zero-silence failover (NVIDIA 509 ms, Gemini SSE 854 ms, `gemini` CLI `$0`), `custom-tools-store.mjs`.
- `d7da2cc`: Czyste polskie tytuły misji (`forgeMissionDisplay.ts`), bezpiecznik odporny na zatrzymanie użytkownika, `6/7` gotowych CLI w Forge, brak duplikatu `Logi & Routing`, Tryb Prosty bez `18+/NSFW`, `✕ Zamknij` i `Brak danych` w Live Voice, `ResizeObserver` wyciszony, Pakiet 20 zadań przyszłości wgrany do Forge.

## 4. Jak testować i budować (host 3,86 GiB RAM!)
- Zawsze używaj `NODE_OPTIONS="--max-old-space-size=1536"` i `--maxWorkers=2` dla Vitest.
- Build lokalny na Ubuntu (bez bramki licencyjnej): `JARVIS_LICENSE_REQUIRED=false NODE_OPTIONS="--max-old-space-size=1536" npm run build`.
- Skan sekretów przed commitem i push: `npm run scan:secrets`.
- Pamięć projektu: `node scripts/agent-event.mjs record ...` + `node scripts/sync-project-state.mjs` + `npm run memory:verify`.
- Synchronizacja darmowych kluczy: `node scripts/sync-local-free-keys.mjs` (nigdy nie wypisuje wartości).
