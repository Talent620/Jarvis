# Walidacja schematu i kodowania plików CSV

> Kategoria: `documents` | ID: `documents/csv-schema-validator` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Wykryć uszkodzone wiersze, błędy separatora (`;` vs `,`), brakujące kolumny i złe kodowanie (`UTF-8` vs `Windows-1250`) przed importem.

## Procedura krok po kroku
1. Sprawdź BOM i kodowanie pliku (czy polskie znaki `ąćęłńóśźż` nie zamieniły się w `` / mojibake).
2. Wykryj separator z pierwszych 5 wierszy oraz porównaj liczbę kolumn każdego wiersza z nagłówkiem.
3. Zweryfikuj typy krytycznych pól: daty ISO, kwoty liczbowe (przecinek vs kropka), unikalność ID i wymagane pola.
4. Wypisz dokładne numery błędnych wierszy (maks. 20 próbek) wraz z przyczyną odrzucenia.
5. Przed zapisem wyniku wyczyść potencjalne formuły CSV Injection (komórki zaczynające się od `=`, `+`, `-`, `@`).

## Kluczowe wzory i parametry graniczne
Poprawność pliku: `valid_ratio = valid_rows / total_data_rows`.

## Komendy / narzędzia
Szybki podgląd: `file -bi plik.csv && head -n 5 plik.csv`

## Bezpieczeństwo i RiskGuard
W imporcie CSV nie nadpisuj istniejących rekordów produkcyjnych bez podglądu `dry-run` i kopii.

## Kryteria odbioru (Definition of Done)
- Raport liczby wierszy, separatora, kodowania i dokładna lista wadliwych rekordów.
