# Triage usług systemd i diagnostyka logów

> Kategoria: `linux` | ID: `linux/systemd-service-triage` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Zdiagnozować usługę, która nie wstaje, zużywa zbyt dużo CPU/RAM lub wpada w pętlę restartów.

## Procedura krok po kroku
1. Sprawdź bieżący stan usługi, liczbę restartów i zużycie pamięci: `systemctl status <usluga> --no-pager`.
2. Przeczytaj ostatnie 80 linii logu z bieżącego uruchomienia: `journalctl -u <usluga> -n 80 --no-pager` (lub z `--user`).
3. Szukaj konkretnych kodów wyjścia (`SIGILL = 132` oznacza brak instrukcji CPU jak `AVX2`; `OOM-kill = 137`; błąd uprawnień = `13`).
4. Zweryfikuj zajętość portów (`ss -tlnp`) oraz dostępność plików wykonywalnych i zmiennych środowiskowych.
5. Przed jakąkolwiek zmianą/restartem usługi systemowej poproś o potwierdzenie (poziom `SYSTEM`).

## Kluczowe wzory i parametry graniczne
Dekodowanie kodu sygnału w bash: `signal = exit_code - 128` (`132 → 4 = SIGILL`, `137 → 9 = SIGKILL/OOM`, `139 → 11 = SIGSEGV`).

## Komendy / narzędzia
`systemctl --user list-units --failed --no-pager && ss -tlnp`

## Bezpieczeństwo i RiskGuard
Nie edytuj jednostek systemowych ani bootloadera bez zgody; unikaj `sudo` bez wyraźnej potrzeby.

## Kryteria odbioru (Definition of Done)
- Przyczyna źródłowa z fragmentem logu, kod wyjścia i konkretne bezpieczne rozwiązanie.
