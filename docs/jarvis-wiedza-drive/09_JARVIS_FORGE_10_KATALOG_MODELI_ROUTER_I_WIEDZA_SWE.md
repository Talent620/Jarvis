# 09 — JARVIS Forge 10.0: Modele, Auto-Router, Live Voice i Playbook SWE

Księga nr 9 zsynchronizowana z `src/lib/knowledgePacks/forgeAutonomousEngineeringKnowledge.ts` oraz cache RAG Google Drive (`JARVIS_Wiedza`, `MAX_CACHED_DOCS = 12`).

## 1. Architektura JARVIS Forge 10.0
- Osobne okno IDE (`#forge`) i serwer loopback `127.0.0.1:3220`.
- **9 silników**, **Auto-Router Złożoności** (`forge/model-catalog-router.mjs`), **Demon Tła w izolowanych Git worktree** (`maxConcurrent = 1`, ochrona 8 GB RAM) oraz **5 Stałych Promptów Ochronnych + Playbook SWE-bench 2026**.
- Polityka `private_client_repo` w backendzie blokuje chmurę i kieruje kod wyłącznie do lokalnej Ollamy.

## 2. Katalog Modeli — „Który do czego?”
- **Qwen4 35B (`opencode`, 0.00 PLN, ⚡):** funkcje TS/JS/Python, poprawki 1–3 plików, testy, praca w tle w worktree.
- **Qwen Code (`qwen_code`, 0.00 PLN, ⚡):** szybki agent `stream-json` do refaktoru 1 modułu i naprawy typów.
- **Forge Free Autopilot (`forge_free_mesh`, 0.00 PLN, ⚙):** zespół 4-rolny Plan → Kod → Testy → Recenzja Cross-Model (Cohere Command-A) z rollbackiem.
- **Claude Sonnet 5.5 (`claude_ultra`, Ultra, ⚙):** czysty kod produkcyjny TS/React/Electron i precyzyjne testy.
- **Claude Opus 5.5 (`claude_ultra`, Ultra, 🧠):** najtrudniejsza architektura, audyty IPC/OAuth i wyścigi async.
- **Gemini 4 Neon (`antigravity`, Ultra, ⚡):** szybka nawigacja w repo, UI/CSS Zero-Blur, integracje API.
- **Gemini 4 Hydrogen (`antigravity`, Ultra, 🧠):** algorytmy, matematyka, parsery, optymalizacja CPU/RAM.
- **Gemini Pro Orchestrator (`antigravity`, Ultra, 🧠):** duże wdrożenia End-to-End (backend + UI + IPC + testy).
- **OpenAI Codex (`codex`, Sub, 🔍):** rygorystyczny `codex review` diffów Git i sandbox.
- **Gemini CLI (`gemini_cli`, 0.00 PLN/OAuth, ⚙):** duży kontekst 120k do logów i dokumentacji.
- **Arena (`arena`, Read-Only, ⚔):** równoległe porównanie 3 niezależnych diagnoz.

## 3. Reguły Auto-Routera
1. `private_client_repo` → lokalna Ollama.
2. Porównanie → `arena_3_models` (`read_only`).
3. Code review / diff → `codex review` (`opencode read_only` dla 0.00 PLN).
4. Audyt bezpieczeństwa → `Claude Opus 5.5 High`.
5. Prosta poprawka (`score < 30`) → darmowy `Qwen4 35B` (oszczędza Ultra).
6. UI/CSS → `Gemini 4 Neon` (złożone → `Claude Sonnet 5.5`).
7. Algorytmy/wydajność → `Gemini 4 Hydrogen`.
8. Złożona architektura → `Claude Opus 5.5 High`.
9. Ściśle 0.00 PLN → `Qwen4 35B` lub `Forge Free Autopilot`.

## 4. Live Voice (`forge_mission_control` + `:3230`)
- „Otwórz osobne okno Forge” / „Status Forge” / „Katalog modeli Forge”
- „Zleć w Forge: …” (Auto-Router + bezpieczne `git worktree`)
- „Jaki model w Forge do …?” (trudność + uzasadnienie)
- „Zastosuj zmiany z Forge” (po zgodzie scala `READY_TO_APPLY`).

## 5. Playbook SWE-bench 2026
1. Naprawiaj przyczynę źródłową w warstwie domenowej, nie objaw w UI.
2. Sprawdzaj typy i `callers`; minimalny diff (Prawo Hyruma).
3. Chroń testy, dopisz test regresyjny, nie deklaruj sukcesu bez dowodu.
4. Anty-pętla: po 2 błędach zmień hipotezę lub eskaluj model.
5. `shell: false`, zero sekretów, ES2019 w `src/`, Zero-Blur/Oklab w CSS.
