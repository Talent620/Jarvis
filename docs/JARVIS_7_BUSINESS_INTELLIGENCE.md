# JARVIS 7.0 — ImPULS Business Intelligence & Business Center

| Komponent | Lokalizacja | Status |
|---|---|---|
| Silnik 7 ról BI & Autopilot | `src/lib/impulsIntelligence.ts` | IMPLEMENTED & TESTED |
| Przestrzeń robocza A–Z | `src/components/ImpulsCenter.tsx` (`<Modal>` + `<WorkspaceLayout>`) | IMPLEMENTED & TESTED |
| Bramki uprawnień (`User Approval Gate`) | `impuls.launchPaidCampaign`, `impuls.dispatchClientMessage`, `impuls.mutateProductionDb` (`src/lib/capabilityGateway.ts`) | IMPLEMENTED & TESTED |
| Narzędzie czatu / Live Voice | `impuls_bi_report` (`src/lib/tools.ts`, `permissions.ts`, `toolSelector.ts`, `liveVoice.ts`) | IMPLEMENTED & TESTED |

## 7 Wyspecjalizowanych Ról Business Intelligence
Wszystkie raporty bazują wyłącznie na rzeczywistych rekordach `ImpulsCenterState` (produkty, CRM, zamówienia, kampanie AdBot 4.0):

| Rola | Zakres analizy | Gwarancja |
|---|---|---|
| `SEO_MANAGER` | Aktywne URL `/materialy/<slug>`, slugi, etykiety wyróżników, `pendingSync` | Zero syntetycznych statystyk ruchu |
| `MARKET_RESEARCHER` | Drabina cenowa netto Skarbca ZIP i usług eksperckich (`IP/01`–`IP/14`) | Wyliczane na bieżąco z katalogu |
| `CONTENT_CREATOR` | Szkice treści edukacyjno-sprzedażowych + linki UTM | Publikacja wyłącznie po akceptacji |
| `SALES_ASSISTANT` | Ranking otwartych szans CRM i kolejność rekomendacji produktowych | Opiera się na realnym `dealValueNetPln` |
| `CRM_MANAGER` | Rozkład 7 etapów lejka, zaległe `nextFollowUpAt`, konwersja `won_upsell` | Brak automatycznej wysyłki do klientów |
| `CAMPAIGN_ANALYST` | Kontrola statusu `PAUSED / LOCAL_ONLY`, budżety, audyt zgodności `validateAdCompliance` | Zakaz obiecywania 100% gwarancji dotacji |
| `BUSINESS_ANALYST` | Przychód brutto zamówień `paid`, zaległe płatności, AOV, wartość pipeline’u netto | 100% spójności z rejestrem zamówień |

## Marketing Autopilot 30-Dni & Ochrona Produkcji
- `generateImpuls30DayAutopilot` buduje kompletny 4-tygodniowy plan w statusie **`PENDING_USER_APPROVAL`** (`autoExecutionBlocked: true`).
- Uruchomienie płatnych reklam (`ACTIVE_LIVE`), wysyłka wiadomości do klientów oraz modyfikacja produkcyjnej bazy Oracle SQLite są twardo blokowane przez `CapabilityGateway` bez jawnej zgody właściciela (`approved: true`).
