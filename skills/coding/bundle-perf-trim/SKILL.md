# Odchudzanie bundla i ochrona wydajności UI

> Kategoria: `coding` | ID: `coding/bundle-perf-trim` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Zmniejszyć rozmiar ładowanego JS/CSS oraz czas pierwszego renderowania na słabszym sprzęcie (Intel HD 2500 / 8 GB RAM).

## Procedura krok po kroku
1. Zbuduj projekt produkcyjny (`npm run build`) i posortuj największe chunki w `dist/assets/` wg rozmiaru gzip.
2. Wykryj ciężkie moduły ładowane synchronicznie na ścieżce startowej i przenieś je za `React.lazy()` lub dynamiczny `import()`.
3. Usuń duplikaty zależności oraz nieużywane importy ikon/bibliotek (sprawdź tree-shaking).
4. Na słabych GPU ogranicz `backdrop-filter: blur()`, wielowarstwowe cienie i stałe pętle `requestAnimationFrame`.
5. Zweryfikuj brak regresji w `src/` dla zgodności ES2019 (Chrome 79 / Samsung S9) i ponownie porównaj rozmiary chunków.

## Kluczowe wzory i parametry graniczne
Oszczędność: `delta_pct = (size_before - size_after) / size_before * 100%`.

## Komendy / narzędzia
`npm run build && ls -lhS dist/assets/*.js | head -n 15`

## Bezpieczeństwo i RiskGuard
Nie usuwaj kodu produkcyjnego ani polyfilli ES2019 potrzebnych dla starszych przeglądarek.

## Kryteria odbioru (Definition of Done)
- Zmierzona redukcja głównego chunku, `npm run build` bez błędów i płynne przełączanie zakładek.
