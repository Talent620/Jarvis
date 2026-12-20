# Optymalizacja BOM i kosztów prototypu warsztatowego

> Kategoria: `workshop` | ID: `workshop/bom-cost-optimizer` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Zbudować realistyczną listę materiałów (BOM) powiązaną ze stanem magazynowym warsztatu i wyeliminować drogie lub trudno dostępne elementy.

## Procedura krok po kroku
1. Sprawdź najpierw własny magazyn części (`Electronic Lab / Component Inventory` — elementy nowe i wyluty z dawców).
2. Każdą pozycję opisz: `MPN`, kluczowe parametry, obudowa (`THT` vs `SMD`), ilość potrzebna, ilość na stanie, cena jednostkowa i pewny dystrybutor (TME/Mouser/DigiKey).
3. Zastąp nietypowe wartości rezystorów/kondensatorów odpowiednikami z szeregu `E24`/`E12` (mniejszy koszt i łatwiejsza dostępność).
4. Dolicz `10–20%` zapasu na prototypowanie oraz szacowany koszt przesyłki, aby zobaczyć prawdziwy koszt całkowity.
5. Dla elementów mocy i sterowania zawsze wskaż 1 sprawdzony zamiennik `pin-to-pin`.

## Kluczowe wzory i parametry graniczne
`BOM_total = sum(max(0, qty_needed - qty_in_stock) * unit_price) * 1.15 + shipping`.

## Komendy / narzędzia
Eksport CSV/JSON dostępny bezpośrednio w module `Electronic Lab`.

## Bezpieczeństwo i RiskGuard
Nigdy nie składaj zamówień ani płatności u dystrybutorów bez jawnej zgody właściciela (`FINANCIAL`).

## Kryteria odbioru (Definition of Done)
- Tabela BOM z podsumowaniem kosztu brakujących części, statusem magazynu i zamiennikami.
