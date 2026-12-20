# Diagnostyka sieci i DNS w Ubuntu (127.0.0.53 / timeouty)

> Kategoria: `linux` | ID: `linux/network-dns-diagnose` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Szybko ustalić, gdzie znika połączenie (warstwa fizyczna/Wi-Fi, brama domyślna, resolver DNS `systemd-resolved`, proxy czy endpoint API).

## Procedura krok po kroku
1. Sprawdź interfejsy i trasę domyślną: `ip -brief a` oraz `ip route`.
2. Przetestuj łączność IP bez DNS (`ping -c 2 1.1.1.1`), aby oddzielić awarię internetu od awarii DNS.
3. Sprawdź resolver `resolvectl status` i bezpośrednie zapytanie DNS (`getent hosts integrate.api.nvidia.com`).
4. Zweryfikuj porty i certyfikat TLS docelowego serwisu (`curl -sI --max-time 6 https://...`).
5. W kodzie aplikacji wymuszaj twarde timeouty `AbortController`, aby chwilowy błąd DNS `127.0.0.53` nigdy nie zawieszał UI.

## Kluczowe wzory i parametry graniczne
Sekwencja warstw: `L2/L3 (IP) → Route → DNS (UDP/53) → TCP/TLS (443) → HTTP`.

## Komendy / narzędzia
`ip route && resolvectl status | head -n 20 && curl -sI --max-time 5 https://integrate.api.nvidia.com/v1/models`

## Bezpieczeństwo i RiskGuard
Nie modyfikuj globalnych ustawień `/etc/resolv.conf` ani zapory bez jawnej zgody właściciela.

## Kryteria odbioru (Definition of Done)
- Wskazana dokładna warstwa problemu wraz z kodem błędu i czasem odpowiedzi (ms).
