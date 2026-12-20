# Ochrona I/O pendrive'a USB 3.0 i RAM (OptiPlex 7010)

> Kategoria: `linux` | ID: `linux/usb-io-latency-guard` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Zminimalizować mielenie zapisami flash na systemowym nośniku USB 3.0 oraz utrzymać płynność przy 8 GB DDR3 RAM.

## Procedura krok po kroku
1. Sprawdź rodzaj nośnika głównego (`lsblk -o NAME,TRAN,ROTA,SIZE,MOUNTPOINT`) oraz wolny RAM i `/dev/shm` (`free -h`, `df -h /dev/shm`).
2. Kieruj wszystkie pliki tymczasowe (WAV, MP3 TTS, zrzuty OCR, profile testowe) do `/dev/shm/jarvis-runtime` z uprawnieniami `0700`.
3. Czyść przeterminowane pliki w `/dev/shm` (starsze niż 5–10 min), aby tmpfs nie zjadał pamięci RAM.
4. Stosuj atomowe zapisy JSON (`.tmp → fsync → rename`) i debounce (min. `350 ms` dla UI, `35 s` dla synchronizacji Drive).
5. Zakaz równoległego uruchamiania `tsc`, `vite build`, `vitest` i ciężkiej przeglądarki Playwright w tym samym czasie.

## Kluczowe wzory i parametry graniczne
Budżet RAM tmpfs: `max_jarvis_shm <= 250 MB` przy 8 GB RAM całkowitego.

## Komendy / narzędzia
`free -h && df -h / /dev/shm && du -sh /dev/shm/jarvis-runtime 2>/dev/null || true`

## Bezpieczeństwo i RiskGuard
Nie zmieniaj parametrów jądra ani montowania `/` w `/etc/fstab` bez jawnej zgody właściciela.

## Kryteria odbioru (Definition of Done)
- Potwierdzone użycie `/dev/shm`, brak zatorów `iowait`, bezpieczny zapas wolnego RAM.
