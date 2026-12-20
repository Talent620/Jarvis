# Sekwencja follow-upów sprzedażowych (B2B / CRM)

> Kategoria: `business` | ID: `business/sales-followup-cadence` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Zbudować taktowną, nastawioną na realną pomoc sekwencję kontaktów po wysłaniu oferty bez spamowania klienta.

## Procedura krok po kroku
1. Oceń etap lejka klienta i czas od ostatniego kontaktu (`lastContactedAt`) oraz wartość potencjalnego projektu.
2. Dzień +2: krótki kontakt wnoszący dodatkową wartość (np. 1 praktyczny wniosek z audytu lub case study).
3. Dzień +5: precyzyjne pytanie decyzyjne ułatwiające odpowiedź jednym zdaniem („Czy ten zakres pasuje na ten kwartał?”).
4. Dzień +10: zamknięcie pętli bez presji (opcja przełożenia na konkretny miesiąc lub zamknięcia wątku).
5. Zapisz wyłącznie **szkice** do zatwierdzenia — oznacz status kontaktu i zaplanuj przypomnienie w CRM.

## Kluczowe wzory i parametry graniczne
Wskaźnik odpowiedzi: `RR = replies / delivered`; wartość ważona lejka: `EV = sum(deal_value * stage_probability)`.

## Komendy / narzędzia
Wykorzystaj `create_content_draft` / `lead_followup` (tryb `write` lokalny — zero automatycznej wysyłki).

## Bezpieczeństwo i RiskGuard
Wysyłka maili i SMS-ów do klientów zewnętrznych wymaga sprawdzenia odbiorcy i treści (bramka `EXTERNAL`).

## Kryteria odbioru (Definition of Done)
- 3 gotowe szkice wiadomości dopasowane do etapu lejka + harmonogram przypomnień.
