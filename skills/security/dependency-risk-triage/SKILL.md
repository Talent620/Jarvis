# Triage ryzyka zależności (npm / supply-chain)

> Kategoria: `security` | ID: `security/dependency-risk-triage` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Ocenić realną ekspozycję projektu na podatności w bibliotekach oraz odrzucić zbędne lub podejrzane paczki.

## Procedura krok po kroku
1. Uruchom audyt bez automatycznego łamania wersji (`npm audit --omit=dev`).
2. Oddziel podatności w zależnościach produkcyjnych (`dependencies`) od wyłącznie developerskich (`devDependencies`).
3. Sprawdź, czy podatna funkcja jest faktycznie osiągalna w naszym kodzie (np. ReDoS na niezaufanym wejściu, SSRF, prototype pollution).
4. Przed dodaniem nowej paczki zweryfikuj: liczbę pobrań, ostatni commit, rozmiar, licencję i brak podejrzanych skryptów `postinstall`.
5. Aktualizuj wyłącznie minimalne bezpieczne wersje i uruchom pełny test regresji po zmianie `package-lock.json`.

## Kluczowe wzory i parametry graniczne
Priorytet naprawy = `CVSS * ekspozycja_internetowa * (1 jeśli prod else 0.3)`.

## Komendy / narzędzia
`npm audit --omit=dev --audit-level=high`

## Bezpieczeństwo i RiskGuard
Zakaz uruchamiania `npm audit fix --force` bez przeglądu zmian major oraz zakaz instalacji nieznanego kodu z internetu.

## Kryteria odbioru (Definition of Done)
- Raport realnych ryzyk produkcyjnych z decyzją (aktualizuj / mityguj / akceptuj z uzasadnieniem).
