# 01 — Pełny katalog możliwości i komend JARVIS 7.0

JARVIS 7.0 (Sovereign AI OS, gałąź `feat/jarvis-sovereign-nexus-v5`, Obsidian Sovereign Luxury 4.0) to autonomiczny asystent desktopowy i mobilny z jedną wspólną szyną narzędzi (`Unified Capability Gateway`) dla czatu, `Ctrl+K`, UI oraz rozmowy głosowej (`LiveDock` / `LiveOverlay`).

## Główne obszary działania
1. **Rozmowa i głos na żywo (`CINEMA-DUPLEX`):** ciągły mikrofon z buforem pre-roll PCM 560 ms, przerywanie w locie (hard barge-in), przytakiwanie bez ucinania odpowiedzi (backchannel), Spoken-Only Commit oraz Resume-Cut-Thought (`↩ Dokończ myśl`).
2. **Głęboki research wielowarstwowy (`web_research`, `local_research_agent`, `operator_research_report`):** 5 legalnych warstw (sieć publiczna, źródła techniczne HN/StackExchange/GitHub, nauka OpenAlex/arXiv, archiwa Internet Archive/Wayback oraz legalny OSINT: `crt.sh`, CVE/CIRCL i publiczny indeks Ahmia.fi read-only z twardą zaporą prawną).
3. **Sterowanie komputerem Ubuntu (`DISPLAY=:0`):** uruchamianie aplikacji, przełączanie okien (`wmctrl`/`xdotool`), zrzuty ekranu, OCR (`tesseract pol+eng`), analiza wizyjna, schowek, zarządzanie plikami, bezpieczne środowisko procesów potomnych (`buildSanitizedChildEnv`).
4. **Dysk Google i pamięć własna:** automatyczne łączenie OAuth (`drive.readonly`, `calendar.events`, `gmail.readonly`, `gmail.send`, `colaboratory`), synchronizacja folderu `JARVIS_Wiedza` do lokalnego cache RAG oraz długoterminowa pamięć projektowa i `doc-brain-fts5` (SQLite FTS5).
5. **Automatyzacja, biznes i inżynieria:** moduł **ImPULS Finanse | Akademia** (CRM, leady, finanse, AdBot w trybie `PAUSED / LOCAL_ONLY`), **Electronic Lab**, **IoT / Home Assistant / MQTT**, **Druk 3D**, **Agent Teams**, **Skill Marketplace / MCP**, **WebStudio** oraz **Jarvis Forge**.
6. **Chmura obliczeniowa na żądanie:** bezprzeglądarkowy Google Colab i Modal w trybie ręcznym (`GPU MANUAL`) z ochroną przed wygasaniem w trakcie strumienia.

## Przydatne komendy głosowe i tekstowe
- „Przeszukaj dokładnie…” / „Zrób głęboki research…” — uruchamia `web_research` z `exhaustive: true`.
- „Sprawdź w mojej bazie wiedzy na Dysku Google…” — odpytuje `JARVIS_Wiedza` i narzędzia `gdrive_list` / `gdrive_read`.
- „Cofnij ostatnią akcję” — transakcyjne wycofanie ostatniej mutującej operacji w `Sovereign Action Ledger`.
- „Otwórz [program / moduł]”, „Zrób zrzut ekranu i przeanalizuj”, „Dodaj wydarzenie do kalendarza”, „Sprawdź pocztę”, „Zapisz lead”.
- Skróty: `Ctrl+K` (paleta poleceń), `Ctrl+Shift+L` (globalny `LiveDock`), przełącznik motywu (`strip-theme-cycle-btn`).

## Zasada prawdy i bezpieczeństwa
JARVIS zawsze jawnie oznacza źródło wyniku (`LIVE_UBUNTU`, `TESTED_100%`, `SIMULATED_FALLBACK`), nigdy nie wycieka kluczy API do renderera ani logów i nie uruchamia działań nielegalnych ani destrukcyjnych bez przejścia przez `RiskGuard`.
