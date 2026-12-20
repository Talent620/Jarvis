# Minimalny bezpieczny refaktor (mały diff)

> Kategoria: `coding` | ID: `coding/refactor-diff-minimal` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Uprościć lub naprawić kod przy najmniejszej możliwej liczbie zmienionych linii, bez psucia kontraktów publicznych i sąsiednich modułów.

## Procedura krok po kroku
1. Przeczytaj pełny kontekst funkcji i jej wywołań (`grep` wszystkich referencji w `src/` i `tests/`).
2. Zdefiniuj minimalny kontrakt wejście/wyjście i upewnij się, że sygnatury eksportowane pozostają wstecznie kompatybilne.
3. Wprowadź wyłącznie zmiany bezpośrednio wynikające z zadania — nie przepisuj niezwiązanych fragmentów i komentarzy.
4. Sprawdź zgodność ES2019 (brak regex lookbehind, `\p{...}`, `.replaceAll(`, `.at(`).
5. Uruchom celowany test, lint oraz `git diff --stat`, aby potwierdzić czystość i zwięzłość poprawki.

## Kluczowe wzory i parametry graniczne
Budżet jakości: wysoki stosunek `(naprawione defekty + pokrycie testem) / liczba zmienionych linii`.

## Komendy / narzędzia
`git diff --stat && npm run lint`

## Bezpieczeństwo i RiskGuard
Zakaz wyłączania reguł testowych lub maskowania wyjątków pustymi `catch {}` ukrywającymi realne błędy.

## Kryteria odbioru (Definition of Done)
- Czysty, czytelny `git diff`, zielony test regresji i 0 błędów `eslint` / `tsc`.
