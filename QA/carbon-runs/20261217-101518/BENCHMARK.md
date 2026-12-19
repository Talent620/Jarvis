# BENCHMARK WYDAJNOŚCIOWY — JARVIS CARBON DESKTOP OPERATOR (v2.0)

Wykonano pomiar **10 reprezentatywnych zadań operatora** (po **3 powtórzenia** każde w trybie JARVIS na tym samym komputerze: Dell OptiPlex 7010, i5-3570S, 8 GB RAM, Ubuntu 24.04 X11, lokalny serwer fixture’ów + pulpit `:0`).

> **Uczciwość pomiaru (Sekcja 4):** Tryb ręczny użytkownika nie był przeprowadzany w trakcie tej sesji automatycznej — dlatego zgodnie z wymogiem wszystkie porównania ręczne są oznaczone jako **`NOT_MEASURED`**, bez wymyślania czasów i bez deklarowania nieudowodnionej przewagi procentowej.

| ID | Zadanie | Powtórzenia JARVIS [ms] | Mediana JARVIS [ms] | Tryb ręczny | Kliknięcia / wpisy | Przełączenia okien/kart | Pytania do użytkownika | Błędy / ponowienia |
|---|---|---|---:|---|---:|---:|---:|---:|
| B01 | Otwarcie strony lokalnej (`openTab` + `getPageContent`) | 115, 109, 108 | **109 ms** | `NOT_MEASURED` | 1 | 0 | 0 | 0 / 0 |
| B02 | Przełączenie okien X11 z weryfikacją tytułu (`focusWindow` + `activeWindow`) | 57, 43, 58 | **57 ms** | `NOT_MEASURED` | 0 | 1 | 0 | 0 / 0 |
| B03 | Płynny ruch kursora na X11 (`moveCursor`, 8 kroków) | 175, 127, 118 | **127 ms** | `NOT_MEASURED` | 0 | 0 | 0 | 0 / 0 |
| B04 | Odczyt drzewa dostępności DOM (`getAccessibilityTree`) | 127, 123, 127 | **127 ms** | `NOT_MEASURED` | 0 | 0 | 0 | 0 / 0 |
| B05 | Nawigacja po menu przez A11y (`clickSemantic` link) | 195, 201, 182 | **195 ms** | `NOT_MEASURED` | 1 | 0 | 0 | 0 / 0 |
| B06 | Wyszukiwanie w długiej treści DOM (`findInPage`) | 109, 93, 96 | **96 ms** | `NOT_MEASURED` | 0 | 0 | 0 | 0 / 0 |
| B07 | Pobranie pliku z weryfikacją SHA-256 (`downloadResource`) | 108, 92, 102 | **102 ms** | `NOT_MEASURED` | 0 | 0 | 0 | 0 / 0 |
| B08 | Wypełnienie 5-polowego formularza z fixture bez wysyłania | 228, 224, 205 | **224 ms** | `NOT_MEASURED` | 6 | 0 | 0 | 0 / 0 |
| B09 | Przygotowanie szkicu komentarza z podglądem na wątku | 2200, 2202, 2219 | **2202 ms** | `NOT_MEASURED` | 2 | 0 | 0 | 0 / 0 |
| B10 | Porównanie 2 źródeł i wygenerowanie raportu Markdown | 212, 219, 206 | **212 ms** | `NOT_MEASURED` | 0 | 2 | 0 | 0 / 0 |

**Dane surowe:** [`evidence/benchmark-results.json`](file:///home/ubuntu/Jarvis-latest/QA/carbon-runs/20261217-101518/evidence/benchmark-results.json).
**Kompletna misja E2E (Test 50):** otwarcie artykułu + 2 źródeł, porównanie, zapis raportu `t50-final-mission-report.md`, wypełnienie szkicu komentarza z podglądem oraz wygenerowanie syntezy głosowej TTS (`espeak-ng -v pl`) zajęło **7285 ms** przy **0** ręcznych interwencjach.
