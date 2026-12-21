# 08 — Samorozwój, Skille, MCP i tworzenie nowych funkcji

JARVIS 7.0 został zaprojektowany jako rozszerzalny system operacyjny AI: możesz dodawać do niego nową wiedzę, umiejętności (skills), serwery MCP oraz bezpieczne automatyzacje bez przebudowywania rdzenia aplikacji.

## Baza wiedzy na Dysku Google (`JARVIS_Wiedza`)
- Ten folder (`JARVIS_Wiedza`) jest głównym źródłem stałej wiedzy użytkownika synchronizowanym przez `src/lib/googleDriveKnowledge.ts`.
- Podczas startu (`autoBootConnect.ts`) JARVIS odświeża lokalny cache RAG (`jarvis.drive.knowledge.v1`), jeśli cache jest pusty lub starszy niż 30 minut.
- Aby nauczyć JARVIS-a czegoś nowego: wrzuć do folderu `JARVIS_Wiedza` plik `.md`, `.txt`, `.json`, `.csv` lub Dokument Google (najlepiej do ok. `3000` znaków na plik tematyczny, by całość mieściła się w szybkim kontekście `< 1 ms`). Dłuższe dokumenty asystent doczytuje pełnym narzędziem `gdrive_read`.

## Skille i katalog MCP (`mcpCatalog.ts`, `skillsManager.ts`)
- Katalog MCP pozwala jednym kliknięciem łączyć i testować gotowe serwery narzędzi (health probe, stan połączenia, bezpieczeństwo uprawnień).
- Wszystkie nowe zdolności są rejestrowane w jednej bramie `Unified Capability Gateway`, dzięki czemu od razu stają się dostępne w UI, palecie `Ctrl+K`, czacie oraz rozmowie głosowej (przy zachowaniu limitu `<= 62` narzędzi w `LIVE_VOICE_CORE_TOOLS`, aby nie przeładowywać okienka głosowego).

## Zespoły agentów (`agentTeams.ts`) i Jarvis Forge 9.0 Matrix Cyber-Foundry
- **Jarvis Forge 9.0** działa jako panel lub **osobne okno IDE (`#forge`)** z motywem **Matrix Sovereign Cyber-Foundry** (`0` blur, `0` oklab) i **9 silnikami kodowania**: `Free Autopilot (0.00 PLN)`, `Antigravity CLI (agy, ACP+stream-json)`, `Claude Opus 5.5 / Sonnet 5.5 (Ultra)`, `OpenAI Codex CLI`, `Gemini CLI / Ultra Bridge` (`gemini-3.8-flash` / EOG), `OpenCode Free`, `Qwen Code Free` (`0.00 PLN` NIM), `Claude Code` (`OAuth`) i `Arena 3 modeli`.
- **Demon pracy w tle (`background-daemon.mjs`):** kolejkuje zadania w izolowanych `git worktree` z auto-failoverem, walidacją bezpieczeństwa i **Stałym Promptem Ochronnym** (`guardrail-prompts.mjs`). `GitHub Models` oznaczone jako wycofane (`30.07.2026`); tryb `private_client_repo` blokuje chmurę w backendzie.

## `BrowserBridge (:47823)` i automatyzacja przeglądarki
- Lokalne rozszerzenie `extension/browser-bridge/` paruje się z JARVIS-em jednym kliknięciem (6-cyfrowy kod WebSocket), umożliwiając odczyt kontekstu aktywnej karty i zaznaczenia tekstu.
- Do bezpośredniego czytania stron publicznych podczas researchu służy bezpieczny `browser_read_public`, a do złożonych testów UI i workflow — Playwright (`browser-operator.cjs`).

## Niezmienniki przy rozbudowie kodu JARVIS-a
1. **100% kompatybilności `ES2019` w `src/`** (brak lookbehind, brak `\p{...}`, brak `/u`, brak `.replaceAll(`, brak `.at(`).
2. **Testy i bramki przed wdrożeniem:** `vitest`, `npm run scan:secrets` (`0`), `npm run lint` (`0`), `tsc -b && vite build`.
3. **Pamięć projektu:** po każdej istotnej zmianie rejestracja zdarzenia w `project-memory` i `npm run memory:sync`.
