# Architekt progów cenowych i oferty B2B/B2C

> Kategoria: `business` | ID: `business/pricing-tier-architect` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Zaprojektować 3-poziomową strukturę cenową (Start / Pro / VIP) maksymalizującą średnią wartość zamówienia (AOV) przy zachowaniu bezpiecznej marży.

## Procedura krok po kroku
1. Zbierz realne koszty jednostkowe zmienne (dostawa, prowizje płatnicze, koszt obsługi) oraz koszty stałe miesięczne.
2. Zdefiniuj jasne persony klientów i główną wartość odróżniającą każdy próg (unikaj sztucznych ograniczeń frustrujących klienta).
3. Ustaw próg środkowy (`Pro`) jako efekt kotwicy wartości (najlepsza relacja cena/korzyść) i sprawdź marżę brutto na każdym pakiecie.
4. Oblicz próg rentowności (BEP) dla każdego scenariusza sprzedaży (pesymistyczny, bazowy, optymistyczny).
5. Sprawdź komunikację cen netto/brutto (VAT 23%/zw.) zgodnie z prawem konsumenckim (Omnibus — najniższa cena z 30 dni).

## Kluczowe wzory i parametry graniczne
Cena netto z marży: `P = C / (1 - m)`; narzut vs marża: `narzut = (P - C)/C`, `marża = (P - C)/P`; BEP: `FC / (P - VC)`.

## Komendy / narzędzia
Użyj lokalnych kalkulatorów `powerToolkit`: `power.price_from_margin` oraz `power.break_even`.

## Bezpieczeństwo i RiskGuard
Nigdy nie zmieniaj cen na żywej stronie ImPULS Akademia bez zatwierdzenia właściciela (wymaga zgody).

## Kryteria odbioru (Definition of Done)
- Tabela 3 pakietów z marżą %, BEP, warunkami Omnibus i rekomendacją kotwicy cenowej.
