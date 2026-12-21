# 03 — Wielowarstwowy Deep Research, OSINT, archiwa i nauka

Silnik badawczy `src/lib/omni/relentlessDeepResearch.ts` (zintegrowany z `web_research` oraz `runOperatorResearchMode` w `operatorExtensions.ts`) prowadzi wielofalowy, nieustępliwy research po polsku i angielsku aż do zebrania zweryfikowanych dowodów lub wyczerpania limitu fal.

## Pięć legalnych warstw wyszukiwania
1. **`surface` — sieć publiczna i wiadomości:** Tavily / BFF (gdy skonfigurowane), DuckDuckGo HTML (z mostem `desktop().agentTool("http")` dla ominięcia CORS na Electronie), Google News PL RSS oraz Wikipedia PL i EN (`origin=*`).
2. **`deep_tech` — źródła inżynierskie i społeczności techniczne:** Hacker News Algolia API (dyskusje, wdrożenia, post-mortemy), StackExchange / StackOverflow API (błędy i rozwiązania produkcyjne) oraz GitHub Search API (repozytoria, dokumentacja, issue).
3. **`academic` — publikacje naukowe i preprinty:** OpenAlex API (cytowania, metadane, DOI, streszczenia) oraz arXiv Atom XML API (najnowsze prace badawcze z AI, fizyki, informatyki i elektroniki).
4. **`archive` — archiwa historyczne sieci:** Internet Archive (`archive.org/advancedsearch.php`) oraz Wayback Machine Availability API (sprawdzanie archiwalnych migawek domen lub URL-i, które zniknęły z sieci lub zostały zmienione).
5. **`legal_osint` — legalny wywiad jawnoźródłowy i indeks darknet read-only:**
   - **`crt.sh` (Certificate Transparency):** publiczne subdomeny i historia certyfikatów TLS.
   - **CIRCL / NVD CVE:** znane podatności bezpieczeństwa oprogramowania.
   - **Ahmia.fi (publiczny, akademicki indeks HTTPS):** bezpieczne zapytania tekstowe `https://ahmia.fi/search/?q=...` do legalnego wyszukiwania publicznych wzmianek w indeksie `.onion`, wyłącznie po przejściu twardej zapory prawnej.

## Wielofalowa pętla docierania do prawdy
- **Fala 1:** zapytanie bazowe w warstwach `surface`, `deep_tech` i `academic`.
- **Fala 2:** automatyczne warianty rozszerzające zapytanie (`buildQueryExpansionVariants`: terminy techniczne, dokumentacja/PDF, archiwa/cytaty) + warstwa `archive`.
- **Fala 3–4:** jeśli pokrycie dowodami (`computeEvidenceCoverage`) jest poniżej progu `0.75`, silnik uruchamia kolejne zawężone zapytania oraz warstwę `legal_osint` (gdy dozwolona).
- **Deduplikacja i doczytanie:** złączenia po znormalizowanym URL, doczytanie najlepszych publicznych stron przez `browser_read_public`, numerowane cytaty `[1]..[N]` oraz uczciwa statystyka pokrycia i wykonanych fal.

## Twarda zapora prawna i ochrona przed prompt injection
- Funkcja `evaluateLegalOsintSafety(query)` bezwzględnie blokuje wyszukiwanie w indeksie darknet dla zapytań dotyczących nielegalnych rynków, narkotyków, broni, fałszywych dokumentów, wykradzionych baz danych/kart, doxxingu, złośliwego oprogramowania ofensywnego i CSAM.
- JARVIS **nie** uruchamia lokalnego Tora, **nie** otwiera ukrytych serwisów `.onion` i **nie** pobiera podejrzanych binarek.
- Każdy fragment strony WWW i wyniku wyszukiwania przechodzi przez `sanitizeUntrustedScreenContent` oraz `sanitizeFailReason` (ochrona przed prompt injection i wyciekiem sekretów).
