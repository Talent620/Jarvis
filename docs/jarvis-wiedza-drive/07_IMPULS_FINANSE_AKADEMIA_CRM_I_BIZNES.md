# 07 — ImPULS Finanse | Akademia, CRM i centrum biznesowe

JARVIS 7.0 pełni funkcję osobistego centrum operacyjnego dla projektu **ImPULS Finanse | Akademia** (`Talent620/impuls-akademia`, gałąź `ai-studio-orchestration`, produkcja na Oracle Cloud: `https://impuls-akademia.51.170.224.195.sslip.io`, serwer `/opt/impuls-akademia`).

## Architektura biznesowa (zachowana i zintegrowana)
- Stos: **Next.js 15**, **Prisma / SQLite WAL**, **Sovereign Financial Atelier**, **IMPULS Business Command Center (`/admin`)**, **14 aktywnych produktów** oraz prywatny **Skarbiec ZIP**.
- W JARVIS-ie moduły `src/lib/impulsManager.ts`, `src/lib/impulsIntelligence.ts` oraz widok `ImpulsCenter.tsx` są ładowane leniwie (`await import(...)`), aby nie obciążać startu aplikacji.

## Kluczowe funkcje w JARVIS 7.0
1. **CRM i zarządzanie leadami:** wyszukiwanie potencjalnych klientów (`find_leads`), zapisywanie i aktualizacja rekordów (`save_lead`: firma, strona WWW, kontakt, nisza, lokalizacja, wartość PLN, notatka sprzedażowa) oraz śledzenie statusów lejka.
2. **Analityka i kontrola treści:** podgląd rekordów, produktów, nazw, płatności, zgłoszeń klientów i statystyk operacyjnych bez tworzenia drugiej niezależnej aplikacji.
3. **Poczta i kalendarz Google:** odczyt wiadomości (`gmail.readonly`), przygotowywanie i wysyłanie odpowiedzi (`gmail.send`) oraz planowanie spotkań (`calendar.events`) bezpośrednio z poziomu asystenta.
4. **Polityka bezpieczeństwa reklam (`AdBot 4.0`):** bezwzględna polityka **`PAUSED / LOCAL_ONLY`** — JARVIS pomaga tworzyć koncepcje, analizować kampanie, teksty i budżety lokalnie, ale nie uruchamia samodzielnie płatnych wydatków reklamowych w chmurze bez świadomej zgody i zmiany polityki przez właściciela.

## Jak efektywnie pracować z modułem ImPULS przez głos
- „Zapisz nowego leada: [nazwa], branża [nisza], szacowana wartość [kwota] zł.”
- „Przygotuj podsumowanie statusu produktów i ofert w ImPULS.”
- „Sprawdź w sieci aktualne trendy i konkurencję dla [produkt/nisza]” — łączy `web_research` (`exhaustive: true`) z kontekstem biznesowym ImPULS.
- „Sprawdź najnowsze maile od klientów i zaplanuj przypomnienie w kalendarzu.”
