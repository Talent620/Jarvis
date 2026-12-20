# Drzewo diagnostyczne usterki (multimetr — bez napięcia i pod napięciem)

> Kategoria: `workshop` | ID: `workshop/multimeter-fault-tree` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Wykryć przyczynę niedziałającego układu elektronicznego lub zasilacza DC krok po kroku bez dalszego uszkodzenia PCB.

## Procedura krok po kroku
1. INSPEKCJA WIZUALNA (bez zasilania!): szukaj napuchniętych kondensatorów, pęknięć ścieżek, zimnych lutów, śladów przypalenia i odwrotnej polaryzacji.
2. TEST ZWARCIA (rezystancja/ciągłość bez zasilania): sprawdź `VCC ↔ GND` (niska rezystancja `< 5 Ω` = zwarcie — **nie włączaj zasilacza!**).
3. TEST DIOD I PÓŁPRZEWODNIKÓW: zmierz spadki `0.2–0.7 V` na diodach/złączach MOSFET (`G-S`, `D-S`).
4. Pierwsze uruchomienie wykonaj z zasilacza laboratoryjnego z **ograniczeniem prądu** (np. `100–300 mA`) i sprawdzaj temperaturę elementów.
5. Mierz kolejno szyny zasilania (`24 V / 12 V → 5 V → 3.3 V`), następnie sygnały zegara, resetu i sterowania.

## Kluczowe wzory i parametry graniczne
Prawo Ohma i spadek napięcia: `ΔU = I * R`; w układzie sprawnym napięcie na stabilizatorze mieści się w `±3%` wartości nominalnej.

## Komendy / narzędzia
Zapisz wyniki pomiarów w notatce naprawczej (`add_note`) do późniejszego porównania.

## Bezpieczeństwo i RiskGuard
Nigdy nie dotykaj obwodów pierwotnych 230 V AC ani nienaładowanych/naładowanych kondensatorów wysokonapięciowych bez uprawnień i sond różnicowych.

## Kryteria odbioru (Definition of Done)
- Zmierzona lista szyn napięcia i rezystancji oraz jednoznacznie wskazany uszkodzony blok/element.
