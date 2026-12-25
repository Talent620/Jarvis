# ADR-0025: Misja M10 — Wybór narzędzia do nocnych testów dymnych UI (bez nowych zależności)

- **Data:** 2026-12-25
- **Status:** Accepted
- **Powód:** `AGENTS.md` zabrania dodawania nowych zależności npm bez mocnego uzasadnienia; dodatkowo host ma 3,86 GB RAM (+ swap) oraz kartę GTX 1050 Ti (4 GB VRAM).

## Porównanie opcji
| Opcja | Nowa zależność? | Koszt RAM | Zgodność z repo | Werdykt |
| --- | --- | --- | --- | --- |
| Playwright (`@playwright/test`) | TAK (ciężka + pobiera Chromium ~400 MB) | wysoki (800–1200 MB) | wymaga nowej zależności | ODRZUCONA na tym etapie |
| Istniejący `electron/browser-operator.cjs` + CDP / `scripts/forge-ubuntu-acceptance.mjs` | **NIE (0 nowych pakietów)** | niski (~300–500 MB) | w pełni wbudowany w repo | **WYBRANA** |

## Kontrakt nocnego testu dymnego
1. Start w trybie headless/preview z twardym limitem czasu **60 s** (`APP_STARTUP_TIMEOUT_MS = 60000`). Brak odpowiedzi w 60 s musi kończyć się czytelnym polskim błędem i kodem wyjścia `!= 0` (bez wiszących procesów).
2. 4 widoki obowiązkowe: Czat, Forge (pasek stanu + 4 zakładki), Ustawienia, Pamięć.
3. 3 rozdzielczości obowiązkowe: `1920×1080`, `1366×768`, `390×844` oraz **0 błędów konsoli**.
4. Raport JSON zapisywany do `.jarvis-forge/reports/smoke-latest.json` z prostym porównaniem wizualnym i flagą do Poczekalni (bez auto-wdrażania).
5. Ochrona RAM: przed uruchomieniem przeglądarki sprawdź `readAvailableSystemRamMb()`; poniżej progu `450 MB` oznacz wynik jako `NIEZWERYFIKOWANY` zamiast zabijać sesję.
