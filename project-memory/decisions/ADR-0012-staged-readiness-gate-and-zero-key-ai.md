# ADR-0012: Wieloetapowa Bramka Gotowości (`ReadinessGate`), blokada niepodpiętych modułów i bezkluczowe wbudowane AI

- **Status:** proposed
- **Data:** 2026-12-02
- **Autor:** antigravity
- **Zakres:** `src/lib/readinessGate.ts`, `src/components/ReadinessGate.tsx`, `src/types.ts`, `src/lib/store.ts`, `src/lib/keys.ts`, `src/lib/providers/openai.ts`, `src/lib/providers/registry.ts`, `src/lib/brain.ts`, `src/lib/autoSetup.ts`, `src/lib/colabConnect.ts`, `src/lib/ubuntuQrPair.ts`, `src/lib/intents.ts`, `src/components/Onboarding.tsx`, `src/components/Composer.tsx`, `src/components/Conversation.tsx`, `src/components/More.tsx`, `src/components/CommandRail.tsx`, `src/components/ErrorRemedyCard.tsx`, `src/components/ModalControlCard.tsx`, `src/components/Settings.tsx`, `src/components/UbuntuQrBridgeModal.tsx`, `src/App.tsx`, `android/app/src/main/AndroidManifest.xml`

## Kontekst
Właściciel wskazał trzy fundamentalne problemy UX:
1. Konieczność ręcznego wyszukiwania, kopiowania i wklejania kluczy API / tokenów / adresów URL w głównym przepływie korzystania z aplikacji.
2. Możliwość pominięcia konfiguracji i wejścia do otwartego czatu oraz starterów, które nie działają (np. gdy żaden model nie jest włączony albo gdy serwer Modal 72B / Colab GPU jeszcze wstaje ze snu).
3. Dostępność na pełnej jasności wszystkich kafelków i przycisków (Rozmowa na żywo, Galaktyka 3D, Forge, Szef, Kreator Stron), które bez podpiętego silnika AI lub komputera rzucały niezrozumiałe błędy techniczne („błędy o znaczeniu X”).

Repozytorium `Talent620/Jarvis` jest publiczne, więc żadne prywatne klucze API (`VLLM_API_KEY`, `OpenRouter`, `Gemini`) nie mogą zostać zaszyte w kodzie ani w bundlu `dist/`.

## Decyzja
1. **Czteroetapowa Bramka Gotowości (`src/lib/readinessGate.ts` + `src/components/ReadinessGate.tsx`):**
   - Wprowadzono deterministyczną maszynę stanów (`offline` → `unconfigured` → `waking` / `verifying` → `action_needed` → `ready`) z 4 czytelnymi etapami:
     - **Etap 1:** Połączenie z siecią
     - **Etap 2:** Włączenie silnika AI
     - **Etap 3:** Prawdziwy test odpowiedzi na żywo (`verifyActiveBrainLive()`) lub wybudzenie GPU w tle
     - **Etap 4:** Odblokowanie czatu i funkcji AI (`isChatUnlocked === true`)
   - Sam zapis ustawienia w `localStorage` nie odblokowuje już czatu — wymagany jest realny ping HTTP/GPU potwierdzający działanie silnika.
   - Dopóki `isChatUnlocked === false`, pole wpisywania i mikrofon w `Composer.tsx` są zablokowane z jasnym powodem po polsku (`🔒 …`), startery i sugestie AI w `Conversation.tsx` są ukryte, a `Onboarding.tsx` nie pozwala pominąć kroku startowego do niedziałającego czatu.
2. **Bezkluczowe Wbudowane AI 1-klik (`zeroKeyCloudEnabled`) + pełne parowanie QR / deep-link:**
   - Dodano flagę `zeroKeyCloudEnabled` (domyślnie `false` dla zachowania pełnej zgodności istniejących testów jednostkowych). Kliknięcie **„⚡ Włącz wbudowane AI (1 klik · bez kluczy)”** włącza bezkluczowy kanał OpenAI-compatible (`https://text.pollinations.ai/openai`, `stream: false`, bez nagłówka `Authorization`, z pełną obsługą języka polskiego i narzędzi `tool_calls`) i odblokowuje czat dopiero po udanym teście na żywo.
   - Prywatne serwery GPU o wyższym priorytecie (Modal 72B / Google Colab GPU / lokalna Ollama) automatycznie przejmują prowadzenie w trybie `auto`, gdy są sparowane.
   - Rozszerzono kod QR `jarvis-ubuntu://` o parametr `md` (`modalPairing`) oraz dodano obsługę schematu `jarvis-modal://` w `AndroidManifest.xml` i `intents.ts`, dzięki czemu 1 skan QR przenosi na telefon jednocześnie Modal 72B, Polski Głos, Colab, Live, Ollamę i Forge bez wpisywania czegokolwiek.
   - Usunięto pola ręcznego wpisywania kluczy API z pierwszego planu (`Onboarding`, `ReadinessGate`, główny widok `Brain Popover`, `ErrorRemedyCard`, `ModalControlCard`, `Settings` — zaawansowany import schowany w zwiniętych sekcjach `<details>`).
3. **Globalna blokada niepodpiętych funkcji (`evaluateFeatureGate`) i eliminacja technicznych błędów (`toPlainPolishIssue`):**
   - Wszystkie kafelki wymagające AI, kamery, pulpitu PC lub sparowanego serwera Forge w `More.tsx`, `CommandRail.tsx` oraz na górnym pasku `App.tsx` są wyraźnie oznaczone (`🔒 Najpierw włącz AI`, `⏳ Ładowanie AI…`, `🔒 Sparuj komputer`, `🔒 Brak sieci`) i zablokowane przed otwarciem niegotowego ekranu.
   - Moduły w 100% lokalne (`Zadania`, `Lista zakupów`, `Projekty`, `Dziennik`, `Finanse`, `Dane`, `Aktualizacje`, `Diagnoza`, `Pomoc`) pozostają otwarte zawsze, także offline.
   - `toPlainPolishIssue()` tłumaczy wszystkie wyjątki sieciowe/HTTP/JSON na proste komunikaty po polsku bez surowych kodów `401`/`503`, śladów stosu ani żądań „wprowadź klucz API”.

## Konsekwencje
- Użytkownik nigdy nie trafia do niedziałającego czatu ani nie klika w niepodpięte funkcje rzucające kryptograficzne błędy.
- Nowy schemat `jarvis-modal://` w `AndroidManifest.xml` trafia do nowego podpisango APK, a cała logika bramki gotowości, blokady modułów i wbudowanego AI 1-klik trafia natychmiast również przez OTA (`bundle.zip`).
