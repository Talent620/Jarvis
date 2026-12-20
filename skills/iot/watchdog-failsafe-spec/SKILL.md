# Specyfikacja Watchdog i stanów bezpiecznych (Fail-Safe)

> Kategoria: `iot` | ID: `iot/watchdog-failsafe-spec` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Zapewnić, że urządzenie IoT (np. wentylator 12 V, oświetlenie, przekaźnik, drukarka) przejdzie w stan bezpieczny po zawieszeniu lub utracie sieci.

## Procedura krok po kroku
1. Zdefiniuj fizyczny stan domyślny (`safeState`, np. wyłączona grzałka/pompa, otwarty bezpieczny styk przekaźnika) przy braku zasilania lub resecie.
2. Skonfiguruj sprzętowy Watchdog Timer (WDT, np. `esp_task_wdt` 8–15 s) w firmware, aby zawieszony proces wymusił restart.
3. Dodaj limit maksymalnego czasu pracy (`maxRuntimeMs`) dla każdego aktuatora uruchamianego zdalnie.
4. Wprowadź regułę utraty łączności: brak `heartbeat` z brokera/kontrolera przez `N` sekund (np. 60 s) → automatyczny powrót do `safeState`.
5. Przetestuj ręcznie odłączenie sieci/kabla w trakcie pracy symulatora lub urządzenia i zanotuj czas reakcji fail-safe.

## Kluczowe wzory i parametry graniczne
Warunek bezpieczny: `if (now - lastHeartbeat > timeoutMs || runtime > maxRuntimeMs) output = safeState;`

## Komendy / narzędzia
Weryfikacja w module `IoT Hub` (tryb `SIMULATED` z wymuszeniem utraty połączenia).

## Bezpieczeństwo i RiskGuard
Bezwzględny zakaz polegania wyłącznie na logice programowej przy zabezpieczeniach termicznych/prądowych 230 V — zawsze wymagaj bezpieczników fizycznych.

## Kryteria odbioru (Definition of Done)
- Tabela stanów `safeState`, timeoutów WDT/`maxRuntime`, wyników testu utraty łączności.
